// Supabase data layer using plain fetch against Auth + PostgREST.
// No CDN library: fewer things for content blockers / Private Relay to break,
// and the database row-level security is the real access control.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const SESSION_KEY = "glycobalance-superduper-session";

export class SupabaseApi {
  constructor() {
    this.preview = false;
    this.session = null;
    this.profile = null;
    try { this.session = JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch { this.session = null; }
  }

  saveSession(s) {
    this.session = s;
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  }

  async raw(path, { method = "GET", body, auth = true } = {}) {
    let res;
    try {
      res = await fetch(`${SUPABASE_URL}${path}`, {
        method,
        headers: {
          apikey: SUPABASE_ANON_KEY,
          "Content-Type": "application/json",
          ...(auth && this.session?.access_token
            ? { Authorization: `Bearer ${this.session.access_token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new Error("Could not reach the demo server. Check your connection and tap Try again. Nothing was changed.");
    }
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) {
      const msg = data?.msg || data?.message || data?.error_description || data?.hint
        || `The demo server said no (error ${res.status}).`;
      throw new Error(friendlyError(msg, res.status));
    }
    return data;
  }

  async refreshIfNeeded() {
    if (!this.session?.refresh_token) return false;
    if (this.session.expires_at && this.session.expires_at * 1000 > Date.now() + 60000) return true;
    try {
      const s = await this.raw("/auth/v1/token?grant_type=refresh_token", {
        method: "POST", auth: false, body: { refresh_token: this.session.refresh_token },
      });
      this.saveSession(s);
      return true;
    } catch { this.saveSession(null); return false; }
  }

  async loadProfile() {
    const userId = this.session?.user?.id;
    if (!userId) return null;
    const rows = await this.raw(`/rest/v1/profiles?id=eq.${userId}&select=*`);
    this.profile = rows?.[0] || null;
    if (!this.profile) throw new Error("This sign-in has no demo profile. Use one of the seeded demo accounts.");
    return this.profile;
  }

  async restore() {
    if (!this.session) return null;
    if (!(await this.refreshIfNeeded())) return null;
    try { return await this.loadProfile(); }
    catch { this.saveSession(null); return null; }
  }

  async signIn(email, password) {
    const s = await this.raw("/auth/v1/token?grant_type=password", {
      method: "POST", auth: false,
      body: { email: email.trim().toLowerCase(), password },
    });
    this.saveSession(s);
    return this.loadProfile();
  }

  async signOut() {
    try { await this.raw("/auth/v1/logout", { method: "POST" }); } catch { /* already signed out */ }
    this.saveSession(null);
    this.profile = null;
  }

  select(table, query) { return this.raw(`/rest/v1/${table}?${query}`); }
  rpc(fn, args) { return this.raw(`/rest/v1/rpc/${fn}`, { method: "POST", body: args }); }

  async profilesById() {
    const rows = await this.select("profiles", "select=id,display_name,role,email");
    return new Map(rows.map((r) => [r.id, r]));
  }

  async bundle(patient, profiles) {
    const since = new Date(Date.now() - 7 * 24 * 36e5).toISOString();
    const [readings, logs, versions, audit, accessRows, assignments] = await Promise.all([
      this.select("glucose_readings",
        `patient_id=eq.${patient.id}&recorded_at=gte.${since}&order=recorded_at.asc&limit=1000&select=*`),
      this.select("log_entries",
        `patient_id=eq.${patient.id}&order=created_at.desc&limit=100&select=*`),
      this.select("settings_versions",
        `patient_id=eq.${patient.id}&order=created_at.desc&select=*`),
      this.select("audit_events",
        `patient_id=eq.${patient.id}&order=created_at.desc&limit=100&select=*`),
      this.select("team_access", `patient_id=eq.${patient.id}&status=eq.active&select=*`),
      this.select("caseload_assignments",
        `patient_id=eq.${patient.id}&removed_at=is.null&select=*`),
    ]);
    const teams = await this.listTeams();
    const access = accessRows.map((a) => ({
      team: teams.find((t) => t.id === a.team_id) || { id: a.team_id, name: "Demo team" },
      staff: assignments.filter((x) => x.team_id === a.team_id)
        .map((x) => ({ id: x.staff_id,
          display_name: profiles.get(x.staff_id)?.display_name || "Demo nurse" })),
    }));
    const withNames = (rows, key) => rows.map((r) => ({
      ...r, actor_name: profiles.get(r[key])?.display_name || "Demo user" }));
    return { patient, readings,
      logs: withNames(logs, "entered_by"),
      settingsCurrent: versions.find((v) => v.is_current),
      settingsHistory: withNames(versions, "changed_by"),
      audit: withNames(audit, "actor_id"), access };
  }

  async listCaseload() {
    const profiles = await this.profilesById();
    let patientIds;
    if (this.profile.role === "admin") {
      const [staff, access] = await Promise.all([
        this.select("team_staff", `staff_id=eq.${this.profile.id}&staff_role=eq.admin&select=*`),
        this.select("team_access", "status=eq.active&select=*"),
      ]);
      const myTeams = new Set(staff.map((s) => s.team_id));
      patientIds = access.filter((a) => myTeams.has(a.team_id)).map((a) => a.patient_id);
    } else {
      const assignments = await this.select("caseload_assignments",
        `staff_id=eq.${this.profile.id}&removed_at=is.null&select=*`);
      patientIds = assignments.map((a) => a.patient_id);
    }
    patientIds = [...new Set(patientIds)];
    if (!patientIds.length) return [];
    const patients = await this.select("patients",
      `id=in.(${patientIds.join(",")})&select=*`);
    return Promise.all(patients.map((p) => this.bundle(p, profiles)));
  }

  async getPatient(id) {
    const rows = await this.select("patients", `id=eq.${id}&select=*`);
    if (!rows.length) throw new Error("You do not have access to this patient, or they were removed.");
    return this.bundle(rows[0], await this.profilesById());
  }

  async myBundle() {
    const rows = await this.select("patients", `user_id=eq.${this.profile.id}&select=*`);
    if (!rows.length) return null;
    return this.bundle(rows[0], await this.profilesById());
  }

  listTeams() { return this.select("teams", "order=name.asc&select=*"); }

  async teamStaff(teamId) {
    const [rows, profiles] = await Promise.all([
      this.select("team_staff", `team_id=eq.${teamId}&select=*`),
      this.profilesById(),
    ]);
    return rows.map((r) => ({ ...r,
      display_name: profiles.get(r.staff_id)?.display_name || "Demo staff" }));
  }

  async myInvites() {
    const [rows, teams] = await Promise.all([
      this.select("invites", "order=created_at.desc&select=*"), this.listTeams()]);
    return rows.map((r) => ({ ...r, team: teams.find((t) => t.id === r.team_id) }));
  }

  async pendingInvites() {
    const [rows, teams, patients] = await Promise.all([
      this.select("invites", "status=eq.pending&order=created_at.desc&select=*"),
      this.listTeams(),
      this.select("patients", "select=id,display_name,dob_band,last_sync_at"),
    ]);
    return rows.map((r) => ({ ...r,
      team: teams.find((t) => t.id === r.team_id),
      patient: patients.find((p) => p.id === r.patient_id) }));
  }

  inviteTeam(teamId, consent) {
    return this.rpc("invite_team", { p_team: teamId, p_consent: consent });
  }
  acceptInvite(invite, code, staffIds) {
    return this.rpc("accept_invite",
      { p_invite: invite.id, p_code: code, p_staff: staffIds });
  }
  revokeTeam(teamId) { return this.rpc("revoke_team", { p_team: teamId }); }
  changeSettings(patientId, settings, reason) {
    return this.rpc("change_settings",
      { p_patient: patientId, p_settings: settings, p_reason: reason });
  }
  revertSettings(patientId, versionId, reason) {
    return this.rpc("revert_settings",
      { p_patient: patientId, p_version: versionId, p_reason: reason });
  }
  notifications() {
    return this.select("notifications", "order=created_at.desc&select=*");
  }
  markSeen(id) { return this.rpc("mark_notification_seen", { p_id: id }); }
  resetDemo() { return this.rpc("reset_demo", {}); }
}

function friendlyError(msg, status) {
  if (/invalid login credentials/i.test(msg))
    return "That email or password was not right. Use a seeded demo account and the password printed when the demo was set up.";
  if (/email not confirmed/i.test(msg))
    return "This demo account is not confirmed yet. Re-run the seed script, which confirms demo accounts.";
  if (status === 401 || /jwt|token/i.test(msg))
    return "Your sign-in has expired. Sign in again — nothing was changed.";
  return msg;
}

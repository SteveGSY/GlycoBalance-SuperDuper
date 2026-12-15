// Local PREVIEW mode: fake data in memory only, no sign-in server.
// Lets Stephen see every screen before the Supabase project exists, and is
// a fallback if the free Supabase project is paused on demo day.
// Clearly labelled in the UI; nothing leaves the device.
import { DEMO_ACCOUNTS } from "./demo-accounts.js";

const H = 36e5;
const iso = (t) => new Date(t).toISOString();
const settings = (over = {}) => ({
  target_mmol: 6.0, correction_mmol_per_unit: 2.5,
  breakfast_ratio_g_per_unit: 10, lunch_ratio_g_per_unit: 12,
  tea_ratio_g_per_unit: 11, supper_ratio_g_per_unit: 14,
  insulin_action_hours: 4, hypo_threshold_mmol: 3.9, ...over,
});

const STORIES = [
  ["alex", "Alex Demo", "Adult (demo)", "stable", 7.2, 1.6, 6.8, 0.2, "nurse1"],
  ["beth", "Beth Demo", "Adult (demo)", "hypo-today", 6.4, 2.9, 3.4, 0.1, "nurse1"],
  ["chris", "Chris Demo", "Adult (demo)", "running-high", 12.1, 1.7, 12.8, 0.3, "nurse1"],
  ["dana", "Dana Demo", "Adult (demo)", "ketone-prompt", 13.6, 1.9, 15.2, 0.2, "nurse1"],
  ["erin", "Erin Demo", "Adult (demo)", "stale-sync", 8.4, 2.0, 9.1, 30, "nurse2"],
  ["finn", "Finn Demo", "Child (demo, parent-managed)", "child-parent", 8.1, 2.2, 8.9, 0.4, "nurse2"],
  ["grace", "Grace Demo", "Adult (demo)", "recovering", 7.8, 1.8, 7.4, 1.0, "nurse2"],
  ["hari", "Hari Demo", "Adult (demo)", "new-invite", 9.0, 1.8, 9.6, 0.5, null],
];

function seedState() {
  const now = Date.now();
  const profiles = DEMO_ACCOUNTS.map((a) => ({
    id: a.email.split("@")[0], email: a.email, display_name: a.name,
    role: a.email.startsWith("nurse") ? "nurse" : a.email.startsWith("admin") ? "admin" : "patient",
  }));
  const teams = [
    { id: "team1", name: "Demo District Diabetes Team" },
    { id: "team2", name: "Demo Community Diabetes Team" },
  ];
  const teamStaff = [
    { team_id: "team1", staff_id: "nurse1", staff_role: "nurse" },
    { team_id: "team1", staff_id: "nurse2", staff_role: "nurse" },
    { team_id: "team1", staff_id: "admin", staff_role: "admin" },
    { team_id: "team2", staff_id: "nurse2", staff_role: "nurse" },
    { team_id: "team2", staff_id: "admin", staff_role: "admin" },
  ];
  const patients = [], readings = [], logs = [], versions = [],
    access = [], assignments = [], notifications = [], audit = [], invites = [];
  for (const [key, name, band, story, base, swing, latest, syncH, nurse] of STORIES) {
    const pid = `patient-${key}`;
    patients.push({ id: pid, user_id: key, display_name: name, dob_band: band,
      story, last_sync_at: iso(now - syncH * H) });
    for (let i = 0; i < 48; i++) {
      const mmol = i === 47 ? latest
        : Math.max(2.8, Math.min(19, Math.round((base + swing * Math.sin(i / 4.5) + ((i * 37) % 10 - 5) / 12) * 10) / 10));
      readings.push({ id: `${pid}-r${i}`, patient_id: pid, mmol,
        recorded_at: iso(now - syncH * H - (47 - i) * 30 * 6e4) });
    }
    versions.push({ id: `${pid}-v1`, patient_id: pid, settings: settings(),
      changed_by: "admin", reason: "Demo seed settings", is_current: true,
      created_at: iso(now - 48 * H), supersedes: null });
    if (nurse) {
      access.push({ patient_id: pid, team_id: "team1", status: "active" });
      assignments.push({ id: `${pid}-a`, staff_id: nurse, patient_id: pid,
        team_id: "team1", removed_at: null });
    }
    audit.push({ id: `${pid}-audit-seed`, actor_id: "admin", patient_id: pid,
      action: "demo_seeded", detail: { demo: true }, created_at: iso(now - 48 * H) });
  }
  // Alex: visible settings-change story with unseen notification.
  const alexOld = settings({ breakfast_ratio_g_per_unit: 12 });
  const alexNew = settings({ breakfast_ratio_g_per_unit: 10 });
  versions.find((v) => v.id === "patient-alex-v1").is_current = false;
  versions.push({ id: "patient-alex-v2", patient_id: "patient-alex", settings: alexNew,
    changed_by: "nurse1", reason: "Breakfasts running high, ratio tightened (demo)",
    is_current: true, created_at: iso(now - 2 * H), supersedes: "patient-alex-v1" });
  Object.assign(versions.find((v) => v.id === "patient-alex-v1"), { settings: alexOld });
  notifications.push({ id: "n-alex-1", patient_id: "patient-alex", type: "settings_changed",
    title: "Your settings were changed",
    body: "Demo Nurse One changed your settings. Reason: Breakfasts running high, ratio tightened (demo)",
    payload: { version_id: "patient-alex-v2", old: alexOld, new: alexNew },
    seen_at: null, created_at: iso(now - 2 * H) });
  audit.push({ id: "audit-alex-change", actor_id: "nurse1", patient_id: "patient-alex",
    action: "settings_changed",
    detail: { reason: "Breakfasts running high, ratio tightened (demo)", old: alexOld, new: alexNew },
    created_at: iso(now - 2 * H) });

  const logSeed = [
    ["alex", "dose", 5, 50, null, "Lunch dose (demo)", 2, 2],
    ["beth", "carbs", null, 15, null, "Hypo treatment (demo)", null, 0.3],
    ["chris", "dose", 7, 55, null, "Tea dose (demo)", 2.5, 1.5],
    ["dana", "ketones", null, null, 1.8, "Ketone check (demo)", null, 0.4],
    ["dana", "dose", 4, null, null, "Correction per plan (demo)", 3, 0.4],
    ["finn", "dose", 3, 45, null, "School lunch (demo)", 1.5, 2.5],
    ["grace", "dose", 5.5, 55, null, "Tea dose (demo)", 1, 3],
    ["erin", "dose", 6, 60, null, "Last synced dose (demo)", null, 30],
  ];
  logSeed.forEach(([key, kind, units, carbs, ketones, note, activeH, agoH], i) => {
    const pid = `patient-${key}`;
    const nurse = assignments.find((a) => a.patient_id === pid)?.staff_id || "admin";
    logs.push({ id: `log-${i}`, patient_id: pid, kind, insulin_units: units,
      carbs_g: carbs, ketones_mmol: ketones, note,
      active_until: activeH ? iso(now + activeH * H) : null,
      entered_by: nurse, created_at: iso(now - agoH * H) });
  });
  return { profiles, teams, teamStaff, patients, readings, logs, versions,
    access, assignments, notifications, audit, invites };
}

export class PreviewApi {
  constructor() { this.state = seedState(); this.profile = null; this.preview = true; }
  nameOf(id) { return this.state.profiles.find((p) => p.id === id)?.display_name || "Demo user"; }
  async restore() { return this.profile; }
  async signIn(email, password) {
    const p = this.state.profiles.find((x) => x.email === email.trim().toLowerCase());
    if (!p) throw new Error("That demo account was not found. Tap one of the demo accounts below.");
    if (password !== "demo") throw new Error("Preview password is: demo");
    this.profile = p; return p;
  }
  async signOut() { this.profile = null; }
  myPatient() { return this.state.patients.find((p) => p.user_id === this.profile.id) || null; }
  canEdit(pid) {
    return this.state.assignments.some((a) => a.patient_id === pid && a.staff_id === this.profile.id && !a.removed_at)
      && this.state.access.some((a) => a.patient_id === pid && a.status === "active");
  }
  bundle(patient) {
    const s = this.state;
    return { patient,
      readings: s.readings.filter((r) => r.patient_id === patient.id),
      logs: s.logs.filter((l) => l.patient_id === patient.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map((l) => ({ ...l, actor_name: this.nameOf(l.entered_by) })),
      settingsCurrent: s.versions.find((v) => v.patient_id === patient.id && v.is_current),
      settingsHistory: s.versions.filter((v) => v.patient_id === patient.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map((v) => ({ ...v, actor_name: this.nameOf(v.changed_by) })),
      audit: s.audit.filter((a) => a.patient_id === patient.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map((a) => ({ ...a, actor_name: this.nameOf(a.actor_id) })),
      access: this.accessFor(patient.id) };
  }
  accessFor(pid) {
    return this.state.access.filter((a) => a.patient_id === pid && a.status === "active")
      .map((a) => ({ team: this.state.teams.find((t) => t.id === a.team_id),
        staff: this.state.assignments
          .filter((x) => x.patient_id === pid && x.team_id === a.team_id && !x.removed_at)
          .map((x) => ({ id: x.staff_id, display_name: this.nameOf(x.staff_id) })) }));
  }
  async listCaseload() {
    let ids;
    if (this.profile.role === "admin") {
      const myTeams = this.state.teamStaff.filter((t) => t.staff_id === this.profile.id && t.staff_role === "admin").map((t) => t.team_id);
      ids = this.state.access.filter((a) => a.status === "active" && myTeams.includes(a.team_id)).map((a) => a.patient_id);
    } else {
      ids = this.state.assignments.filter((a) => a.staff_id === this.profile.id && !a.removed_at
        && this.state.access.some((x) => x.patient_id === a.patient_id && x.team_id === a.team_id && x.status === "active"))
        .map((a) => a.patient_id);
    }
    return [...new Set(ids)].map((id) => this.bundle(this.state.patients.find((p) => p.id === id)));
  }
  async getPatient(id) {
    const patient = this.state.patients.find((p) => p.id === id);
    if (!patient) throw new Error("Patient not found.");
    if (!(patient.user_id === this.profile.id || this.canEdit(id) || this.profile.role === "admin"))
      throw new Error("You do not have access to this patient.");
    return this.bundle(patient);
  }
  async myBundle() { const p = this.myPatient(); return p ? this.bundle(p) : null; }
  async listTeams() { return this.state.teams; }
  async teamStaff(teamId) {
    return this.state.teamStaff.filter((t) => t.team_id === teamId)
      .map((t) => ({ ...t, display_name: this.nameOf(t.staff_id) }));
  }
  async myInvites() {
    const p = this.myPatient();
    return this.state.invites.filter((i) => i.patient_id === p.id)
      .map((i) => ({ ...i, team: this.state.teams.find((t) => t.id === i.team_id) }));
  }
  async pendingInvites() {
    const myTeams = this.state.teamStaff.filter((t) => t.staff_id === this.profile.id).map((t) => t.team_id);
    return this.state.invites.filter((i) => i.status === "pending" && myTeams.includes(i.team_id))
      .map((i) => ({ ...i, team: this.state.teams.find((t) => t.id === i.team_id),
        patient: this.state.patients.find((p) => p.id === i.patient_id) }));
  }
  async inviteTeam(teamId, consent) {
    if (!consent) throw new Error("Please tick the box to confirm you understand full access.");
    const p = this.myPatient();
    if (this.state.access.some((a) => a.patient_id === p.id && a.team_id === teamId && a.status === "active"))
      throw new Error("That team already has access.");
    this.state.invites.forEach((i) => { if (i.patient_id === p.id && i.team_id === teamId && i.status === "pending") i.status = "expired"; });
    const invite = { id: `invite-${Date.now()}`, patient_id: p.id, team_id: teamId,
      invite_code: String(Math.floor(100000 + Math.random() * 900000)),
      status: "pending", expires_at: iso(Date.now() + 7 * 24 * H), created_at: iso(Date.now()) };
    this.state.invites.push(invite);
    this.state.audit.push({ id: `audit-${Date.now()}`, actor_id: this.profile.id, patient_id: p.id,
      action: "team_invited", detail: { team_id: teamId }, created_at: iso(Date.now()) });
    return invite;
  }
  async acceptInvite(invite, code, staffIds) {
    const inv = this.state.invites.find((i) => i.id === invite.id);
    if (!inv || inv.status !== "pending") throw new Error("That invite is no longer valid. Ask the patient to invite again.");
    if (inv.invite_code !== String(code).trim()) throw new Error("That invite code does not match. Check the 6-digit code with the patient.");
    if (!staffIds.length) throw new Error("Choose at least one nurse to assign.");
    inv.status = "accepted";
    const existing = this.state.access.find((a) => a.patient_id === inv.patient_id && a.team_id === inv.team_id);
    if (existing) existing.status = "active";
    else this.state.access.push({ patient_id: inv.patient_id, team_id: inv.team_id, status: "active" });
    for (const sid of staffIds) {
      if (!this.state.assignments.some((a) => a.patient_id === inv.patient_id && a.staff_id === sid && !a.removed_at))
        this.state.assignments.push({ id: `a-${Date.now()}-${sid}`, staff_id: sid,
          patient_id: inv.patient_id, team_id: inv.team_id, removed_at: null });
    }
    this.state.notifications.push({ id: `n-${Date.now()}`, patient_id: inv.patient_id,
      type: "team_accepted", title: "Your team accepted your invite",
      body: "Your diabetes team now has full access, including settings. You can remove access at any time in Who has access.",
      payload: { team_id: inv.team_id }, seen_at: null, created_at: iso(Date.now()) });
    this.state.audit.push({ id: `audit-${Date.now()}`, actor_id: this.profile.id,
      patient_id: inv.patient_id, action: "invite_accepted",
      detail: { team_id: inv.team_id, assigned_staff: staffIds }, created_at: iso(Date.now()) });
  }
  async revokeTeam(teamId) {
    const p = this.myPatient();
    this.state.access.forEach((a) => { if (a.patient_id === p.id && a.team_id === teamId) a.status = "revoked"; });
    this.state.assignments.forEach((a) => { if (a.patient_id === p.id && a.team_id === teamId) a.removed_at = iso(Date.now()); });
    this.state.invites.forEach((i) => { if (i.patient_id === p.id && i.team_id === teamId && i.status === "pending") i.status = "revoked"; });
    this.state.audit.push({ id: `audit-${Date.now()}`, actor_id: this.profile.id, patient_id: p.id,
      action: "team_access_revoked", detail: { team_id: teamId }, created_at: iso(Date.now()) });
  }
  async changeSettings(patientId, newSettings, reason) {
    if (!reason?.trim()) throw new Error("A reason is required for every settings change.");
    const patient = this.state.patients.find((p) => p.id === patientId);
    if (!(patient.user_id === this.profile.id || this.canEdit(patientId)))
      throw new Error("You do not have access to this patient.");
    const old = this.state.versions.find((v) => v.patient_id === patientId && v.is_current);
    old.is_current = false;
    const version = { id: `v-${Date.now()}`, patient_id: patientId, settings: newSettings,
      changed_by: this.profile.id, reason: reason.trim(), is_current: true,
      created_at: iso(Date.now()), supersedes: old.id };
    this.state.versions.push(version);
    this.state.audit.push({ id: `audit-${Date.now()}`, actor_id: this.profile.id, patient_id: patientId,
      action: "settings_changed", detail: { reason: reason.trim(), old: old.settings, new: newSettings },
      created_at: iso(Date.now()) });
    if (patient.user_id !== this.profile.id) {
      this.state.notifications.push({ id: `n-${Date.now()}`, patient_id: patientId,
        type: "settings_changed", title: "Your settings were changed",
        body: `${this.profile.display_name} changed your settings. Reason: ${reason.trim()}`,
        payload: { version_id: version.id, old: old.settings, new: newSettings },
        seen_at: null, created_at: iso(Date.now()) });
    }
    return version;
  }
  async revertSettings(patientId, versionId, reason) {
    const v = this.state.versions.find((x) => x.id === versionId && x.patient_id === patientId);
    if (!v) throw new Error("That settings version was not found.");
    return this.changeSettings(patientId, { ...v.settings }, reason || "Reverted to earlier settings");
  }
  async notifications() {
    const p = this.myPatient();
    return this.state.notifications.filter((n) => n.patient_id === p.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  async markSeen(id) {
    const n = this.state.notifications.find((x) => x.id === id);
    if (n && !n.seen_at) n.seen_at = iso(Date.now());
  }
  async resetDemo() {
    if (this.profile.role !== "admin") throw new Error("Only the demo team admin can reset the demo.");
    const me = this.profile;
    this.state = seedState();
    this.profile = this.state.profiles.find((p) => p.id === me.id);
  }
}

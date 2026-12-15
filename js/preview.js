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
  insulin_action_hours: 4, hypo_threshold_mmol: 3.9,
  diabetes_type: "Type 1 (demo)", target_range_low_mmol: 3.9,
  target_range_high_mmol: 10, rapid_insulin_name: "NovoRapid (demo)",
  basal_insulin_name: "Levemir (demo)", basal_units: 18, basal_time: "22:00",
  pen_increment_units: 1,
  hypo_treatment: "15 g fast-acting carbs, recheck after 15 minutes (demo plan)",
  sensor_name: "Demo CGM sensor", ...over,
});

// Per-story settings + typical meals, mirroring supabase seed 002.
// Units/carbs are pre-written demo values, never calculated.
const STORY_DETAIL = {
  stable: { meals: [[45, 4.5], [55, 4.5], [60, 5.5], [20, 1.5]] },
  "hypo-today": { meals: [[50, 5.5], [45, 4.5], [55, 5.5], [15, 1]],
    settings: { target_mmol: 6.5, correction_mmol_per_unit: 3, breakfast_ratio_g_per_unit: 9,
      lunch_ratio_g_per_unit: 10, tea_ratio_g_per_unit: 10, supper_ratio_g_per_unit: 12,
      insulin_action_hours: 4.5, hypo_threshold_mmol: 4,
      rapid_insulin_name: "Fiasp (demo)", basal_insulin_name: "Tresiba (demo)",
      basal_units: 14, basal_time: "08:00", pen_increment_units: 0.5 } },
  "running-high": { meals: [[40, 5], [50, 5.5], [60, 6.5], [20, 2]],
    settings: { correction_mmol_per_unit: 2, breakfast_ratio_g_per_unit: 8,
      lunch_ratio_g_per_unit: 9, tea_ratio_g_per_unit: 9, supper_ratio_g_per_unit: 11,
      rapid_insulin_name: "Humalog (demo)", basal_insulin_name: "Lantus (demo)",
      basal_units: 24 } },
  "ketone-prompt": { meals: [[45, 4.5], [50, 5], [55, 4.5], [20, 1.5]],
    settings: { correction_mmol_per_unit: 2.2, lunch_ratio_g_per_unit: 10,
      tea_ratio_g_per_unit: 12, basal_insulin_name: "Toujeo (demo)",
      basal_units: 20, basal_time: "21:00" } },
  "stale-sync": { meals: [[40, 3.5], [55, 4.5], [60, 5], [15, 1]],
    settings: { correction_mmol_per_unit: 2.8, breakfast_ratio_g_per_unit: 11,
      tea_ratio_g_per_unit: 12, supper_ratio_g_per_unit: 15,
      rapid_insulin_name: "Apidra (demo)", basal_insulin_name: "Lantus (demo)",
      basal_units: 16 } },
  "child-parent": { meals: [[35, 2.5], [45, 3], [50, 3], [15, 1]],
    settings: { target_mmol: 6.5, correction_mmol_per_unit: 4,
      breakfast_ratio_g_per_unit: 15, lunch_ratio_g_per_unit: 16,
      tea_ratio_g_per_unit: 16, supper_ratio_g_per_unit: 18,
      insulin_action_hours: 3.5, hypo_threshold_mmol: 4,
      basal_units: 7, basal_time: "19:30", pen_increment_units: 0.5 } },
  recovering: { meals: [[45, 4.5], [50, 4.5], [55, 5], [20, 1.5]],
    settings: { correction_mmol_per_unit: 2.6, lunch_ratio_g_per_unit: 11,
      supper_ratio_g_per_unit: 13, rapid_insulin_name: "Fiasp (demo)",
      basal_insulin_name: "Tresiba (demo)", basal_units: 15,
      basal_time: "08:00", pen_increment_units: 0.5 } },
  "new-invite": { meals: [[50, 5], [55, 4.5], [60, 5], [20, 1.5]],
    settings: { tea_ratio_g_per_unit: 12, basal_units: 17 } },
};
const MEAL_NAMES = ["Breakfast", "Lunch", "Tea", "Supper"];
const MEAL_HOURS_AGO = [12, 7, 2, 20];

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
    for (let i = 0; i < 336; i++) {
      const mmol = i === 335 ? latest
        : Math.max(2.8, Math.min(19, Math.round((base + swing * Math.sin(i / 4.5)
            + 0.6 * Math.sin(i / 48) + ((i * 37) % 10 - 5) / 12) * 10) / 10));
      readings.push({ id: `${pid}-r${i}`, patient_id: pid, mmol,
        recorded_at: iso(now - syncH * H - (335 - i) * 30 * 6e4) });
    }
    versions.push({ id: `${pid}-v1`, patient_id: pid,
      settings: settings(STORY_DETAIL[story]?.settings),
      changed_by: "admin", reason: "Demo seed settings", is_current: true,
      created_at: iso(now - 48 * H), supersedes: null });
    if (nurse) {
      access.push({ patient_id: pid, team_id: "team1", status: "active" });
      assignments.push({ id: `${pid}-a`, staff_id: nurse, patient_id: pid,
        team_id: "team1", removed_at: null });
    }
    const detail = STORY_DETAIL[story];
    const mySettings = settings(detail?.settings);
    for (let d = 0; d < 3; d++) {
      MEAL_NAMES.forEach((meal, mi) => {
        const [carbs, units] = detail.meals[mi];
        const created = now - syncH * H - (d * 24 + MEAL_HOURS_AGO[mi]) * H;
        const activeUntil = created + mySettings.insulin_action_hours * H;
        logs.push({ id: `${pid}-meal-${d}-${mi}`, patient_id: pid, kind: "dose",
          insulin_units: Math.max(0.5, units + (((d + mi) % 3) - 1) * 0.5),
          carbs_g: carbs + (((d * 5 + mi * 3) % 3) - 1) * 5,
          ketones_mmol: null,
          glucose_mmol: Math.max(2.8, Math.min(19,
            Math.round((base + (((d * 7 + mi * 11) % 9) - 4) / 2) * 10) / 10)),
          meal_label: meal, insulin_kind: "meal", note: `${meal} (demo)`,
          active_until: activeUntil > now ? iso(activeUntil) : null,
          entered_by: key, created_at: iso(created) });
      });
      logs.push({ id: `${pid}-basal-${d}`, patient_id: pid, kind: "dose",
        insulin_units: mySettings.basal_units, carbs_g: null, ketones_mmol: null,
        glucose_mmol: null, meal_label: "Basal", insulin_kind: "basal",
        note: `Long-acting basal at ${mySettings.basal_time} (demo)`,
        active_until: null, entered_by: key,
        created_at: iso(now - syncH * H - (d * 24 + 4) * H) });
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
    // key, kind, units, carbs, ketones, glucose, meal, insulinKind, note, activeH, agoH
    ["beth", "carbs", null, 15, null, 3.4, "Hypo treatment", null, "Hypo treatment: 15 g fast carbs (demo)", null, 0.3],
    ["beth", "carbs", null, 15, null, 3.6, "Hypo treatment", null, "Hypo treatment overnight (demo)", null, 26],
    ["chris", "dose", 2, null, null, 12.8, "Correction", "correction", "Correction per plan (demo)", 1, 5],
    ["chris", "ketones", null, null, 0.4, 12.8, "Ketone check", null, "Ketone check (demo)", null, 5],
    ["dana", "ketones", null, null, 1.8, 15.2, "Ketone check", null, "Ketone check (demo)", null, 0.4],
    ["dana", "dose", 4, null, null, 15.2, "Correction", "correction", "Correction per plan (demo)", 3, 0.4],
    ["grace", "dose", 1.5, null, null, 11.9, "Correction", "correction", "Correction per plan (demo)", null, 28],
    ["grace", "carbs", null, 15, null, 3.7, "Hypo treatment", null, "Hypo treatment (demo)", null, 52],
    ["finn", "note", null, null, null, 8.9, "School lunch", null, "School lunch supervised by parent (demo)", null, 7],
  ];
  logSeed.forEach(([key, kind, units, carbs, ketones, glucose, meal, insulinKind, note, activeH, agoH], i) => {
    logs.push({ id: `log-${i}`, patient_id: `patient-${key}`, kind,
      insulin_units: units, carbs_g: carbs, ketones_mmol: ketones,
      glucose_mmol: glucose, meal_label: meal, insulin_kind: insulinKind, note,
      active_until: activeH ? iso(now + activeH * H) : null,
      entered_by: key, created_at: iso(now - agoH * H) });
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

import test from "node:test";
import assert from "node:assert/strict";
import {
  settingsDiff, validateSettings, timeInRange, activeInsulinUnits,
  attentionFor, sortCaseload, glucoseStatus, glucoseSummary, carbsDoseSummary,
  hypoEpisodes, glucoseTrend, mealLabelOf,
} from "../js/logic.js";
import { PreviewApi } from "../js/preview.js";

const base = {
  target_mmol: 6, correction_mmol_per_unit: 2.5, breakfast_ratio_g_per_unit: 10,
  lunch_ratio_g_per_unit: 12, tea_ratio_g_per_unit: 11, supper_ratio_g_per_unit: 14,
  insulin_action_hours: 4, hypo_threshold_mmol: 3.9,
};

test("settingsDiff reports only changed fields with old and new", () => {
  const diffs = settingsDiff(base, { ...base, breakfast_ratio_g_per_unit: 9 });
  assert.equal(diffs.length, 1);
  assert.equal(diffs[0].from, 10);
  assert.equal(diffs[0].to, 9);
  assert.equal(settingsDiff(base, base).length, 0);
});

test("validateSettings rejects out-of-range and missing values", () => {
  assert.deepEqual(validateSettings(base), []);
  assert.ok(validateSettings({ ...base, target_mmol: 99 }).length);
  assert.ok(validateSettings({}).length >= 8);
});

test("timeInRange and glucoseStatus use GlycoBalance bands", () => {
  assert.equal(timeInRange([{ mmol: 5 }, { mmol: 12 }, { mmol: 3 }, { mmol: 7 }]), 50);
  assert.equal(glucoseStatus(3.4).cls, "red");
  assert.equal(glucoseStatus(6.8).cls, "green");
  assert.equal(glucoseStatus(12).cls, "blue");
  assert.equal(glucoseStatus(15.2).cls, "purple");
});

test("activeInsulinUnits sums only seeded doses still in their window", () => {
  const now = new Date();
  const logs = [
    { insulin_units: 5, active_until: new Date(now.getTime() + 36e5).toISOString() },
    { insulin_units: 7, active_until: new Date(now.getTime() - 36e5).toISOString() },
    { insulin_units: null, active_until: null },
  ];
  assert.equal(activeInsulinUnits(logs, now), 5);
});

test("attention sorting puts hypo and ketones before stable", () => {
  const now = new Date();
  const mk = (name, mmol, ketones = null, syncH = 0.2) => {
    const patient = { display_name: name, last_sync_at: new Date(now - syncH * 36e5).toISOString() };
    const readings = [{ mmol, recorded_at: now.toISOString() }];
    const logs = ketones == null ? [] : [{ ketones_mmol: ketones, created_at: now.toISOString() }];
    return { patient, attention: attentionFor(patient, readings, logs, now) };
  };
  const sorted = sortCaseload([
    mk("Stable", 6.8), mk("Hypo", 3.4), mk("Ketones", 15.2, 1.8), mk("Stale", 9.1, null, 30),
  ]);
  assert.equal(sorted[0].patient.display_name, "Ketones");
  assert.equal(sorted[1].patient.display_name, "Hypo");
  assert.equal(sorted[sorted.length - 1].patient.display_name, "Stable");
  assert.ok(sorted[0].attention.reasons.some((r) => r.includes("Ketones")));
});

test("preview: nurse sees only own caseload, admin sees team patients", async () => {
  const api = new PreviewApi();
  await api.signIn("nurse1@demo.glycobalance.example", "demo");
  const names = (await api.listCaseload()).map((b) => b.patient.display_name);
  assert.ok(names.includes("Alex Demo") && names.includes("Dana Demo"));
  assert.ok(!names.includes("Erin Demo") && !names.includes("Hari Demo"));
  await assert.rejects(() => api.getPatient("patient-erin"), /do not have access/);
});

test("preview: settings change notifies patient, audits, and reverts", async () => {
  const api = new PreviewApi();
  await api.signIn("nurse1@demo.glycobalance.example", "demo");
  const before = await api.getPatient("patient-beth");
  const next = { ...before.settingsCurrent.settings, lunch_ratio_g_per_unit: 9 };
  await assert.rejects(() => api.changeSettings("patient-beth", next, ""), /reason is required/);
  await api.changeSettings("patient-beth", next, "Lunches running high (test)");
  await api.signOut();
  await api.signIn("beth@demo.glycobalance.example", "demo");
  const notes = await api.notifications();
  assert.equal(notes.filter((n) => !n.seen_at).length, 1);
  assert.match(notes[0].body, /Lunches running high/);
  const bundle = await api.myBundle();
  assert.ok(bundle.audit.some((a) => a.action === "settings_changed"));
  const oldVersion = bundle.settingsHistory.find((v) => !v.is_current);
  await api.revertSettings("patient-beth", oldVersion.id, "Revert test");
  const after = await api.myBundle();
  assert.equal(after.settingsCurrent.settings.lunch_ratio_g_per_unit,
    before.settingsCurrent.settings.lunch_ratio_g_per_unit);
});

test("preview: invite, wrong code refused, accept, revoke cuts access", async () => {
  const api = new PreviewApi();
  await api.signIn("hari@demo.glycobalance.example", "demo");
  const teams = await api.listTeams();
  await assert.rejects(() => api.inviteTeam(teams[0].id, false), /tick the box/);
  const invite = await api.inviteTeam(teams[0].id, true);
  assert.match(invite.invite_code, /^\d{6}$/);
  await api.signOut();
  await api.signIn("nurse1@demo.glycobalance.example", "demo");
  await assert.rejects(() => api.acceptInvite(invite, "000000", ["nurse1"]), /does not match/);
  await api.acceptInvite(invite, invite.invite_code, ["nurse1"]);
  assert.ok((await api.listCaseload()).some((b) => b.patient.display_name === "Hari Demo"));
  await api.signOut();
  await api.signIn("hari@demo.glycobalance.example", "demo");
  assert.ok((await api.notifications()).some((n) => n.type === "team_accepted"));
  await api.revokeTeam(teams[0].id);
  await api.signOut();
  await api.signIn("nurse1@demo.glycobalance.example", "demo");
  assert.ok(!(await api.listCaseload()).some((b) => b.patient.display_name === "Hari Demo"));
  await assert.rejects(() => api.getPatient("patient-hari"), /do not have access/);
});

test("preview: only admin can reset, reset restores seeded state", async () => {
  const api = new PreviewApi();
  await api.signIn("nurse1@demo.glycobalance.example", "demo");
  await assert.rejects(() => api.resetDemo(), /Only the demo team admin/);
  await api.signOut();
  await api.signIn("admin@demo.glycobalance.example", "demo");
  await api.resetDemo();
  const names = (await api.listCaseload()).map((b) => b.patient.display_name);
  assert.equal(names.length, 7);
});

test("glucoseSummary: range split, average, hypo episodes, trend", () => {
  const now = Date.now();
  const mk = (mmol, hAgo) => ({ mmol, recorded_at: new Date(now - hAgo * 36e5).toISOString() });
  const readings = [mk(3.2, 5), mk(3.5, 4.5), mk(6, 4), mk(12, 2), mk(8, 1), mk(9.5, 0)];
  const g = glucoseSummary(readings, { hypo_threshold_mmol: 3.9 });
  assert.equal(g.latest.mmol, 9.5);
  assert.equal(g.last24h.count, 6);
  assert.equal(g.last24h.belowRange, 33);
  assert.equal(g.last24h.inRange, 50);
  assert.equal(g.hypo24h.length, 1);
  assert.equal(g.hypo24h[0].lowest, 3.2);
  assert.equal(hypoEpisodes([mk(3.2, 2), mk(6, 1), mk(3.4, 0)]).length, 2);
  assert.equal(glucoseTrend(readings).label, "Rising fast");
  assert.equal(glucoseTrend([mk(7, 0)]).label, "No trend yet");
});

test("carbsDoseSummary: meal averages, basal split, corrections", () => {
  const now = Date.now();
  const mk = (over, hAgo) => ({ kind: "dose", insulin_units: null, carbs_g: null,
    ketones_mmol: null, created_at: new Date(now - hAgo * 36e5).toISOString(), ...over });
  const logs = [
    mk({ meal_label: "Breakfast", insulin_kind: "meal", carbs_g: 40, insulin_units: 4 }, 2),
    mk({ meal_label: "Breakfast", insulin_kind: "meal", carbs_g: 50, insulin_units: 5 }, 26),
    mk({ meal_label: "Tea", insulin_kind: "meal", carbs_g: 60, insulin_units: 6 }, 5),
    mk({ meal_label: "Basal", insulin_kind: "basal", insulin_units: 18 }, 4),
    mk({ meal_label: "Correction", insulin_kind: "correction", insulin_units: 2 }, 1),
    mk({ kind: "carbs", meal_label: "Hypo treatment", carbs_g: 15 }, 3),
    mk({ kind: "ketones", meal_label: "Ketone check", ketones_mmol: 1.8 }, 1),
  ];
  const c = carbsDoseSummary(logs, new Date(now));
  assert.equal(c.last24h.carbsG, 115);
  assert.equal(c.last24h.bolusUnits, 12);
  assert.equal(c.last24h.basalUnits, 18);
  assert.equal(c.last24h.totalUnits, 30);
  assert.equal(c.last24h.correctionCount, 1);
  assert.equal(c.last24h.hypoTreatments, 1);
  assert.equal(c.last24h.worstKetones, 1.8);
  const breakfast = c.meals.find((m) => m.meal === "Breakfast");
  assert.equal(breakfast.avgCarbsG, 45);
  assert.equal(breakfast.avgUnits, 4.5);
  assert.equal(mealLabelOf({ note: "Lunch dose (demo)" }), "Lunch");
});

test("preview: enriched nurse detail data (7d readings, meals, basal)", async () => {
  const api = new PreviewApi();
  await api.signIn("nurse1@demo.glycobalance.example", "demo");
  const alex = await api.getPatient("patient-alex");
  assert.equal(alex.readings.length, 336);
  assert.ok(alex.logs.filter((l) => l.meal_label === "Breakfast").length === 3);
  assert.ok(alex.logs.some((l) => l.insulin_kind === "basal" && l.insulin_units === 18));
  assert.equal(alex.settingsCurrent.settings.rapid_insulin_name, "NovoRapid (demo)");
  assert.equal(alex.settingsCurrent.settings.basal_units, 18);
  const g = glucoseSummary(alex.readings, alex.settingsCurrent.settings);
  assert.ok(g.last7d.count > 300 && g.last24h.inRange != null);
  const c = carbsDoseSummary(alex.logs);
  assert.ok(c.dailyAverage.carbsG > 100 && c.dailyAverage.totalUnits > 20);
  // Settings edit preserves display-only fields when merged as the app does.
  const next = { ...alex.settingsCurrent.settings, basal_units: 19 };
  await api.changeSettings("patient-alex", next, "Basal up (test)");
  const after = await api.getPatient("patient-alex");
  assert.equal(after.settingsCurrent.settings.basal_units, 19);
  assert.equal(after.settingsCurrent.settings.rapid_insulin_name, "NovoRapid (demo)");
  assert.deepEqual(validateSettings({ ...base, basal_units: 999 }).length, 1);
  assert.deepEqual(validateSettings(base), []);
});

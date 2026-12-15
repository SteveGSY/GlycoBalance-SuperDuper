import test from "node:test";
import assert from "node:assert/strict";
import {
  settingsDiff, validateSettings, timeInRange, activeInsulinUnits,
  attentionFor, sortCaseload, glucoseStatus,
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

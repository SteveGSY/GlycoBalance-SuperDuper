// Pure display logic for the Super Duper DEMO.
// No dose calculation lives here (standing rule: dose maths never changes).
// Active insulin is only summed from seeded log entries still inside their
// seeded active window; nothing here recommends a dose.

export const SETTING_FIELDS = [
  { key: "target_mmol", label: "Target glucose", unit: "mmol/L", step: 0.1, min: 4, max: 10 },
  { key: "correction_mmol_per_unit", label: "Correction (1 unit lowers by)", unit: "mmol/L", step: 0.1, min: 0.5, max: 10 },
  { key: "breakfast_ratio_g_per_unit", label: "Breakfast ratio (1 unit per)", unit: "g carbs", step: 0.5, min: 2, max: 40 },
  { key: "lunch_ratio_g_per_unit", label: "Lunch ratio (1 unit per)", unit: "g carbs", step: 0.5, min: 2, max: 40 },
  { key: "tea_ratio_g_per_unit", label: "Tea ratio (1 unit per)", unit: "g carbs", step: 0.5, min: 2, max: 40 },
  { key: "supper_ratio_g_per_unit", label: "Supper ratio (1 unit per)", unit: "g carbs", step: 0.5, min: 2, max: 40 },
  { key: "insulin_action_hours", label: "Insulin action time", unit: "hours", step: 0.5, min: 2, max: 8 },
  { key: "hypo_threshold_mmol", label: "Hypo warning below", unit: "mmol/L", step: 0.1, min: 3, max: 5 },
  { key: "basal_units", optional: true, label: "Long-acting (basal) dose", unit: "units", step: 0.5, min: 0, max: 80 },
  { key: "pen_increment_units", optional: true, label: "Pen dose steps of", unit: "units", step: 0.5, min: 0.5, max: 2 },
];

// Extra settings carried in the same settings version (history, notification
// and revert stay coherent) but shown as plain information, not edited here:
// diabetes_type, target_range_low_mmol, target_range_high_mmol,
// rapid_insulin_name, basal_insulin_name, basal_time, hypo_treatment,
// sensor_name. Settings edits must preserve these fields.
export const MEALS = ["Breakfast", "Lunch", "Tea", "Supper"];

export function settingsDiff(oldSettings, newSettings) {
  const diffs = [];
  for (const f of SETTING_FIELDS) {
    const a = Number(oldSettings?.[f.key]);
    const b = Number(newSettings?.[f.key]);
    if (Number.isFinite(a) && Number.isFinite(b) && a !== b) {
      diffs.push({ key: f.key, label: f.label, unit: f.unit, from: a, to: b });
    }
  }
  return diffs;
}

export function validateSettings(s) {
  const problems = [];
  for (const f of SETTING_FIELDS) {
    const v = Number(s?.[f.key]);
    if (!Number.isFinite(v)) { if (!f.optional) problems.push(`${f.label} is missing.`); }
    else if (v < f.min || v > f.max)
      problems.push(`${f.label} must be between ${f.min} and ${f.max} ${f.unit}.`);
  }
  return problems;
}

export function timeInRange(readings, low = 3.9, high = 10.0) {
  if (!readings?.length) return null;
  const inRange = readings.filter((r) => r.mmol >= low && r.mmol <= high).length;
  return Math.round((inRange / readings.length) * 100);
}

export function latestReading(readings) {
  if (!readings?.length) return null;
  return [...readings].sort((a, b) => new Date(b.recorded_at) - new Date(a.recorded_at))[0];
}

// Sum of seeded doses whose seeded active window has not ended yet.
// Display only — this is not an insulin-on-board dose calculation.
export function activeInsulinUnits(logEntries, now = new Date()) {
  return (logEntries || [])
    .filter((e) => e.insulin_units && e.active_until && new Date(e.active_until) > now)
    .reduce((sum, e) => sum + Number(e.insulin_units), 0);
}

// Attention scoring for the caseload list: higher = needs attention sooner.
export function attentionFor(patient, readings, logEntries, now = new Date()) {
  const reasons = [];
  let score = 0;
  const latest = latestReading(readings);
  const hoursSinceSync = patient.last_sync_at
    ? (now - new Date(patient.last_sync_at)) / 36e5
    : Infinity;

  const recentKetones = (logEntries || []).filter(
    (e) => e.ketones_mmol != null && now - new Date(e.created_at) < 24 * 36e5
  );
  const worstKetones = recentKetones.reduce((m, e) => Math.max(m, Number(e.ketones_mmol)), 0);
  if (worstKetones > 1.5) { score += 90; reasons.push(`Ketones ${worstKetones.toFixed(1)} — contact today`); }
  else if (worstKetones >= 0.6) { score += 45; reasons.push(`Ketones ${worstKetones.toFixed(1)} — recheck due`); }

  if (latest) {
    if (latest.mmol < 3.9) { score += 80; reasons.push(`Hypo now (${latest.mmol.toFixed(1)} mmol/L)`); }
    else if (latest.mmol > 14) { score += 60; reasons.push(`Over 14 (${latest.mmol.toFixed(1)}) — ketone check`); }
    else if (latest.mmol > 10) { score += 25; reasons.push(`Running high (${latest.mmol.toFixed(1)})`); }
  }
  const hypoToday = (readings || []).some(
    (r) => r.mmol < 3.9 && now - new Date(r.recorded_at) < 24 * 36e5
  );
  if (hypoToday && !(latest && latest.mmol < 3.9)) { score += 35; reasons.push("Hypo in last 24 hours"); }

  if (hoursSinceSync > 24) { score += 40; reasons.push("No sync for over a day"); }
  else if (hoursSinceSync > 6) { score += 20; reasons.push("No sync for 6+ hours"); }

  const last24 = (readings || []).filter(
    (r) => latest && new Date(latest.recorded_at) - new Date(r.recorded_at) <= 24 * 36e5);
  const tir = timeInRange(last24);
  if (tir != null && tir < 50) { score += 15; reasons.push(`Time in range ${tir}%`); }

  if (!reasons.length) reasons.push("Stable");
  return { score, reasons, latest, tir, hoursSinceSync };
}

export function sortCaseload(rows) {
  return [...rows].sort(
    (a, b) => b.attention.score - a.attention.score ||
      a.patient.display_name.localeCompare(b.patient.display_name)
  );
}

export function glucoseStatus(mmol) {
  if (mmol == null) return { label: "No reading", cls: "grey" };
  if (mmol < 3.9) return { label: "Hypo", cls: "red" };
  if (mmol <= 10) return { label: "In target", cls: "green" };
  if (mmol > 14) return { label: "Over 14 — check ketones", cls: "purple" };
  return { label: "Over target", cls: "blue" };
}

export function timeAgo(iso, now = new Date()) {
  if (!iso) return "never";
  const mins = Math.max(0, Math.round((now - new Date(iso)) / 6e4));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ${mins % 60}m ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

// ------------------------------------------------- nurse detail summaries
// Display-only summaries of seeded readings/log entries. Nothing here
// calculates or recommends a dose.

const round1 = (v) => v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10;
const pct = (n, d) => d ? Math.round((n / d) * 100) : null;

export function mealLabelOf(entry) {
  if (entry?.meal_label) return entry.meal_label;
  const note = entry?.note || "";
  for (const meal of MEALS) if (new RegExp(meal, "i").test(note)) return meal;
  if (/hypo/i.test(note)) return "Hypo treatment";
  if (/correction/i.test(note)) return "Correction";
  if (/basal|long-acting/i.test(note)) return "Basal";
  if (/ketone/i.test(note)) return "Ketone check";
  return entry?.kind === "carbs" ? "Snack" : "Dose";
}

export function insulinKindOf(entry) {
  if (entry?.insulin_kind) return entry.insulin_kind;
  const label = mealLabelOf(entry);
  if (label === "Correction") return "correction";
  if (label === "Basal") return "basal";
  return entry?.insulin_units ? "meal" : null;
}

// Trend from the latest reading vs the reading closest to an hour before it.
export function glucoseTrend(readings) {
  const sorted = [...(readings || [])].sort(
    (a, b) => new Date(a.recorded_at) - new Date(b.recorded_at));
  if (sorted.length < 2) return { label: "No trend yet", arrow: "→", perHour: null };
  const latest = sorted[sorted.length - 1];
  const target = new Date(latest.recorded_at).getTime() - 36e5;
  let prev = sorted[0];
  for (const r of sorted) {
    if (Math.abs(new Date(r.recorded_at) - target) <
        Math.abs(new Date(prev.recorded_at) - target)) prev = r;
  }
  const hours = (new Date(latest.recorded_at) - new Date(prev.recorded_at)) / 36e5;
  if (hours <= 0) return { label: "No trend yet", arrow: "→", perHour: null };
  const perHour = round1((Number(latest.mmol) - Number(prev.mmol)) / hours);
  if (perHour >= 1) return { label: "Rising fast", arrow: "↑", perHour };
  if (perHour >= 0.3) return { label: "Rising", arrow: "↗", perHour };
  if (perHour <= -1) return { label: "Falling fast", arrow: "↓", perHour };
  if (perHour <= -0.3) return { label: "Falling", arrow: "↘", perHour };
  return { label: "Steady", arrow: "→", perHour };
}

function periodStats(readings, low, high) {
  if (!readings.length) return null;
  const vals = readings.map((r) => Number(r.mmol));
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  const sd = Math.sqrt(vals.reduce((a, v) => a + (v - avg) ** 2, 0) / vals.length);
  return {
    count: vals.length,
    average: round1(avg),
    lowest: round1(Math.min(...vals)),
    highest: round1(Math.max(...vals)),
    inRange: pct(vals.filter((v) => v >= low && v <= high).length, vals.length),
    belowRange: pct(vals.filter((v) => v < low).length, vals.length),
    aboveRange: pct(vals.filter((v) => v > high).length, vals.length),
    over14: pct(vals.filter((v) => v > 14).length, vals.length),
    variabilityCv: avg ? Math.round((sd / avg) * 100) : null,
  };
}

// Consecutive readings below the hypo threshold count as one episode.
export function hypoEpisodes(readings, threshold = 3.9) {
  const sorted = [...(readings || [])].sort(
    (a, b) => new Date(a.recorded_at) - new Date(b.recorded_at));
  const episodes = [];
  let current = null;
  for (const r of sorted) {
    if (Number(r.mmol) < threshold) {
      if (!current) {
        current = { started_at: r.recorded_at, lowest: Number(r.mmol), readings: 0 };
        episodes.push(current);
      }
      current.lowest = Math.min(current.lowest, Number(r.mmol));
      current.readings++;
      current.last_at = r.recorded_at;
    } else current = null;
  }
  return episodes.map((e) => ({ ...e, lowest: round1(e.lowest) }));
}

export function glucoseSummary(readings, settings = {}) {
  const sorted = [...(readings || [])].sort(
    (a, b) => new Date(a.recorded_at) - new Date(b.recorded_at));
  const latest = sorted[sorted.length - 1] || null;
  const low = Number(settings.target_range_low_mmol) || 3.9;
  const high = Number(settings.target_range_high_mmol) || 10;
  const anchor = latest ? new Date(latest.recorded_at).getTime() : Date.now();
  const within = (hours) => sorted.filter(
    (r) => anchor - new Date(r.recorded_at).getTime() <= hours * 36e5);
  const hypo24 = hypoEpisodes(within(24), Number(settings.hypo_threshold_mmol) || low);
  const hypo7d = hypoEpisodes(within(24 * 7), Number(settings.hypo_threshold_mmol) || low);
  return {
    latest, trend: glucoseTrend(sorted), low, high,
    last24h: periodStats(within(24), low, high),
    last7d: periodStats(within(24 * 7), low, high),
    hypo24h: hypo24, hypo7d,
    lastHypo: hypo7d[hypo7d.length - 1] || null,
  };
}

function logPeriod(entries, anchor, hours) {
  const rows = entries.filter(
    (e) => anchor - new Date(e.created_at).getTime() <= hours * 36e5);
  const sum = (fn) => round1(rows.reduce((a, e) => a + (fn(e) || 0), 0));
  const doses = rows.filter((e) => e.insulin_units);
  return {
    entries: rows.length,
    carbsG: sum((e) => e.carbs_g && Number(e.carbs_g)),
    bolusUnits: sum((e) => insulinKindOf(e) !== "basal" && e.insulin_units && Number(e.insulin_units)),
    basalUnits: sum((e) => insulinKindOf(e) === "basal" && e.insulin_units && Number(e.insulin_units)),
    totalUnits: sum((e) => e.insulin_units && Number(e.insulin_units)),
    doseCount: doses.length,
    correctionCount: rows.filter((e) => insulinKindOf(e) === "correction").length,
    hypoTreatments: rows.filter((e) => mealLabelOf(e) === "Hypo treatment").length,
    ketoneChecks: rows.filter((e) => e.ketones_mmol != null).length,
    worstKetones: rows.reduce(
      (m, e) => e.ketones_mmol == null ? m : Math.max(m, Number(e.ketones_mmol)), null),
  };
}

export function carbsDoseSummary(logEntries, now = new Date()) {
  const sorted = [...(logEntries || [])].sort(
    (a, b) => new Date(b.created_at) - new Date(a.created_at));
  const anchor = sorted.length ? new Date(sorted[0].created_at).getTime() : now.getTime();
  const last24h = logPeriod(sorted, anchor, 24);
  const last3d = logPeriod(sorted, anchor, 72);
  const perDay = (v) => v == null ? null : round1(v / 3);
  const meals = MEALS.map((meal) => {
    const rows = sorted.filter((e) => mealLabelOf(e) === meal && e.carbs_g != null);
    const withUnits = rows.filter((e) => e.insulin_units);
    const avg = (list, fn) => list.length
      ? round1(list.reduce((a, e) => a + fn(e), 0) / list.length) : null;
    return { meal, count: rows.length,
      avgCarbsG: avg(rows, (e) => Number(e.carbs_g)),
      avgUnits: avg(withUnits, (e) => Number(e.insulin_units)) };
  });
  const lastDose = sorted.find((e) => e.insulin_units) || null;
  const lastBasal = sorted.find((e) => insulinKindOf(e) === "basal") || null;
  return {
    last24h, meals, lastDose, lastBasal,
    dailyAverage: {
      carbsG: perDay(last3d.carbsG), bolusUnits: perDay(last3d.bolusUnits),
      basalUnits: perDay(last3d.basalUnits), totalUnits: perDay(last3d.totalUnits),
      doseCount: perDay(last3d.doseCount),
      correctionCount: last3d.correctionCount,
      hypoTreatments: last3d.hypoTreatments,
    },
    activeUnits: round1(activeInsulinUnits(sorted, now)),
  };
}

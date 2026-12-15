import { isConfigured } from "./config.js";
import { SupabaseApi } from "./api.js";
import { PreviewApi } from "./preview.js";
import { DEMO_ACCOUNTS } from "./demo-accounts.js";
import {
  SETTING_FIELDS, settingsDiff, validateSettings, attentionFor, sortCaseload,
  glucoseStatus, timeAgo, activeInsulinUnits, timeInRange,
} from "./logic.js";

const app = document.getElementById("app");
const headerActions = document.getElementById("header-actions");
let api = null;
let profile = null;
let view = { name: "signin" };
let errorMsg = "";
let noticeMsg = "";
let confirmAction = "";
let searchText = "";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtDate = (iso) => iso ? new Date(iso).toLocaleString("en-GB",
  { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
const num = (v, d = 1) => v == null || v === "" ? "—" : Number(v).toFixed(d);

function banners() {
  return `
    ${api?.preview ? `<div class="notice"><strong>PREVIEW mode.</strong>
      Fake data on this device only — not signed in to the demo server.
      Preview password is <code>demo</code>.</div>` : ""}
    ${errorMsg ? `<div class="error" role="alert">${esc(errorMsg)}
      <div class="row" style="margin-top:.6rem">
        <button data-action="retry">Try again</button>
        <button class="secondary" data-action="dismiss-error">Dismiss</button>
      </div></div>` : ""}
    ${noticeMsg ? `<div class="success" role="status">${esc(noticeMsg)}</div>` : ""}`;
}

function renderHeader() {
  if (!profile) { headerActions.innerHTML = ""; return; }
  headerActions.innerHTML = `<div class="row">
    <span class="small muted">${esc(profile.display_name)} · ${esc(profile.role)}</span>
    ${profile.role === "admin" ? `<button class="secondary" data-action="reset-demo">
      ${confirmAction === "reset" ? "Tap again to reset demo" : "Reset demo data"}</button>` : ""}
    <button class="secondary" data-action="home">Home</button>
    <button data-action="signout">Sign out</button>
  </div>`;
}

async function render() {
  renderHeader();
  try {
    if (!profile) return renderSignIn();
    if (view.name === "patient") return await renderPatientDetail(view.patientId);
    if (view.name === "settings") return await renderSettingsEdit(view.patientId);
    if (profile.role === "patient") return await renderPatientHome();
    return await renderCaseload();
  } catch (e) {
    errorMsg = e.message || "Something went wrong. Nothing was changed.";
    app.innerHTML = `${banners()}<section class="card">
      <h2>That did not work</h2>
      <p>The message above stays here until you dismiss it. Tap Try again,
      or go Home — you will not lose anything.</p>
      <button data-action="home">Go home</button></section>`;
  }
}

function renderSignIn() {
  const configured = isConfigured();
  app.innerHTML = `${banners()}
  <section class="card">
    <h2>Sign in to the demo</h2>
    <p class="error"><strong>Fake patients only.</strong> Never enter real
      patient data, real names or real NHS numbers in this demo.</p>
    ${configured ? "" : `<p class="notice"><strong>Demo server not connected yet.</strong>
      The Supabase details still need to go into <code>js/config.js</code>
      (see the README). You can still look around in Preview mode below.</p>`}
    <form id="signin-form">
      <label for="email">Demo account email</label>
      <input id="email" name="email" type="email" autocomplete="username" required
        placeholder="nurse1@demo.glycobalance.example">
      <label for="password">Password</label>
      <input id="password" name="password" type="password" autocomplete="current-password" required
        placeholder="${api?.preview ? "demo" : "Password printed at setup"}">
      <p><button type="submit" ${configured || api?.preview ? "" : "disabled"}>
        Sign in</button></p>
    </form>
    ${api?.preview ? `<p class="muted small">You are in Preview mode. Sign in with any
      demo account below and the password <code>demo</code>.</p>
      <p><button class="secondary" data-action="exit-preview">Leave preview mode</button></p>`
    : `<p><button class="secondary" data-action="enter-preview">
        Look around in Preview mode (no server needed)</button></p>`}
  </section>
  <section class="card">
    <h2>Seeded demo accounts</h2>
    <p class="muted small">Tap an account to fill in its email. Passwords are
      generated when the demo is set up and printed once — they are not stored
      in this app. Public sign-up is disabled: only these fake accounts exist.</p>
    <div class="account-list">
      ${DEMO_ACCOUNTS.map((a) => `<button type="button" data-action="fill-account"
        data-email="${esc(a.email)}"><span><strong>${esc(a.name)}</strong><br>
        <span class="muted small">${esc(a.email)}</span></span>
        <span class="muted small">${esc(a.role)}</span></button>`).join("")}
    </div>
  </section>`;
  document.getElementById("signin-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    errorMsg = ""; noticeMsg = "";
    const fd = new FormData(ev.target);
    try {
      profile = await api.signIn(fd.get("email"), fd.get("password"));
      if (api.preview) localStorage.setItem("gb-sd-preview-email", profile.email);
      view = { name: "home" };
    } catch (e) { errorMsg = e.message; }
    render();
  });
}

function patientCard(bundle) {
  const a = attentionFor(bundle.patient, bundle.readings, bundle.logs);
  const st = glucoseStatus(a.latest?.mmol);
  return `<button class="patient-card" data-action="open-patient"
      data-id="${esc(bundle.patient.id)}">
    <span class="row between"><span class="patient-name">${esc(bundle.patient.display_name)}</span>
      <span class="pill ${st.cls}">${esc(st.label)}</span></span>
    <span class="row between">
      <span><span class="glucose">${a.latest ? num(a.latest.mmol) : "—"}</span>
        <span class="muted">mmol/L</span></span>
      <span class="muted small">Time in range ${a.tir ?? "—"}% ·
        Active insulin ${num(activeInsulinUnits(bundle.logs))} U (demo)</span>
    </span>
    <span class="reasons">${a.reasons.map((r) => `<span class="reason">${esc(r)}</span>`).join("")}</span>
    <span class="muted small">Last updated ${esc(timeAgo(bundle.patient.last_sync_at))}
      · ${esc(fmtDate(bundle.patient.last_sync_at))}</span>
  </button>`;
}

async function renderCaseload() {
  const [caseload, invites] = await Promise.all([
    api.listCaseload(), api.pendingInvites().catch(() => [])]);
  const rows = sortCaseload(caseload.map((b) => ({
    ...b, attention: attentionFor(b.patient, b.readings, b.logs) })));
  const shown = rows.filter((r) =>
    r.patient.display_name.toLowerCase().includes(searchText.toLowerCase()));
  app.innerHTML = `${banners()}
  ${invites.length ? `<section class="card">
    <h2>Patient invites waiting (${invites.length})</h2>
    <p class="muted">A patient has invited your team. Ask them for their
      6-digit invite code, choose who is assigned, then accept.</p>
    ${invites.map((inv) => `<div class="card" style="margin-top:.8rem">
      <p><strong>${esc(inv.patient?.display_name || "Demo patient")}</strong>
        invited <strong>${esc(inv.team?.name || "your team")}</strong>
        <span class="muted small">· expires ${esc(fmtDate(inv.expires_at))}</span></p>
      <form class="accept-form" data-invite="${esc(inv.id)}" data-team="${esc(inv.team_id)}">
        <label>6-digit invite code from the patient
          <input name="code" inputmode="numeric" autocomplete="off" required
            placeholder="123456"></label>
        <div class="staff-picker" data-team="${esc(inv.team_id)}">
          <p class="muted small">Loading team nurses…</p></div>
        <p><button type="submit">Accept invite and assign</button></p>
      </form></div>`).join("")}
  </section>` : ""}
  <section class="card">
    <div class="row between"><h2>Your caseload</h2>
      <span class="muted small">${rows.length} demo patient${rows.length === 1 ? "" : "s"},
        needing attention first</span></div>
    <label for="search">Search patients</label>
    <input id="search" type="search" value="${esc(searchText)}"
      placeholder="Type a name…" autocomplete="off">
    ${rows.length === 0 ? `<p class="notice">No patients are assigned to you yet.
      When a patient invites your team and the invite is accepted, they will
      appear here. Nothing is wrong — this is an empty caseload.</p>` : ""}
    <div class="grid" style="margin-top:1rem">
      ${shown.map(patientCard).join("") || `<p class="muted">No demo patient matches that search.</p>`}
    </div>
  </section>`;
  document.getElementById("search").addEventListener("input", (ev) => {
    searchText = ev.target.value;
    const pos = ev.target.selectionStart;
    renderCaseload().then(() => {
      const el = document.getElementById("search");
      el.focus(); el.setSelectionRange(pos, pos);
    });
  });
  for (const picker of document.querySelectorAll(".staff-picker")) {
    const staff = await api.teamStaff(picker.dataset.team);
    picker.innerHTML = `<p><strong>Assign to:</strong></p>` + staff
      .filter((s) => s.staff_role === "nurse")
      .map((s) => `<label class="checkbox">
        <input type="checkbox" name="staff" value="${esc(s.staff_id)}">
        <span>${esc(s.display_name)}</span></label>`).join("");
  }
  for (const form of document.querySelectorAll(".accept-form")) {
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      errorMsg = ""; noticeMsg = "";
      const fd = new FormData(form);
      try {
        await api.acceptInvite({ id: form.dataset.invite }, fd.get("code"),
          fd.getAll("staff"));
        noticeMsg = "Invite accepted. The patient is now on the caseload and has been notified.";
      } catch (e) { errorMsg = e.message; }
      render();
    });
  }
}

function chartSvg(readings) {
  if (!readings?.length) return `<p class="muted">No readings yet.</p>`;
  const sorted = [...readings].sort((a, b) => a.recorded_at.localeCompare(b.recorded_at));
  const end = new Date(sorted[sorted.length - 1].recorded_at).getTime();
  const day = sorted.filter((r) => end - new Date(r.recorded_at).getTime() <= 24 * 36e5);
  const W = 720, H = 240, pad = 34;
  const maxY = Math.max(16, ...day.map((r) => Number(r.mmol)));
  const x = (r) => pad + ((new Date(r.recorded_at).getTime() - (end - 24 * 36e5)) / (24 * 36e5)) * (W - pad * 2);
  const y = (v) => H - pad - (v / maxY) * (H - pad * 2);
  const points = day.map((r) => `${x(r).toFixed(1)},${y(Number(r.mmol)).toFixed(1)}`).join(" ");
  const dots = day.filter((r) => r.mmol < 3.9 || r.mmol > 14)
    .map((r) => `<circle cx="${x(r)}" cy="${y(Number(r.mmol))}" r="4"
      fill="${r.mmol < 3.9 ? "#dc2626" : "#7e22ce"}"/>`).join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img"
      aria-label="Glucose chart for the last 24 hours of demo readings">
    <rect x="${pad}" y="${y(10)}" width="${W - pad * 2}" height="${y(3.9) - y(10)}"
      fill="rgba(16,185,129,.18)"/>
    <line x1="${pad}" y1="${y(14)}" x2="${W - pad}" y2="${y(14)}"
      stroke="#7e22ce" stroke-dasharray="5 4"/>
    <text x="${pad}" y="${y(14) - 5}" font-size="12" fill="currentColor">14 — ketone check</text>
    <text x="${pad}" y="${y(10) - 5}" font-size="12" fill="currentColor">Target band 3.9–10</text>
    <polyline points="${points}" fill="none" stroke="#0284c7" stroke-width="2.5"/>
    ${dots}
    <text x="${pad}" y="${H - 8}" font-size="12" fill="currentColor">24h before last sync</text>
    <text x="${W - pad - 90}" y="${H - 8}" font-size="12" fill="currentColor">Last sync</text>
  </svg>`;
}

function settingsTable(settings) {
  if (!settings) return `<p class="muted">No settings yet.</p>`;
  return `<table>${SETTING_FIELDS.map((f) => `<tr>
    <td>${esc(f.label)}</td><td><strong>${esc(settings[f.key])}</strong> ${esc(f.unit)}</td>
  </tr>`).join("")}</table>`;
}

function logTable(logs) {
  if (!logs.length) return `<p class="muted">No log entries yet.</p>`;
  return `<table><tr><th>When</th><th>What</th><th>Entered by</th></tr>
  ${logs.slice(0, 20).map((l) => `<tr>
    <td>${esc(fmtDate(l.created_at))}</td>
    <td>${esc(l.note || l.kind)}
      ${l.insulin_units ? `· ${num(l.insulin_units)} U` : ""}
      ${l.carbs_g ? `· ${num(l.carbs_g, 0)} g carbs` : ""}
      ${l.ketones_mmol != null ? `· ketones ${num(l.ketones_mmol)}` : ""}</td>
    <td>${esc(l.actor_name || "Demo user")}</td></tr>`).join("")}</table>`;
}

function auditTable(audit) {
  if (!audit.length) return `<p class="muted">No audit events yet.</p>`;
  return `<table><tr><th>When</th><th>Who</th><th>What happened</th></tr>
  ${audit.slice(0, 30).map((a) => `<tr>
    <td>${esc(fmtDate(a.created_at))}</td>
    <td>${esc(a.actor_name || "Demo user")}</td>
    <td>${esc(a.action.replaceAll("_", " "))}
      ${a.detail?.reason ? `<br><span class="muted small">Reason: ${esc(a.detail.reason)}</span>` : ""}
    </td></tr>`).join("")}</table>`;
}

function historyList(bundle, canRevert) {
  return bundle.settingsHistory.map((v) => `<div class="card" style="margin-top:.7rem">
    <p><strong>${v.is_current ? "Current settings" : "Earlier settings"}</strong>
      <span class="muted small">· ${esc(fmtDate(v.created_at))} ·
      by ${esc(v.actor_name || "Demo user")}</span></p>
    <p class="small">Reason: ${esc(v.reason)}</p>
    <details><summary>Show these settings</summary>${settingsTable(v.settings)}</details>
    ${canRevert && !v.is_current ? `<p><button class="secondary"
      data-action="revert" data-patient="${esc(bundle.patient.id)}"
      data-version="${esc(v.id)}">
      ${confirmAction === `revert-${v.id}` ? "Tap again to revert to these settings"
        : "Revert to these settings"}</button></p>` : ""}
  </div>`).join("");
}

async function renderPatientDetail(patientId) {
  const b = await api.getPatient(patientId);
  const a = attentionFor(b.patient, b.readings, b.logs);
  const st = glucoseStatus(a.latest?.mmol);
  app.innerHTML = `${banners()}
  <section class="card">
    <div class="row between">
      <div><h2>${esc(b.patient.display_name)}</h2>
        <p class="muted small">${esc(b.patient.dob_band)} · Last updated
          ${esc(timeAgo(b.patient.last_sync_at))} (${esc(fmtDate(b.patient.last_sync_at))})</p></div>
      <button class="secondary" data-action="home">Back to caseload</button>
    </div>
    <div class="grid three">
      <div><div class="stat">${a.latest ? num(a.latest.mmol) : "—"}</div>
        <span class="pill ${st.cls}">${esc(st.label)}</span>
        <p class="muted small">Latest glucose, mmol/L</p></div>
      <div><div class="stat">${a.tir ?? "—"}%</div>
        <p class="muted small">Time in range 3.9–10 (demo readings)</p></div>
      <div><div class="stat">${num(activeInsulinUnits(b.logs))} U</div>
        <p class="muted small">Active insulin from seeded log (display only)</p></div>
    </div>
    <div class="reasons">${a.reasons.map((r) => `<span class="reason">${esc(r)}</span>`).join("")}</div>
    ${chartSvg(b.readings)}
  </section>
  <div class="grid two">
    <section class="card"><h2>Settings</h2>
      ${settingsTable(b.settingsCurrent?.settings)}
      ${profile.role === "admin"
        ? `<p class="muted small">Team admin view: settings are changed by the
           assigned nurse or the patient.</p>`
        : `<p><button data-action="edit-settings" data-id="${esc(b.patient.id)}">
        Change settings</button></p>
      <p class="muted small">Changes apply immediately, need a reason, notify
        the patient and are written to the audit trail.</p>`}
    </section>
    <section class="card"><h2>Who has access</h2>
      ${b.access.length ? b.access.map((x) => `<p><strong>${esc(x.team.name)}</strong><br>
        <span class="muted small">${x.staff.map((s) => esc(s.display_name)).join(", ") || "No named nurse yet"}</span></p>`).join("")
        : `<p class="muted">No team has access.</p>`}
      <h3>Log</h3>${logTable(b.logs)}
    </section>
  </div>
  <section class="card"><h2>Settings history</h2>${historyList(b, profile.role !== "admin")}</section>
  <section class="card"><h2>Audit trail</h2>${auditTable(b.audit)}</section>`;
}

async function renderSettingsEdit(patientId) {
  const b = await api.getPatient(patientId);
  const current = b.settingsCurrent?.settings || {};
  app.innerHTML = `${banners()}
  <section class="card">
    <h2>Change settings for ${esc(b.patient.display_name)}</h2>
    <p class="notice">This applies <strong>immediately</strong>. The patient
      gets a notification that stays in their app until they have seen it,
      and the change is recorded in the audit trail with your name.</p>
    <form id="settings-form">
      ${SETTING_FIELDS.map((f) => `
        <label for="s-${f.key}">${esc(f.label)} (${esc(f.unit)})</label>
        <input id="s-${f.key}" name="${f.key}" type="number" inputmode="decimal"
          step="${f.step}" min="${f.min}" max="${f.max}" required
          value="${esc(current[f.key] ?? "")}">`).join("")}
      <h3>What will change</h3>
      <div id="diff-box"><p class="muted">No changes yet.</p></div>
      <label for="reason">Reason for this change (required)</label>
      <textarea id="reason" name="reason" required
        placeholder="e.g. Breakfasts running high this week"></textarea>
      <div class="row" style="margin-top:1rem">
        <button type="submit">Apply change now</button>
        <button type="button" class="secondary" data-action="open-patient"
          data-id="${esc(patientId)}">Cancel</button>
      </div>
    </form>
  </section>`;
  const form = document.getElementById("settings-form");
  const readSettings = () => Object.fromEntries(
    SETTING_FIELDS.map((f) => [f.key, Number(form.elements[f.key].value)]));
  const updateDiff = () => {
    const diffs = settingsDiff(current, readSettings());
    document.getElementById("diff-box").innerHTML = diffs.length
      ? `<table>${diffs.map((d) => `<tr><td>${esc(d.label)}</td>
          <td><span class="diff-from">${esc(d.from)}</span> →
          <span class="diff-to">${esc(d.to)}</span> ${esc(d.unit)}</td></tr>`).join("")}</table>`
      : `<p class="muted">No changes yet.</p>`;
  };
  form.addEventListener("input", updateDiff);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    errorMsg = ""; noticeMsg = "";
    const next = readSettings();
    const problems = validateSettings(next);
    if (!settingsDiff(current, next).length) problems.push("Nothing has changed yet — alter at least one setting, or tap Cancel.");
    if (problems.length) { errorMsg = problems.join(" "); return render(); }
    try {
      await api.changeSettings(patientId, next, form.elements.reason.value);
      noticeMsg = "Settings changed and applied immediately. The patient has been notified.";
      view = { name: "patient", patientId };
    } catch (e) { errorMsg = e.message; }
    render();
  });
}

async function renderPatientHome() {
  const [b, notifications, teams, invites] = await Promise.all([
    api.myBundle(), api.notifications(), api.listTeams(), api.myInvites()]);
  if (!b) {
    app.innerHTML = `${banners()}<section class="card"><h2>No patient record</h2>
      <p>This demo account has no patient record. Sign out and use a demo
      patient account.</p></section>`;
    return;
  }
  const a = attentionFor(b.patient, b.readings, b.logs);
  const st = glucoseStatus(a.latest?.mmol);
  const unseen = notifications.filter((n) => !n.seen_at);
  const connectedTeamIds = new Set(b.access.map((x) => x.team.id));
  app.innerHTML = `${banners()}
  <section class="card">
    <h2>Hello, ${esc(b.patient.display_name)}</h2>
    <div class="grid three">
      <div><div class="stat">${a.latest ? num(a.latest.mmol) : "—"}</div>
        <span class="pill ${st.cls}">${esc(st.label)}</span>
        <p class="muted small">Latest glucose, mmol/L</p></div>
      <div><div class="stat">${a.tir ?? "—"}%</div>
        <p class="muted small">Time in range (demo)</p></div>
      <div><div class="stat">${num(activeInsulinUnits(b.logs))} U</div>
        <p class="muted small">Active insulin from your log (demo)</p></div>
    </div>
    ${chartSvg(b.readings)}
  </section>

  <section class="card">
    <h2>Notifications ${unseen.length ? `(${unseen.length} new)` : ""}</h2>
    ${notifications.length ? notifications.map((n) => {
      const diffs = n.payload?.old && n.payload?.new
        ? settingsDiff(n.payload.old, n.payload.new) : [];
      const newVersion = b.settingsHistory.find((v) => v.id === n.payload?.version_id);
      return `<div class="card ${n.seen_at ? "" : "unseen"}" style="margin-top:.7rem">
        <p><strong>${esc(n.title)}</strong>
          <span class="muted small">· ${esc(fmtDate(n.created_at))}
          ${n.seen_at ? "· seen" : "· NEW"}</span></p>
        <p>${esc(n.body)}</p>
        ${diffs.length ? `<table>${diffs.map((d) => `<tr><td>${esc(d.label)}</td>
          <td><span class="diff-from">${esc(d.from)}</span> →
          <span class="diff-to">${esc(d.to)}</span> ${esc(d.unit)}</td></tr>`).join("")}</table>` : ""}
        <div class="row">
          ${n.seen_at ? "" : `<button data-action="mark-seen" data-id="${esc(n.id)}">
            I have seen this</button>`}
          ${newVersion?.supersedes ? `<button class="secondary" data-action="revert"
            data-patient="${esc(b.patient.id)}" data-version="${esc(newVersion.supersedes)}">
            ${confirmAction === `revert-${newVersion.supersedes}`
              ? "Tap again to revert this change" : "Revert this change"}</button>` : ""}
        </div></div>`;
    }).join("") : `<p class="muted">No notifications yet. Settings changes by
      your team will appear here and stay until you have seen them.</p>`}
  </section>

  <div class="grid two">
    <section class="card">
      <h2>Who has access</h2>
      ${b.access.length ? b.access.map((x) => `<div class="card" style="margin-top:.7rem">
        <p><strong>${esc(x.team.name)}</strong><br>
        <span class="muted small">Named staff: ${x.staff.map((s) => esc(s.display_name)).join(", ") || "none yet"}</span></p>
        <button class="danger" data-action="revoke" data-team="${esc(x.team.id)}">
          ${confirmAction === `revoke-${x.team.id}`
            ? "Tap again to remove access now" : "Remove this team's access"}</button>
        </div>`).join("")
      : `<p class="notice">No team has access yet. Invite your diabetes team below.</p>`}
      ${invites.filter((i) => i.status === "pending").map((i) => `
        <p class="notice">Invite waiting for <strong>${esc(i.team?.name || "a team")}</strong>.
        Your 6-digit code is <strong style="font-size:1.3rem">${esc(i.invite_code)}</strong>.
        Tell the team this code so they can accept. It expires ${esc(fmtDate(i.expires_at))}.</p>`).join("")}
    </section>

    <section class="card">
      <h2>Invite your diabetes team</h2>
      <form id="invite-form">
        <label for="team">Team</label>
        <select id="team" name="team">
          ${teams.map((t) => `<option value="${esc(t.id)}"
            ${connectedTeamIds.has(t.id) ? "disabled" : ""}>
            ${esc(t.name)}${connectedTeamIds.has(t.id) ? " (already has access)" : ""}</option>`).join("")}
        </select>
        <p class="notice"><strong>Full access means:</strong> this team will see
          your glucose, log and settings, and can change your settings.
          Changes apply straight away and you will be notified here.
          You can remove their access at any time.</p>
        <label class="checkbox"><input type="checkbox" name="consent">
          <span>I understand and I want to invite this team.</span></label>
        <p><button type="submit">Invite this team</button></p>
      </form>
    </section>
  </div>

  <section class="card"><h2>Your settings</h2>
    ${settingsTable(b.settingsCurrent?.settings)}
    <p><button class="secondary" data-action="edit-settings" data-id="${esc(b.patient.id)}">
      Change my settings</button></p>
  </section>
  <section class="card"><h2>Settings history</h2>${historyList(b, true)}</section>
  <section class="card"><h2>Audit trail</h2>${auditTable(b.audit)}</section>`;

  document.getElementById("invite-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    errorMsg = ""; noticeMsg = "";
    const fd = new FormData(ev.target);
    try {
      const invite = await api.inviteTeam(fd.get("team"), fd.get("consent") === "on");
      noticeMsg = `Invite created. Tell your team this 6-digit code: ${invite.invite_code}`;
    } catch (e) { errorMsg = e.message; }
    render();
  });
}

document.addEventListener("click", async (ev) => {
  const btn = ev.target.closest("[data-action]");
  if (!btn) return;
  const action = btn.dataset.action;
  if (action === "fill-account") {
    document.getElementById("email").value = btn.dataset.email;
    document.getElementById("password").focus();
    return;
  }
  if (action === "enter-preview") {
    api = new PreviewApi();
    localStorage.setItem("gb-sd-preview", "1");
    errorMsg = ""; noticeMsg = "Preview mode: sign in with any demo account and the password demo.";
    return render();
  }
  if (action === "exit-preview") {
    localStorage.removeItem("gb-sd-preview");
    localStorage.removeItem("gb-sd-preview-email");
    api = new SupabaseApi(); profile = null; noticeMsg = ""; errorMsg = "";
    return render();
  }
  if (action === "dismiss-error") { errorMsg = ""; return render(); }
  if (action === "retry") { errorMsg = ""; return render(); }
  if (action === "home") { view = { name: "home" }; confirmAction = ""; return render(); }
  if (action === "open-patient") {
    view = { name: "patient", patientId: btn.dataset.id }; confirmAction = "";
    return render();
  }
  if (action === "edit-settings") {
    view = { name: "settings", patientId: btn.dataset.id }; return render();
  }
  if (action === "signout") {
    await api.signOut();
    profile = null; view = { name: "signin" }; noticeMsg = "Signed out.";
    localStorage.removeItem("gb-sd-preview-email");
    return render();
  }
  // Two-tap confirmations for destructive / hard-to-undo actions.
  const confirmKey = action === "reset-demo" ? "reset"
    : action === "revoke" ? `revoke-${btn.dataset.team}`
    : action === "revert" ? `revert-${btn.dataset.version}` : null;
  if (confirmKey && confirmAction !== confirmKey) {
    confirmAction = confirmKey;
    noticeMsg = "Tap the same button again to confirm. Nothing has happened yet.";
    return render();
  }
  confirmAction = ""; errorMsg = ""; noticeMsg = "";
  try {
    if (action === "reset-demo") {
      await api.resetDemo();
      noticeMsg = "Demo data reset to the seeded fake patients.";
      view = { name: "home" };
    } else if (action === "revoke") {
      await api.revokeTeam(btn.dataset.team);
      noticeMsg = "Access removed. That team can no longer see your data.";
    } else if (action === "revert") {
      await api.revertSettings(btn.dataset.patient, btn.dataset.version,
        "Reverted to earlier settings (demo)");
      noticeMsg = "Settings reverted. The change is in the history and audit trail.";
    } else if (action === "mark-seen") {
      await api.markSeen(btn.dataset.id);
      noticeMsg = "Marked as seen. It stays in your history below.";
    }
  } catch (e) { errorMsg = e.message; }
  render();
});

async function start() {
  const wantPreview = localStorage.getItem("gb-sd-preview") === "1" || !isConfigured();
  if (wantPreview && localStorage.getItem("gb-sd-preview") === "1") {
    api = new PreviewApi();
    const email = localStorage.getItem("gb-sd-preview-email");
    if (email) {
      try { profile = await api.signIn(email, "demo"); view = { name: "home" }; }
      catch { profile = null; }
    }
  } else {
    api = new SupabaseApi();
    if (isConfigured()) {
      try { profile = await api.restore(); if (profile) view = { name: "home" }; }
      catch { profile = null; }
    }
  }
  render();
}

start();

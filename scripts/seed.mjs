#!/usr/bin/env node
// Seed the Super Duper DEMO: creates fake auth users, profiles, teams and
// patients, then calls demo_seed_clinical() for fake readings/logs/settings.
//
// Usage (service key is used here at setup time only — never commit it):
//   SUPABASE_URL=https://YOUR-REF.supabase.co \
//   SUPABASE_SERVICE_ROLE_KEY=... \
//   node scripts/seed.mjs
//
// Passwords are generated fresh, printed ONCE at the end, and not stored.
// Re-running resets demo passwords and reseeds fake clinical data.
// Add --write to also save them to .demo-accounts.json (git-ignored).
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";

const URL_ = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL_ || !KEY) {
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY first. See README.md.");
  process.exit(1);
}
const headers = {
  apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json",
};

async function call(path, { method = "GET", body, prefer } = {}) {
  const res = await fetch(`${URL_}${path}`, {
    method,
    headers: { ...headers, ...(prefer ? { Prefer: prefer } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text}`);
  return data;
}

// Keep in sync with js/demo-accounts.js.
const ACCOUNTS = [
  ["nurse1@demo.glycobalance.example", "Demo Nurse One", "nurse"],
  ["nurse2@demo.glycobalance.example", "Demo Nurse Two", "nurse"],
  ["admin@demo.glycobalance.example", "Demo Team Admin", "admin"],
  ["alex@demo.glycobalance.example", "Alex Demo", "patient"],
  ["beth@demo.glycobalance.example", "Beth Demo", "patient"],
  ["chris@demo.glycobalance.example", "Chris Demo", "patient"],
  ["dana@demo.glycobalance.example", "Dana Demo", "patient"],
  ["erin@demo.glycobalance.example", "Erin Demo", "patient"],
  ["finn@demo.glycobalance.example", "Finn Demo", "patient"],
  ["grace@demo.glycobalance.example", "Grace Demo", "patient"],
  ["hari@demo.glycobalance.example", "Hari Demo", "patient"],
];
const PATIENTS = [
  ["alex@demo.glycobalance.example", "Alex Demo", "Adult (demo)", "stable"],
  ["beth@demo.glycobalance.example", "Beth Demo", "Adult (demo)", "hypo-today"],
  ["chris@demo.glycobalance.example", "Chris Demo", "Adult (demo)", "running-high"],
  ["dana@demo.glycobalance.example", "Dana Demo", "Adult (demo)", "ketone-prompt"],
  ["erin@demo.glycobalance.example", "Erin Demo", "Adult (demo)", "stale-sync"],
  ["finn@demo.glycobalance.example", "Finn Demo", "Child (demo, parent-managed)", "child-parent"],
  ["grace@demo.glycobalance.example", "Grace Demo", "Adult (demo)", "recovering"],
  ["hari@demo.glycobalance.example", "Hari Demo", "Adult (demo)", "new-invite"],
];
const TEAMS = ["Demo District Diabetes Team", "Demo Community Diabetes Team"];

const password = () => `Demo-${randomBytes(9).toString("base64url")}!7`;

async function upsertAuthUser(email, displayName) {
  const pw = password();
  const existing = await call("/auth/v1/admin/users?per_page=200");
  const found = existing.users?.find((u) => u.email === email);
  if (found) {
    await call(`/auth/v1/admin/users/${found.id}`, {
      method: "PUT",
      body: { password: pw, email_confirm: true, user_metadata: { display_name: displayName, demo: true } },
    });
    return { id: found.id, password: pw };
  }
  const created = await call("/auth/v1/admin/users", {
    method: "POST",
    body: { email, password: pw, email_confirm: true,
      user_metadata: { display_name: displayName, demo: true } },
  });
  return { id: created.id, password: pw };
}

const results = [];
const ids = {};
for (const [email, name, role] of ACCOUNTS) {
  const { id, password: pw } = await upsertAuthUser(email, name);
  ids[email] = id;
  results.push({ email, name, role, password: pw });
  await call("/rest/v1/profiles?on_conflict=id", {
    method: "POST", prefer: "resolution=merge-duplicates",
    body: [{ id, role, display_name: name, email }],
  });
  console.log(`account ready: ${email}`);
}

for (const name of TEAMS) {
  await call("/rest/v1/teams?on_conflict=name", {
    method: "POST", prefer: "resolution=merge-duplicates,return=representation",
    body: [{ name }],
  });
}
const teams = await call("/rest/v1/teams?select=id,name");
const teamId = Object.fromEntries(teams.map((t) => [t.name, t.id]));

const staffRows = [
  [TEAMS[0], "nurse1@demo.glycobalance.example", "nurse"],
  [TEAMS[0], "nurse2@demo.glycobalance.example", "nurse"],
  [TEAMS[0], "admin@demo.glycobalance.example", "admin"],
  [TEAMS[1], "nurse2@demo.glycobalance.example", "nurse"],
  [TEAMS[1], "admin@demo.glycobalance.example", "admin"],
].map(([team, email, staff_role]) => ({
  team_id: teamId[team], staff_id: ids[email], staff_role }));
await call("/rest/v1/team_staff?on_conflict=team_id,staff_id", {
  method: "POST", prefer: "resolution=merge-duplicates", body: staffRows,
});

await call("/rest/v1/patients?on_conflict=user_id", {
  method: "POST", prefer: "resolution=merge-duplicates",
  body: PATIENTS.map(([email, display_name, dob_band, story]) => ({
    user_id: ids[email], display_name, dob_band, story })),
});

await call("/rest/v1/rpc/demo_seed_clinical", { method: "POST", body: {} });
console.log("\nFake clinical data seeded.\n");
console.log("DEMO ACCOUNT PASSWORDS — printed once, store them somewhere safe:");
for (const r of results) console.log(`  ${r.email}  ${r.password}  (${r.name})`);
if (process.argv.includes("--write")) {
  writeFileSync(new URL("../.demo-accounts.json", import.meta.url),
    JSON.stringify(results, null, 2));
  console.log("\nAlso written to .demo-accounts.json (git-ignored). Delete it when done.");
}
console.log("\nNext: put the project URL + anon key in js/config.js, disable public");
console.log("sign-up in Supabase Auth settings, and serve this folder. See README.md.");

#!/usr/bin/env node
// Verify the seeded DEMO against the live Supabase project.
// Read-only checks by default. --flows also runs invite/accept/revoke and a
// settings change on fake data (then reset the demo as admin afterwards).
//
//   SUPABASE_URL=... SUPABASE_ANON_KEY=... \
//   DEMO_NURSE1_PASSWORD=... DEMO_PATIENT_PASSWORD=... \
//   node scripts/verify.mjs [--flows]
const URL_ = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
if (!URL_ || !ANON || !process.env.DEMO_NURSE1_PASSWORD) {
  console.error("Set SUPABASE_URL, SUPABASE_ANON_KEY, DEMO_NURSE1_PASSWORD (and DEMO_PATIENT_PASSWORD for patient checks).");
  process.exit(1);
}
let failures = 0;
const check = (name, ok, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? ` — ${extra}` : ""}`);
  if (!ok) failures++;
};

async function signIn(email, password) {
  const res = await fetch(`${URL_}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`sign-in ${email}: ${JSON.stringify(data)}`);
  return data.access_token;
}
async function get(token, path) {
  const res = await fetch(`${URL_}/rest/v1/${path}`, {
    headers: { apikey: ANON, Authorization: `Bearer ${token}` } });
  return { status: res.status, data: await res.json().catch(() => null) };
}
async function rpc(token, fn, body) {
  const res = await fetch(`${URL_}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${token}`,
      "Content-Type": "application/json" },
    body: JSON.stringify(body) });
  return { status: res.status, data: await res.json().catch(() => null) };
}

const nurse = await signIn("nurse1@demo.glycobalance.example", process.env.DEMO_NURSE1_PASSWORD);
const patients = await get(nurse, "patients?select=display_name,story");
check("nurse can read assigned patients", patients.status === 200 && patients.data.length >= 4,
  `${patients.data?.length ?? 0} visible`);
const names = (patients.data || []).map((p) => p.display_name);
check("nurse cannot see unassigned patient (Erin, nurse2's caseload)",
  !names.includes("Erin Demo"));
check("nurse cannot see unconnected patient (Hari)", !names.includes("Hari Demo"));

const anonRead = await fetch(`${URL_}/rest/v1/patients?select=*`,
  { headers: { apikey: ANON } });
const anonData = await anonRead.json().catch(() => null);
check("anonymous read returns no patients",
  anonRead.status !== 200 || (Array.isArray(anonData) && anonData.length === 0),
  `status ${anonRead.status}`);

if (process.env.DEMO_PATIENT_PASSWORD) {
  const hari = await signIn("hari@demo.glycobalance.example", process.env.DEMO_PATIENT_PASSWORD);
  const mine = await get(hari, "patients?select=display_name");
  check("patient sees only themselves",
    mine.data?.length === 1 && mine.data[0].display_name === "Hari Demo");

  if (process.argv.includes("--flows")) {
    const teams = await get(hari, "teams?select=id,name");
    const team = teams.data.find((t) => t.name === "Demo District Diabetes Team");
    const invite = await rpc(hari, "invite_team", { p_team: team.id, p_consent: true });
    check("patient can invite team", invite.status === 200 && !!invite.data?.invite_code);
    const staff = await get(nurse, "profiles?role=eq.nurse&select=id,email");
    const nurse1 = staff.data.find((s) => s.email.startsWith("nurse1@"));
    const wrong = await rpc(nurse, "accept_invite",
      { p_invite: invite.data.id, p_code: "000000", p_staff: [nurse1.id] });
    check("wrong invite code is refused", wrong.status >= 400);
    const accept = await rpc(nurse, "accept_invite",
      { p_invite: invite.data.id, p_code: invite.data.invite_code, p_staff: [nurse1.id] });
    check("nurse can accept with correct code", accept.status === 200 || accept.status === 204);
    const after = await get(nurse, "patients?select=display_name");
    check("patient now on nurse caseload",
      (after.data || []).some((p) => p.display_name === "Hari Demo"));
    const revoke = await rpc(hari, "revoke_team", { p_team: team.id });
    check("patient can revoke team", revoke.status === 200 || revoke.status === 204);
    const afterRevoke = await get(nurse, "patients?select=display_name");
    check("revoke cuts nurse access immediately",
      !(afterRevoke.data || []).some((p) => p.display_name === "Hari Demo"));
  }
}
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);

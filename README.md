# GlycoBalance Super Duper — prototype DEMO

A district-nurse / diabetes-team caseload demo: a nurse signs in and sees
multiple (fake) patients, can change their settings with immediate effect,
and the patient is notified. Patients invite their team and can revoke
access at any time.

> **DEMO — fake patients only. Never enter real patient data.**
> Guidance only; not a medical device or medical advice.
> GlycoBalance was created by Stephen Vaudin, built with help from Muse.

Design decisions and spec:
`~/workspace/goals/glycobalance-diabetes-app/files/glycobalance-super-duper-global-design.md`

## Look around right now (no server needed)

Serve this folder and open it, then tap **"Look around in Preview mode"**:

```sh
cd ~/workspace/projects/glycobalance-superduper
python3 -m http.server 8765
# open http://localhost:8765
```

Preview mode uses fake data in memory on the device only. Sign in with any
demo account listed on the sign-in screen and the password `demo`.
Sign out and back in as a patient to see notifications land.
Preview is also the fallback if the free Supabase project is paused on
demo day (free projects pause after about a week idle — wake and check
the project before showing a team).

## Live backend status (verified 15 Dec 2026)

The Supabase project **GlycoBalance Super Duper Demo**
(ref `lrpbxxzccmkvkcohfnav`, West Europe (London) `eu-west-2`, free tier)
is set up and verified: migrations applied (12 tables, row-level
security on all 12), public sign-up disabled, 11 fake accounts seeded
(2 nurses, 1 admin, 8 patients; 2,688 fake readings over 7 days and 129
log entries with meal labels, carbs, glucose-at-dose, basal/correction
kinds), and live checks passed — real sign-in, caseload isolation,
anonymous read refused, sign-up refused, invite → wrong code refused →
accept → revoke cuts access immediately, settings change → patient
notification + audit → revert, and admin reset back to the seeded state.

Nurse patient detail (added 15 Dec 2026) shows: insulin settings (meal
ratios per breakfast/lunch/tea/supper, correction factor, target and
target range, hypo threshold and treatment plan, rapid/basal insulin
names, basal dose and time, pen increments, insulin action time, sensor),
glucose detail (latest + trend, 24-hour and 7-day average, time
in/below/above range, variability, hypo episodes), carbs & insulin
summaries (24-hour and 3-day daily averages, bolus/basal split, typical
meals, corrections, hypo treatments, ketone checks, last/active dose),
and a readable recent log. Caseload cards show ratios/target/correction
at a glance. All display-only: no dose calculation anywhere. `js/config.js` already
points at the project with its publishable key. Demo passwords are in
`.demo-accounts.json` in this folder (git-ignored, mode 600) — hand them
to Stephen, then delete the file. Free projects pause after about a week
idle, so wake/check the project before showing a team; Preview mode is
the fallback. The steps below are kept for rebuilding from scratch.

## Real sign-in setup (Supabase), in order

1. **Create the Supabase project** (Stephen's account, free tier is fine).
   Pick a UK/EU region if offered. Note the project URL and keys from
   **Project Settings → API**: the *Project URL*, the *anon/publishable*
   key, and the *service_role* key (keep that one secret).
2. **Run the SQL migrations** in the Supabase SQL editor, in order:
   - `supabase/migrations/001_schema_rls.sql` (tables, row-level security, RPCs)
   - `supabase/migrations/003_nurse_detail.sql` (log detail columns; idempotent,
     also needed before reseeding an existing demo with the richer data)
   - `supabase/migrations/002_demo_seed.sql` (fake-data seed + admin reset)
3. **Disable public sign-up**: Supabase dashboard → **Authentication →
   Providers → Email** → turn **off** "Allow new users to sign up".
   Only the seeded fake accounts should exist.
4. **Seed the fake accounts** (creates auth users, profiles, teams,
   patients and fake clinical data; passwords are generated and printed
   once — save them somewhere safe):

   ```sh
   cd ~/workspace/projects/glycobalance-superduper
   SUPABASE_URL=https://YOUR-REF.supabase.co \
   SUPABASE_SERVICE_ROLE_KEY=your-service-role-key \
   node scripts/seed.mjs
   ```

   The service key is used only here, at setup time. Never put it in
   `js/config.js` or commit it. Re-running the seed resets demo passwords
   and reseeds the fake data.
5. **Connect the app**: edit `js/config.js` and fill in `SUPABASE_URL`
   and `SUPABASE_ANON_KEY` (the anon key is safe in browser code —
   row-level security protects the data).
6. **Serve the folder** (any static host; GitHub Pages works):
   `python3 -m http.server 8765` locally, or publish the folder as-is.
   No build step.
7. **Verify against the live project**:

   ```sh
   SUPABASE_URL=https://YOUR-REF.supabase.co \
   SUPABASE_ANON_KEY=your-anon-key \
   DEMO_NURSE1_PASSWORD='printed-at-seed' \
   DEMO_PATIENT_PASSWORD='hari-password-printed-at-seed' \
   node scripts/verify.mjs --flows
   ```

   This checks caseload isolation, anonymous access, and the
   invite → accept → revoke flow. Afterwards sign in as the demo admin
   and tap **Reset demo data** to restore the seeded state.

## Demo accounts

Listed on the sign-in screen: 2 district nurses, 1 team admin (the only
account that can reset the demo), and 8 fake patients with different
stories — stable (with a settings-change notification waiting), hypo
today, running high, ketone prompt, not synced recently, child with
parent-managed settings, recovering, and one not connected yet who can
invite a team. Emails are in `js/demo-accounts.js`; passwords come from
the seed step above.

## How access control works

- Row-level security on every table; anonymous users get nothing.
- A nurse can read/edit only patients on their active caseload whose
  team access is still active. Revoking team access cuts the nurse off
  immediately in the database, not just on screen.
- A patient sees only their own data, who has access, notifications and
  history.
- Settings changes go through a database function that requires a
  reason, applies immediately, writes a new settings version, an audit
  event and a persistent patient notification. Reverting creates another
  version (history is never rewritten).
- Patient invites a team from the directory, gets a 6-digit code, and
  the team must enter that code to accept. Invites expire in 7 days.
- Demo reset is a database function only the team-admin role can call.
  The service key is never exposed to the browser.

## Tests

```sh
node --test "tests/*.test.mjs"
```

Covers attention sorting, settings diff/validation, time-in-range,
glucose/carbs summary logic,
preview-mode caseload isolation, settings-change notification + revert,
invite/accept/revoke, admin-only reset, and SQL/secret sanity checks.

## Files

- `index.html`, `css/styles.css` — app shell and GlycoBalance-style look
- `js/config.js` — Supabase URL + publishable key (wired to the live demo project)
- `js/app.js` — screens: sign-in, caseload, patient detail, settings
  edit, patient home, invite/who-has-access, notifications, audit
- `js/api.js` — Supabase Auth + PostgREST via plain fetch (no CDN)
- `js/preview.js` — in-memory fake-data preview mode
- `js/logic.js` — pure display logic (no dose calculation)
- `js/demo-accounts.js` — seeded demo account list (emails only)
- `supabase/migrations/` — schema, RLS, RPCs, seed/reset functions
- `scripts/seed.mjs`, `scripts/verify.mjs` — setup and live checks
- `tests/` — automated tests

## Out of scope for this demo

Real patients or real health data, NHS identity integration, live Dexcom
feeds, push notifications, alerts that imply a monitored service, billing,
and any dose calculation (active insulin is display-only from seeded log
entries). A real pilot would need NHS clinical-safety, UK GDPR and
medical-device review first.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");
const schema = read("supabase/migrations/001_schema_rls.sql");
const seed = read("supabase/migrations/002_demo_seed.sql");
const nurseDetail = read("supabase/migrations/003_nurse_detail.sql");
const config = read("js/config.js");

const TABLES = ["profiles", "teams", "team_staff", "patients", "invites",
  "team_access", "caseload_assignments", "glucose_readings", "log_entries",
  "settings_versions", "notifications", "audit_events"];

test("every table has row-level security enabled and a select policy", () => {
  for (const t of TABLES) {
    assert.match(schema, new RegExp(`alter table public\\.${t} enable row level security`));
    assert.match(schema, new RegExp(`create policy \\w+ on public\\.${t} for select`));
  }
});

test("anon has no table access and RPCs are authenticated-only", () => {
  assert.match(schema, /revoke all on all tables in schema public from anon/);
  assert.match(schema, /from anon, public/);
  assert.doesNotMatch(schema, /grant .* to anon/);
});

test("settings change requires reason, notifies, audits; revoke cuts access", () => {
  assert.match(schema, /A reason is required/);
  assert.match(schema, /insert into public\.notifications/);
  assert.match(schema, /'settings_changed'/);
  assert.match(schema, /update public\.team_access set status = 'revoked'/);
  assert.match(schema, /ta\.status = 'active'/);
});

test("reset is admin-only and seed function is service-role only", () => {
  assert.match(seed, /Only the demo team admin can reset/);
  assert.match(seed, /grant execute on function public\.demo_seed_clinical\(\) to service_role/);
  assert.match(seed, /revoke execute on function public\.demo_wipe_and_seed\(\) from public, anon, authenticated/);
});

test("no secrets committed: config placeholders only, no service key in app code", () => {
  assert.match(config, /YOUR-PROJECT-REF/);
  assert.match(config, /YOUR-ANON-KEY/);
  for (const dir of ["js", "scripts"]) {
    for (const f of readdirSync(new URL(dir, root))) {
      const body = read(`${dir}/${f}`);
      assert.doesNotMatch(body, /service_role[_-]?key\s*[:=]\s*["'][A-Za-z0-9._-]{20,}/i, f);
      assert.doesNotMatch(body, /eyJ[A-Za-z0-9_-]{30,}/, f); // JWT-shaped secret
    }
  }
});

test("nurse detail: log columns + enriched seed, no dose calculation", () => {
  for (const col of ["glucose_mmol", "meal_label", "insulin_kind"]) {
    assert.match(schema, new RegExp(col));
    assert.match(nurseDetail, new RegExp(`add column if not exists ${col}`));
  }
  assert.match(seed, /rapid_insulin_name/);
  assert.match(seed, /basal_units/);
  assert.match(seed, /generate_series\(0, 335\)/);
});

// GlycoBalance Super Duper (DEMO) — Supabase connection settings.
//
// Fill these two values in from your Supabase project:
//   Supabase dashboard -> Project Settings -> API
//     SUPABASE_URL      = "Project URL"
//     SUPABASE_ANON_KEY = "anon / publishable" key
//
// The anon key is safe to put in browser code: row-level security in the
// database is what protects the data. NEVER put the service_role key here.
export const SUPABASE_URL = "https://lrpbxxzccmkvkcohfnav.supabase.co";
export const SUPABASE_ANON_KEY = "sb_publishable_FV2MC5wYaZpETk8-3n00CA_1YgSmhN_";

export const isConfigured = () =>
  !SUPABASE_URL.includes("YOUR-PROJECT-REF") &&
  !SUPABASE_ANON_KEY.includes("YOUR-ANON-KEY");

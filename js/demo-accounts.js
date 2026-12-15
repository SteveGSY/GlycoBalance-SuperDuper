// Seeded DEMO accounts. Emails only — passwords are generated at seed time
// by scripts/seed.mjs and printed once; they are never stored in this repo.
// Keep this list in sync with scripts/seed.mjs.
export const DEMO_ACCOUNTS = [
  { email: "nurse1@demo.glycobalance.example", name: "Demo Nurse One", role: "District nurse" },
  { email: "nurse2@demo.glycobalance.example", name: "Demo Nurse Two", role: "District nurse" },
  { email: "admin@demo.glycobalance.example", name: "Demo Team Admin", role: "Team admin (can reset demo)" },
  { email: "alex@demo.glycobalance.example", name: "Alex Demo", role: "Patient — stable, settings changed" },
  { email: "beth@demo.glycobalance.example", name: "Beth Demo", role: "Patient — hypo today" },
  { email: "chris@demo.glycobalance.example", name: "Chris Demo", role: "Patient — running high" },
  { email: "dana@demo.glycobalance.example", name: "Dana Demo", role: "Patient — ketone prompt" },
  { email: "erin@demo.glycobalance.example", name: "Erin Demo", role: "Patient — not synced recently" },
  { email: "finn@demo.glycobalance.example", name: "Finn Demo", role: "Patient — child, parent-managed" },
  { email: "grace@demo.glycobalance.example", name: "Grace Demo", role: "Patient — recovering" },
  { email: "hari@demo.glycobalance.example", name: "Hari Demo", role: "Patient — not connected yet, can invite a team" },
];

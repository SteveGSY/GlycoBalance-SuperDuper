-- GlycoBalance Super Duper — DEMO nurse-detail enrichment.
-- Adds meal/glucose/insulin-kind detail to log entries so nurses can see
-- carbs, meal ratios in context, basal vs bolus and corrections.
-- Idempotent: safe on a fresh database (001 already has these columns)
-- and on the live demo. Fake patients only; display data, no dose maths.
-- Run BEFORE re-running 002_demo_seed.sql (which reseeds richer demo data),
-- then reset the demo as admin.

alter table public.log_entries
  add column if not exists glucose_mmol numeric(4,1)
    check (glucose_mmol is null or (glucose_mmol >= 1 and glucose_mmol <= 35)),
  add column if not exists meal_label text,
  add column if not exists insulin_kind text
    check (insulin_kind is null or insulin_kind in ('meal', 'correction', 'basal'));

-- Settings versions may now carry basal_units / pen_increment_units
-- (editable) plus display-only fields (insulin names, basal time, hypo
-- treatment, sensor, target range) in the same JSON, so history,
-- notification and revert stay coherent. Older versions without the new
-- numeric fields remain valid.
create or replace function public.validate_settings(p jsonb) returns void
language plpgsql immutable as $$
declare
  spec record;
begin
  for spec in
    select * from (values
      ('target_mmol', 4::numeric, 10::numeric),
      ('correction_mmol_per_unit', 0.5, 10),
      ('breakfast_ratio_g_per_unit', 2, 40),
      ('lunch_ratio_g_per_unit', 2, 40),
      ('tea_ratio_g_per_unit', 2, 40),
      ('supper_ratio_g_per_unit', 2, 40),
      ('insulin_action_hours', 2, 8),
      ('hypo_threshold_mmol', 3, 5),
      ('basal_units', 0, 80),
      ('pen_increment_units', 0.5, 2)
    ) as t(key, lo, hi)
  loop
    if spec.key in ('basal_units', 'pen_increment_units')
       and p ->> spec.key is null then
      continue;
    end if;
    if p ->> spec.key is null
       or (p ->> spec.key)::numeric < spec.lo
       or (p ->> spec.key)::numeric > spec.hi then
      raise exception 'Setting % must be between % and %', spec.key, spec.lo, spec.hi;
    end if;
  end loop;
end $$;

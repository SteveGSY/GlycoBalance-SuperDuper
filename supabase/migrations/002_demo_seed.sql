-- GlycoBalance Super Duper — DEMO seed + reset.
-- Populates fake clinical data relative to now(), so the demo stories are
-- always fresh. Requires profiles/teams/patients/team_staff to exist first
-- (scripts/seed.mjs creates the auth users and those rows, then calls
-- demo_seed_clinical() with the service key at setup time only).

create or replace function public.demo_wipe_and_seed()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_team1 uuid; v_team2 uuid;
  v_nurse1 uuid; v_nurse2 uuid; v_admin uuid;
  p record;
begin
  select id into v_team1 from public.teams where name = 'Demo District Diabetes Team';
  select id into v_team2 from public.teams where name = 'Demo Community Diabetes Team';
  select id into v_nurse1 from public.profiles where email = 'nurse1@demo.glycobalance.example';
  select id into v_nurse2 from public.profiles where email = 'nurse2@demo.glycobalance.example';
  select id into v_admin  from public.profiles where email = 'admin@demo.glycobalance.example';
  if v_team1 is null or v_nurse1 is null or v_admin is null then
    raise exception 'Demo accounts/teams missing. Run scripts/seed.mjs first.';
  end if;

  -- Wipe demo clinical data (accounts, teams and patients are kept).
  delete from public.audit_events where true;
  delete from public.notifications where true;
  update public.settings_versions set supersedes = null where true;
  delete from public.settings_versions where true;
  delete from public.log_entries where true;
  delete from public.glucose_readings where true;
  delete from public.caseload_assignments where true;
  delete from public.team_access where true;
  delete from public.invites where true;

  -- Per-story demo shape: base glucose, swing, latest reading, sync age.
  for p in
    select pat.id, pat.user_id, pat.story, cfg.base, cfg.swing, cfg.latest, cfg.sync_hours,
           cfg.nurse_email, cfg.settings, cfg.meals
    from public.patients pat
    join (values
      ('stable', 7.2, 1.6, 6.8, 0.2, 'nurse1@demo.glycobalance.example',
        '{"target_mmol": 6.0, "correction_mmol_per_unit": 2.5, "breakfast_ratio_g_per_unit": 10, "lunch_ratio_g_per_unit": 12, "tea_ratio_g_per_unit": 11, "supper_ratio_g_per_unit": 14, "insulin_action_hours": 4, "hypo_threshold_mmol": 3.9, "diabetes_type": "Type 1 (demo)", "target_range_low_mmol": 3.9, "target_range_high_mmol": 10, "rapid_insulin_name": "NovoRapid (demo)", "basal_insulin_name": "Levemir (demo)", "basal_units": 18, "basal_time": "22:00", "pen_increment_units": 1, "hypo_treatment": "15 g fast-acting carbs, recheck after 15 minutes (demo plan)", "sensor_name": "Demo CGM sensor"}'::jsonb,
        '[{"meal": "Breakfast", "carbs": 45, "units": 4.5}, {"meal": "Lunch", "carbs": 55, "units": 4.5}, {"meal": "Tea", "carbs": 60, "units": 5.5}, {"meal": "Supper", "carbs": 20, "units": 1.5}]'::jsonb),
      ('hypo-today', 6.4, 2.9, 3.4, 0.1, 'nurse1@demo.glycobalance.example',
        '{"target_mmol": 6.5, "correction_mmol_per_unit": 3.0, "breakfast_ratio_g_per_unit": 9, "lunch_ratio_g_per_unit": 10, "tea_ratio_g_per_unit": 10, "supper_ratio_g_per_unit": 12, "insulin_action_hours": 4.5, "hypo_threshold_mmol": 4.0, "diabetes_type": "Type 1 (demo)", "target_range_low_mmol": 3.9, "target_range_high_mmol": 10, "rapid_insulin_name": "Fiasp (demo)", "basal_insulin_name": "Tresiba (demo)", "basal_units": 14, "basal_time": "08:00", "pen_increment_units": 0.5, "hypo_treatment": "15 g fast-acting carbs, recheck after 15 minutes (demo plan)", "sensor_name": "Demo CGM sensor"}'::jsonb,
        '[{"meal": "Breakfast", "carbs": 50, "units": 5.5}, {"meal": "Lunch", "carbs": 45, "units": 4.5}, {"meal": "Tea", "carbs": 55, "units": 5.5}, {"meal": "Supper", "carbs": 15, "units": 1}]'::jsonb),
      ('running-high', 12.1, 1.7, 12.8, 0.3, 'nurse1@demo.glycobalance.example',
        '{"target_mmol": 6.0, "correction_mmol_per_unit": 2.0, "breakfast_ratio_g_per_unit": 8, "lunch_ratio_g_per_unit": 9, "tea_ratio_g_per_unit": 9, "supper_ratio_g_per_unit": 11, "insulin_action_hours": 4, "hypo_threshold_mmol": 3.9, "diabetes_type": "Type 1 (demo)", "target_range_low_mmol": 3.9, "target_range_high_mmol": 10, "rapid_insulin_name": "Humalog (demo)", "basal_insulin_name": "Lantus (demo)", "basal_units": 24, "basal_time": "22:00", "pen_increment_units": 1, "hypo_treatment": "15 g fast-acting carbs, recheck after 15 minutes (demo plan)", "sensor_name": "Demo CGM sensor"}'::jsonb,
        '[{"meal": "Breakfast", "carbs": 40, "units": 5}, {"meal": "Lunch", "carbs": 50, "units": 5.5}, {"meal": "Tea", "carbs": 60, "units": 6.5}, {"meal": "Supper", "carbs": 20, "units": 2}]'::jsonb),
      ('ketone-prompt', 13.6, 1.9, 15.2, 0.2, 'nurse1@demo.glycobalance.example',
        '{"target_mmol": 6.0, "correction_mmol_per_unit": 2.2, "breakfast_ratio_g_per_unit": 10, "lunch_ratio_g_per_unit": 10, "tea_ratio_g_per_unit": 12, "supper_ratio_g_per_unit": 14, "insulin_action_hours": 4, "hypo_threshold_mmol": 3.9, "diabetes_type": "Type 1 (demo)", "target_range_low_mmol": 3.9, "target_range_high_mmol": 10, "rapid_insulin_name": "NovoRapid (demo)", "basal_insulin_name": "Toujeo (demo)", "basal_units": 20, "basal_time": "21:00", "pen_increment_units": 1, "hypo_treatment": "15 g fast-acting carbs, recheck after 15 minutes (demo plan)", "sensor_name": "Demo CGM sensor"}'::jsonb,
        '[{"meal": "Breakfast", "carbs": 45, "units": 4.5}, {"meal": "Lunch", "carbs": 50, "units": 5}, {"meal": "Tea", "carbs": 55, "units": 4.5}, {"meal": "Supper", "carbs": 20, "units": 1.5}]'::jsonb),
      ('stale-sync', 8.4, 2.0, 9.1, 30, 'nurse2@demo.glycobalance.example',
        '{"target_mmol": 6.0, "correction_mmol_per_unit": 2.8, "breakfast_ratio_g_per_unit": 11, "lunch_ratio_g_per_unit": 12, "tea_ratio_g_per_unit": 12, "supper_ratio_g_per_unit": 15, "insulin_action_hours": 4, "hypo_threshold_mmol": 3.9, "diabetes_type": "Type 1 (demo)", "target_range_low_mmol": 3.9, "target_range_high_mmol": 10, "rapid_insulin_name": "Apidra (demo)", "basal_insulin_name": "Lantus (demo)", "basal_units": 16, "basal_time": "22:00", "pen_increment_units": 1, "hypo_treatment": "15 g fast-acting carbs, recheck after 15 minutes (demo plan)", "sensor_name": "Demo CGM sensor"}'::jsonb,
        '[{"meal": "Breakfast", "carbs": 40, "units": 3.5}, {"meal": "Lunch", "carbs": 55, "units": 4.5}, {"meal": "Tea", "carbs": 60, "units": 5}, {"meal": "Supper", "carbs": 15, "units": 1}]'::jsonb),
      ('child-parent', 8.1, 2.2, 8.9, 0.4, 'nurse2@demo.glycobalance.example',
        '{"target_mmol": 6.5, "correction_mmol_per_unit": 4.0, "breakfast_ratio_g_per_unit": 15, "lunch_ratio_g_per_unit": 16, "tea_ratio_g_per_unit": 16, "supper_ratio_g_per_unit": 18, "insulin_action_hours": 3.5, "hypo_threshold_mmol": 4.0, "diabetes_type": "Type 1 (demo)", "target_range_low_mmol": 3.9, "target_range_high_mmol": 10, "rapid_insulin_name": "NovoRapid (demo)", "basal_insulin_name": "Levemir (demo)", "basal_units": 7, "basal_time": "19:30", "pen_increment_units": 0.5, "hypo_treatment": "15 g fast-acting carbs, recheck after 15 minutes (demo plan)", "sensor_name": "Demo CGM sensor"}'::jsonb,
        '[{"meal": "Breakfast", "carbs": 35, "units": 2.5}, {"meal": "Lunch", "carbs": 45, "units": 3}, {"meal": "Tea", "carbs": 50, "units": 3}, {"meal": "Supper", "carbs": 15, "units": 1}]'::jsonb),
      ('recovering', 7.8, 1.8, 7.4, 1.0, 'nurse2@demo.glycobalance.example',
        '{"target_mmol": 6.0, "correction_mmol_per_unit": 2.6, "breakfast_ratio_g_per_unit": 10, "lunch_ratio_g_per_unit": 11, "tea_ratio_g_per_unit": 11, "supper_ratio_g_per_unit": 13, "insulin_action_hours": 4, "hypo_threshold_mmol": 3.9, "diabetes_type": "Type 1 (demo)", "target_range_low_mmol": 3.9, "target_range_high_mmol": 10, "rapid_insulin_name": "Fiasp (demo)", "basal_insulin_name": "Tresiba (demo)", "basal_units": 15, "basal_time": "08:00", "pen_increment_units": 0.5, "hypo_treatment": "15 g fast-acting carbs, recheck after 15 minutes (demo plan)", "sensor_name": "Demo CGM sensor"}'::jsonb,
        '[{"meal": "Breakfast", "carbs": 45, "units": 4.5}, {"meal": "Lunch", "carbs": 50, "units": 4.5}, {"meal": "Tea", "carbs": 55, "units": 5}, {"meal": "Supper", "carbs": 20, "units": 1.5}]'::jsonb),
      ('new-invite', 9.0, 1.8, 9.6, 0.5, null,
        '{"target_mmol": 6.0, "correction_mmol_per_unit": 2.5, "breakfast_ratio_g_per_unit": 10, "lunch_ratio_g_per_unit": 12, "tea_ratio_g_per_unit": 12, "supper_ratio_g_per_unit": 14, "insulin_action_hours": 4, "hypo_threshold_mmol": 3.9, "diabetes_type": "Type 1 (demo)", "target_range_low_mmol": 3.9, "target_range_high_mmol": 10, "rapid_insulin_name": "NovoRapid (demo)", "basal_insulin_name": "Levemir (demo)", "basal_units": 17, "basal_time": "22:00", "pen_increment_units": 1, "hypo_treatment": "15 g fast-acting carbs, recheck after 15 minutes (demo plan)", "sensor_name": "Demo CGM sensor"}'::jsonb,
        '[{"meal": "Breakfast", "carbs": 50, "units": 5}, {"meal": "Lunch", "carbs": 55, "units": 4.5}, {"meal": "Tea", "carbs": 60, "units": 5}, {"meal": "Supper", "carbs": 20, "units": 1.5}]'::jsonb)
    ) as cfg(story, base, swing, latest, sync_hours, nurse_email, settings, meals)
      on cfg.story = pat.story
  loop
    update public.patients
       set last_sync_at = now() - make_interval(secs => (p.sync_hours * 3600)::int)
     where id = p.id;

    -- 7 days of readings every 30 minutes, ending at last sync.
    insert into public.glucose_readings (patient_id, recorded_at, mmol)
    select p.id,
           now() - make_interval(secs => (p.sync_hours * 3600)::int)
                 - make_interval(mins => (335 - i) * 30),
           case when i = 335 then p.latest
                else greatest(2.8, least(19.0,
                       round((p.base + p.swing * sin(i / 4.5)
                              + 0.6 * sin(i / 48.0)
                              + ((i * 37) % 10 - 5) / 12.0)::numeric, 1)))
           end
    from generate_series(0, 335) as i;

    insert into public.settings_versions (patient_id, settings, changed_by, reason)
    values (p.id, p.settings, v_admin, 'Demo seed settings');

    if p.nurse_email is not null then
      insert into public.team_access (patient_id, team_id, status)
      values (p.id, v_team1, 'active');
      insert into public.caseload_assignments (staff_id, patient_id, team_id)
      select id, p.id, v_team1 from public.profiles where email = p.nurse_email;
    end if;
    -- 3 days of meal doses + daily basal (seeded display data only;
    -- units/carbs are pre-written demo values, never calculated).
    insert into public.log_entries
      (patient_id, kind, insulin_units, carbs_g, glucose_mmol, meal_label,
       insulin_kind, note, active_until, entered_by, created_at)
    select p.id, 'dose',
           greatest(0.5, (m->>'units')::numeric + (((d + mi) % 3) - 1) * 0.5),
           (m->>'carbs')::numeric + (((d * 5 + mi * 3) % 3) - 1) * 5,
           greatest(2.8, least(19.0, round((p.base + (((d * 7 + mi * 11) % 9) - 4) / 2.0)::numeric, 1))),
           m->>'meal', 'meal', (m->>'meal') || ' (demo)',
           case when created + make_interval(secs =>
                  ((p.settings->>'insulin_action_hours')::numeric * 3600)::int) > now()
                then created + make_interval(secs =>
                  ((p.settings->>'insulin_action_hours')::numeric * 3600)::int)
                else null end,
           p.user_id, created
    from generate_series(0, 2) as d
    cross join lateral jsonb_array_elements(p.meals) with ordinality as t(m, mi)
    cross join lateral (select now()
      - make_interval(secs => (p.sync_hours * 3600)::int)
      - make_interval(hours => d * 24 + case m->>'meal'
          when 'Breakfast' then 12 when 'Lunch' then 7
          when 'Tea' then 2 else 20 end) as created) c;

    insert into public.log_entries
      (patient_id, kind, insulin_units, meal_label, insulin_kind, note,
       entered_by, created_at)
    select p.id, 'dose', (p.settings->>'basal_units')::numeric, 'Basal', 'basal',
           'Long-acting basal at ' || (p.settings->>'basal_time') || ' (demo)',
           p.user_id,
           now() - make_interval(secs => (p.sync_hours * 3600)::int)
                 - make_interval(hours => d * 24 + 4)
    from generate_series(0, 2) as d;

  end loop;

  -- Story entries on top of the meal/basal logs (display data only).
  insert into public.log_entries
    (patient_id, kind, insulin_units, carbs_g, ketones_mmol, glucose_mmol,
     meal_label, insulin_kind, note, active_until, entered_by, created_at)
  select pat.id, e.kind, e.units, e.carbs, e.ketones, e.glucose, e.meal,
         e.insulin_kind, e.note,
         case when e.active_hours is null then null
              else now() + make_interval(secs => (e.active_hours * 3600)::int) end,
         pat.user_id,
         now() - make_interval(secs => (e.hours_ago * 3600)::int)
  from (values
    ('hypo-today',    'carbs',   null, 15, null, 3.4, 'Hypo treatment', null,
     'Hypo treatment: 15 g fast carbs (demo)', null, 0.3),
    ('hypo-today',    'carbs',   null, 15, null, 3.6, 'Hypo treatment', null,
     'Hypo treatment overnight (demo)', null, 26.0),
    ('running-high',  'dose',    2.0, null, null, 12.8, 'Correction', 'correction',
     'Correction per plan (demo)', 1.0, 5.0),
    ('running-high',  'ketones', null, null, 0.4, 12.8, 'Ketone check', null,
     'Ketone check (demo)', null, 5.0),
    ('ketone-prompt', 'ketones', null, null, 1.8, 15.2, 'Ketone check', null,
     'Ketone check (demo)', null, 0.4),
    ('ketone-prompt', 'dose',    4.0, null, null, 15.2, 'Correction', 'correction',
     'Correction per plan (demo)', 3.0, 0.4),
    ('recovering',    'dose',    1.5, null, null, 11.9, 'Correction', 'correction',
     'Correction per plan (demo)', null, 28.0),
    ('recovering',    'carbs',   null, 15, null, 3.7, 'Hypo treatment', null,
     'Hypo treatment (demo)', null, 52.0),
    ('child-parent',  'note',    null, null, null, 8.9, 'School lunch', null,
     'School lunch supervised by parent (demo)', null, 7.0)
  ) as e(story, kind, units, carbs, ketones, glucose, meal, insulin_kind,
         note, active_hours, hours_ago)
  join public.patients pat on pat.story = e.story;

  -- Seeding is not clinical activity: drop the per-entry audit rows the
  -- log trigger created, so the audit trail stays readable.
  delete from public.audit_events where action = 'log_entry_added';

  -- One patient with a visible settings-change story: old version, current
  -- version, persistent notification and audit entries.
  declare
    v_stable uuid; v_old uuid; v_new uuid; v_old_settings jsonb; v_new_settings jsonb;
  begin
    select id into v_stable from public.patients where story = 'stable';
    select id, settings into v_new, v_new_settings
      from public.settings_versions where patient_id = v_stable and is_current;
    v_old_settings := jsonb_set(v_new_settings, '{breakfast_ratio_g_per_unit}', '12'::jsonb);
    update public.settings_versions
       set reason = 'Breakfasts running high, ratio tightened (demo)',
           changed_by = v_nurse1, created_at = now() - interval '2 hours'
     where id = v_new;
    insert into public.settings_versions
      (patient_id, settings, changed_by, reason, is_current, created_at)
    values (v_stable, v_old_settings, v_admin, 'Demo seed settings', false,
            now() - interval '2 days')
    returning id into v_old;
    update public.settings_versions set supersedes = v_old where id = v_new;
    insert into public.notifications (patient_id, type, title, body, payload, created_at)
    values (v_stable, 'settings_changed', 'Your settings were changed',
            'Demo Nurse One changed your settings. Reason: Breakfasts running high, ratio tightened (demo)',
            jsonb_build_object('version_id', v_new, 'old', v_old_settings, 'new', v_new_settings),
            now() - interval '2 hours');
    insert into public.audit_events (actor_id, patient_id, action, detail, created_at)
    values (v_nurse1, v_stable, 'settings_changed',
            jsonb_build_object('reason', 'Breakfasts running high, ratio tightened (demo)',
                               'old', v_old_settings, 'new', v_new_settings),
            now() - interval '2 hours');
  end;

  insert into public.audit_events (actor_id, patient_id, action, detail)
  select v_admin, id, 'demo_seeded', '{"demo": true}'::jsonb from public.patients;
end $$;

-- Setup-time seed: service role only (used by scripts/seed.mjs).
create or replace function public.demo_seed_clinical()
returns void language plpgsql security definer set search_path = public as $$
begin perform public.demo_wipe_and_seed(); end $$;

-- One-tap demo reset from the app: team admin accounts only. The service
-- key is never exposed to the browser; this function is the safe route.
create or replace function public.reset_demo()
returns text language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_any_admin() then
    raise exception 'Only the demo team admin can reset the demo.';
  end if;
  perform public.demo_wipe_and_seed();
  insert into public.audit_events (actor_id, patient_id, action, detail)
  values (auth.uid(), null, 'demo_reset', '{"demo": true}'::jsonb);
  return 'Demo data reset.';
end $$;

revoke execute on function public.demo_wipe_and_seed() from public, anon, authenticated;
revoke execute on function public.demo_seed_clinical() from public, anon, authenticated;
grant execute on function public.demo_seed_clinical() to service_role;
grant execute on function public.reset_demo() to authenticated;
revoke execute on function public.reset_demo() from anon, public;

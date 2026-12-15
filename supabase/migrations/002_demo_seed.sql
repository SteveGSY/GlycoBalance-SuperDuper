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
    select pat.id, pat.story, cfg.base, cfg.swing, cfg.latest, cfg.sync_hours,
           cfg.nurse_email, cfg.settings
    from public.patients pat
    join (values
      ('stable',        7.2, 1.6,  6.8, 0.2, 'nurse1@demo.glycobalance.example',
        '{"target_mmol":6.0,"correction_mmol_per_unit":2.5,"breakfast_ratio_g_per_unit":10,"lunch_ratio_g_per_unit":12,"tea_ratio_g_per_unit":11,"supper_ratio_g_per_unit":14,"insulin_action_hours":4,"hypo_threshold_mmol":3.9}'::jsonb),
      ('hypo-today',    6.4, 2.9,  3.4, 0.1, 'nurse1@demo.glycobalance.example',
        '{"target_mmol":6.5,"correction_mmol_per_unit":3.0,"breakfast_ratio_g_per_unit":9,"lunch_ratio_g_per_unit":10,"tea_ratio_g_per_unit":10,"supper_ratio_g_per_unit":12,"insulin_action_hours":4.5,"hypo_threshold_mmol":4.0}'::jsonb),
      ('running-high', 12.1, 1.7, 12.8, 0.3, 'nurse1@demo.glycobalance.example',
        '{"target_mmol":6.0,"correction_mmol_per_unit":2.0,"breakfast_ratio_g_per_unit":8,"lunch_ratio_g_per_unit":9,"tea_ratio_g_per_unit":9,"supper_ratio_g_per_unit":11,"insulin_action_hours":4,"hypo_threshold_mmol":3.9}'::jsonb),
      ('ketone-prompt',13.6, 1.9, 15.2, 0.2, 'nurse1@demo.glycobalance.example',
        '{"target_mmol":6.0,"correction_mmol_per_unit":2.2,"breakfast_ratio_g_per_unit":10,"lunch_ratio_g_per_unit":10,"tea_ratio_g_per_unit":12,"supper_ratio_g_per_unit":14,"insulin_action_hours":4,"hypo_threshold_mmol":3.9}'::jsonb),
      ('stale-sync',    8.4, 2.0,  9.1, 30,  'nurse2@demo.glycobalance.example',
        '{"target_mmol":6.0,"correction_mmol_per_unit":2.8,"breakfast_ratio_g_per_unit":11,"lunch_ratio_g_per_unit":12,"tea_ratio_g_per_unit":12,"supper_ratio_g_per_unit":15,"insulin_action_hours":4,"hypo_threshold_mmol":3.9}'::jsonb),
      ('child-parent',  8.1, 2.2,  8.9, 0.4, 'nurse2@demo.glycobalance.example',
        '{"target_mmol":6.5,"correction_mmol_per_unit":4.0,"breakfast_ratio_g_per_unit":15,"lunch_ratio_g_per_unit":16,"tea_ratio_g_per_unit":16,"supper_ratio_g_per_unit":18,"insulin_action_hours":3.5,"hypo_threshold_mmol":4.0}'::jsonb),
      ('recovering',    7.8, 1.8,  7.4, 1.0, 'nurse2@demo.glycobalance.example',
        '{"target_mmol":6.0,"correction_mmol_per_unit":2.6,"breakfast_ratio_g_per_unit":10,"lunch_ratio_g_per_unit":11,"tea_ratio_g_per_unit":11,"supper_ratio_g_per_unit":13,"insulin_action_hours":4,"hypo_threshold_mmol":3.9}'::jsonb),
      ('new-invite',    9.0, 1.8,  9.6, 0.5, null,
        '{"target_mmol":6.0,"correction_mmol_per_unit":2.5,"breakfast_ratio_g_per_unit":10,"lunch_ratio_g_per_unit":12,"tea_ratio_g_per_unit":12,"supper_ratio_g_per_unit":14,"insulin_action_hours":4,"hypo_threshold_mmol":3.9}'::jsonb)
    ) as cfg(story, base, swing, latest, sync_hours, nurse_email, settings)
      on cfg.story = pat.story
  loop
    update public.patients
       set last_sync_at = now() - make_interval(secs => (p.sync_hours * 3600)::int)
     where id = p.id;

    -- 24 hours of readings every 30 minutes, ending at last sync.
    insert into public.glucose_readings (patient_id, recorded_at, mmol)
    select p.id,
           now() - make_interval(secs => (p.sync_hours * 3600)::int)
                 - make_interval(mins => (47 - i) * 30),
           case when i = 47 then p.latest
                else greatest(2.8, least(19.0,
                       round((p.base + p.swing * sin(i / 4.5)
                              + ((i * 37) % 10 - 5) / 12.0)::numeric, 1)))
           end
    from generate_series(0, 47) as i;

    insert into public.settings_versions (patient_id, settings, changed_by, reason)
    values (p.id, p.settings, v_admin, 'Demo seed settings');

    if p.nurse_email is not null then
      insert into public.team_access (patient_id, team_id, status)
      values (p.id, v_team1, 'active');
      insert into public.caseload_assignments (staff_id, patient_id, team_id)
      select id, p.id, v_team1 from public.profiles where email = p.nurse_email;
    end if;
  end loop;

  -- Log entries (seeded display data only; no dose calculation anywhere).
  insert into public.log_entries
    (patient_id, kind, insulin_units, carbs_g, ketones_mmol, note, active_until, entered_by, created_at)
  select pat.id, e.kind, e.units, e.carbs, e.ketones, e.note,
         case when e.active_hours is null then null
              else now() + make_interval(secs => (e.active_hours * 3600)::int) end,
         coalesce(n.id, v_admin),
         now() - make_interval(secs => (e.hours_ago * 3600)::int)
  from (values
    ('stable',        'dose',    5.0, 50, null, 'Lunch dose (demo)',        2.0, 2.0),
    ('stable',        'carbs',   null, 50, null, 'Lunch (demo)',            null, 2.0),
    ('hypo-today',    'carbs',   null, 15, null, 'Hypo treatment (demo)',   null, 0.3),
    ('hypo-today',    'dose',    6.0, 60, null, 'Breakfast dose (demo)',   0.5, 3.5),
    ('running-high',  'dose',    7.0, 55, null, 'Tea dose (demo)',         2.5, 1.5),
    ('ketone-prompt', 'ketones', null, null, 1.8, 'Ketone check (demo)',   null, 0.4),
    ('ketone-prompt', 'dose',    4.0, null, null, 'Correction per plan (demo)', 3.0, 0.4),
    ('child-parent',  'dose',    3.0, 45, null, 'School lunch (demo)',     1.5, 2.5),
    ('recovering',    'dose',    5.5, 55, null, 'Tea dose (demo)',         1.0, 3.0),
    ('stale-sync',    'dose',    6.0, 60, null, 'Last synced dose (demo)', null, 30.0)
  ) as e(story, kind, units, carbs, ketones, note, active_hours, hours_ago)
  join public.patients pat on pat.story = e.story
  left join public.caseload_assignments a
    on a.patient_id = pat.id and a.removed_at is null
  left join public.profiles n on n.id = a.staff_id;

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

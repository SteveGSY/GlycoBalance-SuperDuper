-- GlycoBalance Super Duper — DEMO schema + row-level security.
-- Fake patients only. Never use this schema for real patient data without
-- NHS clinical-safety, UK GDPR and medical-device review.
-- Run in the Supabase SQL editor (or supabase db push) BEFORE seeding.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- tables
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('nurse', 'admin', 'patient')),
  display_name text not null,
  email text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.team_staff (
  team_id uuid not null references public.teams (id) on delete cascade,
  staff_id uuid not null references public.profiles (id) on delete cascade,
  staff_role text not null check (staff_role in ('nurse', 'admin')),
  primary key (team_id, staff_id)
);

create table if not exists public.patients (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  display_name text not null,
  dob_band text not null default 'Adult (demo)',
  story text not null default 'stable',  -- demo seed story key
  last_sync_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete cascade,
  invite_code text not null,  -- DEMO only: hash this in any real system
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'revoked', 'expired')),
  consent_acknowledged boolean not null default false,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz
);

create table if not exists public.team_access (
  patient_id uuid not null references public.patients (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'revoked')),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (patient_id, team_id)
);

create table if not exists public.caseload_assignments (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.profiles (id) on delete cascade,
  patient_id uuid not null references public.patients (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete cascade,
  assigned_at timestamptz not null default now(),
  removed_at timestamptz
);
create unique index if not exists one_active_assignment
  on public.caseload_assignments (staff_id, patient_id) where removed_at is null;

create table if not exists public.glucose_readings (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  recorded_at timestamptz not null,
  mmol numeric(4,1) not null check (mmol >= 1 and mmol <= 35)
);
create index if not exists readings_patient_time
  on public.glucose_readings (patient_id, recorded_at desc);

create table if not exists public.log_entries (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  kind text not null check (kind in ('dose', 'carbs', 'ketones', 'note')),
  insulin_units numeric(5,1) check (insulin_units is null or (insulin_units > 0 and insulin_units <= 60)),
  carbs_g numeric(6,1) check (carbs_g is null or (carbs_g >= 0 and carbs_g <= 500)),
  ketones_mmol numeric(3,1) check (ketones_mmol is null or (ketones_mmol >= 0 and ketones_mmol <= 10)),
  glucose_mmol numeric(4,1) check (glucose_mmol is null or (glucose_mmol >= 1 and glucose_mmol <= 35)),
  meal_label text,
  insulin_kind text check (insulin_kind is null or insulin_kind in ('meal', 'correction', 'basal')),
  note text,
  active_until timestamptz,  -- seeded display window only; no dose maths
  entered_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create index if not exists log_patient_time
  on public.log_entries (patient_id, created_at desc);

create table if not exists public.settings_versions (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  settings jsonb not null,
  changed_by uuid references public.profiles (id),
  reason text not null,
  supersedes uuid references public.settings_versions (id),
  is_current boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists one_current_settings
  on public.settings_versions (patient_id) where is_current;

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  type text not null,
  title text not null,
  body text not null,
  payload jsonb not null default '{}'::jsonb,
  seen_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id),
  patient_id uuid references public.patients (id) on delete cascade,
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_patient_time
  on public.audit_events (patient_id, created_at desc);

-- ------------------------------------------------------- helper functions
create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as
$$ select role from public.profiles where id = auth.uid() $$;

create or replace function public.my_patient_id() returns uuid
language sql stable security definer set search_path = public as
$$ select id from public.patients where user_id = auth.uid() $$;

create or replace function public.is_team_member(p_team uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.team_staff
                  where team_id = p_team and staff_id = auth.uid()) $$;

create or replace function public.is_team_admin(p_team uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.team_staff
                  where team_id = p_team and staff_id = auth.uid()
                    and staff_role = 'admin') $$;

create or replace function public.is_any_admin() returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.team_staff
                  where staff_id = auth.uid() and staff_role = 'admin') $$;

-- A nurse may edit only patients on their active caseload whose team access
-- has not been revoked. Revoking team_access therefore cuts access at once.
create or replace function public.can_edit_patient(p_patient uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (
     select 1 from public.caseload_assignments a
     join public.team_access ta
       on ta.patient_id = a.patient_id and ta.team_id = a.team_id
      and ta.status = 'active'
     where a.patient_id = p_patient and a.staff_id = auth.uid()
       and a.removed_at is null) $$;

create or replace function public.can_view_patient(p_patient uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select p_patient = public.my_patient_id()
       or public.can_edit_patient(p_patient)
       or exists (select 1 from public.team_access ta
                  where ta.patient_id = p_patient and ta.status = 'active'
                    and public.is_team_admin(ta.team_id))
       or exists (select 1 from public.invites i
                  where i.patient_id = p_patient and i.status = 'pending'
                    and i.expires_at > now()
                    and public.is_team_member(i.team_id)) $$;

-- ------------------------------------------------------------------- RLS
alter table public.profiles enable row level security;
alter table public.teams enable row level security;
alter table public.team_staff enable row level security;
alter table public.patients enable row level security;
alter table public.invites enable row level security;
alter table public.team_access enable row level security;
alter table public.caseload_assignments enable row level security;
alter table public.glucose_readings enable row level security;
alter table public.log_entries enable row level security;
alter table public.settings_versions enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_events enable row level security;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or role in ('nurse', 'admin')
         or exists (select 1 from public.patients p
                    where p.user_id = profiles.id
                      and public.can_view_patient(p.id)));

drop policy if exists teams_select on public.teams;
create policy teams_select on public.teams for select to authenticated using (true);

drop policy if exists team_staff_select on public.team_staff;
create policy team_staff_select on public.team_staff for select to authenticated
  using (staff_id = auth.uid() or public.is_team_member(team_id)
         or exists (select 1 from public.team_access ta
                    where ta.team_id = team_staff.team_id
                      and ta.patient_id = public.my_patient_id())
         or exists (select 1 from public.invites i
                    where i.team_id = team_staff.team_id
                      and i.patient_id = public.my_patient_id()));

drop policy if exists patients_select on public.patients;
create policy patients_select on public.patients for select to authenticated
  using (public.can_view_patient(id));

drop policy if exists invites_select on public.invites;
create policy invites_select on public.invites for select to authenticated
  using (patient_id = public.my_patient_id() or public.is_team_member(team_id));

drop policy if exists team_access_select on public.team_access;
create policy team_access_select on public.team_access for select to authenticated
  using (patient_id = public.my_patient_id() or public.is_team_member(team_id));

drop policy if exists assignments_select on public.caseload_assignments;
create policy assignments_select on public.caseload_assignments for select to authenticated
  using (staff_id = auth.uid() or patient_id = public.my_patient_id()
         or public.is_team_admin(team_id));

drop policy if exists readings_select on public.glucose_readings;
create policy readings_select on public.glucose_readings for select to authenticated
  using (public.can_view_patient(patient_id));

drop policy if exists log_select on public.log_entries;
create policy log_select on public.log_entries for select to authenticated
  using (public.can_view_patient(patient_id));

drop policy if exists log_insert on public.log_entries;
create policy log_insert on public.log_entries for insert to authenticated
  with check (entered_by = auth.uid()
              and (patient_id = public.my_patient_id()
                   or public.can_edit_patient(patient_id)));

drop policy if exists settings_select on public.settings_versions;
create policy settings_select on public.settings_versions for select to authenticated
  using (public.can_view_patient(patient_id));

drop policy if exists notifications_select on public.notifications;
create policy notifications_select on public.notifications for select to authenticated
  using (patient_id = public.my_patient_id());

drop policy if exists notifications_update on public.notifications;
create policy notifications_update on public.notifications for update to authenticated
  using (patient_id = public.my_patient_id())
  with check (patient_id = public.my_patient_id());

drop policy if exists audit_select on public.audit_events;
create policy audit_select on public.audit_events for select to authenticated
  using (patient_id is not null and public.can_view_patient(patient_id));

-- Writes other than log insert / notification-seen go through the RPCs below.
revoke all on all tables in schema public from anon;
grant select on public.profiles, public.teams, public.team_staff, public.patients,
  public.invites, public.team_access, public.caseload_assignments,
  public.glucose_readings, public.log_entries, public.settings_versions,
  public.notifications, public.audit_events to authenticated;
grant insert on public.log_entries to authenticated;
grant update (seen_at) on public.notifications to authenticated;

-- ------------------------------------------------------------- audit log
create or replace function public.audit_log_entry() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_events (actor_id, patient_id, action, detail)
  values (new.entered_by, new.patient_id, 'log_entry_added',
          jsonb_build_object('kind', new.kind, 'log_entry_id', new.id));
  return new;
end $$;
drop trigger if exists log_entry_audit on public.log_entries;
create trigger log_entry_audit after insert on public.log_entries
  for each row execute function public.audit_log_entry();

-- ------------------------------------------------------------------ RPCs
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
      continue;  -- optional in older settings versions
    end if;
    if p ->> spec.key is null
       or (p ->> spec.key)::numeric < spec.lo
       or (p ->> spec.key)::numeric > spec.hi then
      raise exception 'Setting % must be between % and %', spec.key, spec.lo, spec.hi;
    end if;
  end loop;
end $$;

create or replace function public.change_settings(
  p_patient uuid, p_settings jsonb, p_reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_old public.settings_versions%rowtype;
  v_new_id uuid;
  v_patient_user uuid;
  v_actor_name text;
begin
  if auth.uid() is null then raise exception 'You must sign in first.'; end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'A reason is required for every settings change.';
  end if;
  select user_id into v_patient_user from public.patients where id = p_patient;
  if v_patient_user is null then raise exception 'Patient not found.'; end if;
  if not (v_patient_user = auth.uid() or public.can_edit_patient(p_patient)) then
    raise exception 'You do not have access to this patient.';
  end if;
  perform public.validate_settings(p_settings);

  select * into v_old from public.settings_versions
   where patient_id = p_patient and is_current for update;
  update public.settings_versions set is_current = false where id = v_old.id;
  insert into public.settings_versions
    (patient_id, settings, changed_by, reason, supersedes, is_current)
  values (p_patient, p_settings, auth.uid(), trim(p_reason), v_old.id, true)
  returning id into v_new_id;

  select display_name into v_actor_name from public.profiles where id = auth.uid();
  insert into public.audit_events (actor_id, patient_id, action, detail)
  values (auth.uid(), p_patient, 'settings_changed',
          jsonb_build_object('reason', trim(p_reason),
                             'old', v_old.settings, 'new', p_settings,
                             'version_id', v_new_id));
  if v_patient_user <> auth.uid() then
    insert into public.notifications (patient_id, type, title, body, payload)
    values (p_patient, 'settings_changed', 'Your settings were changed',
            coalesce(v_actor_name, 'Your care team') ||
              ' changed your settings. Reason: ' || trim(p_reason),
            jsonb_build_object('version_id', v_new_id,
                               'old', v_old.settings, 'new', p_settings));
  end if;
  return v_new_id;
end $$;

create or replace function public.revert_settings(
  p_patient uuid, p_version uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_settings jsonb;
begin
  select settings into v_settings from public.settings_versions
   where id = p_version and patient_id = p_patient;
  if v_settings is null then raise exception 'That settings version was not found.'; end if;
  return public.change_settings(p_patient, v_settings,
           coalesce(nullif(trim(p_reason), ''), 'Reverted to earlier settings'));
end $$;

create or replace function public.invite_team(p_team uuid, p_consent boolean)
returns public.invites language plpgsql security definer set search_path = public as $$
declare
  v_patient uuid := public.my_patient_id();
  v_invite public.invites%rowtype;
begin
  if v_patient is null then raise exception 'Only a patient account can invite a team.'; end if;
  if not coalesce(p_consent, false) then
    raise exception 'Please tick the box to confirm you understand full access.';
  end if;
  if exists (select 1 from public.team_access
             where patient_id = v_patient and team_id = p_team and status = 'active') then
    raise exception 'That team already has access.';
  end if;
  update public.invites set status = 'expired'
   where patient_id = v_patient and team_id = p_team and status = 'pending';
  insert into public.invites (patient_id, team_id, invite_code, consent_acknowledged)
  values (v_patient, p_team,
          lpad((floor(random() * 900000) + 100000)::int::text, 6, '0'), true)
  returning * into v_invite;
  insert into public.audit_events (actor_id, patient_id, action, detail)
  values (auth.uid(), v_patient, 'team_invited',
          jsonb_build_object('team_id', p_team, 'invite_id', v_invite.id));
  return v_invite;
end $$;

create or replace function public.accept_invite(
  p_invite uuid, p_code text, p_staff uuid[])
returns void language plpgsql security definer set search_path = public as $$
declare v_invite public.invites%rowtype; v_staff uuid;
begin
  select * into v_invite from public.invites where id = p_invite for update;
  if v_invite.id is null or v_invite.status <> 'pending'
     or v_invite.expires_at <= now() then
    raise exception 'That invite is no longer valid. Ask the patient to invite again.';
  end if;
  if not public.is_team_member(v_invite.team_id) then
    raise exception 'You are not a member of that team.';
  end if;
  if v_invite.invite_code <> trim(coalesce(p_code, '')) then
    raise exception 'That invite code does not match. Check the 6-digit code with the patient.';
  end if;
  if p_staff is null or array_length(p_staff, 1) is null then
    raise exception 'Choose at least one nurse to assign.';
  end if;
  foreach v_staff in array p_staff loop
    if not exists (select 1 from public.team_staff
                   where team_id = v_invite.team_id and staff_id = v_staff) then
      raise exception 'A chosen nurse is not a member of this team.';
    end if;
  end loop;

  insert into public.team_access (patient_id, team_id, status, granted_at, revoked_at)
  values (v_invite.patient_id, v_invite.team_id, 'active', now(), null)
  on conflict (patient_id, team_id)
    do update set status = 'active', granted_at = now(), revoked_at = null;
  foreach v_staff in array p_staff loop
    insert into public.caseload_assignments (staff_id, patient_id, team_id)
    values (v_staff, v_invite.patient_id, v_invite.team_id)
    on conflict do nothing;
  end loop;
  update public.invites set status = 'accepted', accepted_at = now()
   where id = v_invite.id;
  insert into public.notifications (patient_id, type, title, body, payload)
  values (v_invite.patient_id, 'team_accepted', 'Your team accepted your invite',
          'Your diabetes team now has full access, including settings. ' ||
          'You can remove access at any time in Who has access.',
          jsonb_build_object('team_id', v_invite.team_id));
  insert into public.audit_events (actor_id, patient_id, action, detail)
  values (auth.uid(), v_invite.patient_id, 'invite_accepted',
          jsonb_build_object('team_id', v_invite.team_id,
                             'assigned_staff', to_jsonb(p_staff)));
end $$;

create or replace function public.revoke_team(p_team uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_patient uuid := public.my_patient_id();
begin
  if v_patient is null then raise exception 'Only a patient account can remove team access.'; end if;
  update public.team_access set status = 'revoked', revoked_at = now()
   where patient_id = v_patient and team_id = p_team and status = 'active';
  update public.caseload_assignments set removed_at = now()
   where patient_id = v_patient and team_id = p_team and removed_at is null;
  update public.invites set status = 'revoked'
   where patient_id = v_patient and team_id = p_team and status = 'pending';
  insert into public.audit_events (actor_id, patient_id, action, detail)
  values (auth.uid(), v_patient, 'team_access_revoked',
          jsonb_build_object('team_id', p_team));
end $$;

create or replace function public.mark_notification_seen(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.notifications set seen_at = now()
   where id = p_id and patient_id = public.my_patient_id() and seen_at is null;
end $$;

grant execute on function public.change_settings(uuid, jsonb, text),
  public.revert_settings(uuid, uuid, text),
  public.invite_team(uuid, boolean),
  public.accept_invite(uuid, text, uuid[]),
  public.revoke_team(uuid),
  public.mark_notification_seen(uuid)
to authenticated;
revoke execute on function public.change_settings(uuid, jsonb, text),
  public.revert_settings(uuid, uuid, text),
  public.invite_team(uuid, boolean),
  public.accept_invite(uuid, text, uuid[]),
  public.revoke_team(uuid),
  public.mark_notification_seen(uuid)
from anon, public;

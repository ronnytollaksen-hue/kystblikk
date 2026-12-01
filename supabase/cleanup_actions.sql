-- Kystblikk: central storage and server-side attempt lock for Ryddeaksjoner
-- Run in the Supabase SQL editor before deploying the Edge Function.
-- The four-digit PIN is an Edge Function secret and must never be placed here.

begin;

create table if not exists public.cleanup_actions (
  id uuid primary key default gen_random_uuid(),
  action_date date not null,
  place_name text not null check (char_length(place_name) between 1 and 120),
  weight_tonnes numeric(12,3) not null check (weight_tonnes > 0 and weight_tonnes <= 10000),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  created_at timestamptz not null default now()
);

-- Safe upgrade path for a table created by an earlier Kystblikk package.
-- Existing rows may remain without coordinates, but every new registration is
-- rejected by the Edge Function unless both coordinates are valid.
alter table public.cleanup_actions add column if not exists latitude double precision;
alter table public.cleanup_actions add column if not exists longitude double precision;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'cleanup_actions_latitude_check') then
    alter table public.cleanup_actions add constraint cleanup_actions_latitude_check check (latitude between -90 and 90) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'cleanup_actions_longitude_check') then
    alter table public.cleanup_actions add constraint cleanup_actions_longitude_check check (longitude between -180 and 180) not valid;
  end if;
end $$;

create table if not exists public.cleanup_pin_attempts (
  client_hash text primary key,
  failed_count integer not null default 0 check (failed_count >= 0),
  first_failed_at timestamptz not null default now(),
  last_failed_at timestamptz not null default now(),
  blocked_until timestamptz
);

create index if not exists cleanup_actions_date_idx on public.cleanup_actions (action_date desc);
create index if not exists cleanup_pin_attempts_blocked_idx on public.cleanup_pin_attempts (blocked_until);

alter table public.cleanup_actions enable row level security;
alter table public.cleanup_pin_attempts enable row level security;

-- Browser roles receive no raw table access. The Edge Function uses service_role.
revoke all on public.cleanup_actions from anon, authenticated;
revoke all on public.cleanup_pin_attempts from anon, authenticated;

create or replace function public.cleanup_pin_status(p_client_hash text)
returns timestamptz
language sql
stable
security definer
set search_path = public
as $$
  select blocked_until
  from public.cleanup_pin_attempts
  where client_hash = p_client_hash;
$$;

create or replace function public.cleanup_record_pin_failure(p_client_hash text)
returns table (failed_count integer, blocked_until timestamptz)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  insert into public.cleanup_pin_attempts as attempts
    (client_hash, failed_count, first_failed_at, last_failed_at, blocked_until)
  values
    (p_client_hash, 1, now(), now(), null)
  on conflict (client_hash) do update set
    failed_count = case
      when attempts.first_failed_at < now() - interval '15 minutes' then 1
      else attempts.failed_count + 1
    end,
    first_failed_at = case
      when attempts.first_failed_at < now() - interval '15 minutes' then now()
      else attempts.first_failed_at
    end,
    last_failed_at = now(),
    blocked_until = case
      when (case
        when attempts.first_failed_at < now() - interval '15 minutes' then 1
        else attempts.failed_count + 1
      end) >= 5 then now() + interval '15 minutes'
      else null
    end
  returning attempts.failed_count, attempts.blocked_until;
end;
$$;

create or replace function public.cleanup_clear_pin_failures(p_client_hash text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.cleanup_pin_attempts where client_hash = p_client_hash;
$$;

revoke all on function public.cleanup_pin_status(text) from public;
revoke all on function public.cleanup_record_pin_failure(text) from public;
revoke all on function public.cleanup_clear_pin_failures(text) from public;
grant execute on function public.cleanup_pin_status(text) to service_role;
grant execute on function public.cleanup_record_pin_failure(text) to service_role;
grant execute on function public.cleanup_clear_pin_failures(text) to service_role;

create or replace function public.cleanup_public_summary()
returns table (
  scope text,
  summary_year integer,
  total_weight_tonnes numeric
)
language sql
stable
security definer
set search_path = public
as $$
  select
    'current_year'::text,
    extract(year from current_date)::integer,
    coalesce(sum(weight_tonnes), 0)::numeric
  from public.cleanup_actions
  where action_date >= date_trunc('year', current_date)::date
    and action_date < (date_trunc('year', current_date) + interval '1 year')::date
  union all
  select
    'all_years'::text,
    null::integer,
    coalesce(sum(weight_tonnes), 0)::numeric
  from public.cleanup_actions;
$$;

revoke all on function public.cleanup_public_summary() from public;
grant execute on function public.cleanup_public_summary() to anon, authenticated;

-- Deliberately exposes only the fields needed by the public Ryddeaksjoner map.
-- Direct table access remains revoked, so created_at and internal metadata stay private.
create or replace function public.cleanup_public_actions()
returns table (
  id uuid,
  action_date date,
  place_name text,
  weight_tonnes numeric,
  latitude double precision,
  longitude double precision
)
language sql
stable
security definer
set search_path = public
as $$
  select id, action_date, place_name, weight_tonnes, latitude, longitude
  from public.cleanup_actions
  where latitude is not null and longitude is not null
  order by action_date desc, id;
$$;

revoke all on function public.cleanup_public_actions() from public;
grant execute on function public.cleanup_public_actions() to anon, authenticated;

commit;

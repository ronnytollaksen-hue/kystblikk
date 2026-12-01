-- Kystblikk: central storage and server-side attempt lock for Ryddeaksjoner
-- Run in the Supabase SQL editor before deploying the Edge Function.
-- The four-digit PIN is an Edge Function secret and must never be placed here.

begin;

create table if not exists public.cleanup_actions (
  id uuid primary key default gen_random_uuid(),
  action_date date not null,
  place_name text not null check (char_length(place_name) between 1 and 120),
  weight_tonnes numeric(12,3) not null check (weight_tonnes > 0 and weight_tonnes <= 10000),
  created_at timestamptz not null default now()
);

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

commit;

-- Additive migration: it does not alter or delete existing Kystblikk tables.
create extension if not exists pgcrypto;

create table if not exists public.fiskeridir_gear_imports (
  id uuid primary key default gen_random_uuid(),
  payload_sha256 text not null unique,
  source_updated_at date,
  downloaded_at timestamptz not null,
  full_file_rows integer not null check (full_file_rows > 0),
  ksdk_unique_history integer not null check (ksdk_unique_history > 0),
  ksdk_historical_items integer not null check (ksdk_historical_items >= 330),
  ksdk_current_year_items integer not null check (ksdk_current_year_items >= 0),
  current_year integer not null check (current_year between 2021 and 2100),
  created_at timestamptz not null default now()
);

create table if not exists public.fiskeridir_gear_findings (
  source_id text primary key,
  found_at date not null,
  found_year integer generated always as (extract(year from found_at)::integer) stored,
  club_name text not null,
  gear_type text not null,
  category text not null check (category in ('small_pots','large_pots','lines','nets','fyke_nets','other')),
  quantity integer not null check (quantity > 0),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  raw_payload jsonb not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  last_import_id uuid not null references public.fiskeridir_gear_imports(id) on delete restrict
);

create index if not exists fiskeridir_gear_findings_found_at_idx
  on public.fiskeridir_gear_findings(found_at);

alter table public.fiskeridir_gear_imports enable row level security;
alter table public.fiskeridir_gear_findings enable row level security;

-- All historical findings for the map.
create or replace view public.ksdk_gear_map as
select source_id, found_at, found_year, gear_type, category, quantity, latitude, longitude
from public.fiskeridir_gear_findings
order by found_at desc, source_id;

-- Only the current calendar year's count for the main page.
create or replace view public.ksdk_gear_current_year as
select extract(year from current_date)::integer as year, coalesce(sum(quantity), 0)::integer as total
from public.fiskeridir_gear_findings
where found_year = extract(year from current_date)::integer;

-- One RPC call = one transaction. Missing source rows are never deleted.
create or replace function public.promote_fiskeridir_gear_import(
  p_payload jsonb,
  p_sha256 text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_import_id uuid;
  v_expected integer;
  v_inserted integer;
begin
  if jsonb_typeof(p_payload->'findings') <> 'array' then
    raise exception 'payload.findings must be an array';
  end if;

  v_expected := jsonb_array_length(p_payload->'findings');
  if v_expected < 1 then
    raise exception 'refusing empty KSDK payload';
  end if;
  if (p_payload->'summary'->>'ksdk_historical_items')::integer < 330 then
    raise exception 'refusing partial KSDK payload: % historical items',
      (p_payload->'summary'->>'ksdk_historical_items')::integer;
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_payload->'findings') as x(source_id text)
    group by x.source_id having count(*) > 1
  ) then
    raise exception 'payload contains duplicate source_id values';
  end if;

  insert into public.fiskeridir_gear_imports (
    payload_sha256, source_updated_at, downloaded_at, full_file_rows,
    ksdk_unique_history, ksdk_historical_items, ksdk_current_year_items, current_year
  ) values (
    p_sha256,
    nullif(p_payload->>'source_updated_at','')::date,
    (p_payload->>'downloaded_at')::timestamptz,
    (p_payload->'summary'->>'full_file_rows')::integer,
    (p_payload->'summary'->>'ksdk_unique_history')::integer,
    (p_payload->'summary'->>'ksdk_historical_items')::integer,
    (p_payload->'summary'->>'ksdk_current_year_items')::integer,
    (p_payload->'summary'->>'current_year')::integer
  )
  on conflict (payload_sha256) do update set payload_sha256 = excluded.payload_sha256
  returning id into v_import_id;

  insert into public.fiskeridir_gear_findings (
    source_id, found_at, club_name, gear_type, category, quantity,
    latitude, longitude, raw_payload, last_seen_at, last_import_id
  )
  select
    x.source_id, x.found_date::date, x.club_name, x.gear_type, x.category, x.quantity,
    x.latitude, x.longitude, x.raw_payload, now(), v_import_id
  from jsonb_to_recordset(p_payload->'findings') as x(
    source_id text, found_date text, found_year integer, club_name text,
    gear_type text, category text, quantity integer, latitude double precision,
    longitude double precision, raw_payload jsonb
  )
  on conflict (source_id) do update set
    found_at = excluded.found_at,
    club_name = excluded.club_name,
    gear_type = excluded.gear_type,
    category = excluded.category,
    quantity = excluded.quantity,
    latitude = excluded.latitude,
    longitude = excluded.longitude,
    raw_payload = excluded.raw_payload,
    last_seen_at = now(),
    last_import_id = v_import_id;

  get diagnostics v_inserted = row_count;
  if v_inserted <> v_expected then
    raise exception 'upsert count mismatch: expected %, got %', v_expected, v_inserted;
  end if;

  return v_import_id;
end;
$$;

revoke all on function public.promote_fiskeridir_gear_import(jsonb,text) from public, anon, authenticated;
grant execute on function public.promote_fiskeridir_gear_import(jsonb,text) to service_role;

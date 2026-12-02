-- Kystblikk: alle funne reiskap med posisjon fra Fiskeridirektoratets Tableau
-- (Tapte og funne reiskap -> Reiskap i kart, År = Alle): én rad per funn, alle klubber.
-- Skrives hver natt av .github/workflows/hent-funne-reiskap.yml: radene lastes opp i biter til
-- fiskeridir_gear_finds_staging (stage_fiskeridir_gear_finds) og byttes inn i én transaksjon
-- (promote_fiskeridir_gear_finds). Alle kan lese. Filen er idempotent og additiv: den endrer ikke
-- eksisterende Kystblikk-tabeller (heller ikke fiskeridir_gear_findings fra 001).

-- Ett funn. id er Fiskeridirektoratets ID. Tider i Tableau er norsk lokal tid og lagres som
-- timestamptz (Europe/Oslo). category følger fiskeridir_club_gear_counts: Teine deles på
-- størrelse (small_pots / large_pots), Line = lines, Garn = nets, Ruse = fyke_nets, Anna = other.
create table if not exists public.fiskeridir_gear_finds (
  id uuid primary key,
  found_at timestamptz not null,
  found_year integer not null check (found_year between 2000 and 2100),
  club_name text,
  gear_group text not null,
  category text check (category in ('small_pots', 'large_pots', 'lines', 'nets', 'fyke_nets', 'other')),
  tool_type text,
  lobster_trap_type text,
  lobster_trap_size text,
  growth text,
  seabed_conditions text,
  seabed_landscape text,
  location_name text,
  depth_m integer,
  rope_m integer,
  rope_connected_to_buoy boolean,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  source_created_at timestamptz,
  source_updated_at timestamptz,
  first_seen_at timestamptz not null default now(),
  updated_at timestamptz not null default now() -- sist en verdi endret seg
);

create index if not exists fiskeridir_gear_finds_found_year_idx on public.fiskeridir_gear_finds (found_year);
create index if not exists fiskeridir_gear_finds_club_name_idx on public.fiskeridir_gear_finds (club_name);

-- Mellomlager for opplasting i biter. Tømmes av promote; rester fra avbrutte kjøringer slettes
-- etter ett døgn.
create table if not exists public.fiskeridir_gear_finds_staging (
  import_id uuid not null,
  row jsonb not null,
  staged_at timestamptz not null default now()
);
create index if not exists fiskeridir_gear_finds_staging_import_idx on public.fiskeridir_gear_finds_staging (import_id);

-- Én rad per kjøring, også når ingenting endret seg.
create table if not exists public.fiskeridir_gear_finds_imports (
  id uuid primary key,
  fetched_at timestamptz not null default now(),
  source text not null,
  rows_received integer not null check (rows_received > 0),
  rows_changed integer not null check (rows_changed >= 0),
  rows_deleted integer not null check (rows_deleted >= 0)
);

alter table public.fiskeridir_gear_finds enable row level security;
alter table public.fiskeridir_gear_finds_staging enable row level security;
alter table public.fiskeridir_gear_finds_imports enable row level security;

revoke all on public.fiskeridir_gear_finds, public.fiskeridir_gear_finds_staging, public.fiskeridir_gear_finds_imports from anon, authenticated;
grant select on public.fiskeridir_gear_finds, public.fiskeridir_gear_finds_imports to anon, authenticated;

drop policy if exists "Alle kan lese funne reiskap" on public.fiskeridir_gear_finds;
create policy "Alle kan lese funne reiskap"
on public.fiskeridir_gear_finds for select to anon, authenticated using (true);

drop policy if exists "Alle kan lese hentinger av funne reiskap med posisjon" on public.fiskeridir_gear_finds_imports;
create policy "Alle kan lese hentinger av funne reiskap med posisjon"
on public.fiskeridir_gear_finds_imports for select to anon, authenticated using (true);

grant usage on schema public to service_role;
grant select on public.fiskeridir_gear_finds, public.fiskeridir_gear_finds_imports to service_role;

-- Legger én bit rader i mellomlageret. p_rows: [{id, found_at, club_name, …}] som
-- getFunneReiskapKart() i scripts/fiskeridir-funne-reiskap.mjs gir dem.
create or replace function public.stage_fiskeridir_gear_finds(p_import_id uuid, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'p_rows must be a non-empty array';
  end if;
  insert into fiskeridir_gear_finds_staging (import_id, row)
  select p_import_id, r from jsonb_array_elements(p_rows) as r;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Bytter inn alle radene for p_import_id i én transaksjon: nye settes inn, endrede oppdateres
-- (updated_at bare ved faktisk endring), og funn som ikke lenger finnes i Tableau slettes.
-- p_expected må være antallet rader kjøringen lastet opp, ellers avbrytes alt.
create or replace function public.promote_fiskeridir_gear_finds(p_import_id uuid, p_source text, p_expected integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_received integer;
  v_changed integer;
  v_deleted integer;
begin
  delete from fiskeridir_gear_finds_staging where staged_at < now() - interval '1 day';

  create temporary table incoming on commit drop as
  select (r->>'id')::uuid as id,
         ((r->>'found_at')::timestamp at time zone 'Europe/Oslo') as found_at,
         extract(year from (r->>'found_at')::timestamp)::integer as found_year,
         r->>'club_name' as club_name,
         r->>'gear_group' as gear_group,
         r->>'category' as category,
         r->>'tool_type' as tool_type,
         r->>'lobster_trap_type' as lobster_trap_type,
         r->>'lobster_trap_size' as lobster_trap_size,
         r->>'growth' as growth,
         r->>'seabed_conditions' as seabed_conditions,
         r->>'seabed_landscape' as seabed_landscape,
         r->>'location_name' as location_name,
         (r->>'depth_m')::integer as depth_m,
         (r->>'rope_m')::integer as rope_m,
         (r->>'rope_connected_to_buoy')::boolean as rope_connected_to_buoy,
         (r->>'latitude')::double precision as latitude,
         (r->>'longitude')::double precision as longitude,
         ((r->>'source_created_at')::timestamp at time zone 'Europe/Oslo') as source_created_at,
         ((r->>'source_updated_at')::timestamp at time zone 'Europe/Oslo') as source_updated_at
  from (select row as r from fiskeridir_gear_finds_staging where import_id = p_import_id) s;
  v_received := (select count(*) from incoming);

  if v_received = 0 or v_received <> p_expected then
    raise exception 'staged % rows for import %, expected %', v_received, p_import_id, p_expected;
  end if;
  if exists (select 1 from incoming group by id having count(*) > 1) then
    raise exception 'duplicate id in import %', p_import_id;
  end if;

  delete from fiskeridir_gear_finds f
  where not exists (select 1 from incoming i where i.id = f.id);
  get diagnostics v_deleted = row_count;

  insert into fiskeridir_gear_finds as f (
    id, found_at, found_year, club_name, gear_group, category, tool_type, lobster_trap_type,
    lobster_trap_size, growth, seabed_conditions, seabed_landscape, location_name, depth_m, rope_m,
    rope_connected_to_buoy, latitude, longitude, source_created_at, source_updated_at)
  select id, found_at, found_year, club_name, gear_group, category, tool_type, lobster_trap_type,
    lobster_trap_size, growth, seabed_conditions, seabed_landscape, location_name, depth_m, rope_m,
    rope_connected_to_buoy, latitude, longitude, source_created_at, source_updated_at
  from incoming
  on conflict (id) do update set
    found_at = excluded.found_at,
    found_year = excluded.found_year,
    club_name = excluded.club_name,
    gear_group = excluded.gear_group,
    category = excluded.category,
    tool_type = excluded.tool_type,
    lobster_trap_type = excluded.lobster_trap_type,
    lobster_trap_size = excluded.lobster_trap_size,
    growth = excluded.growth,
    seabed_conditions = excluded.seabed_conditions,
    seabed_landscape = excluded.seabed_landscape,
    location_name = excluded.location_name,
    depth_m = excluded.depth_m,
    rope_m = excluded.rope_m,
    rope_connected_to_buoy = excluded.rope_connected_to_buoy,
    latitude = excluded.latitude,
    longitude = excluded.longitude,
    source_created_at = excluded.source_created_at,
    source_updated_at = excluded.source_updated_at,
    updated_at = now()
  where (f.found_at, f.club_name, f.gear_group, f.category, f.tool_type, f.lobster_trap_type,
         f.lobster_trap_size, f.growth, f.seabed_conditions, f.seabed_landscape, f.location_name,
         f.depth_m, f.rope_m, f.rope_connected_to_buoy, f.latitude, f.longitude,
         f.source_created_at, f.source_updated_at)
    is distinct from
        (excluded.found_at, excluded.club_name, excluded.gear_group, excluded.category,
         excluded.tool_type, excluded.lobster_trap_type, excluded.lobster_trap_size, excluded.growth,
         excluded.seabed_conditions, excluded.seabed_landscape, excluded.location_name,
         excluded.depth_m, excluded.rope_m, excluded.rope_connected_to_buoy, excluded.latitude,
         excluded.longitude, excluded.source_created_at, excluded.source_updated_at);
  get diagnostics v_changed = row_count;

  delete from fiskeridir_gear_finds_staging where import_id = p_import_id;

  insert into fiskeridir_gear_finds_imports (id, source, rows_received, rows_changed, rows_deleted)
  values (p_import_id, p_source, v_received, v_changed, v_deleted);

  return jsonb_build_object('import_id', p_import_id, 'received', v_received,
                            'changed', v_changed, 'deleted', v_deleted);
end;
$$;

revoke all on function public.stage_fiskeridir_gear_finds(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.promote_fiskeridir_gear_finds(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.stage_fiskeridir_gear_finds(uuid, jsonb) to service_role;
grant execute on function public.promote_fiskeridir_gear_finds(uuid, text, integer) to service_role;

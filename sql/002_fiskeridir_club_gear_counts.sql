-- Kystblikk: antall funne reiskap per dykkarklubb, reiskapstype og år fra Fiskeridirektoratets
-- Tableau (Tapte og funne reiskap -> Funne reiskap -> Funnet redskap (tabell)).
-- Skrives hver natt av .github/workflows/hent-funne-reiskap.yml via
-- replace_fiskeridir_club_gear_counts. Alle kan lese. Filen er idempotent og additiv:
-- den endrer ikke eksisterende Kystblikk-tabeller.

-- Én rad per år og klubb. year er '2021' … '2026' eller 'Alle' ("Alle" er ikke summen av
-- årene; den har også funn utenfor dem). Tom celle i Tableau lagres som 0.
-- Kategoriene følger fiskeridir_gear_findings.category: Liten teine = small_pots,
-- Stor teine = large_pots, Line = lines, Garn = nets, Ruse = fyke_nets, Anna = other.
create table if not exists public.fiskeridir_club_gear_counts (
  year text not null check (year ~ '^[0-9]{4}$' or year = 'Alle'),
  club_name text not null check (char_length(club_name) between 1 and 200),
  small_pots integer not null default 0 check (small_pots >= 0),
  large_pots integer not null default 0 check (large_pots >= 0),
  lines integer not null default 0 check (lines >= 0),
  nets integer not null default 0 check (nets >= 0),
  fyke_nets integer not null default 0 check (fyke_nets >= 0),
  other integer not null default 0 check (other >= 0),
  total integer not null check (total > 0),
  first_seen_at timestamptz not null default now(),
  updated_at timestamptz not null default now(), -- sist tallene endret seg
  primary key (year, club_name),
  check (total = small_pots + large_pots + lines + nets + fyke_nets + other)
);

-- Én rad per kjøring, også når ingenting endret seg: viser når tallene sist ble hentet.
create table if not exists public.fiskeridir_club_gear_count_imports (
  id uuid primary key default gen_random_uuid(),
  fetched_at timestamptz not null default now(),
  source text not null,
  year_totals jsonb not null,
  rows_received integer not null check (rows_received > 0),
  rows_changed integer not null check (rows_changed >= 0),
  rows_deleted integer not null check (rows_deleted >= 0)
);

alter table public.fiskeridir_club_gear_counts enable row level security;
alter table public.fiskeridir_club_gear_count_imports enable row level security;

revoke all on public.fiskeridir_club_gear_counts, public.fiskeridir_club_gear_count_imports from anon, authenticated;
grant select on public.fiskeridir_club_gear_counts, public.fiskeridir_club_gear_count_imports to anon, authenticated;

drop policy if exists "Alle kan lese antall funne reiskap" on public.fiskeridir_club_gear_counts;
create policy "Alle kan lese antall funne reiskap"
on public.fiskeridir_club_gear_counts for select to anon, authenticated using (true);

drop policy if exists "Alle kan lese hentinger av funne reiskap" on public.fiskeridir_club_gear_count_imports;
create policy "Alle kan lese hentinger av funne reiskap"
on public.fiskeridir_club_gear_count_imports for select to anon, authenticated using (true);

grant usage on schema public to service_role;
grant select on public.fiskeridir_club_gear_counts, public.fiskeridir_club_gear_count_imports to service_role;

-- Erstatter tallene for årene i p_rows atomisk: nye rader settes inn, endrede oppdateres
-- (updated_at bare når tallene faktisk endres), og klubber som ikke lenger er med for et
-- år slettes. År som ikke er med i p_rows røres ikke.
-- p_rows: [{year, club_name, small_pots, large_pots, lines, nets, fyke_nets, other, total}]
create or replace function public.replace_fiskeridir_club_gear_counts(p_rows jsonb, p_source text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_received integer;
  v_changed integer;
  v_deleted integer;
  v_import_id uuid;
  v_year_totals jsonb;
begin
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'p_rows must be a non-empty array';
  end if;

  create temporary table incoming on commit drop as
  select r.year, r.club_name,
         coalesce(r.small_pots, 0) as small_pots, coalesce(r.large_pots, 0) as large_pots,
         coalesce(r.lines, 0) as lines, coalesce(r.nets, 0) as nets,
         coalesce(r.fyke_nets, 0) as fyke_nets, coalesce(r.other, 0) as other, r.total
  from jsonb_to_recordset(p_rows) as r(
    year text, club_name text, small_pots integer, large_pots integer, lines integer,
    nets integer, fyke_nets integer, other integer, total integer);
  v_received := (select count(*) from incoming);

  if exists (select 1 from incoming group by year, club_name having count(*) > 1) then
    raise exception 'duplicate (year, club_name) in p_rows';
  end if;

  delete from fiskeridir_club_gear_counts c
  where c.year in (select distinct year from incoming)
    and not exists (select 1 from incoming i where i.year = c.year and i.club_name = c.club_name);
  get diagnostics v_deleted = row_count;

  insert into fiskeridir_club_gear_counts as c
    (year, club_name, small_pots, large_pots, lines, nets, fyke_nets, other, total)
  select year, club_name, small_pots, large_pots, lines, nets, fyke_nets, other, total from incoming
  on conflict (year, club_name) do update set
    small_pots = excluded.small_pots,
    large_pots = excluded.large_pots,
    lines = excluded.lines,
    nets = excluded.nets,
    fyke_nets = excluded.fyke_nets,
    other = excluded.other,
    total = excluded.total,
    updated_at = now()
  where (c.small_pots, c.large_pots, c.lines, c.nets, c.fyke_nets, c.other, c.total)
    is distinct from (excluded.small_pots, excluded.large_pots, excluded.lines, excluded.nets,
                      excluded.fyke_nets, excluded.other, excluded.total);
  get diagnostics v_changed = row_count;

  select jsonb_object_agg(year, total) into v_year_totals
  from (select year, sum(total)::integer as total from incoming group by year) t;

  insert into fiskeridir_club_gear_count_imports (source, year_totals, rows_received, rows_changed, rows_deleted)
  values (p_source, v_year_totals, v_received, v_changed, v_deleted)
  returning id into v_import_id;

  return jsonb_build_object('import_id', v_import_id, 'received', v_received,
                            'changed', v_changed, 'deleted', v_deleted, 'year_totals', v_year_totals);
end;
$$;

revoke all on function public.replace_fiskeridir_club_gear_counts(jsonb, text) from public, anon, authenticated;
grant execute on function public.replace_fiskeridir_club_gear_counts(jsonb, text) to service_role;

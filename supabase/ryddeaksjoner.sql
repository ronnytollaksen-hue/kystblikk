-- Kystblikk: eksisterende Supabase-oppsett for ryddeaksjoner.
-- Filen er idempotent og dokumenterer tabell, offentlig lesing og PIN-sperre.

create table if not exists public.ryddeaksjoner (
  id uuid primary key default gen_random_uuid(),
  dato date not null,
  sted text not null check (char_length(sted) between 1 and 120),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  tonn numeric(10,3) not null check (tonn >= 0 and tonn <= 10000),
  created_at timestamptz default now()
);

alter table public.ryddeaksjoner enable row level security;
grant select on public.ryddeaksjoner to anon;
drop policy if exists "Alle kan lese ryddeaksjoner" on public.ryddeaksjoner;
create policy "Alle kan lese ryddeaksjoner"
on public.ryddeaksjoner for select to anon using (true);

grant usage on schema public to service_role;
grant select, insert on table public.ryddeaksjoner to service_role;

create table if not exists public.ryddeaksjon_pin_forsok (
  client_key text primary key,
  failed_count integer not null default 0,
  window_start timestamptz not null default now(),
  locked_until timestamptz
);

alter table public.ryddeaksjon_pin_forsok enable row level security;
revoke all on public.ryddeaksjon_pin_forsok from public, anon, authenticated;

create or replace function public.sjekk_pin_grense(
  p_client_key text,
  p_pin_riktig boolean
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
  v_locked timestamptz;
  v_start timestamptz;
begin
  if p_client_key is null or length(p_client_key) < 16 or length(p_client_key) > 128 then
    return false;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_client_key, 0));

  select failed_count, locked_until, window_start
  into v_count, v_locked, v_start
  from public.ryddeaksjon_pin_forsok
  where client_key = p_client_key
  for update;

  if v_locked > now() then return false; end if;
  if v_count is null or v_start < now() - interval '15 minutes' then v_count := 0; end if;

  if p_pin_riktig then
    delete from public.ryddeaksjon_pin_forsok where client_key = p_client_key;
    return true;
  end if;

  v_count := v_count + 1;
  insert into public.ryddeaksjon_pin_forsok
    (client_key, failed_count, window_start, locked_until)
  values (
    p_client_key,
    v_count,
    now(),
    case when v_count >= 5 then now() + interval '15 minutes' else null end
  )
  on conflict (client_key) do update set
    failed_count = excluded.failed_count,
    window_start = case
      when public.ryddeaksjon_pin_forsok.window_start < now() - interval '15 minutes' then now()
      else public.ryddeaksjon_pin_forsok.window_start
    end,
    locked_until = excluded.locked_until;

  return false;
end;
$$;

revoke all on function public.sjekk_pin_grense(text, boolean) from public, anon, authenticated;
grant execute on function public.sjekk_pin_grense(text, boolean) to service_role;

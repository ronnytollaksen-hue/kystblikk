-- Personlige dykkesteder synkronisert mellom enheter via Supabase Auth.
-- Row Level Security sikrer at en bruker bare kan lese og endre sine egne steder.

create table if not exists public.saved_places (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  note text not null default '' check (char_length(note) <= 240),
  saved_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists saved_places_user_saved_at_idx
  on public.saved_places (user_id, saved_at desc);

alter table public.saved_places enable row level security;
revoke all on public.saved_places from anon, authenticated;
grant select, insert, update, delete on public.saved_places to authenticated;

drop policy if exists "Brukere kan lese egne steder" on public.saved_places;
create policy "Brukere kan lese egne steder"
on public.saved_places for select to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "Brukere kan lagre egne steder" on public.saved_places;
create policy "Brukere kan lagre egne steder"
on public.saved_places for insert to authenticated
with check ((select auth.uid()) = user_id);

drop policy if exists "Brukere kan endre egne steder" on public.saved_places;
create policy "Brukere kan endre egne steder"
on public.saved_places for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists "Brukere kan slette egne steder" on public.saved_places;
create policy "Brukere kan slette egne steder"
on public.saved_places for delete to authenticated
using ((select auth.uid()) = user_id);

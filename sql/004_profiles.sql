-- Kystblikk: brukerprofiler for innlogging (Facebook og andre leverandører i Supabase Auth).
-- Én profil per bruker i auth.users. Profilen lages automatisk første gang brukeren logger inn,
-- med navn og bilde fra leverandøren, og brukeren kan selv endre den på profil.html.
-- Hver bruker kan bare lese og endre sin egen profil. Filen er idempotent og additiv.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 80),
  avatar_url text check (avatar_url ~ '^https://' and char_length(avatar_url) <= 1000),
  dive_club text check (char_length(dive_club) <= 120),
  home_area text check (char_length(home_area) <= 120),
  bio text check (char_length(bio) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Brukeren kan bare skrive tekstfeltene; id, created_at og updated_at styres av databasen.
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant insert (id, display_name, avatar_url, dive_club, home_area, bio) on public.profiles to authenticated;
grant update (display_name, avatar_url, dive_club, home_area, bio) on public.profiles to authenticated;

drop policy if exists "Brukere kan lese sin egen profil" on public.profiles;
create policy "Brukere kan lese sin egen profil"
on public.profiles for select to authenticated using ((select auth.uid()) = id);

drop policy if exists "Brukere kan opprette sin egen profil" on public.profiles;
create policy "Brukere kan opprette sin egen profil"
on public.profiles for insert to authenticated with check ((select auth.uid()) = id);

drop policy if exists "Brukere kan endre sin egen profil" on public.profiles;
create policy "Brukere kan endre sin egen profil"
on public.profiles for update to authenticated
using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- Ny bruker i auth.users -> profil med navn og bilde fra leverandøren (Facebook: name/full_name,
-- picture/avatar_url). Bilde-URL som ikke er https, hoppes over.
create or replace function public.handle_new_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_avatar text := coalesce(new.raw_user_meta_data->>'avatar_url', new.raw_user_meta_data->>'picture');
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name'), 80),
    case when v_avatar ~ '^https://' and char_length(v_avatar) <= 1000 then v_avatar end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_user_profile() from public, anon, authenticated;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
after insert on auth.users
for each row execute function public.handle_new_user_profile();

create or replace function public.touch_profile_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists profiles_touch_updated_at on public.profiles;
create trigger profiles_touch_updated_at
before update on public.profiles
for each row execute function public.touch_profile_updated_at();

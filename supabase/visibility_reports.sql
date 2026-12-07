-- Sikt observations reported by Kystblikk divers.
-- Run once in the Supabase SQL Editor to enable shared reports.

begin;

create table if not exists public.visibility_reports (
  id uuid primary key default gen_random_uuid(),
  latitude double precision not null check (latitude between 55 and 63),
  longitude double precision not null check (longitude between 3 and 8),
  visibility_m numeric(5,1) not null check (visibility_m between 0 and 100),
  depth_m numeric(5,1) check (depth_m between 0 and 150),
  conditions text not null check (conditions in ('clear', 'algae', 'runoff', 'stirred', 'unknown')),
  observed_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists visibility_reports_observed_at_idx
  on public.visibility_reports (observed_at desc);

alter table public.visibility_reports enable row level security;

revoke all on public.visibility_reports from public, anon, authenticated;
grant select on public.visibility_reports to anon, authenticated;
grant insert (latitude, longitude, visibility_m, depth_m, conditions, observed_at)
  on public.visibility_reports to anon, authenticated;

drop policy if exists "Public can read visibility reports" on public.visibility_reports;
create policy "Public can read visibility reports"
  on public.visibility_reports for select to anon, authenticated
  using (true);

drop policy if exists "Public can submit recent visibility reports" on public.visibility_reports;
create policy "Public can submit recent visibility reports"
  on public.visibility_reports for insert to anon, authenticated
  with check (
    latitude between 55 and 63
    and longitude between 3 and 8
    and visibility_m between 0 and 100
    and (depth_m is null or depth_m between 0 and 150)
    and conditions in ('clear', 'algae', 'runoff', 'stirred', 'unknown')
    and observed_at >= now() - interval '7 days'
    and observed_at <= now() + interval '5 minutes'
  );

commit;

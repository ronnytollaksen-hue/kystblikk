-- Kystblikk: la en innlogget bruker slette sin egen konto (slett-data.html).
-- Sletter raden i auth.users; profilen i public.profiles og innloggingskoblingene (auth.identities,
-- økter) slettes med den. Kan bare slette kontoen til den som kaller. Filen er idempotent.

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'not signed in';
  end if;
  delete from auth.users where id = v_user;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

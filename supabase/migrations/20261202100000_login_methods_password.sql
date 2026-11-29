-- =====================================================================
-- login_methods(email): also counts a password set later.
--
-- Someone who signed up with Google can now add a password ("forgot
-- password" or the password page). Supabase keeps that password on the
-- user itself without adding an "email" sign-in record, so the old version
-- (which only looked at the sign-in records) kept saying "Google only" —
-- and a wrong password showed "this account uses Google".
-- Now: "email" is in the list whenever the account has a password.
-- Same name, arguments and permissions; run once in the SQL Editor.
-- =====================================================================

create or replace function public.login_methods(p_email text)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select array(
    select m.method
    from (
      select i.provider as method
      from auth.identities i
      where i.user_id = u.id
      union
      select 'email'
      where coalesce(u.encrypted_password, '') <> ''
    ) m
    order by m.method
  )
  from auth.users u
  where lower(u.email) = lower(trim(p_email))
  limit 1;
$$;

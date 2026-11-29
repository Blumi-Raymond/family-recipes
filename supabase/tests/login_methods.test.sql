-- login_methods(): how an email can log in (fresh database, see README;
-- ends with "login methods ok")
\set ON_ERROR_STOP 1
insert into auth.users (id, email, encrypted_password) values
  ('00000000-0000-0000-0000-0000000000a1', 'google@x.com', null),     -- Google only
  ('00000000-0000-0000-0000-0000000000a2', 'both@x.com', '$2a$10$h'), -- Google + password added later
  ('00000000-0000-0000-0000-0000000000a3', 'mail@x.com', '$2a$10$h'), -- signed up with a password
  ('00000000-0000-0000-0000-0000000000a4', 'empty@x.com', '');         -- empty password = none
insert into auth.identities (user_id, provider) values
  ('00000000-0000-0000-0000-0000000000a1', 'google'),
  ('00000000-0000-0000-0000-0000000000a2', 'google'),
  ('00000000-0000-0000-0000-0000000000a3', 'email'),
  ('00000000-0000-0000-0000-0000000000a4', 'google');

do $$
begin
  assert public.login_methods('google@x.com') = array['google'], 'google only';
  assert public.login_methods('both@x.com') = array['email', 'google'], 'google + password';
  assert public.login_methods(' MAIL@x.com ') = array['email'], 'email (case, spaces)';
  assert public.login_methods('empty@x.com') = array['google'], 'empty password';
  assert public.login_methods('nobody@x.com') is null, 'not registered';
end $$;

select 'login methods ok';

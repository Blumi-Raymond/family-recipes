\set ON_ERROR_STOP 1
\set QUIET 1
-- Favorites (20261201100000_favorites.sql). Fresh database after all
-- migrations (see README.md). Ends with "favorites ok".
create function public.t_ok(c boolean, msg text) returns void language plpgsql as $$
begin if c is not true then raise exception 'FAILED: %', msg; end if; end $$;
create function public.t_err(q text, code text, msg text) returns void language plpgsql as $$
begin
  begin execute q;
  exception when others then
    if sqlstate = code or code = '*' then return; end if;
    raise exception 'FAILED (wrong error %/%): % — %', sqlstate, sqlerrm, msg, q;
  end;
  raise exception 'FAILED (no error): % — %', msg, q;
end $$;
create function public.t_as(u uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(u::text, ''), false) $$;
grant execute on function public.t_ok(boolean,text), public.t_err(text,text,text), public.t_as(uuid) to authenticated, anon;
insert into auth.users (id, email, raw_user_meta_data) values
 ('a0000000-0000-0000-0000-00000000000a','a@x.com','{"full_name":"Alice"}'),
 ('b0000000-0000-0000-0000-00000000000b','b@x.com','{"full_name":"Bella"}'),
 ('c0000000-0000-0000-0000-00000000000c','c@x.com','{"full_name":"Carmel"}');
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated;
set role authenticated;
select t_as('a0000000-0000-0000-0000-00000000000a');
insert into ids values ('fam', create_family('כהן'));
create temp table inv as select create_invite((select v from ids where k='fam')) j;
grant all on inv to authenticated;
insert into ids values ('r', save_recipe(jsonb_build_object('group_id',(select v from ids where k='fam'),'title','עוגה','language','he','kosher_type','pareve')));
insert into ids values ('rp', save_recipe(jsonb_build_object('title','פרטי','language','he','kosher_type','pareve')));
select t_as('b0000000-0000-0000-0000-00000000000b');
select accept_invite((select j->>'token' from inv));
-- Bella marks Alice's family recipe
insert into favorites (recipe_id) values ((select v from ids where k='r'));
select t_ok((select count(*) from favorites)=1, 'bella sees her mark');
select t_err($$insert into favorites (recipe_id) values ((select v from ids where k='r'))$$, '23505', 'twice');
select t_err($$insert into favorites (recipe_id) values ((select v from ids where k='rp'))$$, '42501', 'a recipe she can''t see');
select t_err($$insert into favorites (user_id, recipe_id) values ('a0000000-0000-0000-0000-00000000000a',(select v from ids where k='r'))$$, '42501', 'for someone else');
-- Alice doesn't see Bella's marks and can't remove them
select t_as('a0000000-0000-0000-0000-00000000000a');
select t_ok((select count(*) from favorites)=0, 'alice sees none');
delete from favorites;
reset role;
select t_ok((select count(*) from favorites)=1, 'still there');
set role authenticated;
-- Bella leaves: hidden; joins again: back
select t_as('b0000000-0000-0000-0000-00000000000b');
select leave_family((select v from ids where k='fam'));
select t_ok((select count(*) from favorites)=0, 'hidden after leaving');
select t_err($$insert into favorites (recipe_id) values ((select v from ids where k='r'))$$, '*', 'no new mark after leaving');
reset role;
insert into group_members (group_id, user_id, role) values ((select v from ids where k='fam'),'b0000000-0000-0000-0000-00000000000b','member');
set role authenticated;
select t_ok((select count(*) from favorites)=1, 'back after joining');
-- Unmark
delete from favorites where recipe_id=(select v from ids where k='r');
select t_ok((select count(*) from favorites)=0, 'unmarked');
insert into favorites (recipe_id) values ((select v from ids where k='r'));
-- Deleting the recipe for good removes the mark
reset role;
delete from recipes where id=(select v from ids where k='r');
select t_ok((select count(*) from favorites)=0, 'cascade');
set role anon;
select t_err($$select * from favorites$$, '42501', 'anon');
reset role;
\echo favorites ok

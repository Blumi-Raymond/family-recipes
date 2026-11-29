\set ON_ERROR_STOP 1
\set QUIET 1
-- Copy a recipe to another kitchen + invite links that can be copied again
-- (20261130200000_copy_recipe_and_invite_links.sql). Run on a fresh database
-- after all migrations (see README.md). Ends with "copy ok".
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
insert into ids select 'pa', id from groups where created_by='a0000000-0000-0000-0000-00000000000a' and is_personal;
insert into ids select 'pb', id from groups where created_by='b0000000-0000-0000-0000-00000000000b' and is_personal;

set role authenticated;
-- Alice: a family, an invite (kept until used), Bella joins
select t_as('a0000000-0000-0000-0000-00000000000a');
insert into ids values ('fam', create_family('כהן'));
create temp table inv as select create_invite((select v from ids where k='fam')) j;
grant all on inv to authenticated;
select t_ok((select token from family_invites((select v from ids where k='fam'))) = (select j->>'token' from inv), 'open link: token shown');
create temp table inv2 as select create_invite((select v from ids where k='fam')) j;
grant all on inv2 to authenticated;
select revoke_invite((select (j->>'id')::uuid from inv2));
select t_ok((select token from family_invites((select v from ids where k='fam')) where id=(select (j->>'id')::uuid from inv2)) is null, 'cancelled: no token');
reset role;
select t_ok((select token from group_invites where id=(select (j->>'id')::uuid from inv2)) is null, 'cancelled: token forgotten in the table');
set role authenticated;
select t_err($$select * from group_invites$$, '42501', 'no direct read of invites');

select t_as('b0000000-0000-0000-0000-00000000000b');
select t_err($$select family_invites((select v from ids where k='fam'))$$, 'FA001', 'stranger cannot list invites');
select accept_invite((select j->>'token' from inv));
reset role;
select t_ok((select token from group_invites where id=(select (j->>'id')::uuid from inv)) is null, 'used: token forgotten');
set role authenticated;
select t_err($$select family_invites((select v from ids where k='fam'))$$, 'FA001', 'member cannot list invites');

-- Alice: a family recipe with a book, a photo, a page photo, a tag, a translation
select t_as('a0000000-0000-0000-0000-00000000000a');
insert into cookbooks (group_id,title,cover_image_path) values ((select v from ids where k='fam'),'Joy',(select v from ids where k='fam')::text || '/covers/c.webp');
insert into ids select 'book', id from cookbooks where title='Joy';
reset role;
insert into tags (slug, name_he, name_en) values ('cake','עוגה','Cake') on conflict do nothing;
insert into storage.objects (bucket_id, name) values
 ('recipe-images', (select v from ids where k='fam')::text || '/covers/c.webp'),
 ('recipe-images', (select v from ids where k='fam')::text || '/dishes/d.webp'),
 ('recipe-images', (select v from ids where k='fam')::text || '/pages/p.webp');
insert into source_pages (group_id, cookbook_id, page_number, image_path, uploaded_by)
values ((select v from ids where k='fam'), (select v from ids where k='book'), 45,
        (select v from ids where k='fam')::text || '/pages/p.webp', 'a0000000-0000-0000-0000-00000000000a');
insert into ids select 'page', id from source_pages where page_number=45;
set role authenticated;
insert into ids values ('ra', save_recipe(jsonb_build_object(
  'group_id',(select v from ids where k='fam'),'title','עוגה','language','he','kosher_type','pareve',
  'cookbook_id',(select v from ids where k='book'),'page_number',45,
  'ingredients','[{"name":"קמח","quantity":2,"unit":"כוסות"},{"name":"סוכר"}]'::jsonb,
  'steps','[{"instruction":"לערבב"},{"instruction":"לאפות"}]'::jsonb,
  'tag_ids', jsonb_build_array((select id from tags where slug='cake')),
  'photos', jsonb_build_array(jsonb_build_object('path', (select v from ids where k='fam')::text || '/dishes/d.webp')),
  'source_pages', jsonb_build_array((select v from ids where k='page')))));
reset role;
insert into recipe_translations (recipe_id, language, title, content, source_hash, model)
values ((select v from ids where k='ra'), 'en', 'Cake', '{}'::jsonb, 'abcdefgh', 'browser');
set role authenticated;

-- Bella (a member, not the author) copies it to her own kitchen
select t_as('b0000000-0000-0000-0000-00000000000b');
select t_ok((select jsonb_array_length(copy_recipe_plan((select v from ids where k='ra'),(select v from ids where k='pb'))->'files'))=3, 'plan: photo + page + cover');
select t_err($$select copy_recipe_plan((select v from ids where k='ra'),(select v from ids where k='fam'))$$, 'FA020', 'same kitchen');
select t_err($$select copy_recipe_plan((select v from ids where k='ra'),(select v from ids where k='pa'))$$, 'FA020', 'not her kitchen');
-- Files not copied yet
select t_err($$select copy_recipe((select v from ids where k='ra'),(select v from ids where k='pb'),'{}'::jsonb)$$, 'FA022', 'files missing');
reset role;
insert into storage.objects (bucket_id, name) values
 ('recipe-images', (select v from ids where k='pb')::text || '/covers/c2.webp'),
 ('recipe-images', (select v from ids where k='pb')::text || '/dishes/d2.webp'),
 ('recipe-images', (select v from ids where k='pb')::text || '/pages/p2.webp');
set role authenticated;
create temp table files as select jsonb_build_object(
  (select v from ids where k='fam')::text || '/covers/c.webp', (select v from ids where k='pb')::text || '/covers/c2.webp',
  (select v from ids where k='fam')::text || '/dishes/d.webp', (select v from ids where k='pb')::text || '/dishes/d2.webp',
  (select v from ids where k='fam')::text || '/pages/p.webp', (select v from ids where k='pb')::text || '/pages/p2.webp') j;
grant all on files to authenticated;
-- A wrong folder is refused
select t_err($$select copy_recipe((select v from ids where k='ra'),(select v from ids where k='pb'),
  jsonb_set((select j from files), array[(select v from ids where k='fam')::text || '/dishes/d.webp'], to_jsonb((select v from ids where k='pb')::text || '/pages/p2.webp')))$$, 'FA022', 'wrong subfolder');
insert into ids values ('copy', (copy_recipe((select v from ids where k='ra'),(select v from ids where k='pb'),(select j from files))->>'id')::uuid);

select t_ok((select group_id from recipes where id=(select v from ids where k='copy'))=(select v from ids where k='pb'), 'copy in her kitchen');
select t_ok((select created_by from recipes where id=(select v from ids where k='copy'))='b0000000-0000-0000-0000-00000000000b', 'she is the author of the copy');
select t_ok((select title from recipes where id=(select v from ids where k='copy'))='עוגה', 'title');
select t_ok((select count(*) from recipe_ingredients where recipe_id=(select v from ids where k='copy'))=2, 'ingredients');
select t_ok((select quantity from recipe_ingredients where recipe_id=(select v from ids where k='copy') and name='קמח')=2, 'quantity');
select t_ok((select count(*) from recipe_steps where recipe_id=(select v from ids where k='copy'))=2, 'steps');
select t_ok((select count(*) from recipe_tags where recipe_id=(select v from ids where k='copy'))=1, 'tag');
select t_ok((select image_path from recipe_photos where recipe_id=(select v from ids where k='copy'))=(select v from ids where k='pb')::text || '/dishes/d2.webp', 'photo path');
select t_ok((select p.image_path from recipe_source_pages l join source_pages p on p.id=l.page_id where l.recipe_id=(select v from ids where k='copy'))=(select v from ids where k='pb')::text || '/pages/p2.webp', 'page photo');
select t_ok((select count(*) from recipe_translations where recipe_id=(select v from ids where k='copy'))=1, 'translation copied');
select t_ok((select c.title from recipes r join cookbooks c on c.id=r.cookbook_id where r.id=(select v from ids where k='copy'))='Joy', 'book copied');
select t_ok((select c.group_id from recipes r join cookbooks c on c.id=r.cookbook_id where r.id=(select v from ids where k='copy'))=(select v from ids where k='pb'), 'book in her kitchen');
select t_ok((select cover_image_path from cookbooks where group_id=(select v from ids where k='pb'))=(select v from ids where k='pb')::text || '/covers/c2.webp', 'cover');
-- She can edit her copy
select save_recipe(jsonb_build_object('id',(select v from ids where k='copy'),'title','העוגה שלי','language','he','kosher_type','pareve'));
select t_ok((select title from recipes where id=(select v from ids where k='copy'))='העוגה שלי', 'edits the copy');
-- The original is untouched and still Alice's
select t_ok((select group_id from recipes where id=(select v from ids where k='ra'))=(select v from ids where k='fam'), 'original stays');
select t_ok((select title from recipes where id=(select v from ids where k='ra'))='עוגה', 'original title');
select t_ok((select image_path from recipe_photos where recipe_id=(select v from ids where k='ra'))=(select v from ids where k='fam')::text || '/dishes/d.webp', 'original photo');

-- A second copy: the book with the same title is reused (no cover needed)
select t_ok((select jsonb_array_length(copy_recipe_plan((select v from ids where k='ra'),(select v from ids where k='pb'))->'files'))=2, 'plan 2: no cover');
reset role;
insert into storage.objects (bucket_id, name) values
 ('recipe-images', (select v from ids where k='pb')::text || '/dishes/d3.webp'),
 ('recipe-images', (select v from ids where k='pb')::text || '/pages/p3.webp');
set role authenticated;
select copy_recipe((select v from ids where k='ra'),(select v from ids where k='pb'), jsonb_build_object(
  (select v from ids where k='fam')::text || '/dishes/d.webp', (select v from ids where k='pb')::text || '/dishes/d3.webp',
  (select v from ids where k='fam')::text || '/pages/p.webp', (select v from ids where k='pb')::text || '/pages/p3.webp'));
select t_ok((select count(*) from cookbooks where group_id=(select v from ids where k='pb'))=1, 'one book, reused');
select t_ok((select count(*) from recipes where group_id=(select v from ids where k='pb'))=2, 'two copies');

-- Carmel (stranger) can't copy; nobody copies from the trash
select t_as('c0000000-0000-0000-0000-00000000000c');
select t_err($$select copy_recipe_plan((select v from ids where k='ra'),(select v from ids where k='fam'))$$, 'FA020', 'stranger');
select t_as('a0000000-0000-0000-0000-00000000000a');
update recipes set deleted_at=now() where id=(select v from ids where k='ra');
select t_err($$select copy_recipe_plan((select v from ids where k='ra'),(select v from ids where k='pa'))$$, 'FA020', 'in the trash');
select t_as(null);
select t_err($$select copy_recipe_plan((select v from ids where k='ra'),(select v from ids where k='pa'))$$, 'FA020', 'not logged in');
reset role;
set role anon;
select t_err($$select copy_recipe_plan(gen_random_uuid(), gen_random_uuid())$$, '42501', 'anon');
reset role;
\echo copy ok

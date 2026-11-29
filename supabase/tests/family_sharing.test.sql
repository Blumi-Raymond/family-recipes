\set ON_ERROR_STOP 1
\set QUIET 1
-- helpers (owned by postgres, run with the caller's rights)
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
 ('c0000000-0000-0000-0000-00000000000c','c@x.com','{"full_name":"Carmel"}'),
 ('d0000000-0000-0000-0000-00000000000d','d@x.com','{"full_name":"Dina"}');
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated;
insert into ids select 'pa', id from groups where created_by='a0000000-0000-0000-0000-00000000000a' and is_personal;
insert into ids select 'pb', id from groups where created_by='b0000000-0000-0000-0000-00000000000b' and is_personal;

set role authenticated;
-- ===== Alice creates a family =====
select t_as('a0000000-0000-0000-0000-00000000000a');
select t_err($$select create_family('   ')$$, 'FA002', 'empty name');
select t_err($$select create_family(repeat('x',61))$$, 'FA002', 'long name');
insert into ids values ('fam', create_family('  משפחת   כהן '));
select t_ok((select name from groups where id=(select v from ids where k='fam'))='משפחת כהן', 'name cleaned');
select t_ok((select count(*) from my_kitchens())=2, 'alice has 2 kitchens');
select t_ok((select is_personal from my_kitchens() limit 1), 'personal first');
select t_err($$select create_invite((select v from ids where k='pa'))$$, 'FA003', 'no invite for personal');
select t_err($$select leave_family((select v from ids where k='pa'))$$, 'FA003', 'cannot leave personal');
select t_err($$select leave_family((select v from ids where k='fam'))$$, 'FA005', 'last member cannot leave');
create temp table inv as select create_invite((select v from ids where k='fam')) j;
grant all on inv to authenticated;
select t_ok(length((select j->>'token' from inv)) = 32, 'token 32 chars');
select t_ok((select invite_preview(j->>'token')->>'status' from inv)='member', 'alice already member');
-- Alice recipe in family + personal
insert into ids values ('ra', save_recipe(jsonb_build_object('group_id',(select v from ids where k='fam'),'title','עוגה','language','he','kosher_type','pareve','ingredients','[{"name":"קמח"}]'::jsonb,'steps','[{"instruction":"לערבב"}]'::jsonb)));
insert into ids values ('rap', save_recipe(jsonb_build_object('title','פרטי','language','he','kosher_type','dairy')));
select t_ok((select group_id from recipes where id=(select v from ids where k='rap'))=(select v from ids where k='pa'), 'no group_id -> personal');
insert into cookbooks (group_id,title) values ((select v from ids where k='fam'),'Joy');
insert into ids select 'book', id from cookbooks where title='Joy';
select t_err($$insert into cookbooks (group_id,title) values ((select v from ids where k='pb'),'x')$$, '42501', 'insert in other kitchen');
select t_err($$insert into cookbooks (group_id,title,created_by) values ((select v from ids where k='fam'),'x','b0000000-0000-0000-0000-00000000000b')$$, '42501', 'forged author');

-- ===== Bella (not a member yet) sees nothing =====
select t_as('b0000000-0000-0000-0000-00000000000b');
select t_ok((select count(*) from recipes)=0, 'bella sees no recipes');
select t_ok((select count(*) from cookbooks)=0, 'bella sees no books');
select t_ok((select count(*) from groups)=1, 'bella sees only her group');
select t_err($$select family_members((select v from ids where k='fam'))$$, 'FA001', 'stranger members');
select t_err($$select create_invite((select v from ids where k='fam'))$$, 'FA001', 'stranger invite');
select t_err($$select * from group_invites$$, '42501', 'no direct invite table');
select t_ok((select invite_preview('nonsense-nonsense-nonsense')->>'status')='invalid', 'bad token');
select t_ok((select invite_preview(j->>'token')->>'family' from inv)='משפחת כהן', 'preview family');
select t_ok((select invite_preview(j->>'token')->>'invited_by' from inv)='Alice', 'preview inviter');
select t_err($$select accept_invite('nonsense-nonsense-nonsense')$$, 'FA010', 'bad token accept');
select t_ok((select accept_invite(j->>'token') from inv)=(select v from ids where k='fam'), 'bella joins');
select t_ok((select accept_invite(j->>'token') from inv)=(select v from ids where k='fam'), 'again = fine');
select t_ok((select count(*) from recipes)=1, 'bella sees family recipe only');
select t_ok((select count(*) from profiles)=2, 'bella sees alice name');
-- Bella cannot edit Alice's recipe / book
select t_err($$select save_recipe(jsonb_build_object('id',(select v from ids where k='ra'),'title','hack','language','he','kosher_type','pareve'))$$, 'P0002', 'member edits other recipe');
select t_ok((select title from recipes where id=(select v from ids where k='ra'))='עוגה', 'title unchanged');
update recipes set deleted_at=now() where id=(select v from ids where k='ra');
select t_ok((select deleted_at from recipes where id=(select v from ids where k='ra')) is null, 'member cannot trash');
delete from recipe_ingredients where recipe_id=(select v from ids where k='ra');
select t_ok((select count(*) from recipe_ingredients where recipe_id=(select v from ids where k='ra'))=1, 'member cannot delete ingredients');
select t_err($$insert into recipe_steps (recipe_id,position,instruction) values ((select v from ids where k='ra'),5,'x')$$, '42501', 'member adds step');
update cookbooks set title='hack' where id=(select v from ids where k='book');
select t_ok((select title from cookbooks where id=(select v from ids where k='book'))='Joy', 'member cannot edit book');
delete from cookbooks where id=(select v from ids where k='book');
select t_ok((select count(*) from cookbooks)=1, 'member cannot delete book');
select t_err($$select create_invite((select v from ids where k='fam'))$$, 'FA001', 'member cannot invite');
select t_err($$select remove_member((select v from ids where k='fam'),'a0000000-0000-0000-0000-00000000000a')$$, 'FA001', 'member cannot remove');
select t_err($$select set_member_role((select v from ids where k='fam'),'b0000000-0000-0000-0000-00000000000b','owner')$$, 'FA001', 'member cannot promote self');
select t_err($$select rename_family((select v from ids where k='fam'),'x')$$, 'FA001', 'member cannot rename');
update groups set name='x'; select t_ok((select count(*) from groups where name='x')=0, 'no direct group update');
select t_err($$insert into group_members values ((select v from ids where k='fam'),'c0000000-0000-0000-0000-00000000000c','owner')$$, '42501', 'no direct member insert');
-- Bella adds her own recipe into Alice's book
insert into ids values ('rb', save_recipe(jsonb_build_object('group_id',(select v from ids where k='fam'),'title','מרק','language','he','kosher_type','meat','cookbook_id',(select v from ids where k='book'))));
select t_ok((select created_by from recipes where id=(select v from ids where k='rb'))='b0000000-0000-0000-0000-00000000000b', 'author bella');
-- book of another kitchen not allowed
select t_err($$select save_recipe(jsonb_build_object('title','x','language','he','kosher_type','meat','cookbook_id',(select v from ids where k='book')))$$, '*', 'book from other kitchen');
-- group_id change by plain update is blocked
select t_err($$update recipes set group_id=(select v from ids where k='pb') where id=(select v from ids where k='rb')$$, 'FA020', 'plain group change');
update recipes set created_by='a0000000-0000-0000-0000-00000000000a' where id=(select v from ids where k='rb');
select t_ok((select created_by from recipes where id=(select v from ids where k='rb'))='b0000000-0000-0000-0000-00000000000b', 'author cannot change');
-- Bella edits/trashes/restores her own
select save_recipe(jsonb_build_object('id',(select v from ids where k='rb'),'title','מרק עוף','language','he','kosher_type','meat','cookbook_id',(select v from ids where k='book')));
update recipes set deleted_at=now() where id=(select v from ids where k='rb');
select t_ok((select deleted_at from recipes where id=(select v from ids where k='rb')) is not null, 'author trashes');
-- ===== Alice (manager) =====
select t_as('a0000000-0000-0000-0000-00000000000a');
select t_ok((select count(*) from recipes where deleted_at is not null)=1, 'manager sees family trash');
update recipes set deleted_at=null where id=(select v from ids where k='rb');
select t_ok((select deleted_at from recipes where id=(select v from ids where k='rb')) is null, 'manager restores');
select save_recipe(jsonb_build_object('id',(select v from ids where k='rb'),'title','מרק עוף 2','language','he','kosher_type','meat'));
select t_ok((select title from recipes where id=(select v from ids where k='rb'))='מרק עוף 2', 'manager edits');
select t_ok((select count(*) from family_members((select v from ids where k='fam')))=2, 'two members');
select t_ok((select count(*) from family_invites((select v from ids where k='fam')) where used_at is not null)=1, 'invite used shown');
-- used invite can't be reused by Carmel
select t_as('c0000000-0000-0000-0000-00000000000c');
select t_ok((select invite_preview(j->>'token')->>'status' from inv)='used', 'used status');
select t_ok((select invite_preview(j->>'token')->>'family' from inv) is null, 'used: no family name');
select t_err($$select accept_invite((select j->>'token' from inv))$$, 'FA012', 'used invite');
-- expired / revoked
select t_as('a0000000-0000-0000-0000-00000000000a');
create temp table inv2 as select create_invite((select v from ids where k='fam')) j;
create temp table inv3 as select create_invite((select v from ids where k='fam')) j;
grant all on inv2, inv3 to authenticated, anon;
select revoke_invite(((select j->>'id' from inv2))::uuid);
reset role;
update group_invites set expires_at=now()-interval '1 minute' where id=(select (j->>'id')::uuid from inv3);
set role authenticated;
select t_as('c0000000-0000-0000-0000-00000000000c');
select t_err($$select revoke_invite(((select j->>'id' from inv3))::uuid)$$, 'FA001', 'stranger revokes');
select t_ok((select invite_preview(j->>'token')->>'status' from inv2)='revoked', 'revoked');
select t_ok((select invite_preview(j->>'token')->>'status' from inv3)='expired', 'expired');
select t_err($$select accept_invite((select j->>'token' from inv2))$$, 'FA013', 'revoked accept');
select t_err($$select accept_invite((select j->>'token' from inv3))$$, 'FA011', 'expired accept');
select t_ok((select count(*) from recipes)=0, 'carmel still sees nothing');
-- anon
select t_as(null);
reset role; set role anon;
select t_ok((select invite_preview(j->>'token')->>'status' from inv2)='revoked', 'anon preview');
select t_err($$select accept_invite('x')$$, '42501', 'anon cannot accept');
select t_err($$select my_kitchens()$$, '42501', 'anon kitchens');
reset role; set role authenticated;

-- ===== Roles: last manager rules =====
select t_as('a0000000-0000-0000-0000-00000000000a');
select t_err($$select leave_family((select v from ids where k='fam'))$$, 'FA004', 'sole manager cannot leave');
select t_err($$select set_member_role((select v from ids where k='fam'),'a0000000-0000-0000-0000-00000000000a','member')$$, 'FA004', 'sole manager cannot step down');
select t_err($$select set_member_role((select v from ids where k='fam'),'c0000000-0000-0000-0000-00000000000c','owner')$$, 'FA008', 'non member role');
select set_member_role((select v from ids where k='fam'),'b0000000-0000-0000-0000-00000000000b','owner');
select t_as('b0000000-0000-0000-0000-00000000000b');
select t_ok(is_group_owner((select v from ids where k='fam')), 'bella manager');
update cookbooks set notes='n' where id=(select v from ids where k='book');
select t_ok((select notes from cookbooks where id=(select v from ids where k='book'))='n', 'manager edits book of other');
select set_member_role((select v from ids where k='fam'),'b0000000-0000-0000-0000-00000000000b','member');
select t_as('a0000000-0000-0000-0000-00000000000a');
select t_err($$select delete_family((select v from ids where k='fam'))$$, 'FA007', 'delete non-empty');
select t_err($$select remove_member((select v from ids where k='fam'),'a0000000-0000-0000-0000-00000000000a')$$, 'FA008', 'remove self');
select t_err($$select delete_family((select v from ids where k='pa'))$$, 'FA003', 'delete personal');
\echo part1 ok
-- ===== Storage rules =====
select t_as('a0000000-0000-0000-0000-00000000000a');
insert into storage.objects (bucket_id, name) values
  ('recipe-images', (select v from ids where k='pa')||'/dishes/p1.webp'),
  ('recipe-images', (select v from ids where k='pa')||'/pages/g1.webp'),
  ('recipe-images', (select v from ids where k='pa')||'/covers/c1.webp'),
  ('recipe-images', (select v from ids where k='fam')||'/dishes/fa.webp');
select t_as('b0000000-0000-0000-0000-00000000000b');
select t_err($$insert into storage.objects (bucket_id,name) values ('recipe-images',(select v from ids where k='pa')||'/dishes/z.webp')$$, '42501', 'upload to other kitchen');
select t_ok((select count(*) from storage.objects where name like (select v from ids where k='pa')||'%')=0, 'bella cannot see alice personal files');
select t_ok((select count(*) from storage.objects where name like (select v from ids where k='fam')||'%')=1, 'bella sees family file');
delete from storage.objects where name like (select v from ids where k='fam')||'%';
select t_ok((select count(*) from storage.objects where name like (select v from ids where k='fam')||'%')=1, 'member cannot delete others file');
insert into storage.objects (bucket_id, name) values ('recipe-images', (select v from ids where k='fam')||'/dishes/fb.webp');
delete from storage.objects where name = (select v from ids where k='fam')||'/dishes/fb.webp';
select t_ok((select count(*) from storage.objects where name like (select v from ids where k='fam')||'%')=1, 'member deletes own file');
insert into storage.objects (bucket_id, name) values ('recipe-images', (select v from ids where k='fam')||'/dishes/fc.webp');
delete from storage.objects where name = 'not-a-uuid/x.webp';
select t_as('a0000000-0000-0000-0000-00000000000a');
delete from storage.objects where name = (select v from ids where k='fam')||'/dishes/fc.webp';
select t_ok((select count(*) from storage.objects where name like '%/dishes/fc.webp')=0, 'manager deletes a member file');
select t_as('b0000000-0000-0000-0000-00000000000b');

-- ===== Scan answers are personal; stored in the pages kitchen =====
select t_as('a0000000-0000-0000-0000-00000000000a');
insert into storage.objects (bucket_id, name) values ('recipe-images', (select v from ids where k='fam')||'/pages/fp.webp');
insert into source_pages (group_id, image_path) values ((select v from ids where k='fam'), (select v from ids where k='fam')||'/pages/fp.webp');
insert into ids select 'fp', id from source_pages where image_path like '%/pages/fp.webp';
select t_err($$insert into source_pages (group_id, image_path) values ((select v from ids where k='fam'), (select v from ids where k='pa')||'/pages/zz.webp')$$, '23514', 'page path outside kitchen');
select save_scan_draft(array[(select v from ids where k='fp')], '{"status":"ok","recipes":[]}');
select t_ok((select group_id from scan_drafts)=(select v from ids where k='fam'), 'draft in pages kitchen');
select t_as('b0000000-0000-0000-0000-00000000000b');
select t_ok((select count(*) from scan_drafts)=0, 'bella does not see alice draft');
update source_pages set page_number=3 where id=(select v from ids where k='fp');
select t_ok((select page_number from source_pages where id=(select v from ids where k='fp')) is null, 'member cannot edit others page');

-- ===== Move a personal recipe into the family =====
select t_as('a0000000-0000-0000-0000-00000000000a');
insert into cookbooks (group_id, title, cover_image_path) values ((select v from ids where k='pa'), ' joy ', null);
insert into cookbooks (group_id, title, cover_image_path) values ((select v from ids where k='pa'), 'Solo', (select v from ids where k='pa')||'/covers/c1.webp');
select t_err($$insert into cookbooks (group_id, title, cover_image_path) values ((select v from ids where k='pa'), 'Bad', (select v from ids where k='fam')||'/covers/c1.webp')$$, '23514', 'cover outside kitchen');
insert into ids select 'pjoy', id from cookbooks where title=' joy ';
insert into ids select 'psolo', id from cookbooks where title='Solo';
insert into source_pages (group_id, cookbook_id, image_path, page_number) values ((select v from ids where k='pa'), (select v from ids where k='pjoy'), (select v from ids where k='pa')||'/pages/g1.webp', 45);
insert into ids select 'pg1', id from source_pages where image_path like '%/pages/g1.webp';
insert into ids values ('m1', save_recipe(jsonb_build_object('title','להעביר','language','he','kosher_type','meat','cookbook_id',(select v from ids where k='pjoy'),
   'photos', jsonb_build_array(jsonb_build_object('path',(select v from ids where k='pa')||'/dishes/p1.webp','is_cover',true)),
   'source_pages', jsonb_build_array((select v from ids where k='pg1')))));
insert into ids values ('m2', save_recipe(jsonb_build_object('title','שותף','language','he','kosher_type','meat','cookbook_id',(select v from ids where k='pjoy'),
   'source_pages', jsonb_build_array((select v from ids where k='pg1')))));
create temp table plan as select move_recipe_plan((select v from ids where k='m1'), (select v from ids where k='fam')) j;
grant all on plan to authenticated;
select t_ok((select j->>'book' from plan)='match', 'joy matches Joy (case/space)');
select t_ok((select jsonb_array_length(j->'files') from plan)=2, 'two files to copy');
select t_err($$select move_recipe((select v from ids where k='m1'), (select v from ids where k='fam'), '{}'::jsonb)$$, 'FA022', 'files missing');
select t_err($$select move_recipe((select v from ids where k='m1'), (select v from ids where k='fam'), jsonb_build_object((select v from ids where k='pa')||'/dishes/p1.webp',(select v from ids where k='fam')||'/pages/p1n.webp',(select v from ids where k='pa')||'/pages/g1.webp',(select v from ids where k='fam')||'/pages/g1n.webp'))$$, 'FA022', 'wrong folder');
insert into storage.objects (bucket_id, name) values
  ('recipe-images', (select v from ids where k='fam')||'/dishes/p1n.webp'),
  ('recipe-images', (select v from ids where k='fam')||'/pages/g1n.webp');
create temp table mres as select move_recipe((select v from ids where k='m1'), (select v from ids where k='fam'),
  jsonb_build_object((select v from ids where k='pa')||'/dishes/p1.webp',(select v from ids where k='fam')||'/dishes/p1n.webp',
                     (select v from ids where k='pa')||'/pages/g1.webp',(select v from ids where k='fam')||'/pages/g1n.webp')) j;
select t_ok((select group_id from recipes where id=(select v from ids where k='m1'))=(select v from ids where k='fam'), 'moved');
select t_ok((select cookbook_id from recipes where id=(select v from ids where k='m1'))=(select v from ids where k='book'), 'book matched');
select t_ok((select image_path from recipe_photos where recipe_id=(select v from ids where k='m1')) like '%/dishes/p1n.webp', 'photo path moved');
select t_ok((select p.group_id from recipe_source_pages l join source_pages p on p.id=l.page_id where l.recipe_id=(select v from ids where k='m1'))=(select v from ids where k='fam'), 'page copied to family');
select t_ok((select page_number from recipe_source_pages l join source_pages p on p.id=l.page_id where l.recipe_id=(select v from ids where k='m1'))=45, 'page number kept');
select t_ok((select p.id from recipe_source_pages l join source_pages p on p.id=l.page_id where l.recipe_id=(select v from ids where k='m2'))=(select v from ids where k='pg1'), 'shared page stays for m2');
select t_ok((select j->'unused' from mres) = jsonb_build_array((select v from ids where k='pa')||'/dishes/p1.webp'), 'only photo unused');
select t_err($$select move_recipe_plan((select v from ids where k='m1'), (select v from ids where k='fam'))$$, 'FA020', 'same kitchen');
-- now move m2 (page no longer shared -> moved row), book Solo copy case
select save_recipe(jsonb_build_object('id',(select v from ids where k='m2'),'title','שותף','language','he','kosher_type','meat','cookbook_id',(select v from ids where k='psolo')));
reset role; update source_pages set cookbook_id=(select v from ids where k='psolo') where id=(select v from ids where k='pg1'); set role authenticated;
create temp table plan2 as select move_recipe_plan((select v from ids where k='m2'), (select v from ids where k='fam')) j;
select t_ok((select j->>'book' from plan2)='copy', 'solo will be copied');
select t_ok((select jsonb_array_length(j->'files') from plan2)=2, 'page + cover');
insert into storage.objects (bucket_id, name) values
  ('recipe-images', (select v from ids where k='fam')||'/pages/g1m.webp'),
  ('recipe-images', (select v from ids where k='fam')||'/covers/c1n.webp');
create temp table mres2 as select move_recipe((select v from ids where k='m2'), (select v from ids where k='fam'),
  jsonb_build_object((select v from ids where k='pa')||'/pages/g1.webp',(select v from ids where k='fam')||'/pages/g1m.webp',
                     (select v from ids where k='pa')||'/covers/c1.webp',(select v from ids where k='fam')||'/covers/c1n.webp')) j;
select t_ok((select c.title from recipes r join cookbooks c on c.id=r.cookbook_id where r.id=(select v from ids where k='m2'))='Solo', 'copied book');
select t_ok((select c.group_id from recipes r join cookbooks c on c.id=r.cookbook_id where r.id=(select v from ids where k='m2'))=(select v from ids where k='fam'), 'copy in family');
select t_ok((select group_id from source_pages where id=(select v from ids where k='pg1'))=(select v from ids where k='fam'), 'page row moved');
select t_ok((select count(*) from cookbooks where title='Solo')=2, 'original solo stays');
select t_ok((select j->'unused' from mres2) ? ((select v from ids where k='pa')||'/pages/g1.webp'), 'old page file unused');
select t_ok(not ((select j->'unused' from mres2) ? ((select v from ids where k='pa')||'/covers/c1.webp')), 'cover still used');
-- not allowed moves
select t_as('b0000000-0000-0000-0000-00000000000b');
select t_err($$select move_recipe_plan((select v from ids where k='m1'), (select v from ids where k='pb'))$$, 'FA020', 'member moves others recipe');
select t_err($$select move_recipe_plan((select v from ids where k='rap'), (select v from ids where k='pb'))$$, 'FA020', 'invisible recipe');
select t_as('a0000000-0000-0000-0000-00000000000a');
select t_err($$select move_recipe_plan((select v from ids where k='m1'), (select v from ids where k='pb'))$$, 'FA020', 'into kitchen not mine');
update recipes set deleted_at=now() where id=(select v from ids where k='rap');
select t_err($$select move_recipe_plan((select v from ids where k='rap'), (select v from ids where k='fam'))$$, 'FA020', 'trashed recipe');
update recipes set deleted_at=null where id=(select v from ids where k='rap');
-- Bella moves her own family recipe to her personal kitchen (author may)
select t_as('b0000000-0000-0000-0000-00000000000b');
select t_ok((select j->>'book' from (select move_recipe_plan((select v from ids where k='rb'), (select v from ids where k='pb')) j) x)='none', 'rb has no book');
select move_recipe((select v from ids where k='rb'), (select v from ids where k='pb'), '{}'::jsonb);
select t_as('a0000000-0000-0000-0000-00000000000a');
select t_ok((select count(*) from recipes where id=(select v from ids where k='rb'))=0, 'alice no longer sees it');

-- ===== Move a whole book =====
-- Bella's own book in the family holding Alice's recipe -> FA021 for Bella
select t_as('b0000000-0000-0000-0000-00000000000b');
insert into cookbooks (group_id, title) values ((select v from ids where k='fam'), 'Bella book');
insert into ids select 'bbook', id from cookbooks where title='Bella book';
select t_as('a0000000-0000-0000-0000-00000000000a');
select save_recipe(jsonb_build_object('id',(select v from ids where k='ra'),'title','עוגה','language','he','kosher_type','pareve','cookbook_id',(select v from ids where k='bbook')));
select t_as('b0000000-0000-0000-0000-00000000000b');
select t_err($$select move_cookbook_plan((select v from ids where k='bbook'), (select v from ids where k='pb'))$$, 'FA021', 'book has others recipes');
select t_err($$select move_cookbook_plan((select v from ids where k='book'), (select v from ids where k='pb'))$$, 'FA020', 'not her book');
-- Alice moves family book Joy (with m1 + page) to personal: personal has " joy " -> match/merge
select t_as('a0000000-0000-0000-0000-00000000000a');
create temp table bplan as select move_cookbook_plan((select v from ids where k='book'), (select v from ids where k='pa')) j;
select t_ok((select j->>'book' from bplan)='match', 'merge into personal joy');
select t_ok((select (j->>'recipes')::int from bplan)=1, 'one recipe');
insert into storage.objects (bucket_id, name)
  select 'recipe-images', (select v from ids where k='pa')||'/'||split_part(f,'/',2)||'/back-'||split_part(f,'/',3)
  from jsonb_array_elements_text((select j->'files' from bplan)) f;
create temp table bres as select move_cookbook((select v from ids where k='book'), (select v from ids where k='pa'),
  (select jsonb_object_agg(f, (select v from ids where k='pa')||'/'||split_part(f,'/',2)||'/back-'||split_part(f,'/',3))
   from jsonb_array_elements_text((select j->'files' from bplan)) f)) j;
select t_ok((select (j->>'book_id')::uuid from bres)=(select v from ids where k='pjoy'), 'merged into joy');
select t_ok((select count(*) from cookbooks where id=(select v from ids where k='book'))=0, 'family Joy removed');
select t_ok((select group_id from recipes where id=(select v from ids where k='m1'))=(select v from ids where k='pa'), 'm1 back home');
select t_ok((select count(*) from source_pages where id=(select v from ids where k='fp') and group_id=(select v from ids where k='fam'))=1, 'unbooked page untouched');
-- book itself moves (no title match): Solo copy in family -> to Bella? not member; to new family
insert into ids values ('fam2', create_family('שנייה'));
select t_ok((select count(*) from my_kitchens())=3, 'alice in 3 kitchens');
create temp table bplan2 as select move_cookbook_plan((select id from cookbooks where title='Solo' and group_id=(select v from ids where k='fam')), (select v from ids where k='fam2')) j;
select t_ok((select j->>'book' from bplan2)='move', 'book row moves');
insert into storage.objects (bucket_id, name)
  select 'recipe-images', (select v from ids where k='fam2')||'/'||split_part(f,'/',2)||'/x-'||split_part(f,'/',3)
  from jsonb_array_elements_text((select j->'files' from bplan2)) f;
select move_cookbook((select id from cookbooks where title='Solo' and group_id=(select v from ids where k='fam')), (select v from ids where k='fam2'),
  (select jsonb_object_agg(f, (select v from ids where k='fam2')||'/'||split_part(f,'/',2)||'/x-'||split_part(f,'/',3))
   from jsonb_array_elements_text((select j->'files' from bplan2)) f));
select t_ok((select group_id from recipes where id=(select v from ids where k='m2'))=(select v from ids where k='fam2'), 'm2 with book');
select t_ok((select cover_image_path from cookbooks c join recipes r on r.cookbook_id=c.id where r.id=(select v from ids where k='m2')) like (select v from ids where k='fam2')||'/covers/%', 'cover path moved');

-- ===== Members leave / are removed / accounts deleted =====
create temp table inv4 as select create_invite((select v from ids where k='fam')) j;
grant all on inv4 to authenticated;
select t_as('c0000000-0000-0000-0000-00000000000c');
select accept_invite((select j->>'token' from inv4));
insert into ids values ('rc', save_recipe(jsonb_build_object('group_id',(select v from ids where k='fam'),'title','של כרמל','language','he','kosher_type','dairy')));
select t_as('a0000000-0000-0000-0000-00000000000a');
create temp table inv5 as select create_invite((select v from ids where k='fam')) j;
select set_member_role((select v from ids where k='fam'),'c0000000-0000-0000-0000-00000000000c','owner');
select t_as('c0000000-0000-0000-0000-00000000000c');
create temp table inv6 as select create_invite((select v from ids where k='fam')) j;
select t_as('a0000000-0000-0000-0000-00000000000a');
select remove_member((select v from ids where k='fam'),'c0000000-0000-0000-0000-00000000000c');
select t_ok((select count(*) from recipes where id=(select v from ids where k='rc'))=1, 'removed member recipe stays');
select t_ok((select count(*) from family_invites((select v from ids where k='fam')) where revoked_at is null and used_at is null and expires_at > now())=1, 'removed member invites revoked, alice invite stays');
select t_as('c0000000-0000-0000-0000-00000000000c');
select t_ok((select count(*) from recipes)=0, 'removed member sees nothing');
-- Bella leaves (plain member)
select t_as('b0000000-0000-0000-0000-00000000000b');
select leave_family((select v from ids where k='fam'));
select t_ok((select count(*) from my_kitchens())=1, 'bella only personal');
-- Account deletion: Alice (sole manager) with Dina as member -> Dina manager
select t_as('a0000000-0000-0000-0000-00000000000a');
create temp table inv7 as select create_invite((select v from ids where k='fam')) j;
grant all on inv7 to authenticated;
select t_as('d0000000-0000-0000-0000-00000000000d');
select accept_invite((select j->>'token' from inv7));
reset role;
delete from auth.users where id='a0000000-0000-0000-0000-00000000000a';
select t_ok((select count(*) from groups where id=(select v from ids where k='pa'))=0, 'personal kitchen deleted');
select t_ok((select role from group_members where group_id=(select v from ids where k='fam') and user_id='d0000000-0000-0000-0000-00000000000d')='owner', 'dina promoted');
select t_ok((select count(*) from recipes where id=(select v from ids where k='ra'))=1, 'family recipes survive');
select t_ok((select count(*) from groups where id=(select v from ids where k='fam2'))=0, 'empty family (only alice) removed');
delete from auth.users where id='d0000000-0000-0000-0000-00000000000d';
select t_ok((select count(*) from groups where id=(select v from ids where k='fam'))=0, 'family with no members removed');
select t_ok((select count(*) from groups where is_personal)=2, 'other personal kitchens fine');
\echo part2 ok

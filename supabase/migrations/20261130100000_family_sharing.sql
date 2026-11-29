-- =====================================================================
-- Family sharing — family kitchens next to the personal kitchen
--
-- How to run: Supabase dashboard → SQL Editor → New query → paste → Run
-- (once, after all the earlier migration files). The whole file is one
-- transaction: if anything fails, nothing changes. Running it a second
-- time by mistake stops at the start without changing anything.
--
-- What it adds:
--   * Family kitchens: any user can create one; many families on the site,
--     a user can be in several. Roles: owner (= family manager, can be
--     several) and member. The personal kitchen stays as it is.
--   * Invite links: one use, 7 days. Only a hash of the link is stored.
--   * Who may do what (checked here, in the database):
--       see / add in a kitchen          every member
--       edit / trash / restore recipe   the one who wrote it + managers
--       edit / delete a book            the one who added it + managers
--       pending scan answers            only the one who scanned
--   * Moving a recipe (or a whole book) between kitchens, with its photos,
--     page photos and book. The app copies the image files first; the
--     database then moves all the rows in one transaction.
--   * A family whose last manager's account is deleted gets a new manager
--     (the member who joined first). Deleting the account of a family's
--     creator no longer deletes the family.
--
-- Error codes (the app turns them into messages):
--   FA001 not allowed            FA002 bad name
--   FA003 not for the personal kitchen
--   FA004 the last manager can't leave / step down
--   FA005 the last member can't leave
--   FA006 too many families      FA007 the family is not empty
--   FA008 no such member         FA009 too many open invites
--   FA010 invite not found       FA011 invite expired
--   FA012 invite already used    FA013 invite cancelled
--   FA014 family is full
--   FA020 can't move: not allowed / same kitchen / in the trash
--   FA021 can't move: a book has recipes of other people
--   FA022 can't move: an image file is missing (copy it first)
-- =====================================================================

begin;

do $$
begin
  if to_regclass('public.group_invites') is not null then
    raise exception 'This migration already ran (group_invites exists). Nothing was changed.';
  end if;
end;
$$;

-- Random invite codes + hashing (already installed on Supabase)
create extension if not exists pgcrypto with schema extensions;


-- =====================================================================
-- 1. Helpers
-- =====================================================================

-- Is the logged-in user a manager (owner) of this group?
create or replace function public.is_group_owner(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.group_members
    where group_id = p_group_id and user_id = auth.uid() and role = 'owner'
  );
$$;

-- May the logged-in user change this recipe? (wrote it, or manages its kitchen)
create or replace function public.can_edit_recipe(p_recipe_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.recipes r
    where r.id = p_recipe_id
      and public.is_group_member(r.group_id)
      and (r.created_by = auth.uid() or public.is_group_owner(r.group_id))
  );
$$;

revoke all on function public.is_group_owner(uuid) from public, anon;
revoke all on function public.can_edit_recipe(uuid) from public, anon;
grant execute on function public.is_group_owner(uuid) to authenticated;
grant execute on function public.can_edit_recipe(uuid) to authenticated;


-- =====================================================================
-- 2. Groups: the family survives its creator's account
-- =====================================================================

alter table public.groups drop constraint groups_created_by_fkey;
alter table public.groups
  add constraint groups_created_by_fkey
  foreign key (created_by) references public.profiles (id) on delete set null;

alter table public.groups
  add constraint groups_name_length check (length(trim(name)) <= 60) not valid;

-- An account is deleted: its personal kitchen goes with it (as before)
create or replace function public.delete_personal_group()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.groups where created_by = old.id and is_personal;
  return old;
end;
$$;

create trigger profiles_delete_personal_group
  before delete on public.profiles
  for each row execute function public.delete_personal_group();

-- Someone left a family (or her account was deleted):
--   no managers left -> the member who joined first becomes manager;
--   nobody left      -> the family is removed (no one can reach it anyway)
create or replace function public.after_member_removed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_personal boolean;
begin
  select is_personal into v_personal from public.groups where id = old.group_id;
  if v_personal is null or v_personal then
    return null; -- group already gone, or a personal kitchen
  end if;

  if not exists (select 1 from public.group_members where group_id = old.group_id) then
    delete from public.groups where id = old.group_id;
  elsif not exists (
    select 1 from public.group_members where group_id = old.group_id and role = 'owner'
  ) then
    update public.group_members set role = 'owner'
    where (group_id, user_id) = (
      select group_id, user_id from public.group_members
      where group_id = old.group_id
      order by created_at, user_id
      limit 1
    );
  end if;
  return null;
end;
$$;

create trigger group_members_after_delete
  after delete on public.group_members
  for each row execute function public.after_member_removed();


-- =====================================================================
-- 3. Rows stay in their kitchen and keep their author
-- group_id changes only inside the move functions below (they switch
-- on "app.moving" for their own transaction). created_by / uploaded_by
-- never change.
-- =====================================================================

create or replace function public.keep_group_and_author()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.group_id is distinct from old.group_id
     and coalesce(current_setting('app.moving', true), '') <> 'on' then
    raise exception 'group_id can only change by moving' using errcode = 'FA020';
  end if;
  if tg_table_name = 'source_pages' then
    new.uploaded_by := old.uploaded_by;
  else
    new.created_by := old.created_by;
  end if;
  return new;
end;
$$;

create trigger recipes_keep_group      before update on public.recipes
  for each row execute function public.keep_group_and_author();
create trigger cookbooks_keep_group    before update on public.cookbooks
  for each row execute function public.keep_group_and_author();
create trigger source_pages_keep_group before update on public.source_pages
  for each row execute function public.keep_group_and_author();

-- A cookbook cover must be in its kitchen's folder (like recipe photos)
alter table public.cookbooks
  add constraint cookbooks_cover_in_group
  check (cover_image_path is null or cover_image_path like group_id::text || '/covers/%') not valid;


-- =====================================================================
-- 4. Row Level Security — who may change what
-- =====================================================================

-- recipes: read + add = members; edit (also trash / restore) = author or manager
drop policy "recipes: insert" on public.recipes;
drop policy "recipes: update" on public.recipes;
create policy "recipes: insert" on public.recipes for insert to authenticated
  with check (public.is_group_member(group_id) and created_by = auth.uid());
create policy "recipes: update" on public.recipes for update to authenticated
  using (public.is_group_member(group_id)
         and (created_by = auth.uid() or public.is_group_owner(group_id)))
  with check (public.is_group_member(group_id));

-- Ingredients, steps, photos, tags, page links: read with the recipe,
-- change only if you may edit the recipe
drop policy "recipe child: all" on public.recipe_ingredients;
drop policy "recipe child: all" on public.recipe_steps;
drop policy "recipe child: all" on public.recipe_photos;
drop policy "recipe child: all" on public.recipe_tags;
drop policy "recipe pages: all" on public.recipe_source_pages;

do $$
declare
  t text;
begin
  foreach t in array array['recipe_ingredients', 'recipe_steps', 'recipe_photos', 'recipe_tags'] loop
    execute format(
      'create policy "recipe child: read" on public.%I for select to authenticated
         using (public.can_access_recipe(recipe_id))', t);
    execute format(
      'create policy "recipe child: insert" on public.%I for insert to authenticated
         with check (public.can_edit_recipe(recipe_id))', t);
    execute format(
      'create policy "recipe child: update" on public.%I for update to authenticated
         using (public.can_edit_recipe(recipe_id)) with check (public.can_edit_recipe(recipe_id))', t);
    execute format(
      'create policy "recipe child: delete" on public.%I for delete to authenticated
         using (public.can_edit_recipe(recipe_id))', t);
  end loop;
end;
$$;

create policy "recipe pages: read" on public.recipe_source_pages for select to authenticated
  using (
    public.can_access_recipe(recipe_id)
    and exists (select 1 from public.source_pages p
                where p.id = page_id and public.is_group_member(p.group_id))
  );
create policy "recipe pages: insert" on public.recipe_source_pages for insert to authenticated
  with check (
    public.can_edit_recipe(recipe_id)
    and exists (
      select 1 from public.recipes r
      join public.source_pages p on p.id = page_id
      where r.id = recipe_id and p.group_id = r.group_id
    )
  );
create policy "recipe pages: delete" on public.recipe_source_pages for delete to authenticated
  using (public.can_edit_recipe(recipe_id));

-- cookbooks: read + add = members; edit / delete = who added it or a manager
drop policy "group: all" on public.cookbooks;
create policy "cookbooks: read" on public.cookbooks for select to authenticated
  using (public.is_group_member(group_id));
create policy "cookbooks: insert" on public.cookbooks for insert to authenticated
  with check (public.is_group_member(group_id) and created_by = auth.uid());
create policy "cookbooks: update" on public.cookbooks for update to authenticated
  using (public.is_group_member(group_id)
         and (created_by = auth.uid() or public.is_group_owner(group_id)))
  with check (public.is_group_member(group_id));
create policy "cookbooks: delete" on public.cookbooks for delete to authenticated
  using (public.is_group_member(group_id)
         and (created_by = auth.uid() or public.is_group_owner(group_id)));

-- page photos: same rule, by who uploaded them
drop policy "group: all" on public.source_pages;
create policy "source pages: read" on public.source_pages for select to authenticated
  using (public.is_group_member(group_id));
create policy "source pages: insert" on public.source_pages for insert to authenticated
  with check (public.is_group_member(group_id) and uploaded_by = auth.uid());
create policy "source pages: update" on public.source_pages for update to authenticated
  using (public.is_group_member(group_id)
         and (uploaded_by = auth.uid() or public.is_group_owner(group_id)))
  with check (public.is_group_member(group_id));
create policy "source pages: delete" on public.source_pages for delete to authenticated
  using (public.is_group_member(group_id)
         and (uploaded_by = auth.uid() or public.is_group_owner(group_id)));

-- Pending scan answers belong to the one who scanned
drop policy "scan drafts: read"   on public.scan_drafts;
drop policy "scan drafts: insert" on public.scan_drafts;
drop policy "scan drafts: update" on public.scan_drafts;
create policy "scan drafts: read" on public.scan_drafts for select to authenticated
  using (created_by = auth.uid() and public.is_group_member(group_id));
create policy "scan drafts: insert" on public.scan_drafts for insert to authenticated
  with check (created_by = auth.uid() and public.is_group_member(group_id));
create policy "scan drafts: update" on public.scan_drafts for update to authenticated
  using (created_by = auth.uid() and public.is_group_member(group_id))
  with check (created_by = auth.uid() and public.is_group_member(group_id));

-- Image files: read + upload = members; replace / delete = who uploaded
-- the file or a manager of that kitchen
create or replace function public.is_image_folder_owner(p_path text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  folder text := split_part(p_path, '/', 1);
begin
  -- Checked first, so a name that isn't "<uuid>/..." is simply "no"
  if folder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return public.is_group_owner(folder::uuid);
end;
$$;
revoke all on function public.is_image_folder_owner(text) from public, anon;
grant execute on function public.is_image_folder_owner(text) to authenticated;

drop policy "recipe-images: update" on storage.objects;
drop policy "recipe-images: delete" on storage.objects;
create policy "recipe-images: update" on storage.objects for update to authenticated
  using (bucket_id = 'recipe-images' and public.can_access_image(name)
         and (owner_id = auth.uid()::text or public.is_image_folder_owner(name)));
create policy "recipe-images: delete" on storage.objects for delete to authenticated
  using (bucket_id = 'recipe-images' and public.can_access_image(name)
         and (owner_id = auth.uid()::text or public.is_image_folder_owner(name)));


-- =====================================================================
-- 5. Scan answers are stored in the kitchen of their pages
-- (was: always the personal kitchen)
-- =====================================================================
create or replace function public.save_scan_draft(p_page_ids uuid[], p_answer jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id    uuid;
  v_group uuid;
begin
  if p_page_ids is null
     or cardinality(p_page_ids) not between 1 and 4
     or (select count(distinct x) from unnest(p_page_ids) as x) <> cardinality(p_page_ids)
  then
    raise exception 'pages must be 1-4 different ids';
  end if;

  -- The pages must be mine to see (RLS) and all in one kitchen
  if (select count(*) from public.source_pages where id = any (p_page_ids)) <> cardinality(p_page_ids)
     or (select count(distinct group_id) from public.source_pages where id = any (p_page_ids)) <> 1
  then
    raise exception 'page not found';
  end if;
  select group_id into v_group from public.source_pages where id = p_page_ids[1];

  insert into public.scan_drafts (group_id, page_ids, answer)
  values (v_group, p_page_ids, p_answer)
  on conflict (group_id, page_ids) do update
    set answer = excluded.answer,
        saved = '{}'::jsonb,
        dismissed_at = null
  returning id into v_id;

  return v_id;
end;
$$;


-- =====================================================================
-- 6. save_recipe(): a NEW recipe may name its kitchen ("group_id");
-- without it -> the personal kitchen (as before). Editing never changes
-- the kitchen (that's "move"). Everything else is unchanged from
-- 20261124300000_scan.sql.
-- =====================================================================
create or replace function public.save_recipe(p_recipe jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id     uuid := nullif(p_recipe ->> 'id', '')::uuid;
  v_group  uuid;
  v_cover  text;
  v_pages  jsonb := p_recipe -> 'source_pages';
begin
  if v_pages is not null and jsonb_typeof(v_pages) = 'null' then
    v_pages := null;
  end if;
  if v_pages is not null and jsonb_typeof(v_pages) <> 'array' then
    raise exception 'source_pages must be an array';
  end if;

  -- ---- the recipe row ----
  if v_id is null then
    insert into public.recipes (
      group_id,
      title, description, language, kosher_type,
      yield_text, servings, prep_minutes, cook_minutes, total_minutes,
      notes, cookbook_id, page_number, source_note, source_type
    ) values (
      coalesce(nullif(p_recipe ->> 'group_id', '')::uuid, public.personal_group_id()),
      trim(p_recipe ->> 'title'),
      nullif(trim(p_recipe ->> 'description'), ''),
      (p_recipe ->> 'language')::public.content_language,
      (p_recipe ->> 'kosher_type')::public.kosher_type,
      nullif(trim(p_recipe ->> 'yield_text'), ''),
      (p_recipe ->> 'servings')::int,
      (p_recipe ->> 'prep_minutes')::int,
      (p_recipe ->> 'cook_minutes')::int,
      (p_recipe ->> 'total_minutes')::int,
      nullif(trim(p_recipe ->> 'notes'), ''),
      nullif(p_recipe ->> 'cookbook_id', '')::uuid,
      (p_recipe ->> 'page_number')::int,
      nullif(trim(p_recipe ->> 'source_note'), ''),
      case when jsonb_array_length(coalesce(v_pages, '[]'::jsonb)) > 0
           then 'scan' else 'manual' end::public.recipe_source_type
    )
    returning id, group_id into v_id, v_group;
  else
    update public.recipes set
      title         = trim(p_recipe ->> 'title'),
      description   = nullif(trim(p_recipe ->> 'description'), ''),
      language      = (p_recipe ->> 'language')::public.content_language,
      kosher_type   = (p_recipe ->> 'kosher_type')::public.kosher_type,
      yield_text    = nullif(trim(p_recipe ->> 'yield_text'), ''),
      servings      = (p_recipe ->> 'servings')::int,
      prep_minutes  = (p_recipe ->> 'prep_minutes')::int,
      cook_minutes  = (p_recipe ->> 'cook_minutes')::int,
      total_minutes = (p_recipe ->> 'total_minutes')::int,
      notes         = nullif(trim(p_recipe ->> 'notes'), ''),
      cookbook_id   = nullif(p_recipe ->> 'cookbook_id', '')::uuid,
      page_number   = (p_recipe ->> 'page_number')::int,
      source_note   = nullif(trim(p_recipe ->> 'source_note'), '')
    where id = v_id and deleted_at is null
    returning group_id into v_group;

    -- Not found, in the trash, not in my kitchens, or not mine to edit (RLS)
    if not found then
      raise exception 'recipe not found' using errcode = 'P0002';
    end if;
  end if;

  -- ---- ingredients: replace the whole list ----
  delete from public.recipe_ingredients where recipe_id = v_id;
  insert into public.recipe_ingredients (
    recipe_id, position, section, quantity, quantity_max, unit,
    name, note, is_optional, original_text
  )
  select
    v_id,
    (e.ord - 1)::int,
    nullif(trim(e.item ->> 'section'), ''),
    (e.item ->> 'quantity')::numeric,
    (e.item ->> 'quantity_max')::numeric,
    nullif(trim(e.item ->> 'unit'), ''),
    trim(e.item ->> 'name'),
    nullif(trim(e.item ->> 'note'), ''),
    coalesce((e.item ->> 'is_optional')::boolean, false),
    nullif(trim(e.item ->> 'original_text'), '')
  from jsonb_array_elements(coalesce(p_recipe -> 'ingredients', '[]'::jsonb))
       with ordinality as e(item, ord);

  -- ---- steps: replace the whole list ----
  delete from public.recipe_steps where recipe_id = v_id;
  insert into public.recipe_steps (recipe_id, position, section, instruction)
  select
    v_id,
    (e.ord - 1)::int,
    nullif(trim(e.item ->> 'section'), ''),
    trim(e.item ->> 'instruction')
  from jsonb_array_elements(coalesce(p_recipe -> 'steps', '[]'::jsonb))
       with ordinality as e(item, ord);

  -- ---- tags: replace the whole set ----
  delete from public.recipe_tags where recipe_id = v_id;
  insert into public.recipe_tags (recipe_id, tag_id)
  select distinct v_id, t.tag_id::uuid
  from jsonb_array_elements_text(coalesce(p_recipe -> 'tag_ids', '[]'::jsonb)) as t(tag_id);

  -- ---- photos ----
  -- Every file must be inside this recipe's group folder
  if exists (
    select 1
    from jsonb_array_elements(coalesce(p_recipe -> 'photos', '[]'::jsonb)) as p(item)
    where split_part(p.item ->> 'path', '/', 1) <> v_group::text
  ) then
    raise exception 'photo is outside the recipe''s group folder';
  end if;

  -- Keep existing rows (and their upload info); remove the ones taken out
  delete from public.recipe_photos ph
  where ph.recipe_id = v_id
    and ph.image_path not in (
      select p.item ->> 'path'
      from jsonb_array_elements(coalesce(p_recipe -> 'photos', '[]'::jsonb)) as p(item)
    );

  insert into public.recipe_photos (recipe_id, image_path)
  select v_id, p.item ->> 'path'
  from jsonb_array_elements(coalesce(p_recipe -> 'photos', '[]'::jsonb))
       with ordinality as p(item, ord)
  where not exists (
    select 1 from public.recipe_photos ph
    where ph.recipe_id = v_id and ph.image_path = p.item ->> 'path'
  )
  order by p.ord;

  -- Exactly one cover (the one marked, otherwise the first photo).
  -- Clear the old cover first: there is a unique index on the cover.
  select coalesce(
    (select p.item ->> 'path'
       from jsonb_array_elements(coalesce(p_recipe -> 'photos', '[]'::jsonb)) as p(item)
      where coalesce((p.item ->> 'is_cover')::boolean, false)
      limit 1),
    (p_recipe -> 'photos' -> 0 ->> 'path')
  ) into v_cover;

  update public.recipe_photos set is_cover = false
  where recipe_id = v_id and is_cover and image_path is distinct from v_cover;
  update public.recipe_photos set is_cover = true
  where recipe_id = v_id and image_path = v_cover and not is_cover;

  -- ---- page photos (only when the key was sent) ----
  if v_pages is not null then
    if (select count(*) from jsonb_array_elements_text(v_pages))
       <> (select count(distinct x) from jsonb_array_elements_text(v_pages) as x)
    then
      raise exception 'a page appears twice';
    end if;

    if exists (
      select 1
      from jsonb_array_elements_text(v_pages) as x(page_id)
      left join public.source_pages p on p.id = x.page_id::uuid
      where p.id is null or p.group_id <> v_group
    ) then
      raise exception 'page not found in the recipe''s group';
    end if;

    delete from public.recipe_source_pages where recipe_id = v_id;
    insert into public.recipe_source_pages (recipe_id, page_id, position)
    select v_id, x.page_id::uuid, (x.ord - 1)::int
    from jsonb_array_elements_text(v_pages) with ordinality as x(page_id, ord);
  end if;

  return v_id;
end;
$$;


-- =====================================================================
-- 7. Invite links
-- No direct access from the app: only through the functions below.
-- =====================================================================
create table public.group_invites (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references public.groups (id) on delete cascade,
  token_hash  text not null unique,                 -- sha256 of the link's code, never the code
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  used_at     timestamptz,
  used_by     uuid references public.profiles (id) on delete set null,
  revoked_at  timestamptz
);
create index group_invites_group_idx on public.group_invites (group_id, created_at desc);

alter table public.group_invites enable row level security;
revoke all on public.group_invites from anon, authenticated;

create or replace function public.invite_hash(p_token text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
$$;
revoke all on function public.invite_hash(text) from public, anon, authenticated;

-- Shared checks: logged in, a member / manager of a FAMILY kitchen
create or replace function public.assert_family_owner(p_group_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_group_owner(p_group_id) then
    raise exception 'not allowed' using errcode = 'FA001';
  end if;
  if (select is_personal from public.groups where id = p_group_id) then
    raise exception 'personal kitchen' using errcode = 'FA003';
  end if;
end;
$$;
revoke all on function public.assert_family_owner(uuid) from public, anon, authenticated;

create or replace function public.clean_family_name(p_name text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
begin
  if length(v) not between 1 and 60 then
    raise exception 'bad name' using errcode = 'FA002';
  end if;
  return v;
end;
$$;
revoke all on function public.clean_family_name(text) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- My kitchens: personal first, then families by name
-- ---------------------------------------------------------------------
create or replace function public.my_kitchens()
returns table (id uuid, name text, is_personal boolean, role public.group_role, member_count int)
language sql
stable
security definer
set search_path = ''
as $$
  select g.id, g.name, g.is_personal, m.role,
         (select count(*)::int from public.group_members x where x.group_id = g.id)
  from public.group_members m
  join public.groups g on g.id = m.group_id
  where m.user_id = auth.uid()
  order by g.is_personal desc, g.name, g.created_at;
$$;

-- ---------------------------------------------------------------------
-- Create / rename / delete a family
-- ---------------------------------------------------------------------
create or replace function public.create_family(p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name  text := public.clean_family_name(p_name);
  v_id    uuid;
begin
  if auth.uid() is null then
    raise exception 'not logged in' using errcode = 'FA001';
  end if;
  if (select count(*) from public.group_members m join public.groups g on g.id = m.group_id
      where m.user_id = auth.uid() and not g.is_personal) >= 20 then
    raise exception 'too many families' using errcode = 'FA006';
  end if;

  insert into public.groups (name, is_personal, created_by)
  values (v_name, false, auth.uid())
  returning id into v_id;
  insert into public.group_members (group_id, user_id, role)
  values (v_id, auth.uid(), 'owner');
  return v_id;
end;
$$;

create or replace function public.rename_family(p_group_id uuid, p_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_family_owner(p_group_id);
  update public.groups set name = public.clean_family_name(p_name) where id = p_group_id;
end;
$$;

-- Only an empty family (no recipes — trash included —, books or page photos)
create or replace function public.delete_family(p_group_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_family_owner(p_group_id);
  if exists (select 1 from public.recipes where group_id = p_group_id)
     or exists (select 1 from public.cookbooks where group_id = p_group_id)
     or exists (select 1 from public.source_pages where group_id = p_group_id)
  then
    raise exception 'family not empty' using errcode = 'FA007';
  end if;
  delete from public.groups where id = p_group_id;
end;
$$;

-- ---------------------------------------------------------------------
-- Members
-- ---------------------------------------------------------------------
create or replace function public.family_members(p_group_id uuid)
returns table (user_id uuid, display_name text, role public.group_role, joined_at timestamptz,
               is_me boolean, recipes int)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_group_member(p_group_id) then
    raise exception 'not allowed' using errcode = 'FA001';
  end if;
  return query
  select m.user_id, coalesce(nullif(p.display_name, ''), '—'), m.role, m.created_at,
         m.user_id = auth.uid(),
         (select count(*)::int from public.recipes r
          where r.group_id = p_group_id and r.created_by = m.user_id and r.deleted_at is null)
  from public.group_members m
  join public.profiles p on p.id = m.user_id
  where m.group_id = p_group_id
  order by (m.role = 'owner') desc, m.created_at;
end;
$$;

-- Make someone a manager / a regular member
create or replace function public.set_member_role(p_group_id uuid, p_user_id uuid, p_role public.group_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_family_owner(p_group_id);
  if p_role is null then
    raise exception 'bad role' using errcode = 'FA008';
  end if;
  perform 1 from public.group_members where group_id = p_group_id for update;
  if not exists (select 1 from public.group_members where group_id = p_group_id and user_id = p_user_id) then
    raise exception 'no such member' using errcode = 'FA008';
  end if;
  if p_role = 'member'
     and not exists (select 1 from public.group_members
                     where group_id = p_group_id and role = 'owner' and user_id <> p_user_id)
  then
    raise exception 'last manager' using errcode = 'FA004';
  end if;
  update public.group_members set role = p_role where group_id = p_group_id and user_id = p_user_id;
end;
$$;

-- A member leaves the family (or is removed). What she wrote in the
-- family stays there; her open invites and pending scan answers there go.
create or replace function public.drop_member(p_group_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.group_invites set revoked_at = now()
  where group_id = p_group_id and created_by = p_user_id and used_at is null and revoked_at is null;
  delete from public.scan_drafts where group_id = p_group_id and created_by = p_user_id;
  delete from public.group_members where group_id = p_group_id and user_id = p_user_id;
end;
$$;
revoke all on function public.drop_member(uuid, uuid) from public, anon, authenticated;

create or replace function public.remove_member(p_group_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_family_owner(p_group_id);
  if p_user_id = auth.uid() then
    raise exception 'use leave_family' using errcode = 'FA008';
  end if;
  if not exists (select 1 from public.group_members where group_id = p_group_id and user_id = p_user_id) then
    raise exception 'no such member' using errcode = 'FA008';
  end if;
  perform public.drop_member(p_group_id, p_user_id);
end;
$$;

create or replace function public.leave_family(p_group_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.group_role;
begin
  select role into v_role from public.group_members
  where group_id = p_group_id and user_id = auth.uid();
  if auth.uid() is null or v_role is null then
    raise exception 'not allowed' using errcode = 'FA001';
  end if;
  if (select is_personal from public.groups where id = p_group_id) then
    raise exception 'personal kitchen' using errcode = 'FA003';
  end if;
  -- Lock the members so two people can't leave at the same moment
  perform 1 from public.group_members where group_id = p_group_id for update;
  if not exists (select 1 from public.group_members where group_id = p_group_id and user_id <> auth.uid()) then
    raise exception 'last member' using errcode = 'FA005';
  end if;
  if v_role = 'owner' and not exists (
    select 1 from public.group_members
    where group_id = p_group_id and role = 'owner' and user_id <> auth.uid()
  ) then
    raise exception 'last manager' using errcode = 'FA004';
  end if;
  perform public.drop_member(p_group_id, auth.uid());
end;
$$;

-- ---------------------------------------------------------------------
-- Invites
-- ---------------------------------------------------------------------
-- Returns the code ONCE (only its hash is stored)
create or replace function public.create_invite(p_group_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token   text;
  v_id      uuid;
  v_expires timestamptz := now() + interval '7 days';
begin
  perform public.assert_family_owner(p_group_id);
  if (select count(*) from public.group_invites
      where group_id = p_group_id and used_at is null and revoked_at is null and expires_at > now()) >= 20 then
    raise exception 'too many invites' using errcode = 'FA009';
  end if;
  if (select count(*) from public.group_members where group_id = p_group_id) >= 50 then
    raise exception 'family is full' using errcode = 'FA014';
  end if;

  -- 24 random bytes -> 32 letters/digits/-/_ (safe in a link)
  v_token := translate(rtrim(encode(extensions.gen_random_bytes(24), 'base64'), '='), '+/', '-_');
  insert into public.group_invites (group_id, token_hash, created_by, expires_at)
  values (p_group_id, public.invite_hash(v_token), auth.uid(), v_expires)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_token, 'expires_at', v_expires);
end;
$$;

create or replace function public.revoke_invite(p_invite_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_group uuid;
begin
  select group_id into v_group from public.group_invites where id = p_invite_id;
  if v_group is null then
    raise exception 'invite not found' using errcode = 'FA010';
  end if;
  perform public.assert_family_owner(v_group);
  update public.group_invites set revoked_at = now()
  where id = p_invite_id and used_at is null and revoked_at is null;
end;
$$;

-- The family's invites (managers only), newest first
create or replace function public.family_invites(p_group_id uuid)
returns table (id uuid, created_at timestamptz, expires_at timestamptz, used_at timestamptz,
               revoked_at timestamptz, created_by_name text, used_by_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_family_owner(p_group_id);
  return query
  select i.id, i.created_at, i.expires_at, i.used_at, i.revoked_at,
         coalesce(c.display_name, ''), coalesce(u.display_name, '')
  from public.group_invites i
  left join public.profiles c on c.id = i.created_by
  left join public.profiles u on u.id = i.used_by
  where i.group_id = p_group_id
    and i.created_at > now() - interval '60 days'
  order by i.created_at desc
  limit 50;
end;
$$;

-- What the invite page shows. Works before logging in (the code is the secret).
--   status: ok | member | expired | used | revoked | invalid
--   family / invited_by: only for ok / member
create or replace function public.invite_preview(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v record;
begin
  if p_token is null or length(p_token) not between 20 and 100 then
    return jsonb_build_object('status', 'invalid');
  end if;
  select i.*, g.name as family_name, p.display_name as inviter
  into v
  from public.group_invites i
  join public.groups g on g.id = i.group_id
  left join public.profiles p on p.id = i.created_by
  where i.token_hash = public.invite_hash(p_token);

  if not found then
    return jsonb_build_object('status', 'invalid');
  end if;
  if auth.uid() is not null and exists (
    select 1 from public.group_members where group_id = v.group_id and user_id = auth.uid()
  ) then
    return jsonb_build_object('status', 'member', 'family', v.family_name,
                              'invited_by', coalesce(v.inviter, ''), 'group_id', v.group_id);
  end if;
  if v.revoked_at is not null then return jsonb_build_object('status', 'revoked'); end if;
  if v.used_at is not null then return jsonb_build_object('status', 'used'); end if;
  if v.expires_at <= now() then return jsonb_build_object('status', 'expired'); end if;
  return jsonb_build_object('status', 'ok', 'family', v.family_name, 'invited_by', coalesce(v.inviter, ''));
end;
$$;

-- Join with an invite. Already a member -> fine, the link isn't used up.
create or replace function public.accept_invite(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
begin
  if auth.uid() is null then
    raise exception 'not logged in' using errcode = 'FA001';
  end if;
  select * into v from public.group_invites
  where token_hash = public.invite_hash(p_token)
  for update;
  if not found then
    raise exception 'invite not found' using errcode = 'FA010';
  end if;
  if exists (select 1 from public.group_members where group_id = v.group_id and user_id = auth.uid()) then
    return v.group_id;
  end if;
  if v.revoked_at is not null then
    raise exception 'invite cancelled' using errcode = 'FA013';
  end if;
  if v.used_at is not null then
    raise exception 'invite used' using errcode = 'FA012';
  end if;
  if v.expires_at <= now() then
    raise exception 'invite expired' using errcode = 'FA011';
  end if;
  if (select count(*) from public.group_members where group_id = v.group_id) >= 50 then
    raise exception 'family is full' using errcode = 'FA014';
  end if;

  insert into public.group_members (group_id, user_id, role)
  values (v.group_id, auth.uid(), 'member');
  update public.group_invites set used_at = now(), used_by = auth.uid() where id = v.id;
  return v.group_id;
end;
$$;


-- =====================================================================
-- 8. Moving a recipe / a book to another kitchen
--
-- Two steps, because image files can't be copied from SQL:
--   1. move_*_plan(...)  checks she may, and lists the image files to copy
--   2. the app copies each file into the target kitchen's folder
--      (same sub-folder, new name; "-thumb" copies too)
--   3. move_*(..., p_files)  p_files = {"<old path>": "<new path>", ...}
--      checks every new file exists, then moves all the rows in one
--      transaction, and returns the old paths nothing uses any more
--      (the app deletes those files).
-- Books: a recipe's book goes with it — to a book with the same title in
-- the target kitchen if there is one, otherwise a copy of the book is made
-- there. Page photos shared with a recipe that stays get a copy.
-- =====================================================================

create or replace function public.normalized_title(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(regexp_replace(trim(coalesce(p, '')), '\s+', ' ', 'g'));
$$;
revoke all on function public.normalized_title(text) from public, anon, authenticated;

-- The book a moved recipe should point at in the target kitchen
-- (null = no book there yet -> a copy will be made)
create or replace function public.matching_cookbook(p_cookbook_id uuid, p_target uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select t.id
  from public.cookbooks s
  join public.cookbooks t
    on t.group_id = p_target and public.normalized_title(t.title) = public.normalized_title(s.title)
  where s.id = p_cookbook_id
  order by t.created_at
  limit 1;
$$;
revoke all on function public.matching_cookbook(uuid, uuid) from public, anon, authenticated;

-- Checks for one recipe; raises FA020 when she may not move it
create or replace function public.assert_can_move_recipe(p_recipe_id uuid, p_target uuid, p_allow_trash boolean)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v record;
begin
  select * into v from public.recipes where id = p_recipe_id;
  if not found
     or auth.uid() is null
     or not public.can_edit_recipe(p_recipe_id)
     or not public.is_group_member(p_target)
     or v.group_id = p_target
     or (v.deleted_at is not null and not p_allow_trash)
  then
    raise exception 'can''t move this recipe' using errcode = 'FA020';
  end if;
end;
$$;
revoke all on function public.assert_can_move_recipe(uuid, uuid, boolean) from public, anon, authenticated;

-- The image files of a recipe (photos + page photos), main files only
create or replace function public.recipe_files(p_recipe_id uuid)
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select image_path from public.recipe_photos where recipe_id = p_recipe_id
  union
  select p.image_path from public.recipe_source_pages l
  join public.source_pages p on p.id = l.page_id
  where l.recipe_id = p_recipe_id;
$$;
revoke all on function public.recipe_files(uuid) from public, anon, authenticated;

create or replace function public.move_recipe_plan(p_recipe_id uuid, p_target uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_book   uuid;
  v_match  uuid;
  v_files  text[];
begin
  perform public.assert_can_move_recipe(p_recipe_id, p_target, false);
  select cookbook_id into v_book from public.recipes where id = p_recipe_id;
  v_files := array(select public.recipe_files(p_recipe_id));
  if v_book is not null then
    v_match := public.matching_cookbook(v_book, p_target);
    if v_match is null then
      -- A copy of the book will be made: its cover too
      v_files := v_files || array(select cover_image_path from public.cookbooks
                                  where id = v_book and cover_image_path is not null);
    end if;
  end if;
  return jsonb_build_object(
    'files', to_jsonb(v_files),
    'book', case when v_book is null then 'none' when v_match is null then 'copy' else 'match' end
  );
end;
$$;

-- Every old file must be mapped to a file that exists in the target folder
create or replace function public.check_moved_files(p_files jsonb, p_needed text[], p_target uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_old text;
  v_new text;
begin
  if p_files is null or jsonb_typeof(p_files) <> 'object' then
    raise exception 'files must be an object' using errcode = 'FA022';
  end if;
  foreach v_old in array coalesce(p_needed, '{}') loop
    v_new := p_files ->> v_old;
    if v_new is null
       or split_part(v_new, '/', 1) <> p_target::text
       or split_part(v_new, '/', 2) <> split_part(v_old, '/', 2)
       or not exists (select 1 from storage.objects
                      where bucket_id = 'recipe-images' and name = v_new)
    then
      raise exception 'image file missing: %', v_old using errcode = 'FA022';
    end if;
  end loop;
end;
$$;
revoke all on function public.check_moved_files(jsonb, text[], uuid) from public, anon, authenticated;

-- Moves the rows of one recipe (checks are done by the caller)
create or replace function public.move_recipe_rows(p_recipe_id uuid, p_target uuid, p_book uuid, p_files jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_page record;
  v_new  uuid;
begin
  perform set_config('app.moving', 'on', true);

  update public.recipes set group_id = p_target, cookbook_id = p_book where id = p_recipe_id;

  update public.recipe_photos set image_path = p_files ->> image_path
  where recipe_id = p_recipe_id;

  for v_page in
    select p.*, l.position as link_position
    from public.recipe_source_pages l
    join public.source_pages p on p.id = l.page_id
    where l.recipe_id = p_recipe_id
  loop
    if v_page.group_id = p_target then
      continue; -- already copied there for an earlier recipe of the same book
    end if;
    if exists (select 1 from public.recipe_source_pages
               where page_id = v_page.id and recipe_id <> p_recipe_id) then
      -- Also used by a recipe that stays: this recipe gets its own copy
      insert into public.source_pages (group_id, cookbook_id, page_number, image_path, uploaded_by, created_at)
      values (p_target, p_book, v_page.page_number, p_files ->> v_page.image_path,
              v_page.uploaded_by, v_page.created_at)
      returning id into v_new;
      delete from public.recipe_source_pages where recipe_id = p_recipe_id and page_id = v_page.id;
      insert into public.recipe_source_pages (recipe_id, page_id, position)
      values (p_recipe_id, v_new, v_page.link_position);
    else
      update public.source_pages
      set group_id = p_target, cookbook_id = p_book, image_path = p_files ->> v_page.image_path
      where id = v_page.id;
    end if;
  end loop;

  -- Pending scan answers of the moved pages follow them
  update public.scan_drafts d set group_id = p_target
  where d.group_id <> p_target
    and d.page_ids <@ array(select page_id from public.recipe_source_pages where recipe_id = p_recipe_id)
    and not exists (select 1 from public.scan_drafts x
                    where x.group_id = p_target and x.page_ids = d.page_ids);

  perform set_config('app.moving', 'off', true);
end;
$$;
revoke all on function public.move_recipe_rows(uuid, uuid, uuid, jsonb) from public, anon, authenticated;

-- A copy of a book in the target kitchen (the cover is in p_files)
create or replace function public.copy_cookbook(p_cookbook_id uuid, p_target uuid, p_files jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.cookbooks (group_id, title, author, language, notes, cover_image_path, created_by)
  select p_target, title, author, language, notes,
         case when cover_image_path is null then null else p_files ->> cover_image_path end,
         auth.uid()
  from public.cookbooks where id = p_cookbook_id
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.copy_cookbook(uuid, uuid, jsonb) from public, anon, authenticated;

-- Old files that no row uses any more (the app deletes them)
create or replace function public.unused_files(p_paths text[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb)
  from unnest(coalesce(p_paths, '{}')) as x
  where not exists (select 1 from public.recipe_photos where image_path = x)
    and not exists (select 1 from public.source_pages where image_path = x)
    and not exists (select 1 from public.cookbooks where cover_image_path = x);
$$;
revoke all on function public.unused_files(text[]) from public, anon, authenticated;

create or replace function public.move_recipe(p_recipe_id uuid, p_target uuid, p_files jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_book    uuid;
  v_target_book uuid;
  v_needed  text[];
begin
  -- Lock the recipe so two moves can't run at once
  perform 1 from public.recipes where id = p_recipe_id for update;
  perform public.assert_can_move_recipe(p_recipe_id, p_target, false);

  select cookbook_id into v_book from public.recipes where id = p_recipe_id;
  v_needed := array(select public.recipe_files(p_recipe_id));
  if v_book is not null then
    v_target_book := public.matching_cookbook(v_book, p_target);
    if v_target_book is null then
      v_needed := v_needed || array(select cover_image_path from public.cookbooks
                                    where id = v_book and cover_image_path is not null);
    end if;
  end if;
  perform public.check_moved_files(p_files, v_needed, p_target);

  if v_book is not null and v_target_book is null then
    v_target_book := public.copy_cookbook(v_book, p_target, p_files);
  end if;
  perform public.move_recipe_rows(p_recipe_id, p_target, v_target_book, p_files);

  return jsonb_build_object(
    'unused', public.unused_files(array(select jsonb_object_keys(p_files)))
  );
end;
$$;

-- A whole book with all its recipes (trash included). Allowed when she
-- may edit the book and every recipe in it.
create or replace function public.assert_can_move_cookbook(p_cookbook_id uuid, p_target uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v record;
begin
  select * into v from public.cookbooks where id = p_cookbook_id;
  if not found
     or auth.uid() is null
     or not public.is_group_member(v.group_id)
     or not (v.created_by = auth.uid() or public.is_group_owner(v.group_id))
     or not public.is_group_member(p_target)
     or v.group_id = p_target
  then
    raise exception 'can''t move this book' using errcode = 'FA020';
  end if;
  if exists (select 1 from public.recipes r
             where r.cookbook_id = p_cookbook_id and not public.can_edit_recipe(r.id)) then
    raise exception 'the book has recipes of other people' using errcode = 'FA021';
  end if;
end;
$$;
revoke all on function public.assert_can_move_cookbook(uuid, uuid) from public, anon, authenticated;

create or replace function public.cookbook_files(p_cookbook_id uuid, p_with_cover boolean)
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select public.recipe_files(r.id) from public.recipes r where r.cookbook_id = p_cookbook_id
  union
  select image_path from public.source_pages where cookbook_id = p_cookbook_id
  union
  select cover_image_path from public.cookbooks
  where id = p_cookbook_id and cover_image_path is not null and p_with_cover;
$$;
revoke all on function public.cookbook_files(uuid, boolean) from public, anon, authenticated;

create or replace function public.move_cookbook_plan(p_cookbook_id uuid, p_target uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_match uuid;
begin
  perform public.assert_can_move_cookbook(p_cookbook_id, p_target);
  v_match := public.matching_cookbook(p_cookbook_id, p_target);
  return jsonb_build_object(
    -- the cover is copied only when the book itself moves
    'files', to_jsonb(array(select public.cookbook_files(p_cookbook_id, v_match is null))),
    'recipes', (select count(*) from public.recipes where cookbook_id = p_cookbook_id),
    'book', case when v_match is null then 'move' else 'match' end
  );
end;
$$;

-- Same title in the target kitchen -> the recipes join that book and this
-- book is removed; otherwise the book itself moves.
-- Page photos of the book that no recipe uses (an unfinished scan) move too.
create or replace function public.move_cookbook(p_cookbook_id uuid, p_target uuid, p_files jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_match   uuid;
  v_recipe  uuid;
  v_source  uuid;
begin
  perform 1 from public.cookbooks where id = p_cookbook_id for update;
  perform 1 from public.recipes where cookbook_id = p_cookbook_id for update;
  perform public.assert_can_move_cookbook(p_cookbook_id, p_target);

  select group_id into v_source from public.cookbooks where id = p_cookbook_id;
  v_match := public.matching_cookbook(p_cookbook_id, p_target);
  perform public.check_moved_files(
    p_files, array(select public.cookbook_files(p_cookbook_id, v_match is null)), p_target);

  if v_match is null then
    -- No book with this title there: the book itself moves
    perform set_config('app.moving', 'on', true);
    update public.cookbooks
    set group_id = p_target,
        cover_image_path = case when cover_image_path is null then null
                                else p_files ->> cover_image_path end
    where id = p_cookbook_id;
    v_match := p_cookbook_id;
  end if;

  for v_recipe in select id from public.recipes
                  where cookbook_id = p_cookbook_id and group_id = v_source loop
    perform public.move_recipe_rows(v_recipe, p_target, v_match, p_files);
  end loop;

  -- Page photos of the book that no recipe uses (an unfinished scan)
  perform set_config('app.moving', 'on', true);
  update public.source_pages p
  set group_id = p_target, cookbook_id = v_match, image_path = p_files ->> p.image_path
  where p.cookbook_id = p_cookbook_id and p.group_id = v_source;
  perform set_config('app.moving', 'off', true);
  update public.scan_drafts d set group_id = p_target
  where d.group_id = v_source
    and d.page_ids <@ array(select id from public.source_pages where group_id = p_target)
    and not exists (select 1 from public.scan_drafts x where x.group_id = p_target and x.page_ids = d.page_ids);

  if v_match <> p_cookbook_id then
    delete from public.cookbooks where id = p_cookbook_id;
  end if;

  return jsonb_build_object(
    'book_id', v_match,
    'unused', public.unused_files(array(select jsonb_object_keys(p_files)))
  );
end;
$$;


-- =====================================================================
-- 9. Site admin: families at a glance (numbers only)
-- =====================================================================
create or replace function public.admin_families()
returns table (group_id uuid, name text, created_at timestamptz, members int, managers int,
               recipes int, open_invites int)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  return query
  select g.id, g.name, g.created_at,
         (select count(*)::int from public.group_members m where m.group_id = g.id),
         (select count(*)::int from public.group_members m where m.group_id = g.id and m.role = 'owner'),
         (select count(*)::int from public.recipes r where r.group_id = g.id and r.deleted_at is null),
         (select count(*)::int from public.group_invites i
          where i.group_id = g.id and i.used_at is null and i.revoked_at is null and i.expires_at > now())
  from public.groups g
  where not g.is_personal
  order by g.created_at desc;
end;
$$;


-- =====================================================================
-- 10. Who may call what
-- =====================================================================
do $$
declare
  f text;
begin
  foreach f in array array[
    'my_kitchens()', 'create_family(text)', 'rename_family(uuid, text)', 'delete_family(uuid)',
    'family_members(uuid)', 'set_member_role(uuid, uuid, public.group_role)',
    'remove_member(uuid, uuid)', 'leave_family(uuid)',
    'create_invite(uuid)', 'revoke_invite(uuid)', 'family_invites(uuid)', 'accept_invite(text)',
    'move_recipe_plan(uuid, uuid)', 'move_recipe(uuid, uuid, jsonb)',
    'move_cookbook_plan(uuid, uuid)', 'move_cookbook(uuid, uuid, jsonb)',
    'admin_families()'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;

-- The invite page works before logging in
revoke all on function public.invite_preview(text) from public;
grant execute on function public.invite_preview(text) to anon, authenticated;

commit;

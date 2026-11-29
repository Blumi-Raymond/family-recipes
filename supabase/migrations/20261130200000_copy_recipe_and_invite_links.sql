-- =====================================================================
-- Copy a recipe to another kitchen + open invite links can be copied again
--
-- How to run: Supabase dashboard → SQL Editor → New query → paste → Run
-- (once, after 20261130100000_family_sharing.sql). The whole file is one
-- transaction: if anything fails, nothing changes. Running it a second
-- time by mistake stops at the start without changing anything.
--
-- What it adds:
--   * copy_recipe_plan / copy_recipe — a copy of a recipe in another of her
--     kitchens (the original stays where it is). Allowed for every member
--     who can see the recipe (not only who wrote it): she becomes the
--     author of the copy. Photos, page photos, tags and translations come
--     along; the book like in a move (a book with the same title there, or
--     a copy of the book). The app copies the image files first (new
--     names), the database checks they exist and adds all the rows in one
--     transaction.
--   * Invite links: the link itself is kept now (until it's used, cancelled
--     or expired), so a manager can copy an open link again. Only managers
--     of the family can read it (family_invites). Links made before this
--     file have only the fingerprint — they can still be cancelled.
--
-- Error codes: FA020 can't copy (not allowed / same kitchen / in the
-- trash), FA022 an image file is missing (copy it first).
-- =====================================================================

begin;

do $$
begin
  if to_regprocedure('public.copy_recipe(uuid, uuid, jsonb)') is not null then
    raise exception 'This migration already ran (copy_recipe exists). Nothing was changed.';
  end if;
end;
$$;


-- =====================================================================
-- 1. Invite links can be copied again
-- =====================================================================

alter table public.group_invites add column token text;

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
  insert into public.group_invites (group_id, token_hash, token, created_by, expires_at)
  values (p_group_id, public.invite_hash(v_token), v_token, auth.uid(), v_expires)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_token, 'expires_at', v_expires);
end;
$$;

-- A used or cancelled link: the code itself isn't needed any more
create or replace function public.forget_invite_token()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.used_at is not null or new.revoked_at is not null then
    new.token := null;
  end if;
  return new;
end;
$$;

create trigger group_invites_forget_token
  before update on public.group_invites
  for each row execute function public.forget_invite_token();

-- The family's invites (managers only), newest first. token: only while
-- the link is open (and only for links made after this file).
drop function public.family_invites(uuid);
create function public.family_invites(p_group_id uuid)
returns table (id uuid, created_at timestamptz, expires_at timestamptz, used_at timestamptz,
               revoked_at timestamptz, created_by_name text, used_by_name text, token text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_family_owner(p_group_id);
  return query
  select i.id, i.created_at, i.expires_at, i.used_at, i.revoked_at,
         coalesce(c.display_name, ''), coalesce(u.display_name, ''),
         case when i.used_at is null and i.revoked_at is null and i.expires_at > now()
              then i.token end
  from public.group_invites i
  left join public.profiles c on c.id = i.created_by
  left join public.profiles u on u.id = i.used_by
  where i.group_id = p_group_id
    and i.created_at > now() - interval '60 days'
  order by i.created_at desc
  limit 50;
end;
$$;


-- =====================================================================
-- 2. Copy a recipe to another kitchen
-- =====================================================================

-- Checks; raises FA020 when she may not copy it
create or replace function public.assert_can_copy_recipe(p_recipe_id uuid, p_target uuid)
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
     or not public.is_group_member(v.group_id)
     or not public.is_group_member(p_target)
     or v.group_id = p_target
     or v.deleted_at is not null
  then
    raise exception 'can''t copy this recipe' using errcode = 'FA020';
  end if;
end;
$$;
revoke all on function public.assert_can_copy_recipe(uuid, uuid) from public, anon, authenticated;

-- The files to copy (the same list as for a move)
create or replace function public.copy_recipe_plan(p_recipe_id uuid, p_target uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_book  uuid;
  v_files text[];
begin
  perform public.assert_can_copy_recipe(p_recipe_id, p_target);
  select cookbook_id into v_book from public.recipes where id = p_recipe_id;
  v_files := array(select public.recipe_files(p_recipe_id));
  if v_book is not null and public.matching_cookbook(v_book, p_target) is null then
    v_files := v_files || array(select cover_image_path from public.cookbooks
                                where id = v_book and cover_image_path is not null);
  end if;
  return jsonb_build_object('files', to_jsonb(v_files));
end;
$$;

-- p_files: { "<old path>": "<new path in the target folder>" }
-- -> { id: the new recipe, unused: [] }
create or replace function public.copy_recipe(p_recipe_id uuid, p_target uuid, p_files jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_book        uuid;
  v_target_book uuid;
  v_needed      text[];
  v_new         uuid;
  v_page        record;
  v_page_new    uuid;
begin
  perform public.assert_can_copy_recipe(p_recipe_id, p_target);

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

  insert into public.recipes (
    group_id, title, description, language, kosher_type, yield_text, servings,
    prep_minutes, cook_minutes, total_minutes, notes, cookbook_id, page_number,
    source_note, source_type, created_by)
  select p_target, title, description, language, kosher_type, yield_text, servings,
         prep_minutes, cook_minutes, total_minutes, notes, v_target_book, page_number,
         source_note, source_type, auth.uid()
  from public.recipes where id = p_recipe_id
  returning id into v_new;

  insert into public.recipe_ingredients (recipe_id, position, section, original_text,
    quantity, quantity_max, unit, name, note, is_optional)
  select v_new, position, section, original_text, quantity, quantity_max, unit, name, note, is_optional
  from public.recipe_ingredients where recipe_id = p_recipe_id;

  insert into public.recipe_steps (recipe_id, position, section, instruction)
  select v_new, position, section, instruction
  from public.recipe_steps where recipe_id = p_recipe_id;

  insert into public.recipe_tags (recipe_id, tag_id)
  select v_new, tag_id from public.recipe_tags where recipe_id = p_recipe_id;

  insert into public.recipe_photos (recipe_id, image_path, is_cover, uploaded_by, created_at)
  select v_new, p_files ->> image_path, is_cover, auth.uid(), created_at
  from public.recipe_photos where recipe_id = p_recipe_id;

  -- Page photos: each gets its own copy in the target kitchen
  for v_page in
    select p.*, l.position as link_position
    from public.recipe_source_pages l
    join public.source_pages p on p.id = l.page_id
    where l.recipe_id = p_recipe_id
    order by l.position
  loop
    insert into public.source_pages (group_id, cookbook_id, page_number, image_path, uploaded_by, created_at)
    values (p_target, v_target_book, v_page.page_number, p_files ->> v_page.image_path,
            auth.uid(), v_page.created_at)
    returning id into v_page_new;
    insert into public.recipe_source_pages (recipe_id, page_id, position)
    values (v_new, v_page_new, v_page.link_position);
  end loop;

  -- The translations are of the same text: no need to translate again
  insert into public.recipe_translations (recipe_id, language, title, content, source_hash, model)
  select v_new, language, title, content, source_hash, model
  from public.recipe_translations where recipe_id = p_recipe_id;

  return jsonb_build_object('id', v_new, 'unused', '[]'::jsonb);
end;
$$;


-- =====================================================================
-- 3. Who may call what
-- =====================================================================
do $$
declare
  f text;
begin
  foreach f in array array[
    'family_invites(uuid)', 'copy_recipe_plan(uuid, uuid)', 'copy_recipe(uuid, uuid, jsonb)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;

commit;

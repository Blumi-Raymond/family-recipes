-- =====================================================================
-- Admin page: who may manage the site, and what the admin can see/do.
--
-- How to run: Supabase dashboard → SQL Editor → New query → paste → Run
-- (run once, AFTER 20261129100000_recipe_translations.sql)
-- Then make yourself the admin (one line, with your login email):
--   insert into public.app_admins (user_id)
--   select id from auth.users where email = 'YOUR@EMAIL';
--
-- What it adds:
--   1. app_admins — who is an admin. Nobody after this file runs; the
--      line above adds you. Changed only from Supabase (no app writes).
--   2. is_admin() — for the site: show the "Admin" link / page.
--   3. translation_log — a row for every paid translation call (also the
--      failed ones), so the admin sees costs and failures. Written only
--      through log_translation(), only by users allowed to translate.
--   4. Admin functions (each checks is_admin() itself — the page hiding
--      is only for looks; error AD001 for anyone else):
--        admin_users()                 users, their counts, scan allowance
--        admin_set_scan_allowance(...) give / change / take away scanning
--        admin_usage(from, to)         scans + translations: counts,
--                                      tokens, cost, failures
--        admin_tags() / admin_save_tag(...) / admin_delete_tag(id)
--        admin_storage()               files, size, unused files
--
-- Security: all admin functions are SECURITY DEFINER with an empty
-- search_path, and refuse anyone not in app_admins. They are the only
-- way the app reads other users' data. Users still see only their own
-- rows everywhere else (RLS unchanged).
--
-- The whole file is ONE transaction: if anything fails, nothing changes.
-- Running it twice by mistake stops at the start, without harm.
-- =====================================================================

begin;

do $$
begin
  if to_regclass('public.recipe_translations') is null then
    raise exception 'Run 20261129100000_recipe_translations.sql first';
  end if;
  if to_regclass('public.app_admins') is not null then
    raise exception 'This file already ran (app_admins exists) — nothing changed';
  end if;
end $$;


-- =====================================================================
-- 1. app_admins
-- =====================================================================
create table public.app_admins (
  user_id     uuid primary key references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now()
);
alter table public.app_admins enable row level security;
revoke all on public.app_admins from anon, authenticated;   -- no policies: invisible to the app


-- =====================================================================
-- 2. is_admin() / assert_admin()
-- =====================================================================
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.app_admins where user_id = (select auth.uid()));
$$;

create or replace function public.assert_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = 'AD001';
  end if;
end;
$$;


-- =====================================================================
-- 3. translation_log + log_translation()
-- =====================================================================
create table public.translation_log (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.profiles (id) on delete cascade,
  recipe_id      uuid references public.recipes (id) on delete set null,
  model          text not null check (length(trim(model)) between 1 and 100),
  status         text not null check (status in ('succeeded', 'failed')),
  error_code     text check (length(error_code) <= 40),
  input_tokens   int check (input_tokens  >= 0),
  output_tokens  int check (output_tokens >= 0),
  cost_usd       numeric(10, 6) check (cost_usd >= 0),
  created_at     timestamptz not null default now()
);
create index translation_log_created_at on public.translation_log (created_at);
alter table public.translation_log enable row level security;
revoke all on public.translation_log from anon, authenticated;

-- p_error null = succeeded. Only users allowed to translate (a scan
-- allowance row), only for a recipe they can open.
create or replace function public.log_translation(
  p_recipe_id     uuid,
  p_model         text,
  p_error         text,
  p_input_tokens  int,
  p_output_tokens int,
  p_cost_usd      numeric
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null
     or not exists (select 1 from public.scan_allowances where user_id = v_user)
     or not public.can_access_recipe(p_recipe_id) then
    raise exception 'not allowed' using errcode = 'AD001';
  end if;
  insert into public.translation_log
    (user_id, recipe_id, model, status, error_code, input_tokens, output_tokens, cost_usd)
  values (
    v_user, p_recipe_id, left(p_model, 100),
    case when p_error is null then 'succeeded' else 'failed' end,
    left(p_error, 40),
    greatest(p_input_tokens, 0), greatest(p_output_tokens, 0), greatest(p_cost_usd, 0)
  );
end;
$$;


-- =====================================================================
-- 4. Admin functions
-- =====================================================================

-- Users: account, counts (numbers only — never the recipes themselves),
-- scan allowance and use.
create or replace function public.admin_users()
returns table (
  user_id          uuid,
  email            text,
  display_name     text,
  provider         text,
  created_at       timestamptz,
  last_sign_in_at  timestamptz,
  is_admin         boolean,
  recipes          int,
  trashed          int,
  books            int,
  scan_allowed     boolean,
  daily_limit      int,
  scan_credits     int,
  scan_note        text,
  scans_today      int,
  scans_30d        int
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  return query
  select
    p.id,
    u.email::text,
    p.display_name,
    coalesce(u.raw_app_meta_data ->> 'provider', ''),
    u.created_at,
    u.last_sign_in_at,
    exists (select 1 from public.app_admins ad where ad.user_id = p.id),
    (select count(*)::int from public.recipes r where r.created_by = p.id and r.deleted_at is null),
    (select count(*)::int from public.recipes r where r.created_by = p.id and r.deleted_at is not null),
    (select count(*)::int from public.cookbooks b where b.created_by = p.id),
    a.user_id is not null,
    coalesce(a.daily_limit, 0),
    coalesce(a.scan_credits, 0),
    a.note,
    (select count(*)::int from public.scans s where s.user_id = p.id and s.created_at >= public.scan_day_start()),
    (select count(*)::int from public.scans s where s.user_id = p.id and s.created_at >= now() - interval '30 days')
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.scan_allowances a on a.user_id = p.id
  order by u.created_at;
end;
$$;

-- Give / change scanning (p_daily_limit null = take it away: no row).
-- Errors: AD001 not admin, AD002 values out of range / no such user.
create or replace function public.admin_set_scan_allowance(
  p_user_id      uuid,
  p_daily_limit  int,
  p_credits      int,
  p_note         text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'no such user' using errcode = 'AD002';
  end if;
  if p_daily_limit is null then
    delete from public.scan_allowances where user_id = p_user_id;
    return;
  end if;
  if p_daily_limit not between 0 and 500
     or coalesce(p_credits, 0) not between 0 and 100000
     or length(coalesce(p_note, '')) > 200 then
    raise exception 'out of range' using errcode = 'AD002';
  end if;
  insert into public.scan_allowances (user_id, daily_limit, scan_credits, note)
  values (p_user_id, p_daily_limit, coalesce(p_credits, 0), nullif(trim(p_note), ''))
  on conflict (user_id) do update
    set daily_limit  = excluded.daily_limit,
        scan_credits = excluded.scan_credits,
        note         = excluded.note,
        updated_at   = now();
end;
$$;

-- Usage between two days (Israel time, p_to included): totals per kind,
-- per user, and the latest failures. One JSON object:
--   { totals: [{kind, status, count, input_tokens, output_tokens, cost_usd}],
--     by_user: [{user_id, email, scans, translations, cost_usd}],
--     failures: [{kind, created_at, email, model, error_code}] (latest 50) }
create or replace function public.admin_usage(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := p_from::timestamp at time zone 'Asia/Jerusalem';
  v_to   timestamptz := (p_to + 1)::timestamp at time zone 'Asia/Jerusalem';
  v_result jsonb;
begin
  perform public.assert_admin();
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then
    raise exception 'bad range' using errcode = 'AD002';
  end if;

  with events as (
    select 'scan'::text as kind, s.user_id, s.status, s.model, s.error_code,
           s.input_tokens, s.output_tokens, s.cost_usd, s.created_at
    from public.scans s
    where s.created_at >= v_from and s.created_at < v_to
    union all
    select 'translate', t.user_id, t.status, t.model, t.error_code,
           t.input_tokens, t.output_tokens, t.cost_usd, t.created_at
    from public.translation_log t
    where t.created_at >= v_from and t.created_at < v_to
  )
  select jsonb_build_object(
    'totals', coalesce((
      select jsonb_agg(x order by x.kind, x.status) from (
        select kind, status, count(*)::int as count,
               coalesce(sum(input_tokens), 0)::bigint as input_tokens,
               coalesce(sum(output_tokens), 0)::bigint as output_tokens,
               coalesce(sum(cost_usd), 0) as cost_usd
        from events group by kind, status
      ) x), '[]'::jsonb),
    'by_user', coalesce((
      select jsonb_agg(x order by x.cost_usd desc, x.email) from (
        select e.user_id, u.email::text as email,
               count(*) filter (where e.kind = 'scan')::int as scans,
               count(*) filter (where e.kind = 'translate')::int as translations,
               coalesce(sum(e.cost_usd), 0) as cost_usd
        from events e left join auth.users u on u.id = e.user_id
        group by e.user_id, u.email
      ) x), '[]'::jsonb),
    'failures', coalesce((
      select jsonb_agg(x order by x.created_at desc) from (
        select e.kind, e.created_at, u.email::text as email, e.model,
               coalesce(e.error_code, case when e.status = 'pending' then 'pending' end) as error_code
        from events e left join auth.users u on u.id = e.user_id
        where e.status <> 'succeeded'
        order by e.created_at desc
        limit 50
      ) x), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

-- Tags with how many recipes use them (all groups, trash included)
create or replace function public.admin_tags()
returns table (
  id        uuid,
  slug      text,
  name_he   text,
  name_en   text,
  category  text,
  recipes   int
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  return query
  select t.id, t.slug, t.name_he, t.name_en, t.category,
         (select count(*)::int from public.recipe_tags rt where rt.tag_id = t.id)
  from public.tags t
  order by t.category, t.name_he;
end;
$$;

-- New tag (p_id null) or rename. The slug (used in filter links) is made
-- once from the English name and never changes, so old links keep working.
-- Errors: AD002 bad values, AD003 the same name already exists, AD004 no such tag.
create or replace function public.admin_save_tag(
  p_id        uuid,
  p_name_he   text,
  p_name_en   text,
  p_category  text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_he   text := trim(coalesce(p_name_he, ''));
  v_en   text := trim(coalesce(p_name_en, ''));
  v_base text;
  v_slug text;
  v_n    int := 1;
  v_id   uuid;
begin
  perform public.assert_admin();
  if length(v_he) not between 1 and 40 or length(v_en) not between 1 and 40
     or p_category not in ('protein', 'dish', 'occasion', 'other') then
    raise exception 'bad values' using errcode = 'AD002';
  end if;
  if exists (
    select 1 from public.tags t
    where t.id is distinct from p_id
      and (lower(t.name_he) = lower(v_he) or lower(t.name_en) = lower(v_en))
  ) then
    raise exception 'duplicate' using errcode = 'AD003';
  end if;

  if p_id is not null then
    update public.tags set name_he = v_he, name_en = v_en, category = p_category
    where id = p_id
    returning id into v_id;
    if v_id is null then
      raise exception 'no such tag' using errcode = 'AD004';
    end if;
    return v_id;
  end if;

  v_base := trim(both '-' from regexp_replace(lower(v_en), '[^a-z0-9]+', '-', 'g'));
  if v_base = '' then v_base := 'tag'; end if;
  v_base := left(v_base, 40);
  v_slug := v_base;
  while exists (select 1 from public.tags where slug = v_slug) loop
    v_n := v_n + 1;
    v_slug := v_base || '-' || v_n;
  end loop;

  insert into public.tags (slug, name_he, name_en, category)
  values (v_slug, v_he, v_en, p_category)
  returning id into v_id;
  return v_id;
end;
$$;

-- Delete a tag: it is removed from every recipe that had it (cascade).
-- The page asks first and says how many recipes have it.
create or replace function public.admin_delete_tag(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  delete from public.tags where id = p_id;
  if not found then
    raise exception 'no such tag' using errcode = 'AD004';
  end if;
end;
$$;

-- Storage in the "recipe-images" bucket: files and size per kind, and
-- files no row points to any more (removed photo, recipe deleted for
-- good, form never saved, abandoned scan). Files from the last 24 hours
-- are never counted as unused (a form may still be open).
-- Read only: deleting files must go through the Storage API (stage 5).
create or replace function public.admin_storage()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  perform public.assert_admin();
  with files as (
    select o.name,
           o.created_at,
           coalesce((o.metadata ->> 'size')::bigint, 0) as bytes,
           split_part(o.name, '/', 2) as kind,
           -- "x-thumb.webp" belongs to "x.webp"
           regexp_replace(o.name, '-thumb(\.[a-z0-9]+)$', '\1') as main_name
    from storage.objects o
    where o.bucket_id = 'recipe-images'
  ),
  used as (
    select image_path as path from public.recipe_photos
    union select image_path from public.source_pages
    union select cover_image_path from public.cookbooks where cover_image_path is not null
  ),
  marked as (
    select f.*,
           f.created_at < now() - interval '24 hours'
           and not exists (select 1 from used where used.path = f.main_name) as unused
    from files f
  )
  select jsonb_build_object(
    'files', (select count(*) from marked),
    'bytes', (select coalesce(sum(bytes), 0) from marked),
    'unused_files', (select count(*) from marked where unused),
    'unused_bytes', (select coalesce(sum(bytes), 0) from marked where unused),
    'by_kind', coalesce((
      select jsonb_agg(x order by x.bytes desc) from (
        select kind, count(*)::int as files, coalesce(sum(bytes), 0)::bigint as bytes,
               count(*) filter (where unused)::int as unused_files
        from marked group by kind
      ) x), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;


-- =====================================================================
-- 5. Who may call what
-- =====================================================================
revoke all on function public.is_admin() from public, anon;
revoke all on function public.assert_admin() from public, anon, authenticated;
revoke all on function public.log_translation(uuid, text, text, int, int, numeric) from public, anon;
revoke all on function public.admin_users() from public, anon;
revoke all on function public.admin_set_scan_allowance(uuid, int, int, text) from public, anon;
revoke all on function public.admin_usage(date, date) from public, anon;
revoke all on function public.admin_tags() from public, anon;
revoke all on function public.admin_save_tag(uuid, text, text, text) from public, anon;
revoke all on function public.admin_delete_tag(uuid) from public, anon;
revoke all on function public.admin_storage() from public, anon;

grant execute on function public.is_admin() to authenticated;
grant execute on function public.log_translation(uuid, text, text, int, int, numeric) to authenticated;
grant execute on function public.admin_users() to authenticated;
grant execute on function public.admin_set_scan_allowance(uuid, int, int, text) to authenticated;
grant execute on function public.admin_usage(date, date) to authenticated;
grant execute on function public.admin_tags() to authenticated;
grant execute on function public.admin_save_tag(uuid, text, text, text) to authenticated;
grant execute on function public.admin_delete_tag(uuid) to authenticated;
grant execute on function public.admin_storage() to authenticated;

commit;

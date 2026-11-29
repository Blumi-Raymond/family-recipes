-- =====================================================================
-- Favorites — a heart on any recipe she can see ("My favorites")
--
-- How to run: Supabase dashboard → SQL Editor → New query → paste → Run
-- (once, after 20261130200000_copy_recipe_and_invite_links.sql). One
-- transaction; running it a second time stops without changing anything.
--
-- A personal mark, not a copy: nothing is duplicated. Each user sees and
-- changes only her own marks, and only on recipes she can see.
--   * recipe deleted for good      -> the mark goes with it (cascade)
--   * recipe in the recycle bin    -> hidden (the lists read active_recipes),
--                                     back when it's restored
--   * she leaves the family        -> hidden (she can't see the recipe); back
--                                     if she joins again
--   * recipe moved to another of her kitchens -> stays
--   * her account is deleted       -> her marks go with it
-- =====================================================================

begin;

do $$
begin
  if to_regclass('public.favorites') is not null then
    raise exception 'This migration already ran (favorites exists). Nothing was changed.';
  end if;
end;
$$;

create table public.favorites (
  user_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  recipe_id  uuid not null references public.recipes (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, recipe_id)
);
create index favorites_recipe_idx on public.favorites (recipe_id);

alter table public.favorites enable row level security;

create policy "favorites: read" on public.favorites for select to authenticated
  using (user_id = auth.uid() and public.can_access_recipe(recipe_id));
create policy "favorites: insert" on public.favorites for insert to authenticated
  with check (user_id = auth.uid() and public.can_access_recipe(recipe_id));
create policy "favorites: delete" on public.favorites for delete to authenticated
  using (user_id = auth.uid());

revoke all on public.favorites from anon, authenticated;
grant select, insert, delete on public.favorites to authenticated;

commit;

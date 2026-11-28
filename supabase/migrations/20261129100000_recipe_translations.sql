-- =====================================================================
-- Recipe translations (29.11.2026)
--
-- The whole site in one language: a Hebrew recipe shown in the English site
-- (and the other way round) in translation. The original is never changed;
-- the translation is kept next to it, one row per recipe and language.
--
--   recipe_translations
--     recipe_id, language   the recipe, and the language it is translated TO
--     title                 a column of its own: the list shows and searches it
--     content               everything else: description, yield_text, notes,
--                           ingredients [{section, unit, name, note}],
--                           steps [{section, instruction}] — same order and
--                           count as the original (amounts stay as they are)
--     source_hash           a fingerprint of the original's text when it was
--                           translated: a different one = the original was
--                           edited since, translate again
--     model, input_tokens, output_tokens, cost_usd   what it cost (estimate)
--   Permissions: members of the recipe's group (RLS), like the recipe itself.
--   Deleting a recipe deletes its translations.
--
-- Runs as ONE transaction: if anything fails, nothing changes.
-- Running it a second time by mistake stops at the start, without harm.
-- =====================================================================

begin;

do $$
begin
  if to_regclass('public.recipe_translations') is not null then
    raise exception 'This migration already ran (recipe_translations exists). Nothing was changed.';
  end if;
end;
$$;

create table public.recipe_translations (
  recipe_id      uuid not null references public.recipes (id) on delete cascade,
  language       public.content_language not null,
  title          text not null check (length(trim(title)) between 1 and 300),
  content        jsonb not null
                 check (jsonb_typeof(content) = 'object' and octet_length(content::text) < 200000),
  source_hash    text not null check (length(source_hash) between 8 and 128),
  model          text not null check (length(trim(model)) > 0),
  input_tokens   int check (input_tokens  >= 0),
  output_tokens  int check (output_tokens >= 0),
  cost_usd       numeric(10, 6) check (cost_usd >= 0),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  primary key (recipe_id, language)
);

comment on table public.recipe_translations is
  'A recipe translated to the other site language. The original recipe is never changed.';

create index recipe_translations_language_idx on public.recipe_translations (language);

create trigger recipe_translations_set_updated_at before update on public.recipe_translations
  for each row execute function public.set_updated_at();

alter table public.recipe_translations enable row level security;

-- Same as the recipe: members of its group (the recipe row itself is checked
-- with RLS too, so a recipe she can't see has no translation she can see)
create policy "recipe translations: read" on public.recipe_translations for select to authenticated
  using (exists (select 1 from public.recipes r
                 where r.id = recipe_id and public.is_group_member(r.group_id)));
create policy "recipe translations: insert" on public.recipe_translations for insert to authenticated
  with check (exists (select 1 from public.recipes r
                      where r.id = recipe_id and public.is_group_member(r.group_id)));
create policy "recipe translations: update" on public.recipe_translations for update to authenticated
  using (exists (select 1 from public.recipes r
                 where r.id = recipe_id and public.is_group_member(r.group_id)))
  with check (exists (select 1 from public.recipes r
                      where r.id = recipe_id and public.is_group_member(r.group_id)));

revoke all on public.recipe_translations from anon;
revoke truncate, references, trigger on public.recipe_translations from authenticated;
grant select, insert, update on public.recipe_translations to authenticated;

commit;

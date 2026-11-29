// The recipe cards with search and filters (kept in the URL): the home page
// and "My favorites" (the same list, only her hearts).
import Link from "next/link";
import { Photo } from "@/components/photo";
import { EmptyState, LinkButton } from "@/components/ui";
import { FavoriteButton } from "@/components/favorite-button";
import { getTags } from "@/lib/data/common";
import { listCookbookOptions } from "@/lib/data/cookbooks";
import { listRecipes } from "@/lib/data/recipes";
import { getKitchens } from "@/lib/data/kitchens";
import { hasSeveralKitchens, kitchenName } from "@/lib/family/kitchens";
import { dirOf, localePath, plural } from "@/lib/i18n/config";
import { getI18n } from "@/lib/i18n/server";
import { hasFilters, parseFilters } from "@/lib/recipes/filters";
import { RecipeBrowser } from "./recipe-browser";
import { TranslateAllBar } from "@/components/translate-controls";
import { createClient } from "@/lib/supabase/server";
import { canTranslate, untranslatedIds } from "@/lib/translate/server";

export async function RecipeList({
  searchParams,
  favoritesOnly = false,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
  favoritesOnly?: boolean; // the "My favorites" page
}) {
  const filters = parseFilters(await searchParams);
  const { locale, t } = await getI18n();
  const supabase = await createClient();
  const [recipes, tags, books, aiTranslate, kitchens] = await Promise.all([
    listRecipes(filters, locale, { favoritesOnly }),
    getTags(),
    listCookbookOptions(),
    canTranslate(supabase),
    getKitchens(),
  ]);
  // Several kitchens: each card says which one (the family's name, or "My kitchen")
  const showKitchen = hasSeveralKitchens(kitchens);
  const kitchenOf = new Map(kitchens.map((k) => [k.id, kitchenName(k, t.family)]));
  // Recipes in the other language with no translation yet (the AI also
  // replaces what the browser translated)
  const untranslated = (await untranslatedIds(locale, aiTranslate))?.length ?? 0;

  // No hearts yet: how to add one
  if (favoritesOnly && recipes.length === 0 && !hasFilters(filters)) {
    return (
      <EmptyState
        title={t.favorites.emptyTitle}
        text={t.favorites.emptyText}
        action={<LinkButton href={localePath(locale)}>{t.recipe.allRecipes}</LinkButton>}
      />
    );
  }

  // Nothing saved yet: invite her to add the first recipe (no filters to show)
  if (recipes.length === 0 && !hasFilters(filters)) {
    return (
      <EmptyState
        title={t.list.emptyTitle}
        text={t.list.emptyText}
        action={<LinkButton href={localePath(locale, "/recipes/new")}>{t.nav.addRecipe}</LinkButton>}
      />
    );
  }

  return (
    <RecipeBrowser filters={filters} tags={tags} books={books} kitchens={kitchens}>
      {recipes.length === 0 ? (
        <EmptyState title={t.list.noResultsTitle} text={t.list.noResultsText} />
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 text-[13px] tracking-wide text-ink-faint">
            <p role="status">{plural(recipes.length, t.list.countOne, t.list.countOther)}</p>
            {!favoritesOnly && <TranslateAllBar count={untranslated} mode={aiTranslate ? "ai" : "browser"} locale={locale} />}
          </div>
          <ul className="grid grid-cols-2 gap-x-5 gap-y-10 sm:grid-cols-3 sm:gap-x-7 lg:grid-cols-4">
            {recipes.map((r) => (
              <li key={r.id} className="relative min-w-0">
                <Link
                  href={localePath(locale, `/recipes/${r.id}`)}
                  className="group flex flex-col gap-3 rounded-photo outline-none focus-visible:ring-2 focus-visible:ring-brand/30 focus-visible:ring-offset-4 focus-visible:ring-offset-paper"
                >
                  <span className="block overflow-hidden rounded-photo">
                    <Photo
                      src={r.thumbUrl}
                      alt=""
                      letter={{ text: r.title, lang: r.language }}
                      className="aspect-[4/5] w-full rounded-photo transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                    />
                  </span>
                  <span className="flex flex-col gap-1 px-0.5">
                    <span lang={r.language} dir={dirOf(r.language)} className="line-clamp-2 font-serif text-[20px] leading-snug">
                      {r.title}
                    </span>
                    <span className="flex min-w-0 items-center gap-2 text-[13px] tracking-wide text-ink-faint">
                      <span className="shrink-0">{t.kosher[r.kosher_type]}</span>
                      {r.bookTitle && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{r.bookTitle}</span>
                        </>
                      )}
                      {showKitchen && !filters.kitchenId && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{kitchenOf.get(r.group_id)}</span>
                        </>
                      )}
                    </span>
                  </span>
                </Link>
                {/* Beside the link, not inside it (a button can't be inside a link) */}
                <FavoriteButton
                  recipeId={r.id}
                  initial={r.favorite}
                  variant="card"
                  className="absolute end-3 top-3"
                />
              </li>
            ))}
          </ul>
        </>
      )}
    </RecipeBrowser>
  );
}


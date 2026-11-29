// Home page: all recipes, with search and filters (kept in the URL).
import Link from "next/link";
import { Suspense } from "react";
import { Photo } from "@/components/photo";
import { CardsSkeleton } from "@/components/skeletons";
import { EmptyState, LinkButton, PageHeader } from "@/components/ui";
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
import { Reveal } from "@/components/reveal";

async function Recipes({ searchParams }: PageProps<"/[lang]">) {
  const filters = parseFilters(await searchParams);
  const { locale, t } = await getI18n();
  const supabase = await createClient();
  const [recipes, tags, books, aiTranslate, kitchens] = await Promise.all([
    listRecipes(filters, locale),
    getTags(),
    listCookbookOptions(),
    canTranslate(supabase),
    getKitchens(),
  ]);
  // Several kitchens: each card says which one (the family's name, or "My kitchen")
  const showKitchen = hasSeveralKitchens(kitchens);
  const kitchenOf = new Map(kitchens.map((k) => [k.id, kitchenName(k, t.family.personalKitchen)]));
  // Recipes in the other language with no translation yet (the AI also
  // replaces what the browser translated)
  const untranslated = (await untranslatedIds(locale, aiTranslate))?.length ?? 0;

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
            <TranslateAllBar count={untranslated} mode={aiTranslate ? "ai" : "browser"} locale={locale} />
          </div>
          <ul className="grid grid-cols-2 gap-x-5 gap-y-10 sm:grid-cols-3 sm:gap-x-7 lg:grid-cols-4">
            {recipes.map((r) => (
              <li key={r.id}>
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
                    <span lang={r.language} dir={dirOf(r.language)} className="font-serif text-[20px] leading-snug">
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
              </li>
            ))}
          </ul>
        </>
      )}
    </RecipeBrowser>
  );
}

// "Translate now" (all untranslated recipes) runs in short rounds, each a
// Server Action of this page: allow the AI enough time per round.
export const maxDuration = 300;

export default async function Home(props: PageProps<"/[lang]">) {
  const { locale, t } = await getI18n();
  return (
    <>
      <PageHeader
        title={t.list.title}
        actions={
          <LinkButton href={localePath(locale, "/recipes/new")} variant="secondary">
            {t.nav.addRecipe}
          </LinkButton>
        }
      />
      <Suspense fallback={<Reveal out><CardsSkeleton /></Reveal>}>
        <Reveal>
          <Recipes {...props} />
        </Reveal>
      </Suspense>
    </>
  );
}

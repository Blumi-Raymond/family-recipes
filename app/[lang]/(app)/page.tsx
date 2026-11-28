// Home page: all recipes, with search and filters (kept in the URL).
import Link from "next/link";
import { Suspense } from "react";
import { Photo } from "@/components/photo";
import { CardsSkeleton } from "@/components/skeletons";
import { EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { getTags } from "@/lib/data/common";
import { listCookbookOptions } from "@/lib/data/cookbooks";
import { listRecipes } from "@/lib/data/recipes";
import { dirOf, localePath, plural } from "@/lib/i18n/config";
import { getI18n } from "@/lib/i18n/server";
import { hasFilters, parseFilters } from "@/lib/recipes/filters";
import { RecipeBrowser } from "./recipe-browser";
import { Reveal } from "@/components/reveal";

async function Recipes({ searchParams }: PageProps<"/[lang]">) {
  const filters = parseFilters(await searchParams);
  const [{ locale, t }, recipes, tags, books] = await Promise.all([
    getI18n(),
    listRecipes(filters),
    getTags(),
    listCookbookOptions(),
  ]);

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
    <RecipeBrowser filters={filters} tags={tags} books={books}>
      {recipes.length === 0 ? (
        <EmptyState title={t.list.noResultsTitle} text={t.list.noResultsText} />
      ) : (
        <>
          <p className="mb-5 text-[13px] tracking-wide text-ink-faint" role="status">
            {plural(recipes.length, t.list.countOne, t.list.countOther)}
          </p>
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

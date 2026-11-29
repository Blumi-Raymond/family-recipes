// Cookbooks list
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Photo } from "@/components/photo";
import { CardsSkeleton } from "@/components/skeletons";
import { EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { getUserId } from "@/lib/auth/current-user";
import { listCookbooks } from "@/lib/data/cookbooks";
import { getKitchens } from "@/lib/data/kitchens";
import { canEdit, hasSeveralKitchens, kitchenName } from "@/lib/family/kitchens";
import { dirOf, localePath, plural } from "@/lib/i18n/config";
import { getI18n } from "@/lib/i18n/server";
import { Reveal } from "@/components/reveal";
import { isUuid } from "@/lib/validation";
import { BookBrowser, type BookFilters } from "./book-browser";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t.books.title };
}

// "?q=" (name or author, any case) and "?kitchen=<id>" — from the filter above the list
function readFilters(params: Record<string, string | string[] | undefined>): BookFilters {
  const one = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");
  return {
    q: one("q").trim().slice(0, 100),
    kitchenId: isUuid(one("kitchen")) ? one("kitchen") : null,
  };
}

async function BookList({ searchParams }: { searchParams: PageProps<"/[lang]/books">["searchParams"] }) {
  const [{ locale, t }, params, allBooks, kitchens, userId] = await Promise.all([
    getI18n(),
    searchParams,
    listCookbooks(),
    getKitchens(),
    getUserId(),
  ]);
  const filters = readFilters(params);
  // A kitchen that isn't hers (an old link): all of them
  if (filters.kitchenId && !kitchens.some((k) => k.id === filters.kitchenId)) filters.kitchenId = null;
  const needle = filters.q.toLocaleLowerCase();
  const books = allBooks.filter(
    (b) =>
      (!filters.kitchenId || b.group_id === filters.kitchenId) &&
      (!needle ||
        b.title.toLocaleLowerCase().includes(needle) ||
        (b.author ?? "").toLocaleLowerCase().includes(needle)),
  );
  // Several kitchens: each book says which one it's in
  const kitchenOf = new Map(kitchens.map((k) => [k.id, kitchenName(k, t.family)]));
  const showKitchen = hasSeveralKitchens(kitchens);

  if (allBooks.length === 0) {
    return (
      <EmptyState
        title={t.books.emptyTitle}
        text={t.books.emptyText}
        action={<LinkButton href={localePath(locale, "/books/new")}>{t.books.add}</LinkButton>}
      />
    );
  }

  return (
    <BookBrowser filters={filters} kitchens={kitchens}>
      {books.length === 0 ? (
        <EmptyState title={t.books.noMatchTitle} text={t.books.noMatchText} />
      ) : (
        <ul className="grid grid-cols-2 gap-x-5 gap-y-10 sm:grid-cols-3 sm:gap-x-7 lg:grid-cols-4">
          {books.map((book) => (
            <li key={book.id} className="flex min-w-0 flex-col gap-3">
              <Link
                href={`${localePath(locale)}?book=${book.id}`}
                className="group flex flex-col gap-3 rounded-photo outline-none focus-visible:ring-2 focus-visible:ring-brand/30 focus-visible:ring-offset-4 focus-visible:ring-offset-paper"
              >
                <span className="block overflow-hidden rounded-photo">
                  <Photo
                    src={book.coverUrl}
                    alt=""
                    letter={{ text: book.title, lang: book.language }}
                    className="aspect-[3/4] w-full rounded-photo transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                  />
                </span>
                <div className="flex flex-col gap-1 px-0.5">
                  <span
                    lang={book.language}
                    dir={dirOf(book.language)}
                    className="line-clamp-2 font-serif text-[20px] leading-snug"
                  >
                    {book.title}
                  </span>
                  {book.author && (
                    <span lang={book.language} dir={dirOf(book.language)} className="truncate text-sm text-ink-soft">
                      {book.author}
                    </span>
                  )}
                  <span className="flex min-w-0 items-center gap-2 text-[13px] tracking-wide text-ink-faint">
                    <span className="shrink-0">
                      {book.recipeCount === 0
                        ? t.books.recipesNone
                        : plural(book.recipeCount, t.books.recipesOne, t.books.recipesOther)}
                    </span>
                    {showKitchen && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{kitchenOf.get(book.group_id)}</span>
                      </>
                    )}
                  </span>
                </div>
              </Link>
              {/* The same outline buttons as everywhere else (Blumi, 29.11: underlined links looked out of place) */}
              <div className="flex flex-wrap gap-2">
                <LinkButton href={`${localePath(locale, "/scan")}?book=${book.id}`} variant="secondary">
                  {t.books.scan}
                </LinkButton>
                {canEdit({ groupId: book.group_id, authorId: book.created_by }, userId, kitchens) && (
                  <LinkButton href={localePath(locale, `/books/${book.id}/edit`)} variant="secondary">
                    {t.common.edit}
                  </LinkButton>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </BookBrowser>
  );
}

export default async function BooksPage(props: PageProps<"/[lang]/books">) {
  const { locale, t } = await getI18n();
  return (
    <>
      <PageHeader
        title={t.books.title}
        subtitle={t.books.subtitle}
        actions={
          <LinkButton href={localePath(locale, "/books/new")} variant="secondary">
            {t.books.add}
          </LinkButton>
        }
      />
      <Suspense
        fallback={
          <Reveal out>
            <CardsSkeleton shape="book" />
          </Reveal>
        }
      >
        <Reveal>
          <BookList searchParams={props.searchParams} />
        </Reveal>
      </Suspense>
    </>
  );
}

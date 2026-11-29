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

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t.books.title };
}

async function BookList() {
  const { locale, t } = await getI18n();
  const [books, kitchens, userId] = await Promise.all([listCookbooks(), getKitchens(), getUserId()]);
  // Several kitchens: each book says which one it's in
  const kitchenOf = new Map(kitchens.map((k) => [k.id, kitchenName(k, t.family.personalKitchen)]));
  const showKitchen = hasSeveralKitchens(kitchens);

  if (books.length === 0) {
    return (
      <EmptyState
        title={t.books.emptyTitle}
        text={t.books.emptyText}
        action={<LinkButton href={localePath(locale, "/books/new")}>{t.books.add}</LinkButton>}
      />
    );
  }

  return (
    <ul className="grid grid-cols-2 gap-x-5 gap-y-10 sm:grid-cols-3 sm:gap-x-7 lg:grid-cols-4">
      {books.map((book) => (
        <li key={book.id} className="flex flex-col gap-3">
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
              <span lang={book.language} dir={dirOf(book.language)} className="font-serif text-[20px] leading-snug">
                {book.title}
              </span>
              {book.author && (
                <span lang={book.language} dir={dirOf(book.language)} className="text-sm text-ink-soft">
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
          <div className="flex flex-wrap gap-x-4 gap-y-1 px-0.5">
            <Link
              href={`${localePath(locale, "/scan")}?book=${book.id}`}
              className="text-sm text-ink underline decoration-line underline-offset-4 hover:decoration-ink"
            >
              {t.books.scan}
            </Link>
            {canEdit({ groupId: book.group_id, authorId: book.created_by }, userId, kitchens) && (
              <Link
                href={localePath(locale, `/books/${book.id}/edit`)}
                className="text-sm text-ink underline decoration-line underline-offset-4 hover:decoration-ink"
              >
                {t.common.edit}
              </Link>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

export default async function BooksPage() {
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
      <Suspense fallback={<Reveal out><CardsSkeleton shape="book" /></Reveal>}>
        <Reveal>
          <BookList />
        </Reveal>
      </Suspense>
    </>
  );
}

// Home page: all recipes, with search and filters (kept in the URL).
import { Suspense } from "react";
import { CardsSkeleton } from "@/components/skeletons";
import { BackLink, LinkButton, PageHeader } from "@/components/ui";
import { getUserId } from "@/lib/auth/current-user";
import { getCookbook } from "@/lib/data/cookbooks";
import { getKitchens } from "@/lib/data/kitchens";
import { canEdit } from "@/lib/family/kitchens";
import { dirOf, localePath, type Locale } from "@/lib/i18n/config";
import type { Dictionary } from "@/lib/i18n/dictionaries/he";
import { getI18n } from "@/lib/i18n/server";
import { Reveal } from "@/components/reveal";
import { isUuid } from "@/lib/validation";
import { RecipeList } from "./recipe-list";

// "Translate now" (all untranslated recipes) runs in short rounds, each a
// Server Action of this page: allow the AI enough time per round.
export const maxDuration = 300;

// The title row. A book chosen (opened from the books page, or in the book
// filter): the book's name, author and notes, its way back, and its actions.
// Otherwise "Recipes".
async function Heading({ searchParams }: { searchParams: PageProps<"/[lang]">["searchParams"] }) {
  const [{ book: bookId }, { locale, t }] = await Promise.all([searchParams, getI18n()]);
  const book = typeof bookId === "string" && isUuid(bookId) ? await getCookbook(bookId) : null;
  if (!book) return <RecipesHeading locale={locale} t={t} />;
  const [kitchens, userId] = await Promise.all([getKitchens(), getUserId()]);
  const editable = canEdit({ groupId: book.group_id, authorId: book.created_by }, userId, kitchens);
  return (
    <>
      <BackLink href={localePath(locale, "/books")}>{t.books.allBooks}</BackLink>
      <PageHeader
        title={
          <span lang={book.language} dir={dirOf(book.language)}>
            {book.title}
          </span>
        }
        subtitle={
          book.author || book.notes ? (
            <span lang={book.language} dir={dirOf(book.language)} className="flex flex-col gap-2">
              {book.author && <span>{book.author}</span>}
              {book.notes && <span className="whitespace-pre-line text-[15px] text-ink-faint">{book.notes}</span>}
            </span>
          ) : undefined
        }
        actions={
          <>
            <LinkButton href={`${localePath(locale, "/scan")}?book=${book.id}`} variant="secondary">
              {t.books.scan}
            </LinkButton>
            {editable && (
              <LinkButton href={localePath(locale, `/books/${book.id}/edit`)} variant="secondary">
                {t.common.edit}
              </LinkButton>
            )}
          </>
        }
      />
    </>
  );
}

function RecipesHeading({ locale, t }: { locale: Locale; t: Dictionary }) {
  return (
    <PageHeader
      title={t.list.title}
      subtitle={t.list.subtitle}
      actions={
        <LinkButton href={localePath(locale, "/recipes/new")} variant="secondary">
          {t.nav.addRecipe}
        </LinkButton>
      }
    />
  );
}

export default async function Home(props: PageProps<"/[lang]">) {
  const { locale, t } = await getI18n();
  return (
    <>
      {/* While the book loads: the usual title (most visits have no book) */}
      <Suspense fallback={<RecipesHeading locale={locale} t={t} />}>
        <Heading searchParams={props.searchParams} />
      </Suspense>
      <Suspense fallback={<Reveal out><CardsSkeleton /></Reveal>}>
        <Reveal>
          <RecipeList searchParams={props.searchParams} />
        </Reveal>
      </Suspense>
    </>
  );
}

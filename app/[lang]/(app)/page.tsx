// Home page: all recipes, with search and filters (kept in the URL).
import { Suspense } from "react";
import { CardsSkeleton } from "@/components/skeletons";
import { BackLink, LinkButton, PageHeader } from "@/components/ui";
import { localePath } from "@/lib/i18n/config";
import { getI18n } from "@/lib/i18n/server";
import { Reveal } from "@/components/reveal";
import { isUuid } from "@/lib/validation";
import { RecipeList } from "./recipe-list";

// "Translate now" (all untranslated recipes) runs in short rounds, each a
// Server Action of this page: allow the AI enough time per round.
export const maxDuration = 300;

// Opened from the books page (a book's recipes): the way back there
async function BackToBooks({ searchParams }: { searchParams: PageProps<"/[lang]">["searchParams"] }) {
  const [{ book }, { locale, t }] = await Promise.all([searchParams, getI18n()]);
  if (typeof book !== "string" || !isUuid(book)) return null;
  return <BackLink href={localePath(locale, "/books")}>{t.books.allBooks}</BackLink>;
}

export default async function Home(props: PageProps<"/[lang]">) {
  const { locale, t } = await getI18n();
  return (
    <>
      <Suspense fallback={null}>
        <BackToBooks searchParams={props.searchParams} />
      </Suspense>
      <PageHeader
        title={t.list.title}
        subtitle={t.list.subtitle}
        actions={
          <LinkButton href={localePath(locale, "/recipes/new")} variant="secondary">
            {t.nav.addRecipe}
          </LinkButton>
        }
      />
      <Suspense fallback={<Reveal out><CardsSkeleton /></Reveal>}>
        <Reveal>
          <RecipeList searchParams={props.searchParams} />
        </Reveal>
      </Suspense>
    </>
  );
}

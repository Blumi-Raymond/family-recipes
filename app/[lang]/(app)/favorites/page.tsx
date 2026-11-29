// "My favorites": the recipes she marked with a heart, with the same search
// and filters as the home page. Opened from the heart in the header.
import type { Metadata } from "next";
import { Suspense } from "react";
import { Reveal } from "@/components/reveal";
import { CardsSkeleton } from "@/components/skeletons";
import { PageHeader } from "@/components/ui";
import { getI18n } from "@/lib/i18n/server";
import { RecipeList } from "../recipe-list";

// "Translate now" runs as a Server Action of the page it's on
export const maxDuration = 300;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t.favorites.title };
}

export default async function FavoritesPage(props: PageProps<"/[lang]/favorites">) {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t.favorites.title} subtitle={t.favorites.subtitle} />
      <Suspense fallback={<Reveal out><CardsSkeleton /></Reveal>}>
        <Reveal>
          <RecipeList searchParams={props.searchParams} favoritesOnly />
        </Reveal>
      </Suspense>
    </>
  );
}

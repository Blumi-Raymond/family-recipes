import type { Metadata } from "next";
import { Suspense } from "react";
import { FormSkeleton } from "@/components/skeletons";
import { LinkButton, PageHeader } from "@/components/ui";
import { localePath } from "@/lib/i18n/config";
import { getTags } from "@/lib/data/common";
import { getKitchens } from "@/lib/data/kitchens";
import { defaultKitchenId } from "@/lib/family/kitchens";
import { listCookbookOptions } from "@/lib/data/cookbooks";
import { getI18n } from "@/lib/i18n/server";
import { RecipeForm } from "../recipe-form";
import { Reveal } from "@/components/reveal";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t.recipeForm.metaNew };
}

// ?book=<id> opens the form with that cookbook already chosen
async function NewRecipe({ searchParams }: PageProps<"/[lang]/recipes/new">) {
  const [{ book }, kitchens, books, tags] = await Promise.all([
    searchParams,
    getKitchens(),
    listCookbookOptions(),
    getTags(),
  ]);
  const groupId = defaultKitchenId(kitchens);
  if (!groupId) throw new Error("No kitchen for this user");
  return (
    <RecipeForm
      recipe={null}
      groupId={groupId}
      kitchens={kitchens}
      books={books}
      tags={tags}
      initialBookId={typeof book === "string" ? book : undefined}
    />
  );
}

export default async function NewRecipePage(props: PageProps<"/[lang]/recipes/new">) {
  const { locale, t } = await getI18n();
  return (
    // One column at a comfortable width, in the middle of the page (design.md)
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader
        title={t.recipeForm.titleNew}
        // A new recipe from a cookbook page: scanning is usually quicker
        actions={
          <LinkButton href={localePath(locale, "/scan")} variant="secondary">
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M4 8h3l1.5-2h7L17 8h3v11H4z" />
              <circle cx="12" cy="13" r="3.5" />
            </svg>
            {t.scan.title}
          </LinkButton>
        }
      />
      <Suspense fallback={<Reveal out><FormSkeleton /></Reveal>}>
        <Reveal>
          <NewRecipe {...props} />
        </Reveal>
      </Suspense>
    </div>
  );
}

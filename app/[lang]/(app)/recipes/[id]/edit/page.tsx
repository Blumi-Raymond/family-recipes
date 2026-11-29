import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FormSkeleton } from "@/components/skeletons";
import { BackLink, PageHeader } from "@/components/ui";
import { localePath } from "@/lib/i18n/config";
import { getTags } from "@/lib/data/common";
import { listCookbookOptions } from "@/lib/data/cookbooks";
import { getRecipe } from "@/lib/data/recipes";
import { getUserId } from "@/lib/auth/current-user";
import { getKitchens } from "@/lib/data/kitchens";
import { canEdit } from "@/lib/family/kitchens";
import { getI18n } from "@/lib/i18n/server";
import { RecipeForm } from "../../recipe-form";
import { Reveal } from "@/components/reveal";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t.recipeForm.metaEdit };
}

async function EditRecipe({ params }: PageProps<"/[lang]/recipes/[id]/edit">) {
  const { id } = await params;
  const [recipe, books, tags, kitchens, userId] = await Promise.all([
    getRecipe(id),
    listCookbookOptions(),
    getTags(),
    getKitchens(),
    getUserId(),
  ]);
  if (!recipe) notFound();
  // Only who added it or a manager of its kitchen (the database checks again)
  if (!canEdit({ groupId: recipe.group_id, authorId: recipe.created_by }, userId, kitchens)) notFound();
  return <RecipeForm recipe={recipe} groupId={recipe.group_id} books={books} tags={tags} />;
}

// The way back to the recipe (its id is in the address)
async function BackToRecipe({ params }: { params: PageProps<"/[lang]/recipes/[id]/edit">["params"] }) {
  const [{ id }, { locale, t }] = await Promise.all([params, getI18n()]);
  return <BackLink href={localePath(locale, `/recipes/${id}`)}>{t.recipe.backToRecipe}</BackLink>;
}

export default async function EditRecipePage(props: PageProps<"/[lang]/recipes/[id]/edit">) {
  const { t } = await getI18n();
  return (
    // One column at a comfortable width, in the middle of the page (design.md)
    <div className="mx-auto w-full max-w-3xl">
      <Suspense fallback={null}>
        <BackToRecipe params={props.params} />
      </Suspense>
      <PageHeader title={t.recipeForm.titleEdit} />
      <Suspense fallback={<Reveal out><FormSkeleton /></Reveal>}>
        <Reveal>
          <EditRecipe {...props} />
        </Reveal>
      </Suspense>
    </div>
  );
}

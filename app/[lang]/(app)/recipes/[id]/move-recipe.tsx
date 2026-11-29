"use client";
// At the end of the recipe page: move it to another of her kitchens
import { MoveControl } from "@/components/move-control";
import { moveRecipe } from "@/lib/actions/move";
import type { Kitchen } from "@/lib/family/kitchens";
import { useI18n } from "@/lib/i18n/client";

export function MoveRecipe({ recipeId, targets }: { recipeId: string; targets: Kitchen[] }) {
  const { t } = useI18n();
  return (
    <MoveControl
      label={t.family.moveRecipe}
      note={t.family.moveRecipeNote}
      targets={targets}
      onMove={(target) => moveRecipe(recipeId, target)}
    />
  );
}

"use client";
// At the end of the recipe page: move it to another of her kitchens (who may
// change it), or put a copy there (everyone who sees it)
import { MoveControl } from "@/components/move-control";
import { copyRecipe, moveRecipe } from "@/lib/actions/move";
import { kitchenName, type Kitchen } from "@/lib/family/kitchens";
import { useI18n } from "@/lib/i18n/client";
import { fmt, localePath } from "@/lib/i18n/config";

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

export function CopyRecipe({ recipeId, targets }: { recipeId: string; targets: Kitchen[] }) {
  const { locale, t } = useI18n();
  return (
    <MoveControl
      label={t.family.copyRecipe}
      note={t.family.copyRecipeNote}
      targets={targets}
      texts={{ to: t.family.copyTo, action: t.family.copyAction, working: t.family.copying }}
      onMove={(target) => copyRecipe(recipeId, target)}
      done={(id, target) => ({
        text: fmt(t.family.recipeCopied, { kitchen: kitchenName(target, t.family) }),
        href: localePath(locale, `/recipes/${String(id)}`),
        linkLabel: t.family.openCopy,
      })}
    />
  );
}

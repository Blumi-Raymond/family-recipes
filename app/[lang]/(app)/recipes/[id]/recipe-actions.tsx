"use client";
// Top of the recipe page, beside the labels: the heart, "Edit" (who may change it) and
// "⋯" with the rarely needed actions — copy to another kitchen (everyone who
// sees it and has another kitchen), move to another kitchen and move to the
// trash (who may change it). Each opens its own window.
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { FavoriteButton } from "@/components/favorite-button";
import { ConfirmDialog } from "@/components/confirm-button";
import { MoreMenu, type MenuItem } from "@/components/menu";
import { MoveDialog } from "@/components/move-control";
import { LinkButton } from "@/components/ui";
import { copyRecipe, moveRecipe } from "@/lib/actions/move";
import { trashRecipe } from "@/lib/actions/recipes";
import { kitchenName, type Kitchen } from "@/lib/family/kitchens";
import { useI18n } from "@/lib/i18n/client";
import { fmt, localePath } from "@/lib/i18n/config";

type Open = "copy" | "move" | "trash" | null;

export function RecipeActions({
  recipeId,
  editable,
  favorite,
  targets,
  editIcon,
}: {
  recipeId: string;
  editable: boolean;
  favorite: boolean; // her heart
  targets: Kitchen[]; // her other kitchens
  editIcon: ReactNode;
}) {
  const { locale, t } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const hasTargets = targets.length > 0;

  const items: MenuItem[] = [
    ...(hasTargets ? [{ label: t.family.copyRecipe, onSelect: () => setOpen("copy") }] : []),
    ...(hasTargets && editable ? [{ label: t.family.moveRecipe, onSelect: () => setOpen("move") }] : []),
    ...(editable ? [{ label: t.recipe.moveToTrash, onSelect: () => setOpen("trash"), danger: true }] : []),
  ];
  return (
    <div className="flex shrink-0 items-center gap-2">
      <FavoriteButton recipeId={recipeId} initial={favorite} />
      {editable && (
        <LinkButton href={localePath(locale, `/recipes/${recipeId}/edit`)} variant="secondary" size="sm">
          {editIcon}
          {t.common.edit}
        </LinkButton>
      )}
      <MoreMenu label={t.recipe.moreActions} items={items} />

      {hasTargets && (
        <MoveDialog
          open={open === "copy"}
          onClose={close}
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
      )}
      {hasTargets && editable && (
        <MoveDialog
          open={open === "move"}
          onClose={close}
          label={t.family.moveRecipe}
          note={t.family.moveRecipeNote}
          targets={targets}
          onMove={(target) => moveRecipe(recipeId, target)}
        />
      )}
      {editable && (
        <ConfirmDialog
          open={open === "trash"}
          onClose={close}
          question={t.recipe.trashConfirm}
          note={t.recipe.trashNote}
          confirmLabel={t.recipe.moveToTrash}
          onConfirm={async () => {
            const result = await trashRecipe(recipeId);
            if (!result.ok) return t.formErrors.generic;
            router.push(localePath(locale));
            return null;
          }}
        />
      )}
    </div>
  );
}

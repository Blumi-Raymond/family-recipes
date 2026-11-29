// Pieces shared by the families list and a family's page
import type { FamilyDetails } from "@/lib/data/kitchens";
import { plural } from "@/lib/i18n/config";
import type { Dictionary } from "@/lib/i18n/dictionaries/he";

// "4 members · 23 recipes · You manage"
export function familySummary(family: FamilyDetails, t: Dictionary) {
  const parts = [
    plural(family.members.length, t.family.membersOne, t.family.membersOther),
    family.recipeCount === 0
      ? t.family.recipesNone
      : plural(family.recipeCount, t.family.recipesOne, t.family.recipesOther),
  ];
  if (family.kitchen.role === "owner") parts.push(t.family.youManage);
  return parts.join(" · ");
}

// The family's first letter in a thin circle — like a recipe without a photo
export function FamilyInitial({ name, size = "md" }: { name: string; size?: "md" | "lg" }) {
  return (
    <span
      aria-hidden="true"
      dir="auto"
      className={
        "flex shrink-0 items-center justify-center rounded-full border border-ink/20 font-serif uppercase text-ink-soft " +
        (size === "lg" ? "size-16 text-[30px]" : "size-12 text-[22px] sm:size-14 sm:text-[24px]")
      }
    >
      {name.trim().charAt(0)}
    </span>
  );
}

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

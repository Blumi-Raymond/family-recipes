// Kitchens: the personal one ("My kitchen") + the families she belongs to.
// Safe to import anywhere (browser, server, tests).
//
// Who may change what — the same rule the database applies (RLS); here
// only to decide which buttons to show:
//   a recipe / book / page: the one who added it, or a manager of its kitchen.
import type { GroupRole } from "@/lib/supabase/database.types";

export type Kitchen = {
  id: string;
  name: string; // the family's name ("" meaning for the personal kitchen: use the dictionary)
  isPersonal: boolean;
  role: GroupRole; // owner = manager
  memberCount: number;
};

// How a family is called in text: "משפחת ריימונד" / "Raymond family".
// A name that already says it ("משפחת כהן", "The Levi family") stays as typed.
export function familyLabel(name: string, familyOf: string): string {
  const clean = name.trim();
  if (/משפח|family/i.test(clean)) return clean;
  return familyOf.replace("{name}", clean);
}

// The name to show. The personal kitchen's stored name is always Hebrew,
// so it comes from the dictionary instead.
export function kitchenName(
  k: Pick<Kitchen, "isPersonal" | "name">,
  texts: { personalKitchen: string; familyOf: string },
): string {
  return k.isPersonal ? texts.personalKitchen : familyLabel(k.name, texts.familyOf);
}

// Where something new goes when she hasn't chosen: the first family if she
// has one (Blumi, 29.11: "family" is the default), otherwise her own kitchen.
export function defaultKitchenId(kitchens: Kitchen[]): string | null {
  return (kitchens.find((k) => !k.isPersonal) ?? kitchens[0])?.id ?? null;
}

export function canEdit(
  item: { groupId: string; authorId: string | null },
  userId: string,
  kitchens: Kitchen[],
): boolean {
  const kitchen = kitchens.find((k) => k.id === item.groupId);
  if (!kitchen) return false;
  return item.authorId === userId || kitchen.role === "owner";
}

// Only worth showing which kitchen something is in when she has more than one
export const hasSeveralKitchens = (kitchens: Kitchen[]) => kitchens.length > 1;

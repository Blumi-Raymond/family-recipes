// Her kitchens and families (server). The database decides what she sees:
// my_kitchens() / family_members() / family_invites() check membership and
// managers themselves.
import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { Kitchen } from "@/lib/family/kitchens";
import type { Database } from "@/lib/supabase/database.types";
import { fail } from "./common";

type Fn = Database["public"]["Functions"];
export type FamilyMember = Fn["family_members"]["Returns"][number];
export type FamilyInvite = Fn["family_invites"]["Returns"][number];

// Before the family migration runs, my_kitchens() doesn't exist yet:
// the site keeps working with the personal kitchen only.
function functionMissing(error: { code?: string }) {
  return error.code === "PGRST202" || error.code === "42883";
}

// Personal first, then families by name. cache(): once per request.
export const getKitchens = cache(async (): Promise<Kitchen[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_kitchens");
  if (error) {
    if (!functionMissing(error)) fail("getKitchens", error);
    console.warn("my_kitchens is missing: run supabase/migrations/20261130100000_family_sharing.sql");
    const { data: personal, error: pError } = await supabase.rpc("personal_group_id");
    if (pError) fail("getKitchens.personal", pError);
    return personal ? [{ id: personal, name: "", isPersonal: true, role: "owner", memberCount: 1 }] : [];
  }
  return data.map((k) => ({
    id: k.id,
    name: k.name,
    isPersonal: k.is_personal,
    role: k.role,
    memberCount: k.member_count,
  }));
});

export type FamilyDetails = {
  kitchen: Kitchen;
  members: FamilyMember[];
  invites: FamilyInvite[]; // only for managers ([] otherwise), newest first
  openInvites: FamilyInvite[]; // of those: not used, not cancelled, not expired
  recipeCount: number; // recipes in the family kitchen now (not in the recycle bin)
};

async function loadFamily(kitchen: Kitchen): Promise<FamilyDetails> {
  const supabase = await createClient();
  const [members, invites, recipes] = await Promise.all([
    supabase.rpc("family_members", { p_group_id: kitchen.id }),
    kitchen.role === "owner" ? supabase.rpc("family_invites", { p_group_id: kitchen.id }) : null,
    supabase.from("active_recipes").select("id", { count: "exact", head: true }).eq("group_id", kitchen.id),
  ]);
  if (members.error) fail("getFamilies.members", members.error);
  if (invites?.error) fail("getFamilies.invites", invites.error);
  if (recipes.error) fail("getFamilies.recipes", recipes.error);
  const all = invites?.data ?? [];
  const now = Date.now();
  return {
    kitchen,
    members: members.data,
    invites: all,
    openInvites: all.filter((i) => !i.used_at && !i.revoked_at && Date.parse(i.expires_at) > now),
    recipeCount: recipes.count ?? 0,
  };
}

// All her families (the list on /family)
export async function getFamilies(): Promise<FamilyDetails[]> {
  const kitchens = (await getKitchens()).filter((k) => !k.isPersonal);
  return Promise.all(kitchens.map(loadFamily));
}

// One family (/family/<id>). null: not hers (or no such family).
export async function getFamily(id: string): Promise<FamilyDetails | null> {
  const kitchen = (await getKitchens()).find((k) => k.id === id && !k.isPersonal);
  return kitchen ? loadFamily(kitchen) : null;
}

export type InvitePreview =
  | { status: "ok" | "member"; family: string; invitedBy: string; groupId?: string }
  | { status: "expired" | "used" | "revoked" | "invalid" };

export async function getInvitePreview(token: string): Promise<InvitePreview> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("invite_preview", { p_token: token });
  if (error) {
    console.error("invite_preview error:", error.code, error.message);
    return { status: "invalid" };
  }
  const j = (data ?? {}) as { status?: string; family?: string; invited_by?: string; group_id?: string };
  if (j.status === "ok" || j.status === "member") {
    return { status: j.status, family: j.family ?? "", invitedBy: j.invited_by ?? "", groupId: j.group_id };
  }
  if (j.status === "expired" || j.status === "used" || j.status === "revoked") return { status: j.status };
  return { status: "invalid" };
}

// Who added it (shown on family recipes). null = unknown / account deleted.
export async function profileNames(ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return new Map();
  const supabase = await createClient();
  const { data, error } = await supabase.from("profiles").select("id, display_name").in("id", unique);
  if (error) fail("profileNames", error);
  return new Map(data.map((p) => [p.id, p.display_name]));
}

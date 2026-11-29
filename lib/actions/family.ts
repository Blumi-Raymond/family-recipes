"use server";
// Families: create / rename / delete, invites, members, joining.
// Every database function checks the rules itself (manager, member,
// last manager...) — these actions only pass the request on and turn the
// error codes into message keys.
import { revalidatePath } from "next/cache";
import * as z from "zod";
import { createClient } from "@/lib/supabase/server";
import { familyErrorKey, type FamilyResult } from "@/lib/family/errors";
import { isUuid } from "@/lib/validation";

function refreshAll() {
  revalidatePath("/[lang]", "layout");
}

const familyName = z.string().trim().min(1).max(60);
// An invite code: 32 letters/digits/-/_ (create_invite)
const inviteToken = z.string().regex(/^[A-Za-z0-9_-]{20,100}$/);

// refresh: false — the page then moves on by itself (leaving / deleting a
// family goes to the list; refreshing the family's own page first would show
// "not found" for a moment)
async function call<T>(
  where: string,
  run: (supabase: Awaited<ReturnType<typeof createClient>>) => PromiseLike<{ data: T; error: { code?: string; message: string } | null }>,
  refresh = true,
): Promise<FamilyResult<NonNullable<T>>> {
  const supabase = await createClient();
  const { data, error } = await run(supabase);
  if (error) {
    console.error(`${where} error:`, error.code, error.message);
    return { ok: false, error: familyErrorKey(error) };
  }
  if (refresh) refreshAll();
  return { ok: true, value: data as NonNullable<T> };
}

export async function createFamily(name: string): Promise<FamilyResult<string>> {
  const parsed = familyName.safeParse(name);
  if (!parsed.success) return { ok: false, error: "badName" };
  return call("create_family", (s) => s.rpc("create_family", { p_name: parsed.data }));
}

export async function renameFamily(groupId: string, name: string): Promise<FamilyResult> {
  const parsed = familyName.safeParse(name);
  if (!isUuid(groupId)) return { ok: false, error: "generic" };
  if (!parsed.success) return { ok: false, error: "badName" };
  const r = await call("rename_family", (s) => s.rpc("rename_family", { p_group_id: groupId, p_name: parsed.data }));
  return r.ok ? { ok: true, value: undefined } : r;
}

export async function deleteFamily(groupId: string): Promise<FamilyResult> {
  if (!isUuid(groupId)) return { ok: false, error: "generic" };
  const r = await call("delete_family", (s) => s.rpc("delete_family", { p_group_id: groupId }), false);
  return r.ok ? { ok: true, value: undefined } : r;
}

// The code is shown once (only its hash is stored); the page builds the link
export async function createInvite(
  groupId: string,
): Promise<FamilyResult<{ token: string; expiresAt: string }>> {
  if (!isUuid(groupId)) return { ok: false, error: "generic" };
  const r = await call("create_invite", (s) => s.rpc("create_invite", { p_group_id: groupId }));
  if (!r.ok) return r;
  const j = r.value as { token?: unknown; expires_at?: unknown } | null;
  if (typeof j?.token !== "string" || typeof j.expires_at !== "string") return { ok: false, error: "generic" };
  return { ok: true, value: { token: j.token, expiresAt: j.expires_at } };
}

export async function revokeInvite(inviteId: string): Promise<FamilyResult> {
  if (!isUuid(inviteId)) return { ok: false, error: "generic" };
  const r = await call("revoke_invite", (s) => s.rpc("revoke_invite", { p_invite_id: inviteId }));
  return r.ok ? { ok: true, value: undefined } : r;
}

export async function setMemberRole(groupId: string, userId: string, manager: boolean): Promise<FamilyResult> {
  if (!isUuid(groupId) || !isUuid(userId)) return { ok: false, error: "generic" };
  const r = await call("set_member_role", (s) =>
    s.rpc("set_member_role", { p_group_id: groupId, p_user_id: userId, p_role: manager ? "owner" : "member" }),
  );
  return r.ok ? { ok: true, value: undefined } : r;
}

export async function removeMember(groupId: string, userId: string): Promise<FamilyResult> {
  if (!isUuid(groupId) || !isUuid(userId)) return { ok: false, error: "generic" };
  const r = await call("remove_member", (s) => s.rpc("remove_member", { p_group_id: groupId, p_user_id: userId }));
  return r.ok ? { ok: true, value: undefined } : r;
}

// successor: the only manager leaving names another member as manager first
// (two steps; if leaving then fails, the family just has one more manager).
export async function leaveFamily(groupId: string, successor?: string): Promise<FamilyResult> {
  if (!isUuid(groupId) || (successor !== undefined && !isUuid(successor))) return { ok: false, error: "generic" };
  if (successor) {
    const made = await setMemberRole(groupId, successor, true);
    if (!made.ok) return made;
  }
  const r = await call("leave_family", (s) => s.rpc("leave_family", { p_group_id: groupId }), false);
  return r.ok ? { ok: true, value: undefined } : r;
}

export async function acceptInvite(token: string): Promise<FamilyResult<string>> {
  const parsed = inviteToken.safeParse(token);
  if (!parsed.success) return { ok: false, error: "inviteInvalid" };
  return call("accept_invite", (s) => s.rpc("accept_invite", { p_token: parsed.data }));
}

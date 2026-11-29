"use server";
// Admin changes. The database checks that the caller is an admin
// (error AD001) — these actions only read the form and translate errors.
import { revalidatePath } from "next/cache";
import * as z from "zod";
import { createClient } from "@/lib/supabase/server";
import { readAllowance } from "@/lib/admin/format";
import { isUuid } from "@/lib/validation";

export type AdminError = "notAllowed" | "invalid" | "duplicate" | "notFound" | "generic";
export type AdminResult = { ok: true } | { ok: false; error: AdminError };

function fromDb(where: string, error: { code: string; message: string }): AdminResult {
  switch (error.code) {
    case "AD001":
      return { ok: false, error: "notAllowed" };
    case "AD002":
      return { ok: false, error: "invalid" };
    case "AD003":
      return { ok: false, error: "duplicate" };
    case "AD004":
      return { ok: false, error: "notFound" };
  }
  console.error(`${where}:`, error.code, error.message);
  return { ok: false, error: "generic" };
}

function refresh() {
  revalidatePath("/[lang]", "layout");
}

// Empty limit = take scanning away
export async function setScanAllowance(userId: string, limit: string, credits: string, note: string): Promise<AdminResult> {
  const values = readAllowance(limit, credits);
  if (!isUuid(userId) || !values || note.length > 200) return { ok: false, error: "invalid" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_scan_allowance", {
    p_user_id: userId,
    p_daily_limit: values.dailyLimit,
    p_credits: values.dailyLimit === null ? null : values.credits,
    p_note: values.dailyLimit === null ? null : note.trim() || null,
  });
  if (error) return fromDb("setScanAllowance", error);
  refresh();
  return { ok: true };
}

const tagSchema = z.object({
  name_he: z.string().trim().min(1).max(40),
  name_en: z.string().trim().min(1).max(40),
  category: z.enum(["protein", "dish", "occasion", "other"]),
});
export type TagInput = z.input<typeof tagSchema>;

// id = null -> new tag
export async function saveTag(id: string | null, input: TagInput): Promise<AdminResult> {
  if (id !== null && !isUuid(id)) return { ok: false, error: "notFound" };
  const parsed = tagSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_save_tag", {
    p_id: id,
    p_name_he: parsed.data.name_he,
    p_name_en: parsed.data.name_en,
    p_category: parsed.data.category,
  });
  if (error) return fromDb("saveTag", error);
  refresh();
  return { ok: true };
}

export async function deleteTag(id: string): Promise<AdminResult> {
  if (!isUuid(id)) return { ok: false, error: "notFound" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_delete_tag", { p_id: id });
  if (error) return fromDb("deleteTag", error);
  refresh();
  return { ok: true };
}

"use server";
// Save / delete a cookbook. The database (RLS) checks she may do it;
// the rules below repeat the form's checks (never trust the browser).
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { cookbookSchema, type CookbookInput } from "@/lib/books/schema";
import { bookWithTitle } from "@/lib/books/same-title";
import { getKitchens } from "@/lib/data/kitchens";
import { isUuid, toFieldErrors } from "@/lib/validation";
import type { ActionResult } from "./result";

// After any change: drop cached pages so lists show the new data
function refreshAll() {
  revalidatePath("/[lang]", "layout");
}

// id = null -> new cookbook, in kitchen groupId (missing = her own kitchen).
// The database checks she is a member there, and that the cover is in that
// kitchen's folder.
export async function saveCookbook(id: string | null, input: CookbookInput, groupId?: string): Promise<ActionResult> {
  if (id !== null && !isUuid(id)) return { ok: false, error: "notFound" };
  if (groupId !== undefined && !isUuid(groupId)) return { ok: false, error: "generic" };
  const parsed = cookbookSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "summary", fieldErrors: toFieldErrors(parsed.error) };
  }
  const values = {
    title: parsed.data.title,
    author: parsed.data.author || null,
    language: parsed.data.language,
    notes: parsed.data.notes || null,
    cover_image_path: parsed.data.cover_image_path,
  };

  const supabase = await createClient();

  // Not two books with the same name in one kitchen (the kitchen: the book's
  // own when editing; the chosen one, or her own kitchen, when new)
  let kitchenId = groupId ?? null;
  if (id) {
    const { data: current, error: readError } = await supabase.from("cookbooks").select("group_id").eq("id", id).maybeSingle();
    if (readError) {
      console.error("saveCookbook read error:", readError.code, readError.message);
      return { ok: false, error: "generic" };
    }
    if (!current) return { ok: false, error: "notFound" };
    kitchenId = current.group_id;
  } else if (!kitchenId) {
    kitchenId = (await getKitchens()).find((k) => k.isPersonal)?.id ?? null;
  }
  if (kitchenId) {
    const { data: others, error: listError } = await supabase.from("cookbooks").select("id, title").eq("group_id", kitchenId);
    if (listError) {
      console.error("saveCookbook list error:", listError.code, listError.message);
      return { ok: false, error: "generic" };
    }
    if (bookWithTitle(others, values.title, id)) {
      return { ok: false, error: "summary", fieldErrors: { title: "bookExists" } };
    }
  }

  const { data, error } = id
    ? await supabase.from("cookbooks").update(values).eq("id", id).select("id").maybeSingle()
    : await supabase
        .from("cookbooks")
        .insert({ ...values, group_id: groupId }) // undefined = her own kitchen (the default)
        .select("id")
        .single();

  if (error) {
    console.error("saveCookbook error:", error.code, error.message);
    return { ok: false, error: "generic" };
  }
  if (!data) return { ok: false, error: "notFound" };

  refreshAll();
  return { ok: true, id: data.id };
}

export type DeleteResult = { ok: true } | { ok: false; error: "inUse" | "generic" };

// Only a cookbook with no recipes at all (trash included) may be deleted,
// so no recipe silently loses its book.
export async function deleteCookbook(id: string): Promise<DeleteResult> {
  if (!isUuid(id)) return { ok: false, error: "generic" };
  const supabase = await createClient();

  const { count, error: countError } = await supabase
    .from("recipes")
    .select("id", { count: "exact", head: true })
    .eq("cookbook_id", id);
  if (countError) {
    console.error("deleteCookbook count error:", countError.message);
    return { ok: false, error: "generic" };
  }
  if (count) return { ok: false, error: "inUse" };

  const { error } = await supabase.from("cookbooks").delete().eq("id", id);
  if (error) {
    console.error("deleteCookbook error:", error.code, error.message);
    return { ok: false, error: "generic" };
  }
  refreshAll();
  return { ok: true };
}

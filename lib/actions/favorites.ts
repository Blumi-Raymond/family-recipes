"use server";
// The heart: mark / unmark a recipe as one of her favorites. The database
// allows it only on recipes she can see, and only for herself (RLS).
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/validation";

export async function setFavorite(recipeId: string, on: boolean): Promise<{ ok: boolean }> {
  if (!isUuid(recipeId) || typeof on !== "boolean") return { ok: false };
  const supabase = await createClient();
  const { error } = on
    ? await supabase.from("favorites").insert({ recipe_id: recipeId })
    : await supabase.from("favorites").delete().eq("recipe_id", recipeId);
  // 23505: already marked (another tab, a double click) — that's what she wanted
  if (error && error.code !== "23505") {
    console.error("setFavorite error:", error.code, error.message);
    return { ok: false };
  }
  revalidatePath("/[lang]", "layout");
  return { ok: true };
}

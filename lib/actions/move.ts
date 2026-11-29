"use server";
// Move a recipe, or a whole book with its recipes, to another kitchen.
// The steps and why: lib/family/move.ts. The database checks she may
// (author or manager; member of the target kitchen) in both the plan and
// the move itself.
import { revalidatePath } from "next/cache";
import { bookWithTitle } from "@/lib/books/same-title";
import { createClient } from "@/lib/supabase/server";
import { familyErrorKey, type FamilyResult } from "@/lib/family/errors";
import { moveWithFiles, type MoveStorage } from "@/lib/family/move";
import { IMAGE_BUCKET } from "@/lib/images/paths";
import { isUuid } from "@/lib/validation";

type Client = Awaited<ReturnType<typeof createClient>>;

function storageOf(supabase: Client): MoveStorage {
  const bucket = supabase.storage.from(IMAGE_BUCKET);
  return {
    async copy(from, to) {
      const { error } = await bucket.copy(from, to);
      if (error) console.error("move copy error:", from, error.message);
      return { ok: !error };
    },
    async remove(paths) {
      // Up to 1000 per request
      for (let i = 0; i < paths.length; i += 1000) {
        const { error } = await bucket.remove(paths.slice(i, i + 1000));
        if (error) console.error("move remove error:", error.message);
      }
    },
  };
}

function filesOf(json: unknown): string[] | null {
  const files = (json as { files?: unknown } | null)?.files;
  return Array.isArray(files) && files.every((f) => typeof f === "string") ? files : null;
}

function unusedOf(json: unknown): string[] {
  const unused = (json as { unused?: unknown } | null)?.unused;
  return Array.isArray(unused) ? unused.filter((f): f is string => typeof f === "string") : [];
}

export async function moveRecipe(recipeId: string, target: string): Promise<FamilyResult> {
  if (!isUuid(recipeId) || !isUuid(target)) return { ok: false, error: "generic" };
  const supabase = await createClient();
  const result = await moveWithFiles(
    target,
    {
      async plan() {
        const { data, error } = await supabase.rpc("move_recipe_plan", { p_recipe_id: recipeId, p_target: target });
        if (error) {
          console.error("move_recipe_plan error:", error.code, error.message);
          return { ok: false, error: familyErrorKey(error) };
        }
        const files = filesOf(data);
        return files ? { ok: true, files } : { ok: false, error: "generic" };
      },
      async move(files) {
        const { data, error } = await supabase.rpc("move_recipe", {
          p_recipe_id: recipeId,
          p_target: target,
          p_files: files,
        });
        if (error) {
          console.error("move_recipe error:", error.code, error.message);
          return { ok: false, error: familyErrorKey(error) };
        }
        return { ok: true, unused: unusedOf(data) };
      },
    },
    storageOf(supabase),
  );
  if (result.ok) revalidatePath("/[lang]", "layout");
  return result.ok ? { ok: true, value: undefined } : result;
}

// Returns the book's id afterwards (a book with the same title in the
// target kitchen takes the recipes, and this one is removed)
export async function moveCookbook(bookId: string, target: string): Promise<FamilyResult<string>> {
  if (!isUuid(bookId) || !isUuid(target)) return { ok: false, error: "generic" };
  const supabase = await createClient();
  // A book with the same name is already there: two would be impossible to
  // tell apart (she can rename one first)
  const [book, there] = await Promise.all([
    supabase.from("cookbooks").select("title").eq("id", bookId).maybeSingle(),
    supabase.from("cookbooks").select("id, title").eq("group_id", target),
  ]);
  if (book.error || there.error) {
    console.error("moveCookbook check error:", book.error?.message ?? there.error?.message);
    return { ok: false, error: "generic" };
  }
  if (book.data && bookWithTitle(there.data, book.data.title, bookId)) return { ok: false, error: "bookExists" };
  let newBookId = bookId;
  const result = await moveWithFiles(
    target,
    {
      async plan() {
        const { data, error } = await supabase.rpc("move_cookbook_plan", { p_cookbook_id: bookId, p_target: target });
        if (error) {
          console.error("move_cookbook_plan error:", error.code, error.message);
          return { ok: false, error: familyErrorKey(error) };
        }
        const files = filesOf(data);
        return files ? { ok: true, files } : { ok: false, error: "generic" };
      },
      async move(files) {
        const { data, error } = await supabase.rpc("move_cookbook", {
          p_cookbook_id: bookId,
          p_target: target,
          p_files: files,
        });
        if (error) {
          console.error("move_cookbook error:", error.code, error.message);
          return { ok: false, error: familyErrorKey(error) };
        }
        const id = (data as { book_id?: unknown } | null)?.book_id;
        if (typeof id === "string") newBookId = id;
        return { ok: true, unused: unusedOf(data) };
      },
    },
    storageOf(supabase),
  );
  if (result.ok) revalidatePath("/[lang]", "layout");
  return result.ok ? { ok: true, value: newBookId } : result;
}

// A copy of the recipe in another of her kitchens (the original stays).
// Any member who can see it may copy it; she is the author of the copy.
// Same steps as a move (lib/family/move.ts) — the files get new names, and
// nothing is left unused. Returns the copy's id.
export async function copyRecipe(recipeId: string, target: string): Promise<FamilyResult<string>> {
  if (!isUuid(recipeId) || !isUuid(target)) return { ok: false, error: "generic" };
  const supabase = await createClient();
  let copyId: string | null = null;
  const result = await moveWithFiles(
    target,
    {
      async plan() {
        const { data, error } = await supabase.rpc("copy_recipe_plan", { p_recipe_id: recipeId, p_target: target });
        if (error) {
          console.error("copy_recipe_plan error:", error.code, error.message);
          return { ok: false, error: familyErrorKey(error) };
        }
        const files = filesOf(data);
        return files ? { ok: true, files } : { ok: false, error: "generic" };
      },
      async move(files) {
        const { data, error } = await supabase.rpc("copy_recipe", {
          p_recipe_id: recipeId,
          p_target: target,
          p_files: files,
        });
        if (error) {
          console.error("copy_recipe error:", error.code, error.message);
          return { ok: false, error: familyErrorKey(error) };
        }
        const id = (data as { id?: unknown } | null)?.id;
        if (typeof id === "string") copyId = id;
        return { ok: true, unused: [] };
      },
    },
    storageOf(supabase),
  );
  if (!result.ok) return result;
  revalidatePath("/[lang]", "layout");
  return copyId ? { ok: true, value: copyId } : { ok: false, error: "generic" };
}

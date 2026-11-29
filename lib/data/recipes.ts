import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { signImageUrls } from "@/lib/images/server";
import { trashDaysLeft } from "@/lib/recipes/format";
import type { KosherType } from "@/lib/recipes/schema";
import { isUuid } from "@/lib/validation";
import type { Locale } from "@/lib/i18n/config";
import { translatedTitles } from "@/lib/translate/server";
import { fail } from "./common";

// ---------------------------------------------------------------------
// List with search and filters (home page)
// ---------------------------------------------------------------------
export type RecipeFilters = {
  q: string; // part of the title
  kosher: KosherType | null;
  tagIds: string[]; // recipe must have ALL of them
  bookId: string | null;
  kitchenId: string | null;
};

export type RecipeCard = {
  id: string;
  group_id: string;
  title: string; // in the site's language when translated
  language: "he" | "en"; // of the title shown
  translated: boolean;
  kosher_type: KosherType;
  bookTitle: string | null;
  thumbUrl: string | null;
  favorite: boolean; // her heart
};

// Her hearts. Tolerant: before the favorites migration ran (or if the read
// fails) the site works as before, with no hearts filled in.
export const favoriteIds = cache(async (): Promise<Set<string>> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("favorites").select("recipe_id");
  if (error) {
    console.error("favorites error:", error.code, error.message);
    return new Set();
  }
  return new Set(data.map((f) => f.recipe_id));
});

// Search: the original title OR its translation, ignoring case and extra spaces
function matches(title: string, q: string) {
  const norm = (s: string) => s.toLocaleLowerCase().replace(/\s+/g, " ").trim();
  return norm(title).includes(norm(q));
}

// locale: titles of recipes in the other language are shown (and searched)
// in translation when there is one.
export async function listRecipes(
  filters: RecipeFilters,
  locale: Locale,
  { favoritesOnly = false }: { favoritesOnly?: boolean } = {},
): Promise<RecipeCard[]> {
  const supabase = await createClient();
  const favorites = await favoriteIds();
  if (favoritesOnly && favorites.size === 0) return [];

  // Tags: find the recipes that have every selected tag
  let idsWithTags: string[] | null = null;
  if (filters.tagIds.length > 0) {
    const { data, error } = await supabase
      .from("recipe_tags")
      .select("recipe_id, tag_id")
      .in("tag_id", filters.tagIds);
    if (error) fail("listRecipes.tags", error);
    const found = new Map<string, Set<string>>();
    for (const row of data) {
      if (!found.has(row.recipe_id)) found.set(row.recipe_id, new Set());
      found.get(row.recipe_id)!.add(row.tag_id);
    }
    idsWithTags = [...found].filter(([, tags]) => tags.size === filters.tagIds.length).map(([id]) => id);
    if (idsWithTags.length === 0) return [];
  }

  let query = supabase
    .from("active_recipes")
    .select("id, group_id, title, language, kosher_type, cookbook_id")
    .order("created_at", { ascending: false });
  if (filters.kosher) query = query.eq("kosher_type", filters.kosher);
  if (filters.kitchenId) query = query.eq("group_id", filters.kitchenId);
  if (filters.bookId) query = query.eq("cookbook_id", filters.bookId);

  // Covers and book titles: fetched whole (RLS keeps it to her groups) rather
  // than "where id in (...hundreds of ids)", which can make the request URL
  // too long once there are many recipes.
  const [found, covers, books, translations] = await Promise.all([
    query,
    supabase.from("recipe_photos").select("recipe_id, image_path").eq("is_cover", true),
    supabase.from("cookbooks").select("id, title"),
    translatedTitles(locale),
  ]);
  if (found.error) fail("listRecipes", found.error);
  if (covers.error) fail("listRecipes.covers", covers.error);
  if (books.error) fail("listRecipes.books", books.error);

  const withTags = idsWithTags ? new Set(idsWithTags) : null;
  const translatedTitle = (r: { id: string; language: Locale }) =>
    r.language === locale ? undefined : translations.get(r.id);
  const recipes = found.data.filter((r) => {
    if (favoritesOnly && !favorites.has(r.id)) return false;
    if (withTags && !withTags.has(r.id)) return false;
    if (!filters.q) return true;
    const other = translatedTitle(r);
    return matches(r.title, filters.q) || (other !== undefined && matches(other, filters.q));
  });
  if (recipes.length === 0) return [];

  const shown = new Set(recipes.map((r) => r.id));
  const coverOf = new Map(
    covers.data.filter((c) => shown.has(c.recipe_id)).map((c) => [c.recipe_id, c.image_path]),
  );
  const bookTitle = new Map(books.data.map((b) => [b.id, b.title]));
  const urls = await signImageUrls([...coverOf.values()], "thumb");

  return recipes.map((r) => {
    const cover = coverOf.get(r.id);
    const other = translatedTitle(r);
    return {
      id: r.id,
      group_id: r.group_id,
      title: other ?? r.title,
      language: other === undefined ? r.language : locale,
      translated: other !== undefined,
      kosher_type: r.kosher_type,
      bookTitle: r.cookbook_id ? (bookTitle.get(r.cookbook_id) ?? null) : null,
      thumbUrl: cover ? (urls.get(cover) ?? null) : null,
      favorite: favorites.has(r.id),
    };
  });
}

// ---------------------------------------------------------------------
// One recipe, with everything (recipe page + edit form)
// ---------------------------------------------------------------------
export type RecipeDetails = {
  id: string;
  group_id: string;
  created_by: string | null; // who added it (edit rights: her + the kitchen's managers)
  title: string;
  description: string | null;
  language: "he" | "en";
  kosher_type: KosherType;
  yield_text: string | null;
  servings: number | null;
  prep_minutes: number | null;
  cook_minutes: number | null;
  total_minutes: number | null;
  notes: string | null;
  cookbook_id: string | null;
  page_number: number | null;
  source_note: string | null;
  book: { id: string; title: string } | null;
  ingredients: {
    section: string | null;
    quantity: number | null;
    quantity_max: number | null;
    unit: string | null;
    name: string;
    note: string | null;
    is_optional: boolean;
    original_text: string | null;
  }[];
  steps: { section: string | null; instruction: string }[];
  tagIds: string[];
  photos: { path: string; is_cover: boolean; url: string | null; thumbUrl: string | null }[];
  sourcePageIds: string[]; // page photos it was scanned from, in reading order ([] = typed by hand)
  // The same pages with image links (shown at the end of the photo gallery: the original page)
  sourcePages: { id: string; url: string | null; thumbUrl: string | null }[];
};

// null = not found, in the trash, or not hers.
// cache(): the page and its title ask for the same recipe -> one database read.
export const getRecipe = cache(async (id: string): Promise<RecipeDetails | null> => {
  if (!isUuid(id)) return null;
  const supabase = await createClient();

  const [recipe, ingredients, steps, tags, photos, pages] = await Promise.all([
    supabase
      .from("active_recipes")
      .select(
        "id, group_id, created_by, title, description, language, kosher_type, yield_text, servings, prep_minutes, cook_minutes, total_minutes, notes, cookbook_id, page_number, source_note",
      )
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("recipe_ingredients")
      .select("section, quantity, quantity_max, unit, name, note, is_optional, original_text")
      .eq("recipe_id", id)
      .order("position"),
    supabase.from("recipe_steps").select("section, instruction").eq("recipe_id", id).order("position"),
    supabase.from("recipe_tags").select("tag_id").eq("recipe_id", id),
    supabase
      .from("recipe_photos")
      .select("image_path, is_cover")
      .eq("recipe_id", id)
      .order("created_at"),
    supabase.from("recipe_source_pages").select("page_id").eq("recipe_id", id).order("position"),
  ]);
  for (const r of [recipe, ingredients, steps, tags, photos, pages]) {
    if (r.error) fail("getRecipe", r.error);
  }
  const row = recipe.data;
  if (!row) return null;

  const pageIds = (pages.data ?? []).map((p) => p.page_id);
  const [bookRes, pageRes] = await Promise.all([
    row.cookbook_id
      ? supabase.from("cookbooks").select("id, title").eq("id", row.cookbook_id).maybeSingle()
      : null,
    pageIds.length > 0 ? supabase.from("source_pages").select("id, image_path").in("id", pageIds) : null,
  ]);
  if (bookRes?.error) fail("getRecipe.book", bookRes.error);
  if (pageRes?.error) fail("getRecipe.pages", pageRes.error);
  const book: RecipeDetails["book"] = bookRes?.data ?? null;
  // Reading order (the query returns them in any order)
  const pagePath = new Map((pageRes?.data ?? []).map((p) => [p.id, p.image_path]));
  const pageRows = pageIds.flatMap((pid) => {
    const path = pagePath.get(pid);
    return path ? [{ id: pid, path }] : [];
  });

  // Cover first, then the rest in upload order
  const photoRows = [...(photos.data ?? [])].sort((a, b) => Number(b.is_cover) - Number(a.is_cover));
  const paths = [...photoRows.map((p) => p.image_path), ...pageRows.map((p) => p.path)];
  const [full, thumbs] = await Promise.all([
    signImageUrls(paths, "full"),
    signImageUrls(paths, "thumb"),
  ]);

  return {
    ...row,
    book,
    ingredients: (ingredients.data ?? []).map((i) => ({
      ...i,
      quantity: i.quantity === null ? null : Number(i.quantity),
      quantity_max: i.quantity_max === null ? null : Number(i.quantity_max),
    })),
    steps: steps.data ?? [],
    tagIds: (tags.data ?? []).map((t) => t.tag_id),
    photos: photoRows.map((p) => ({
      path: p.image_path,
      is_cover: p.is_cover,
      url: full.get(p.image_path) ?? null,
      thumbUrl: thumbs.get(p.image_path) ?? null,
    })),
    sourcePageIds: pageIds,
    sourcePages: pageRows.map((p) => ({
      id: p.id,
      url: full.get(p.path) ?? null,
      thumbUrl: thumbs.get(p.path) ?? null,
    })),
  };
});

// ---------------------------------------------------------------------
// Trash
// ---------------------------------------------------------------------
export type TrashedRecipe = {
  id: string;
  group_id: string;
  created_by: string | null;
  title: string;
  language: "he" | "en";
  daysLeft: number; // before it is deleted for good
};

export async function listTrash(locale: Locale): Promise<TrashedRecipe[]> {
  const supabase = await createClient();
  const [{ data, error }, translations] = await Promise.all([
    supabase
      .from("recipes")
      .select("id, group_id, created_by, title, language, deleted_at")
      .not("deleted_at", "is", null)
      .order("deleted_at", { ascending: false }),
    translatedTitles(locale),
  ]);
  if (error) fail("listTrash", error);
  const now = Date.now();
  return data.map((r) => {
    const other = r.language === locale ? undefined : translations.get(r.id);
    return {
    id: r.id,
    group_id: r.group_id,
    created_by: r.created_by,
    title: other ?? r.title,
    language: other === undefined ? r.language : locale,
    daysLeft: trashDaysLeft(r.deleted_at as string, now),
    };
  });
}

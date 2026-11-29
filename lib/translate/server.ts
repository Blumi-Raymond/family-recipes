// Translating recipes on the server (29.11), with the same key as the scan.
//   TRANSLATE_MODEL   optional; empty = DEFAULT_TRANSLATE_MODEL (the cheap one —
//                     plain text, no photos or handwriting)
// Who may: only someone allowed to use the AI (a scan_allowances row), because
// it is paid from the owner's key. No key -> nothing happens (the recipe page
// offers the browser's own translator instead).
// A translation is kept per recipe + language, with a fingerprint of the
// original: translated again only when the original changed.
import "server-only";
import { createHash } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import type { Locale } from "@/lib/i18n/config";
import { estimateCostUsd, scanWithClaude } from "@/lib/scan/anthropic";
import { directScanKey, scanApiBaseUrl } from "@/lib/scan/direct";
import {
  buildTranslationPrompt,
  otherLocale,
  readStoredTranslation,
  readTranslation,
  translationSource,
  TRANSLATION_JSON_SCHEMA,
  type TranslatableRecipe,
  type TranslatedContent,
} from "./recipe";

export const DEFAULT_TRANSLATE_MODEL = "claude-haiku-5-5";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export function translateModel(): string {
  return process.env.TRANSLATE_MODEL?.trim() || DEFAULT_TRANSLATE_MODEL;
}

export function sourceHash(recipe: TranslatableRecipe): string {
  return createHash("sha256").update(translationSource(recipe)).digest("hex").slice(0, 40);
}

// May this user translate with the AI? (key set + allowed)
export async function canTranslate(supabase: Supabase): Promise<boolean> {
  if (!directScanKey()) return false;
  const { data, error } = await supabase.rpc("my_scan_quota");
  if (error) {
    console.error("canTranslate: my_scan_quota error:", error.code, error.message);
    return false;
  }
  return Boolean(data?.[0]?.allowed);
}

// The recipe's translatable text (null = not found / in the trash / not hers)
export async function loadTranslatable(
  supabase: Supabase,
  id: string,
): Promise<{ language: Locale; recipe: TranslatableRecipe } | null> {
  const [row, ingredients, steps] = await Promise.all([
    supabase
      .from("active_recipes")
      .select("language, title, description, yield_text, source_note, notes")
      .eq("id", id)
      .maybeSingle(),
    supabase.from("recipe_ingredients").select("section, unit, name, note").eq("recipe_id", id).order("position"),
    supabase.from("recipe_steps").select("section, instruction").eq("recipe_id", id).order("position"),
  ]);
  if (row.error || ingredients.error || steps.error) {
    console.error("loadTranslatable error:", row.error?.message ?? ingredients.error?.message ?? steps.error?.message);
    return null;
  }
  if (!row.data) return null;
  const r = row.data;
  return {
    language: r.language,
    recipe: {
      title: r.title,
      description: r.description,
      yield_text: r.yield_text,
      source_note: r.source_note,
      notes: r.notes,
      ingredients: ingredients.data,
      steps: steps.data,
    },
  };
}

export type TranslateResult = "done" | "fresh" | "notAllowed" | "notFound" | "failed";

// Translate one recipe to the other language, if it isn't already (fresh)
export async function translateRecipe(supabase: Supabase, id: string): Promise<TranslateResult> {
  const apiKey = directScanKey();
  if (!apiKey || !(await canTranslate(supabase))) return "notAllowed";

  const loaded = await loadTranslatable(supabase, id);
  if (!loaded) return "notFound";
  const { language: from, recipe } = loaded;
  const to = otherLocale(from);
  const hash = sourceHash(recipe);

  const existing = await supabase
    .from("recipe_translations")
    .select("source_hash, model")
    .eq("recipe_id", id)
    .eq("language", to)
    .maybeSingle();
  if (existing.error) {
    // Before the migration runs: no table — translation is simply off
    console.error("translateRecipe: read error:", existing.error.code, existing.error.message);
    return "failed";
  }
  // Up to date — unless the browser made it: the AI's translation is better
  if (existing.data?.source_hash === hash && existing.data.model !== "browser") return "fresh";

  const model = translateModel();
  const result = await scanWithClaude({
    apiKey,
    baseUrl: scanApiBaseUrl(),
    model,
    prompt: buildTranslationPrompt(recipe, from, to, "api"),
    fallbackPrompt: buildTranslationPrompt(recipe, from, to, "paste"),
    schema: TRANSLATION_JSON_SCHEMA,
    images: [],
  });
  const cost =
    result.inputTokens != null && result.outputTokens != null
      ? estimateCostUsd(result.model, result.inputTokens, result.outputTokens)
      : null;
  // Every paid call goes to the admin's usage log (also failures)
  const log = (error: string | null) =>
    logTranslation(supabase, { recipeId: id, model: result.model, error, inputTokens: result.inputTokens, outputTokens: result.outputTokens, costUsd: cost });

  if (!result.ok) {
    console.error(`translateRecipe ${id} failed: ${result.error} (${result.detail})`);
    await log(result.error);
    return "failed";
  }
  const translated = readTranslation(result.text, recipe);
  if (!translated) {
    console.error(`translateRecipe ${id}: the answer doesn't fit the recipe`);
    await log("mismatch");
    return "failed";
  }

  const { error } = await supabase.from("recipe_translations").upsert(
    {
      recipe_id: id,
      language: to,
      title: translated.title,
      content: translated.content,
      source_hash: hash,
      model: result.model,
      input_tokens: result.inputTokens,
      output_tokens: result.outputTokens,
      cost_usd: cost,
    },
    { onConflict: "recipe_id,language" },
  );
  if (error) {
    console.error("translateRecipe: save error:", error.code, error.message);
    await log("save_failed");
    return "failed";
  }
  await log(null);
  return "done";
}

// Never breaks a translation: before the admin migration runs the function
// is missing (logged once per call, quietly).
async function logTranslation(
  supabase: Supabase,
  e: { recipeId: string; model: string; error: string | null; inputTokens: number | null; outputTokens: number | null; costUsd: number | null },
) {
  try {
    const { error } = await supabase.rpc("log_translation", {
      p_recipe_id: e.recipeId,
      p_model: e.model,
      p_error: e.error,
      p_input_tokens: e.inputTokens,
      p_output_tokens: e.outputTokens,
      p_cost_usd: e.costUsd,
    });
    if (error && error.code !== "PGRST202") console.error("log_translation error:", error.code, error.message);
  } catch (err) {
    console.error("log_translation failed:", err);
  }
}

// ---------------------------------------------------------------------
// For the screens
// ---------------------------------------------------------------------
export type RecipeTranslation = {
  title: string;
  content: TranslatedContent;
  fresh: boolean; // false = the original was edited since
};

// The stored translation of this recipe into `locale`, checked against it
export async function getRecipeTranslation(
  id: string,
  locale: Locale,
  recipe: TranslatableRecipe,
): Promise<RecipeTranslation | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("recipe_translations")
    .select("title, content, source_hash")
    .eq("recipe_id", id)
    .eq("language", locale)
    .maybeSingle();
  if (error) {
    if (error.code !== "PGRST205" && error.code !== "42P01") {
      console.error("getRecipeTranslation error:", error.code, error.message);
    }
    return null; // no table yet / not readable: the original is shown
  }
  if (!data) return null;
  const content = readStoredTranslation(data.content, recipe);
  if (!content) return null; // doesn't fit any more (lines added/removed): not shown
  return { title: data.title, content, fresh: data.source_hash === sourceHash(recipe) };
}

// Titles in `locale` for the list and the trash: recipe id -> title
export async function translatedTitles(locale: Locale): Promise<Map<string, string>> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("recipe_translations").select("recipe_id, title").eq("language", locale);
  if (error) {
    if (error.code !== "PGRST205" && error.code !== "42P01") {
      console.error("translatedTitles error:", error.code, error.message);
    }
    return new Map();
  }
  return new Map(data.map((r) => [r.recipe_id, r.title]));
}

// Recipes in another language than `locale` with no translation into it yet
// (newest first). withAi: translations the browser made count as missing —
// the AI replaces them. null = couldn't read (e.g. before the migration).
export async function untranslatedIds(locale: Locale, withAi = false): Promise<string[] | null> {
  const supabase = await createClient();
  const [recipes, translations] = await Promise.all([
    supabase.from("active_recipes").select("id").neq("language", locale).order("created_at", { ascending: false }),
    supabase.from("recipe_translations").select("recipe_id, model").eq("language", locale),
  ]);
  if (recipes.error || translations.error) {
    const e = recipes.error ?? translations.error;
    if (e && e.code !== "PGRST205" && e.code !== "42P01") console.error("untranslatedIds error:", e.message);
    return null;
  }
  const done = new Set(translations.data.filter((t) => !withAi || t.model !== "browser").map((t) => t.recipe_id));
  return recipes.data.map((r) => r.id).filter((id) => !done.has(id));
}

"use server";
// Translating recipes (29.11):
//   translateNow(id)          one recipe, with the AI (the recipe page button)
//   translateBatch()          the next few untranslated recipes, with the AI
//                             (the list page: "translate all")
//   untranslatedRecipes(n)    the text of the next few untranslated recipes, so
//                             the BROWSER can translate them (Chrome's own
//                             translator: free, no key)
//   saveBrowserTranslation()  store what the browser translated
// "Untranslated" = in a language other than the site's, with no translation
// into the site's language yet.
import { revalidatePath } from "next/cache";
import * as z from "zod";
import { createClient } from "@/lib/supabase/server";
import { hasLocale, type Locale } from "@/lib/i18n/config";
import { otherLocale, readTranslation, type TranslatableRecipe } from "@/lib/translate/recipe";
import { canTranslate, loadTranslatable, sourceHash, translateRecipe, untranslatedIds } from "@/lib/translate/server";
import { isUuid } from "@/lib/validation";

const BATCH = 5; // per call: each takes a few seconds

function refresh() {
  revalidatePath("/[lang]", "layout");
}

export async function translateNow(id: string): Promise<{ ok: boolean }> {
  if (!isUuid(id)) return { ok: false };
  const supabase = await createClient();
  const result = await translateRecipe(supabase, id);
  if (result === "done") refresh();
  return { ok: result === "done" || result === "fresh" };
}

export type BatchResult = { ok: boolean; done: number; left: number };

export async function translateBatch(lang: string): Promise<BatchResult> {
  if (!hasLocale(lang)) return { ok: false, done: 0, left: 0 };
  const supabase = await createClient();
  if (!(await canTranslate(supabase))) return { ok: false, done: 0, left: 0 };
  const ids = await untranslatedIds(lang, true);
  if (!ids) return { ok: false, done: 0, left: 0 };
  let done = 0;
  let failed = 0;
  for (const id of ids.slice(0, BATCH)) {
    const result = await translateRecipe(supabase, id);
    if (result === "done" || result === "fresh") done++;
    else failed++;
  }
  if (done > 0) refresh();
  // A failure stops the loop on the screen (no endless retries that cost money)
  return { ok: failed === 0, done, left: ids.length - done };
}

// ---------------------------------------------------------------------
// The browser's translator (free)
// ---------------------------------------------------------------------
export type BrowserJob = { id: string; from: Locale; to: Locale; recipe: TranslatableRecipe };

async function loadForBrowser(id: string): Promise<BrowserJob | null> {
  const loaded = await loadTranslatable(await createClient(), id);
  if (!loaded) return null;
  return { id, from: loaded.language, to: otherLocale(loaded.language), recipe: loaded.recipe };
}

export async function untranslatedRecipes(lang: string, max: number): Promise<{ jobs: BrowserJob[]; left: number }> {
  if (!hasLocale(lang)) return { jobs: [], left: 0 };
  const ids = await untranslatedIds(lang);
  if (!ids) return { jobs: [], left: 0 };
  const take = ids.slice(0, Math.min(Math.max(1, Math.floor(max) || 1), BATCH));
  const jobs = (await Promise.all(take.map(loadForBrowser))).filter((j): j is BrowserJob => j !== null);
  return { jobs, left: ids.length };
}

export async function browserJob(id: string): Promise<BrowserJob | null> {
  return isUuid(id) ? loadForBrowser(id) : null;
}

// What the browser translated: the same shape as the AI's answer. Checked
// against the recipe as it is NOW in the database (not what the browser
// says it was), and stored with model "browser". A later AI translation
// (when there is a key) replaces it.
const browserAnswer = z.object({
  title: z.string().max(300),
  description: z.string().max(20000),
  yield_text: z.string().max(2000),
  source_note: z.string().max(2000),
  notes: z.string().max(20000),
  ingredients: z.array(z.object({ section: z.string(), unit: z.string(), name: z.string(), note: z.string() })).max(500),
  steps: z.array(z.object({ section: z.string(), instruction: z.string() })).max(300),
});

export async function saveBrowserTranslation(id: string, answer: unknown): Promise<{ ok: boolean }> {
  const checked = browserAnswer.safeParse(answer);
  if (!isUuid(id) || !checked.success) return { ok: false };
  const job = await loadForBrowser(id);
  if (!job) return { ok: false };
  const translated = readTranslation(JSON.stringify(checked.data), job.recipe);
  if (!translated) return { ok: false };

  const supabase = await createClient();
  // Never replace an AI translation of the same text with the browser's
  const hash = sourceHash(job.recipe);
  const existing = await supabase
    .from("recipe_translations")
    .select("source_hash, model")
    .eq("recipe_id", id)
    .eq("language", job.to)
    .maybeSingle();
  if (existing.data && existing.data.source_hash === hash && existing.data.model !== "browser") return { ok: true };

  const { error } = await supabase.from("recipe_translations").upsert(
    {
      recipe_id: id,
      language: job.to,
      title: translated.title,
      content: translated.content,
      source_hash: hash,
      model: "browser",
    },
    { onConflict: "recipe_id,language" },
  );
  if (error) {
    console.error("saveBrowserTranslation error:", error.code, error.message);
    return { ok: false };
  }
  refresh();
  return { ok: true };
}

"use client";
// Chrome's own translator (the Translator API): translates inside the
// computer, free, no key. Used when there is no key for the AI.
// Not every browser has it — then `browserTranslation` says "no" and the
// screens don't offer it. The first use may download the language (once).
import type { Locale } from "@/lib/i18n/config";
import type { TranslatableRecipe } from "./recipe";

type Translator = { translate(text: string): Promise<string>; destroy?: () => void };
type TranslatorApi = {
  availability(o: { sourceLanguage: string; targetLanguage: string }): Promise<string>;
  create(o: {
    sourceLanguage: string;
    targetLanguage: string;
    monitor?: (m: EventTarget) => void;
  }): Promise<Translator>;
};

function api(): TranslatorApi | null {
  const t = (globalThis as { Translator?: TranslatorApi }).Translator;
  return t && typeof t.availability === "function" && typeof t.create === "function" ? t : null;
}

// "no" = this browser can't; "ready" = can now; "download" = can after a download
export async function browserTranslation(from: Locale, to: Locale): Promise<"no" | "ready" | "download"> {
  const t = api();
  if (!t) return "no";
  try {
    const a = await t.availability({ sourceLanguage: from, targetLanguage: to });
    if (a === "available") return "ready";
    if (a === "downloadable" || a === "downloading") return "download";
    return "no";
  } catch {
    return "no";
  }
}

// Must be called from a click (the browser asks for one before downloading)
export async function openBrowserTranslator(
  from: Locale,
  to: Locale,
  onProgress?: (fraction: number) => void,
): Promise<Translator> {
  const t = api();
  if (!t) throw new Error("no translator");
  return t.create({
    sourceLanguage: from,
    targetLanguage: to,
    monitor(m) {
      m.addEventListener("downloadprogress", (e) => {
        const loaded = (e as Event & { loaded?: number }).loaded;
        if (typeof loaded === "number") onProgress?.(loaded);
      });
    },
  });
}

// The whole recipe -> the same shape the AI answers with (lib/translate/recipe.ts)
export async function translateRecipeInBrowser(recipe: TranslatableRecipe, translator: Translator) {
  const memo = new Map<string, string>(); // the same heading / unit is translated once
  const tr = async (text: string | null) => {
    const s = (text ?? "").trim();
    if (!s) return "";
    const known = memo.get(s);
    if (known !== undefined) return known;
    const out = (await translator.translate(s)).trim();
    memo.set(s, out);
    return out;
  };
  const ingredients = [];
  for (const i of recipe.ingredients) {
    ingredients.push({ section: await tr(i.section), unit: await tr(i.unit), name: await tr(i.name), note: await tr(i.note) });
  }
  const steps = [];
  for (const s of recipe.steps) {
    steps.push({ section: await tr(s.section), instruction: await tr(s.instruction) });
  }
  return {
    title: await tr(recipe.title),
    description: await tr(recipe.description),
    yield_text: await tr(recipe.yield_text),
    source_note: await tr(recipe.source_note),
    notes: await tr(recipe.notes),
    ingredients,
    steps,
  };
}

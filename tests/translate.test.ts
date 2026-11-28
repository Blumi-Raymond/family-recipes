// Recipe translation: the answer must fit the original exactly.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildTranslationPrompt,
  readStoredTranslation,
  readTranslation,
  TRANSLATION_JSON_SCHEMA,
  translationSource,
  type TranslatableRecipe,
} from "../lib/translate/recipe";
import { translateRecipeInBrowser } from "../lib/translate/browser";

const he: TranslatableRecipe = {
  title: "עוגת שמרים",
  description: null,
  yield_text: "תבנית 26",
  source_note: null,
  notes: "הכי טעים ביום שאפו",
  ingredients: [
    { section: "לבצק", unit: "כוסות", name: "קמח", note: "מנופה" },
    { section: "לבצק", unit: null, name: "ביצים", note: null },
  ],
  steps: [
    { section: null, instruction: "מערבבים." },
    { section: null, instruction: "אופים 40 דקות ב-180 מעלות." },
  ],
};

const good = {
  title: "Yeast cake",
  description: "",
  yield_text: "a 26 cm pan",
  source_note: "",
  notes: "Best on the day it's baked",
  ingredients: [
    { section: "For the dough", unit: "cups", name: "flour", note: "sifted" },
    { section: "For the dough", unit: "", name: "eggs", note: "" },
  ],
  steps: [
    { section: "", instruction: "Mix." },
    { section: "", instruction: "Bake for 40 minutes at 180 degrees." },
  ],
};

test("a good answer fits: empty stays empty (null), lines in the same order", () => {
  const r = readTranslation(JSON.stringify(good), he);
  assert.ok(r);
  assert.equal(r.title, "Yeast cake");
  assert.equal(r.content.description, null);
  assert.equal(r.content.source_note, null);
  assert.equal(r.content.yield_text, "a 26 cm pan");
  assert.deepEqual(r.content.ingredients[1], { section: "For the dough", unit: null, name: "eggs", note: null });
  assert.equal(r.content.steps[1].instruction, "Bake for 40 minutes at 180 degrees.");
});

test("text around the JSON is fine; an invented field is dropped", () => {
  const invented = { ...good, description: "A wonderful cake!", source_note: "Grandma" };
  const r = readTranslation("Here you go:\n```json\n" + JSON.stringify(invented) + "\n```", he);
  assert.ok(r);
  assert.equal(r.content.description, null); // the original has none
  assert.equal(r.content.source_note, null);
});

test("anything that doesn't fit is rejected (never shown wrong)", () => {
  const cases: unknown[] = [
    { ...good, ingredients: good.ingredients.slice(0, 1) }, // a line missing
    { ...good, steps: [...good.steps, { section: "", instruction: "Extra." }] }, // a line added
    { ...good, title: "  " }, // no title
    { ...good, ingredients: [good.ingredients[0], { ...good.ingredients[1], name: "" }] }, // a name lost
    { ...good, steps: [good.steps[0], { section: "", instruction: "" }] }, // a step lost
  ];
  for (const c of cases) assert.equal(readTranslation(JSON.stringify(c), he), null);
  assert.equal(readTranslation("not json", he), null);
  assert.equal(readTranslation("{broken", he), null);
});

test("a stored translation is shown only while it fits the recipe", () => {
  const r = readTranslation(JSON.stringify(good), he)!;
  assert.ok(readStoredTranslation(r.content, he));
  const edited = { ...he, ingredients: [...he.ingredients, { section: null, unit: null, name: "מלח", note: null }] };
  assert.equal(readStoredTranslation(r.content, edited), null);
  assert.equal(readStoredTranslation({ nonsense: true }, he), null);
});

test("the fingerprint changes with any translated text, not otherwise", () => {
  const base = translationSource(he);
  assert.equal(translationSource({ ...he }), base);
  assert.notEqual(translationSource({ ...he, notes: "אחר" }), base);
  assert.notEqual(translationSource({ ...he, steps: [he.steps[1], he.steps[0]] }), base);
  assert.notEqual(translationSource({ ...he, ingredients: [{ ...he.ingredients[0], unit: "כוס" }, he.ingredients[1]] }), base);
});

test("instructions: direction, the recipe itself, the shape only when pasted", () => {
  const api = buildTranslationPrompt(he, "he", "en", "api");
  assert.match(api, /from Hebrew to English/);
  assert.match(api, /"קמח"/);
  assert.doesNotMatch(api, /JSON schema/);
  assert.match(buildTranslationPrompt(he, "en", "he", "paste"), /from English to Hebrew[\s\S]*JSON schema/);
  // The schema keeps the API's rules: closed objects, everything required
  const walk = (s: Record<string, unknown>): void => {
    if (s.type === "object") {
      assert.equal(s.additionalProperties, false);
      assert.deepEqual(s.required, Object.keys(s.properties as object));
      Object.values(s.properties as object).forEach((v) => walk(v as Record<string, unknown>));
    }
    if (s.items) walk(s.items as Record<string, unknown>);
  };
  walk(TRANSLATION_JSON_SCHEMA as unknown as Record<string, unknown>);
});

test("the browser's translation has the same shape and fits", async () => {
  const calls: string[] = [];
  const fake = { translate: async (s: string) => (calls.push(s), `EN(${s})`) };
  const answer = await translateRecipeInBrowser(he, fake);
  const r = readTranslation(JSON.stringify(answer), he);
  assert.ok(r);
  assert.equal(r.title, "EN(עוגת שמרים)");
  assert.equal(r.content.description, null);
  // "לבצק" appears twice but is translated once; empty fields are not sent
  assert.equal(calls.filter((c) => c === "לבצק").length, 1);
  assert.ok(!calls.includes(""));
});

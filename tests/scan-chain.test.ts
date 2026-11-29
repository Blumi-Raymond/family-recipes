// The whole automatic scan in one run, with a fake API (no key, no cost):
// photos -> request -> the service rejects the enforced shape -> the request
// is sent again with the written-out shape -> a chat-like answer (code fence,
// Hebrew quote marks, a sentence after it) -> checked -> stored -> the review
// form -> passes the same rules as saving by hand.
// What this can't cover: how well the real model reads a real photo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { scanWithClaude } from "../lib/scan/anthropic";
import { runDirectScan, type DirectScanDeps } from "../lib/scan/run-direct";
import { scannedRecipeToForm } from "../lib/scan/to-form";
import { formToInput } from "../lib/recipes/form-state";
import type { ScanAnswer } from "../lib/scan/answer";

const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";

// What a chat-style answer really looks like: fenced, with ק"ג left unescaped,
// a number where text was asked, and a friendly line with braces after it
const CHATTY = [
  "הנה המתכון:",
  "```json",
  `{"status":"ok","message":"","unreadable_parts":"","recipes":[{"title":"עוגת גבינה","title_suggested":false,`,
  `"page_number":45,"yield_text":"תבנית 26","servings":"","prep_minutes":"","cook_minutes":"50","total_minutes":"",`,
  `"ingredients":[`,
  `{"section":"לבצק","original_text":"1/2 ק"ג גבינה","quantity":"1/2","unit":"ק"ג","name":"גבינה","note":"","optional":false,"handwritten":""},`,
  `{"section":"לבצק","original_text":"3-2 ביצים","quantity":"3-2","unit":"","name":"ביצים","note":"","optional":false,"handwritten":"2 ביצים"},`,
  `{"section":"","original_text":"קורט מלח","quantity":"","unit":"","name":"מלח","note":"קורט","optional":false,"handwritten":""}],`,
  `"steps":[{"section":"","text":"אופים 50 דקות.","handwritten":""}],"notes":"",`,
  `"kosher_type":"Dairy","kosher_reason":"חלבי בגלל: גבינה","tags":["cake","nonsense"],`,
  `"handwritten_page":false,"continues_on_next_page":false,`,
  `"checks":[{"field":"ingredient","index":1,"reason":"תיקון בכתב יד"},{"field":"step","index":9,"reason":"מחוץ לרשימה"}]}]}`,
  "```",
  "אם צריך עוד משהו {כמו תרגום} — אפשר לשאול.",
].join("\n");

const json = (status: number, data: unknown) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

test("a whole automatic scan, through the fallback, ends in a recipe that can be saved", async () => {
  const sent: Record<string, unknown>[] = [];
  const replies = [
    json(400, { type: "error", error: { type: "invalid_request_error", message: "output_config.format: unsupported" } }),
    json(200, {
      model: "claude-sonnet-5-5",
      stop_reason: "end_turn",
      content: [{ type: "text", text: CHATTY }],
      usage: { input_tokens: 9000, output_tokens: 1800 },
    }),
  ];
  const fetchImpl = (async (_url: string | URL, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)));
    const next = replies.shift();
    if (!next) throw new Error("no more replies");
    return next;
  }) as typeof fetch;

  const finished: { status: string; costUsd: number | null }[] = [];
  const stored: ScanAnswer[] = [];
  const deps: DirectScanDeps = {
    apiKey: "sk-test",
    model: "claude-sonnet-5-5",
    locale: "he",
    pages: async () => [
      { id: P1, image_path: "g/pages/a.webp" },
      { id: P2, image_path: "g/pages/b.jpg" },
    ],
    download: async () => ({ bytes: new Uint8Array([1, 2, 3]) }),
    tags: async () => [{ slug: "cake", name_he: "עוגות", name_en: "Cakes" }],
    startScan: async () => ({ ok: true, id: "scan-1" }),
    finishScan: async (_id, f) => void finished.push({ status: f.status, costUsd: f.costUsd }),
    saveDraft: async (_ids, answer) => {
      stored.push(answer);
      return "draft-1";
    },
    call: (o) => scanWithClaude({ ...o, fetchImpl, sleep: async () => {} }),
    log: () => {},
  };

  const result = await runDirectScan([P1, P2], deps);
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) return;

  // First request enforced the shape; the second wrote it into the instructions
  assert.equal(sent.length, 2);
  assert.ok(sent[0].output_config);
  assert.equal(sent[1].output_config, undefined);
  const text = (b: Record<string, unknown>) => JSON.stringify(b.messages);
  assert.match(text(sent[1]), /must match this JSON schema/);
  // Logged as a success with a cost, and stored for "waiting for review"
  assert.equal(finished[0].status, "succeeded");
  assert.ok((finished[0].costUsd ?? 0) > 0);
  assert.equal(result.draftId, "draft-1");
  assert.equal(stored.length, 1);

  // The answer, read forgivingly
  const r = result.answer.recipes[0];
  assert.equal(r.page_number, "45");
  assert.equal(r.kosher_type, "dairy");
  assert.equal(r.ingredients[0].unit, 'ק"ג');

  // The review form
  const { form, review } = scannedRecipeToForm(r, {
    locale: "he",
    bookId: "33333333-3333-4333-8333-333333333333",
    tags: [{ id: "44444444-4444-4444-8444-444444444444", slug: "cake", name_he: "עוגות", name_en: "Cakes" }],
    handwrittenSource: "בכתב יד",
  });
  assert.deepEqual(form.tagIds, ["44444444-4444-4444-8444-444444444444"]);
  assert.deepEqual(review.droppedTags, ["nonsense"]);
  const items = form.ingredients.filter((i) => i.kind === "item");
  assert.equal(items[1].kind === "item" && items[1].quantity, "2-3"); // Hebrew range turned around
  assert.equal(Object.values(review.handwritten)[0], "2 ביצים"); // the printed text it replaced
  // A check on a row that exists is moved to it; one past the end goes to "general"
  const targets = review.checks.filter((c) => c.reason.kind === "ai").map((c) => c.target);
  assert.ok(targets[0].startsWith("ingredient."));
  assert.equal(targets[1], "general");

  // Saving uses the same rules as typing by hand
  const saved = formToInput(form);
  assert.equal(saved.ok, true, JSON.stringify(saved));
  if (!saved.ok) return;
  assert.equal(saved.input.kosher_type, "dairy");
  assert.equal(saved.input.page_number, 45);
  assert.equal(saved.input.cook_minutes, 50);
  assert.deepEqual(
    saved.input.ingredients.map((i) => [i.quantity, i.quantity_max]),
    [
      [0.5, null],
      [2, 3],
      [null, null],
    ],
  );
});

test("the service keeps failing: the scan is closed as failed and she gets a clear reason", async () => {
  const fetchImpl = (async () =>
    json(529, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } })) as typeof fetch;
  const finished: { status: string; errorCode: string | null }[] = [];
  const result = await runDirectScan([P1], {
    apiKey: "sk-test",
    model: "claude-sonnet-5-5",
    locale: "he",
    pages: async () => [{ id: P1, image_path: "g/pages/a.webp" }],
    download: async () => ({ bytes: new Uint8Array([1]) }),
    tags: async () => [],
    startScan: async () => ({ ok: true, id: "scan-2" }),
    finishScan: async (_id, f) => void finished.push({ status: f.status, errorCode: f.errorCode }),
    saveDraft: async () => "never",
    call: (o) => scanWithClaude({ ...o, fetchImpl, sleep: async () => {} }),
    log: () => {},
  });
  assert.deepEqual(result, { ok: false, error: "overloaded", counted: true });
  assert.deepEqual(finished, [{ status: "failed", errorCode: "overloaded" }]);
});

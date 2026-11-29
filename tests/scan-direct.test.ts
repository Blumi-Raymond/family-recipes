// The direct connection to Claude (lib/scan/anthropic.ts), with a fake API.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ANSWER_JSON_SCHEMA } from "../lib/scan/answer";
import {
  DEFAULT_SCAN_MODEL,
  estimateCostUsd,
  MAX_OUTPUT_TOKENS,
  scanWithClaude,
  type ScanCallOptions,
} from "../lib/scan/anthropic";
import { parseScanAnswer } from "../lib/scan/parse";
import { buildScanPrompt } from "../lib/scan/prompt";

// A real answer shape (the one pasted from a chat in the Hebrew-quotes test)
const ANSWER_TEXT = JSON.stringify({
  status: "ok",
  message: "",
  unreadable_parts: "",
  recipes: [
    {
      title: "עוגת שמרים",
      title_suggested: false,
      page_number: "45",
      yield_text: "",
      servings: "",
      prep_minutes: "",
      cook_minutes: "40",
      total_minutes: "",
      ingredients: [
        { section: "", original_text: "2 כוסות קמח", quantity: "2", unit: "כוסות", name: "קמח", note: "", optional: false, handwritten: "" },
      ],
      steps: [{ section: "", text: "מערבבים הכול.", handwritten: "" }],
      notes: "",
      kosher_type: "pareve",
      kosher_reason: "פרווה: אין מרכיבים בשריים או חלביים",
      tags: [],
      handwritten_page: false,
      continues_on_next_page: false,
      checks: [],
    },
  ],
});

type Call = { url: string; init: RequestInit; body: Record<string, unknown> | null };

function fakeApi(replies: (Response | Error)[]) {
  const calls: Call[] = [];
  const impl = (async (url: string | URL, init?: RequestInit) => {
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;
    calls.push({ url: String(url), init: init ?? {}, body });
    const next = replies.shift();
    if (!next) throw new Error("no more fake replies");
    if (next instanceof Error) throw next;
    return next;
  }) as typeof fetch;
  return { impl, calls };
}

const json = (status: number, data: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } });

const message = (text: string, extra: Record<string, unknown> = {}) =>
  json(200, {
    model: DEFAULT_SCAN_MODEL,
    stop_reason: "end_turn",
    content: [{ type: "text", text }],
    usage: { input_tokens: 7000, output_tokens: 2500 },
    ...extra,
  });

const apiError = (status: number, type: string, msg: string, headers?: Record<string, string>) =>
  json(status, { type: "error", error: { type, message: msg } }, headers);

function options(fetchImpl: typeof fetch, extra: Partial<ScanCallOptions> = {}): ScanCallOptions {
  const promptOptions = { pageCount: 2, locale: "he" as const, tags: [] };
  return {
    apiKey: "sk-test",
    prompt: buildScanPrompt({ mode: "api", ...promptOptions }),
    fallbackPrompt: buildScanPrompt({ mode: "paste", ...promptOptions }),
    schema: ANSWER_JSON_SCHEMA,
    images: [
      { mediaType: "image/webp", base64: "AAAA" },
      { mediaType: "image/jpeg", base64: "BBBB" },
    ],
    fetchImpl,
    sleep: async () => {},
    ...extra,
  };
}

test("success: the request has the photos in order, the instructions, the schema and the key", async () => {
  const api = fakeApi([message(ANSWER_TEXT)]);
  const result = await scanWithClaude(options(api.impl));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.structured, true);
  assert.equal(result.inputTokens, 7000);
  assert.equal(result.outputTokens, 2500);
  assert.equal(parseScanAnswer(result.text).ok, true);

  assert.equal(api.calls.length, 1);
  const { url, init, body } = api.calls[0];
  assert.equal(url, "https://api.anthropic.com/v1/messages");
  const headers = init.headers as Record<string, string>;
  assert.equal(headers["x-api-key"], "sk-test");
  assert.equal(headers["anthropic-version"], "2023-06-01");
  assert.equal(body?.model, DEFAULT_SCAN_MODEL);
  assert.equal(body?.max_tokens, MAX_OUTPUT_TOKENS);
  assert.deepEqual(body?.output_config, { format: { type: "json_schema", schema: ANSWER_JSON_SCHEMA } });
  const content = (body?.messages as { content: { type: string; source?: { media_type: string; data: string }; text?: string }[] }[])[0]
    .content;
  assert.deepEqual(
    content.map((c) => c.type),
    ["image", "image", "text"],
  );
  assert.equal(content[0].source?.media_type, "image/webp");
  assert.equal(content[0].source?.data, "AAAA");
  assert.equal(content[1].source?.data, "BBBB");
  assert.match(content[2].text ?? "", /2 photos of pages/);
  assert.doesNotMatch(content[2].text ?? "", /It must match this JSON schema/); // the API enforces the shape
});

test("SCAN_MODEL is used when set", async () => {
  const api = fakeApi([message(ANSWER_TEXT)]);
  await scanWithClaude(options(api.impl, { model: " claude-haiku-5-5 " }));
  assert.equal(api.calls[0].body?.model, "claude-haiku-5-5");
});

test("the schema part is rejected: sent again without it, with the written-out shape", async () => {
  const api = fakeApi([
    apiError(400, "invalid_request_error", "output_config.format: schema is too complex"),
    message("```json\n" + ANSWER_TEXT + "\n```"),
  ]);
  const result = await scanWithClaude(options(api.impl));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.structured, false);
  assert.equal(api.calls.length, 2);
  assert.equal(api.calls[1].body?.output_config, undefined);
  const text = (api.calls[1].body?.messages as { content: { text?: string }[] }[])[0].content.at(-1)?.text ?? "";
  assert.match(text, /It must match this JSON schema/);
  assert.equal(parseScanAnswer(result.text).ok, true); // fences are fine
});

test("a 400 that is still rejected without the schema: bad_request, no loop", async () => {
  const api = fakeApi([
    apiError(400, "invalid_request_error", "messages: something odd"),
    apiError(400, "invalid_request_error", "messages: something odd"),
  ]);
  const result = await scanWithClaude(options(api.impl));
  assert.deepEqual([result.ok, !result.ok && result.error], [false, "bad_request"]);
  assert.equal(api.calls.length, 2);
});

test("the model no longer exists: the newest model of the same family is used", async () => {
  const api = fakeApi([
    apiError(404, "not_found_error", "model: claude-sonnet-5-5"),
    json(200, { data: [{ id: "claude-opus-7-0" }, { id: "claude-sonnet-7-0" }, { id: "claude-haiku-7-0" }] }),
    message(ANSWER_TEXT, { model: "claude-sonnet-7-0" }),
  ]);
  const result = await scanWithClaude(options(api.impl));
  assert.equal(result.ok, true);
  assert.equal(api.calls[1].url, "https://api.anthropic.com/v1/models?limit=100");
  assert.equal(api.calls[2].body?.model, "claude-sonnet-7-0");
  if (result.ok) assert.equal(result.model, "claude-sonnet-7-0");
});

test("the model is missing and nothing of its family exists: 'model', asked only once", async () => {
  const api = fakeApi([apiError(404, "not_found_error", "model: x"), json(200, { data: [{ id: "claude-opus-7-0" }] })]);
  const result = await scanWithClaude(options(api.impl, { model: "claude-haiku-5-5" }));
  assert.deepEqual([result.ok, !result.ok && result.error], [false, "model"]);
  assert.equal(api.calls.length, 2);
});

test("busy (529), then OK: retried", async () => {
  const api = fakeApi([apiError(529, "overloaded_error", "Overloaded"), message(ANSWER_TEXT)]);
  const result = await scanWithClaude(options(api.impl));
  assert.equal(result.ok, true);
  assert.equal(api.calls.length, 2);
});

test("busy every time: 'overloaded' after 2 retries", async () => {
  const api = fakeApi([
    apiError(529, "overloaded_error", "Overloaded"),
    apiError(529, "overloaded_error", "Overloaded"),
    apiError(529, "overloaded_error", "Overloaded"),
  ]);
  const result = await scanWithClaude(options(api.impl));
  assert.deepEqual([result.ok, !result.ok && result.error], [false, "overloaded"]);
  assert.equal(api.calls.length, 3);
});

test("rate limit: waits what the API asks (retry-after), up to 20 s", async () => {
  const waits: number[] = [];
  const api = fakeApi([
    apiError(429, "rate_limit_error", "slow down", { "retry-after": "7" }),
    apiError(429, "rate_limit_error", "slow down", { "retry-after": "120" }),
    apiError(429, "rate_limit_error", "slow down"),
  ]);
  const result = await scanWithClaude(options(api.impl, { sleep: async (ms) => void waits.push(ms) }));
  assert.deepEqual([result.ok, !result.ok && result.error], [false, "rate_limited"]);
  assert.deepEqual(waits, [7000, 20000]);
});

test("network error, then OK: retried", async () => {
  const api = fakeApi([new TypeError("fetch failed"), message(ANSWER_TEXT)]);
  assert.equal((await scanWithClaude(options(api.impl))).ok, true);
});

test("time is up: 'timeout', not retried", async () => {
  const timeout = new Error("The operation was aborted due to timeout");
  timeout.name = "TimeoutError";
  const api = fakeApi([timeout]);
  const result = await scanWithClaude(options(api.impl));
  assert.deepEqual([result.ok, !result.ok && result.error], [false, "timeout"]);
  assert.equal(api.calls.length, 1);
});

test("no time left for a retry: stops instead of passing the server's limit", async () => {
  let clock = 0;
  const api = fakeApi([apiError(529, "overloaded_error", "Overloaded")]);
  const result = await scanWithClaude(
    options(api.impl, {
      now: () => clock,
      sleep: async () => {},
      fetchImpl: (async (...args: Parameters<typeof fetch>) => {
        clock += 250_000; // the first attempt took 250 s
        return api.impl(...args);
      }) as typeof fetch,
    }),
  );
  assert.deepEqual([result.ok, !result.ok && result.error], [false, "overloaded"]);
  assert.equal(api.calls.length, 1);
});

test("wrong key / no credit", async () => {
  const auth = await scanWithClaude(options(fakeApi([apiError(401, "authentication_error", "invalid x-api-key")]).impl));
  assert.deepEqual([auth.ok, !auth.ok && auth.error], [false, "auth"]);
  const billing = await scanWithClaude(
    options(
      fakeApi([apiError(400, "invalid_request_error", "Your credit balance is too low to access the Anthropic API.")]).impl,
    ),
  );
  assert.deepEqual([billing.ok, !billing.ok && billing.error], [false, "billing"]);
  const tooBig = await scanWithClaude(options(fakeApi([apiError(413, "request_too_large", "too large")]).impl));
  assert.deepEqual([tooBig.ok, !tooBig.ok && tooBig.error], [false, "too_large"]);
});

test("cut at max_tokens / refused / no text — with the token counts kept (they cost money)", async () => {
  const cut = await scanWithClaude(options(fakeApi([message("{", { stop_reason: "max_tokens" })]).impl));
  assert.equal(cut.ok, false);
  if (!cut.ok) {
    assert.equal(cut.error, "truncated");
    assert.equal(cut.outputTokens, 2500);
  }
  const refused = await scanWithClaude(options(fakeApi([message("", { stop_reason: "refusal" })]).impl));
  assert.deepEqual([refused.ok, !refused.ok && refused.error], [false, "refused"]);
  const empty = await scanWithClaude(options(fakeApi([message("  ")]).impl));
  assert.deepEqual([empty.ok, !empty.ok && empty.error], [false, "empty"]);
});

test("an error page that is not JSON (e.g. a proxy) is handled", async () => {
  const api = fakeApi([new Response("<html>Bad gateway</html>", { status: 502 }), message(ANSWER_TEXT)]);
  assert.equal((await scanWithClaude(options(api.impl))).ok, true);
});

test("cost estimate (for the scan log)", () => {
  assert.equal(estimateCostUsd("claude-sonnet-5-5", 7000, 2500), 0.039);
  assert.equal(estimateCostUsd("claude-haiku-5-5", 1_000_000, 0), 0.1);
  assert.equal(estimateCostUsd("some-new-model", 1000, 1000), null);
});

test("a real pasted answer goes through the same check as an API answer", () => {
  const pasted = readFileSync(new URL("./fixtures/paste-hebrew-quotes.txt", import.meta.url), "utf8");
  assert.equal(parseScanAnswer(pasted).ok, true);
  assert.equal(parseScanAnswer(ANSWER_TEXT).ok, true);
});

// ---------------------------------------------------------------------
// The steps of one scan (lib/scan/run-direct.ts) with a fake database
// ---------------------------------------------------------------------
import { runDirectScan, type DirectScanDeps, type FinishInput, MAX_PHOTO_BYTES } from "../lib/scan/run-direct";
import type { ScanCallResult } from "../lib/scan/anthropic";

const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";

function fakeDeps(over: Partial<DirectScanDeps> = {}) {
  const log: string[] = [];
  const finished: FinishInput[] = [];
  const drafts: unknown[] = [];
  const calls: { model?: string; images: number }[] = [];
  let started = 0;
  const deps: DirectScanDeps = {
    apiKey: "sk-test",
    model: "claude-sonnet-5-5",
    locale: "he",
    // returned in the "wrong" order on purpose: the reading order must win
    pages: async () => [
      { id: P2, image_path: "g/pages/b.jpg" },
      { id: P1, image_path: "g/pages/a.webp" },
    ],
    download: async (path) => ({ bytes: new TextEncoder().encode(path) }),
    tags: async () => [{ slug: "cake", name_he: "עוגה", name_en: "Cake" }],
    startScan: async () => {
      started++;
      return { ok: true, id: "scan-1" };
    },
    finishScan: async (_id, input) => void finished.push(input),
    saveDraft: async (_ids, answer) => {
      drafts.push(answer);
      return "draft-1";
    },
    call: async (o): Promise<ScanCallResult> => {
      calls.push({ model: o.model, images: o.images.length });
      assert.deepEqual(
        o.images.map((i) => Buffer.from(i.base64, "base64").toString()),
        ["g/pages/a.webp", "g/pages/b.jpg"],
      );
      assert.deepEqual(o.images.map((i) => i.mediaType), ["image/webp", "image/jpeg"]);
      assert.match(o.prompt, /cake: עוגה \/ Cake/);
      return { ok: true, text: ANSWER_TEXT, model: "claude-sonnet-5-5", structured: true, inputTokens: 7000, outputTokens: 2500, stopReason: "end_turn" };
    },
    now: () => 1000,
    log: (m) => void log.push(m),
    ...over,
  };
  return { deps, log, finished, drafts, calls, started: () => started };
}

test("a whole scan: photos in reading order, logged with cost, answer stored", async () => {
  const f = fakeDeps();
  const result = await runDirectScan([P1, P2], f.deps);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.draftId, "draft-1");
    assert.equal(result.answer.recipes[0].title, "עוגת שמרים");
  }
  assert.equal(f.started(), 1);
  assert.equal(f.finished.length, 1);
  assert.equal(f.finished[0].status, "succeeded");
  assert.equal(f.finished[0].costUsd, 0.039);
  assert.equal(f.drafts.length, 1);
});

test("no key: nothing happens at all", async () => {
  const f = fakeDeps({ apiKey: null });
  assert.deepEqual(await runDirectScan([P1], f.deps), { ok: false, error: "notConfigured" });
  assert.equal(f.started(), 0);
});

test("problems found BEFORE the AI don't use a scan from the quota", async () => {
  const cases: [string, Partial<DirectScanDeps>, string[]][] = [
    ["page not mine / missing", { pages: async () => [{ id: P1, image_path: "g/pages/a.webp" }] }, [P1, P2]],
    ["photo can't be downloaded", { download: async () => null }, [P1, P2]],
    ["empty photo", { download: async () => ({ bytes: new Uint8Array() }) }, [P1, P2]],
    ["photo too large", { download: async () => ({ bytes: new Uint8Array(MAX_PHOTO_BYTES + 1) }) }, [P1, P2]],
    ["unknown photo type", { pages: async () => [{ id: P1, image_path: "g/pages/a.gif" }] }, [P1]],
    ["database error", { pages: async () => null }, [P1]],
  ];
  for (const [name, over, ids] of cases) {
    const f = fakeDeps(over);
    const result = await runDirectScan(ids, f.deps);
    assert.equal(result.ok, false, name);
    assert.equal(f.started(), 0, name);
    assert.equal(f.calls.length, 0, name);
  }
  // bad page lists
  for (const ids of [[], [P1, P1], [P1, P2, P1, P2, P1]]) {
    const f = fakeDeps();
    assert.deepEqual(await runDirectScan(ids, f.deps), { ok: false, error: "pages" });
  }
});

test("quota / permission from the database: clear errors, no AI call", async () => {
  for (const [code, error] of [
    ["SC001", "noPermission"],
    ["SC002", "quota"],
    ["SC003", "pages"],
    [null, "generic"],
  ] as const) {
    const f = fakeDeps({ startScan: async () => ({ ok: false, code }) });
    assert.deepEqual(await runDirectScan([P1, P2], f.deps), { ok: false, error });
    assert.equal(f.calls.length, 0);
    assert.equal(f.finished.length, 0);
  }
});

test("the AI failed: the scan is closed as failed, with what it cost", async () => {
  const f = fakeDeps({
    call: async () => ({ ok: false, error: "truncated", model: "claude-sonnet-5-5", inputTokens: 7000, outputTokens: 16000, stopReason: "max_tokens", detail: "cut" }),
  });
  assert.deepEqual(await runDirectScan([P1, P2], f.deps), { ok: false, error: "truncated", counted: true });
  assert.equal(f.finished[0].status, "failed");
  assert.equal(f.finished[0].errorCode, "truncated");
  assert.equal(f.finished[0].costUsd, 0.174);
  assert.equal(f.drafts.length, 0);
});

test("the API call throws (unexpected): still closed as failed", async () => {
  const f = fakeDeps({ call: async () => { throw new Error("boom"); } });
  assert.deepEqual(await runDirectScan([P1, P2], f.deps), { ok: false, error: "generic", counted: true });
  assert.equal(f.finished[0].errorCode, "crash");
});

test("an answer in the wrong shape: failed, the raw text kept for checking", async () => {
  const f = fakeDeps({
    call: async () => ({ ok: true, text: "sorry, I can't", model: "m", structured: false, inputTokens: 1, outputTokens: 1, stopReason: "end_turn" }),
  });
  assert.deepEqual(await runDirectScan([P1, P2], f.deps), { ok: false, error: "invalidResponse", counted: true });
  assert.equal(f.finished[0].errorCode, "invalid_response");
  assert.deepEqual(f.finished[0].result, { raw: "sorry, I can't" });
});

test("storing the answer failed: she still gets it (the screen warns)", async () => {
  for (const saveDraft of [async () => null, async () => { throw new Error("offline"); }]) {
    const f = fakeDeps({ saveDraft });
    const result = await runDirectScan([P1, P2], f.deps);
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.draftId, null);
  }
});

test("recording the end failed: the answer still comes back", async () => {
  const f = fakeDeps({ finishScan: async () => { throw new Error("db down"); } });
  assert.equal((await runDirectScan([P1, P2], f.deps)).ok, true);
});

test("English screen: messages are asked in English", async () => {
  const f = fakeDeps({
    locale: "en",
    call: async (o) => {
      assert.match(o.prompt, /in English, short and clear/);
      return { ok: true, text: ANSWER_TEXT, model: "m", structured: true, inputTokens: 1, outputTokens: 1, stopReason: "end_turn" };
    },
  });
  assert.equal((await runDirectScan([P1, P2], f.deps)).ok, true);
});

test("too many checks or tags are cut, the answer is kept", () => {
  const data = JSON.parse(ANSWER_TEXT);
  data.recipes[0].checks = Array.from({ length: 250 }, () => ({ field: "general", index: -1, reason: "x" }));
  data.recipes[0].tags = Array.from({ length: 30 }, (_, i) => `t${i}`);
  const parsed = parseScanAnswer(JSON.stringify(data));
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.answer.recipes[0].checks.length, 200);
    assert.equal(parsed.answer.recipes[0].tags.length, 4);
  }
});

test("a photo the service can't use: one request, a clear error (no pointless retry)", async () => {
  const api = fakeApi([apiError(400, "invalid_request_error", "messages.0.content.0.image.source: Could not process image")]);
  const result = await scanWithClaude(options(api.impl));
  assert.equal(api.calls.length, 1);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error, "image");
});

test("a request that is too large (reported as 400): too_large, sent once", async () => {
  const api = fakeApi([apiError(400, "invalid_request_error", "prompt is too long: 250000 tokens > 200000 maximum")]);
  const result = await scanWithClaude(options(api.impl));
  assert.equal(api.calls.length, 1);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error, "too_large");
});

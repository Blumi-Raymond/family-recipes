// The direct connection to Claude (stage 2D): send the page photos + the
// instructions, get the answer's text back. ONE place that talks to the API.
//
// Written to keep working for a long time without code changes:
//   - no SDK, just the documented HTTP API (version header "2023-06-01")
//   - the model comes from SCAN_MODEL (or the default below). If that model
//     no longer exists, the newest model of the same family ("sonnet",
//     "haiku", "opus") is found by asking the API, and used instead.
//   - the answer's shape is enforced with output_config.format. If the API
//     ever rejects that part, the request is sent again without it, with
//     the copy-paste instructions (the answer is checked the same way).
//   - busy / rate-limited / network errors are retried a couple of times.
//
// No "server-only" import on purpose: `npm run scan:test` uses this file
// outside Next.js. It is only ever imported by server code (lib/actions/*,
// scripts/). The key is passed in — never read from a NEXT_PUBLIC_ variable.

export const DEFAULT_SCAN_MODEL = "claude-sonnet-5-5";
const API = "https://api.anthropic.com/v1";
const API_VERSION = "2023-06-01";

// The longest answer we pay for. A full page in JSON is usually 2,000–5,000
// tokens; 4 pages with several recipes can be more. Hitting this limit means
// "truncated" (the answer is cut and can't be used).
export const MAX_OUTPUT_TOKENS = 16_000;

// The whole scan (including retries) must end before the server function
// stops (maxDuration = 300 s on the review page).
export const SCAN_DEADLINE_MS = 270_000;

export type ScanImage = { mediaType: "image/webp" | "image/jpeg" | "image/png"; base64: string };

export type ScanErrorCode =
  | "auth" // the key is wrong or was revoked
  | "billing" // no credit left on the Anthropic account / spend limit reached
  | "rate_limited" // too many requests right now
  | "overloaded" // the service is busy or failing
  | "timeout"
  | "network"
  | "too_large" // the photos are too big for one request
  | "image" // the service could not use a page photo (broken, wrong size)
  | "model" // no usable model was found
  | "truncated" // the answer was cut at MAX_OUTPUT_TOKENS
  | "refused"
  | "empty" // no text in the answer
  | "bad_request"; // anything else the API rejected

export type ScanCallResult =
  | {
      ok: true;
      text: string;
      model: string;
      structured: boolean; // true = the shape was enforced by the API
      inputTokens: number;
      outputTokens: number;
      stopReason: string;
    }
  | {
      ok: false;
      error: ScanErrorCode;
      model: string;
      inputTokens: number | null;
      outputTokens: number | null;
      stopReason: string | null;
      detail: string; // for the server log only
    };

export type ScanCallOptions = {
  apiKey: string;
  model?: string; // SCAN_MODEL, may be empty
  prompt: string; // instructions for the structured request
  fallbackPrompt: string; // the copy-paste instructions (shape written out)
  schema: object; // ANSWER_JSON_SCHEMA
  images: ScanImage[]; // in reading order
  baseUrl?: string; // SCAN_TEST_API_URL — only for tests; empty = the real API
  fetchImpl?: typeof fetch; // tests
  sleep?: (ms: number) => Promise<void>; // tests
  now?: () => number; // tests
};

// ---------------------------------------------------------------------
// Prices (USD per million tokens) — an ESTIMATE for the scan log only.
// Checked against Anthropic's price list on 24.11.2026. An unknown model
// family logs no cost (nothing breaks).
// ---------------------------------------------------------------------
const PRICES: { family: string; input: number; output: number }[] = [
  { family: "haiku", input: 0.1, output: 0.5 },
  { family: "sonnet", input: 2, output: 10 },
];

export function estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number | null {
  const price = PRICES.find((p) => model.includes(p.family));
  if (!price) return null;
  const cost = (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

export function modelFamily(model: string): string | null {
  return ["sonnet", "haiku", "opus"].find((f) => model.includes(f)) ?? null;
}

// ---------------------------------------------------------------------
type ApiError = { status: number; type: string; message: string; retryAfter: number | null };

type Attempt =
  | { kind: "ok"; body: MessageResponse }
  | { kind: "error"; error: ApiError }
  | { kind: "network"; timeout: boolean; message: string };

type MessageResponse = {
  model?: string;
  stop_reason?: string | null;
  content?: { type: string; text?: string }[];
  usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number };
};

const RETRY_STATUSES = new Set([429, 500, 502, 503, 504, 529]);
const MAX_RETRIES = 2;

export async function scanWithClaude(options: ScanCallOptions): Promise<ScanCallResult> {
  const doFetch = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = options.now ?? Date.now;
  const deadline = now() + SCAN_DEADLINE_MS;

  const api = options.baseUrl?.trim().replace(/\/+$/, "") || API;
  let model = options.model?.trim() || DEFAULT_SCAN_MODEL;
  let structured = true;
  let modelLookedUp = false;
  let retries = 0;

  const headers = {
    "content-type": "application/json",
    "x-api-key": options.apiKey,
    "anthropic-version": API_VERSION,
  };

  const fail = (error: ScanErrorCode, detail: string, extra?: Partial<ScanCallResult & { ok: false }>): ScanCallResult => ({
    ok: false,
    error,
    model,
    inputTokens: null,
    outputTokens: null,
    stopReason: null,
    detail,
    ...extra,
  });

  async function send(): Promise<Attempt> {
    const left = deadline - now();
    if (left < 5_000) return { kind: "network", timeout: true, message: "deadline reached" };
    const content = [
      ...options.images.map((image) => ({
        type: "image",
        source: { type: "base64", media_type: image.mediaType, data: image.base64 },
      })),
      { type: "text", text: structured ? options.prompt : options.fallbackPrompt },
    ];
    const body: Record<string, unknown> = {
      model,
      max_tokens: MAX_OUTPUT_TOKENS,
      messages: [{ role: "user", content }],
    };
    if (structured) body.output_config = { format: { type: "json_schema", schema: options.schema } };
    try {
      const res = await doFetch(`${api}/messages`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(left),
      });
      if (res.ok) return { kind: "ok", body: (await res.json()) as MessageResponse };
      return { kind: "error", error: await readError(res) };
    } catch (e) {
      const name = e instanceof Error ? e.name : "";
      return {
        kind: "network",
        timeout: name === "TimeoutError" || name === "AbortError",
        message: e instanceof Error ? e.message : String(e),
      };
    }
  }

  for (;;) {
    const attempt = await send();

    if (attempt.kind === "network") {
      if (attempt.timeout) return fail("timeout", attempt.message);
      if (retries < MAX_RETRIES && deadline - now() > 30_000) {
        retries++;
        await sleep(backoff(retries, null));
        continue;
      }
      return fail("network", attempt.message);
    }

    if (attempt.kind === "error") {
      const { status, type, message, retryAfter } = attempt.error;
      const detail = `${status} ${type}: ${message}`;

      if (RETRY_STATUSES.has(status)) {
        if (retries < MAX_RETRIES && deadline - now() > 30_000) {
          retries++;
          await sleep(backoff(retries, retryAfter));
          continue;
        }
        return fail(status === 429 ? "rate_limited" : "overloaded", detail);
      }
      if (status === 401 || status === 403) return fail(isBilling(message) ? "billing" : "auth", detail);
      if (status === 413 || isTooLarge(message)) return fail("too_large", detail);
      if (isBilling(message)) return fail("billing", detail);
      // A photo it can't use: sending again (with or without the shape) won't help
      if (status === 400 && isBadImage(message)) return fail("image", detail);

      // The model doesn't exist (any more): find the newest of its family
      if ((status === 404 || mentionsModel(message)) && !modelLookedUp) {
        modelLookedUp = true;
        const replacement = await newestModel(api, doFetch, headers, modelFamily(model) ?? "sonnet");
        if (replacement && replacement !== model) {
          console.warn(`scan: model "${model}" is not available, using "${replacement}". Set SCAN_MODEL to choose.`);
          model = replacement;
          continue;
        }
        return fail("model", detail);
      }
      // The shape enforcement was rejected: try once with the written-out shape
      if (status === 400 && structured) {
        console.warn(`scan: structured request rejected (${detail}); retrying without output_config`);
        structured = false;
        continue;
      }
      return fail("bad_request", detail);
    }

    // A real answer
    const res = attempt.body;
    const inputTokens =
      (res.usage?.input_tokens ?? 0) +
      (res.usage?.cache_read_input_tokens ?? 0) +
      (res.usage?.cache_creation_input_tokens ?? 0);
    const outputTokens = res.usage?.output_tokens ?? 0;
    const stopReason = res.stop_reason ?? "";
    const usedModel = res.model || model;
    const text = (res.content ?? [])
      .filter((block) => block.type === "text" && typeof block.text === "string")
      .map((block) => block.text)
      .join("")
      .trim();
    const counts = { model: usedModel, inputTokens, outputTokens, stopReason };

    if (stopReason === "max_tokens") return fail("truncated", "answer cut at max_tokens", counts);
    if (stopReason === "refusal") return fail("refused", "the model refused", counts);
    if (!text) return fail("empty", `no text (stop_reason ${stopReason})`, counts);
    return { ok: true, text, structured, ...counts };
  }
}

// ---------------------------------------------------------------------
async function readError(res: Response): Promise<ApiError> {
  let type = "";
  let message = "";
  try {
    const data = (await res.json()) as { error?: { type?: string; message?: string } };
    type = data.error?.type ?? "";
    message = data.error?.message ?? "";
  } catch {
    // not JSON (e.g. a proxy page)
  }
  const header = Number(res.headers.get("retry-after"));
  return { status: res.status, type, message, retryAfter: Number.isFinite(header) && header > 0 ? header : null };
}

const isTooLarge = (message: string) =>
  /prompt is too long|request (is )?too large|exceeds? .*(maximum|limit)|too many total|maximum (allowed )?size/i.test(message);
const isBadImage = (message: string) =>
  /\bimage/i.test(message) && /could not process|invalid|unsupported|dimensions|corrupt|cannot be|failed to/i.test(message);
const isBilling = (message: string) => /credit balance|billing|spend limit|usage limit/i.test(message);
const mentionsModel = (message: string) => /\bmodel\b/i.test(message) && /not found|does not exist|not available|deprecated|retired|invalid/i.test(message);

// 2 s, then 6 s (or what the API asks for, up to 20 s)
function backoff(retry: number, retryAfterSeconds: number | null): number {
  if (retryAfterSeconds !== null) return Math.min(retryAfterSeconds, 20) * 1000;
  return retry === 1 ? 2_000 : 6_000;
}

// GET /v1/models lists the newest models first
async function newestModel(
  api: string,
  doFetch: typeof fetch,
  headers: Record<string, string>,
  family: string,
): Promise<string | null> {
  try {
    const res = await doFetch(`${api}/models?limit=100`, { headers, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    const data = (await res.json()) as { data?: { id?: string }[] };
    const ids = (data.data ?? []).map((m) => m.id ?? "").filter(Boolean);
    return ids.find((id) => id.includes(family)) ?? null;
  } catch {
    return null;
  }
}

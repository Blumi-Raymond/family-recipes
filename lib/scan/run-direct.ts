// The steps of one automatic scan, without Next.js or Supabase, so every
// path can be tested (tests/scan-direct.test.ts). lib/actions/scan-direct.ts
// connects it to the database and the API.
//
// Order matters, so a scan never costs a quota slot for nothing:
//   1. checks that need no AI: the pages are mine, the photos can be read
//   2. startScan  — quota check + log row, in one locked step
//   3. the API call (lib/scan/anthropic.ts: retries, model fallback)
//   4. finishScan — tokens, cost, the answer (also when it failed)
//   5. the answer is stored (scan_drafts), so it is not lost if she closes
//      the page — it then waits on "Waiting for review"
// A scan that started counts even if it failed (see the scan migration).
import type { Locale } from "@/lib/i18n/config";
import { ANSWER_JSON_SCHEMA, type ScanAnswer } from "./answer";
import type { DirectScanResult } from "./direct-errors";
import { estimateCostUsd, type ScanCallOptions, type ScanCallResult, type ScanImage } from "./anthropic";
import { inOrder, MAX_SCAN_PAGES } from "./pages";
import type { DirectScanError } from "./direct-errors";
import { parseScanAnswer } from "./parse";
import { buildScanPrompt, type PromptTag } from "./prompt";

// A page photo is ~0.5–2 MB (made in the browser, long side 2576px; the
// browser keeps it under 3.5 MB). The API accepts up to 5 MB per image as
// base64, which is 3.75 MB of file.
export const MAX_PHOTO_BYTES = 3.75 * 1024 * 1024;

export type FinishInput = {
  status: "succeeded" | "failed";
  errorCode: string | null;
  stopReason: string | null;
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  durationMs: number;
  result: unknown;
};

export type DirectScanDeps = {
  apiKey: string | null;
  baseUrl?: string;
  model: string;
  locale: Locale;
  pages: (ids: string[]) => Promise<{ id: string; image_path: string }[] | null>; // null = database error
  download: (path: string) => Promise<{ bytes: Uint8Array } | null>;
  tags: () => Promise<PromptTag[]>;
  startScan: (ids: string[], model: string) => Promise<{ ok: true; id: string } | { ok: false; code: string | null }>;
  finishScan: (id: string, input: FinishInput) => Promise<void>;
  saveDraft: (ids: string[], answer: ScanAnswer) => Promise<string | null>;
  call: (options: ScanCallOptions) => Promise<ScanCallResult>;
  now?: () => number;
  log?: (message: string) => void;
};

export function photoType(path: string): ScanImage["mediaType"] | null {
  const lower = path.toLowerCase();
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".png")) return "image/png";
  return null;
}

export type { DirectScanError, DirectScanResult };

export async function runDirectScan(pageIds: string[], deps: DirectScanDeps): Promise<DirectScanResult> {
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((m: string) => console.error(m));
  const started = now();

  if (!deps.apiKey) return { ok: false, error: "notConfigured" };
  if (
    !Array.isArray(pageIds) ||
    pageIds.length < 1 ||
    pageIds.length > MAX_SCAN_PAGES ||
    new Set(pageIds).size !== pageIds.length
  ) {
    return { ok: false, error: "pages" };
  }

  // 1. Pages and photos
  const rows = await deps.pages(pageIds);
  if (rows === null) return { ok: false, error: "generic" };
  const pages = inOrder(rows, (row) => row.id, pageIds);
  if (!pages) return { ok: false, error: "pages" };

  const images: ScanImage[] = [];
  for (const page of pages) {
    const mediaType = photoType(page.image_path);
    if (!mediaType) {
      log(`scan: unknown photo type ${page.image_path}`);
      return { ok: false, error: "photos" };
    }
    const file = await deps.download(page.image_path);
    if (!file || file.bytes.byteLength === 0) return { ok: false, error: "photos" };
    if (file.bytes.byteLength > MAX_PHOTO_BYTES) return { ok: false, error: "too_large" };
    images.push({ mediaType, base64: Buffer.from(file.bytes).toString("base64") });
  }

  let tags: PromptTag[];
  try {
    tags = await deps.tags();
  } catch {
    return { ok: false, error: "generic" };
  }
  const promptOptions = { pageCount: pages.length, locale: deps.locale, tags };

  // 2. Quota + log row
  const start = await deps.startScan(pageIds, deps.model);
  if (!start.ok) {
    if (start.code === "SC001") return { ok: false, error: "noPermission" };
    if (start.code === "SC002") return { ok: false, error: "quota" };
    if (start.code === "SC003") return { ok: false, error: "pages" };
    return { ok: false, error: "generic" };
  }
  const scanId = start.id;

  const finish = async (status: FinishInput["status"], f: Partial<FinishInput>) => {
    const model = f.model ?? deps.model;
    const costUsd =
      f.inputTokens != null && f.outputTokens != null ? estimateCostUsd(model, f.inputTokens, f.outputTokens) : null;
    try {
      await deps.finishScan(scanId, {
        status,
        errorCode: f.errorCode ?? null,
        stopReason: f.stopReason ?? null,
        model,
        inputTokens: f.inputTokens ?? null,
        outputTokens: f.outputTokens ?? null,
        costUsd,
        durationMs: Math.max(0, Math.round(now() - started)),
        result: f.result ?? null,
      });
    } catch (e) {
      log(`scan ${scanId}: finish_scan failed: ${String(e)}`);
    }
  };

  // 3. The AI
  let result: ScanCallResult;
  try {
    result = await deps.call({
      apiKey: deps.apiKey,
      baseUrl: deps.baseUrl,
      model: deps.model,
      prompt: buildScanPrompt({ mode: "api", ...promptOptions }),
      fallbackPrompt: buildScanPrompt({ mode: "paste", ...promptOptions }),
      schema: ANSWER_JSON_SCHEMA,
      images,
    });
  } catch (e) {
    log(`scan ${scanId}: the API call threw: ${String(e)}`);
    await finish("failed", { errorCode: "crash" });
    return { ok: false, error: "generic", counted: true };
  }

  // 4. Record the result
  if (!result.ok) {
    log(`scan ${scanId} failed: ${result.error} (${result.detail})`);
    await finish("failed", {
      errorCode: result.error,
      stopReason: result.stopReason,
      model: result.model,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
    });
    return { ok: false, error: result.error, counted: true };
  }

  const counts = {
    stopReason: result.stopReason,
    model: result.model,
    inputTokens: result.inputTokens,
    outputTokens: result.outputTokens,
  };
  // The same check as a pasted answer (forgiving about small slips)
  const parsed = parseScanAnswer(result.text);
  if (!parsed.ok) {
    log(`scan ${scanId}: answer not usable (${parsed.error})`);
    await finish("failed", { ...counts, errorCode: "invalid_response", result: { raw: result.text.slice(0, 100_000) } });
    return { ok: false, error: "invalidResponse", counted: true };
  }
  await finish("succeeded", { ...counts, result: parsed.answer });

  // 5. Store it for the review screens (failure: she can still go on now)
  let draftId: string | null = null;
  try {
    draftId = await deps.saveDraft(pageIds, parsed.answer);
  } catch (e) {
    log(`scan ${scanId}: storing the answer failed: ${String(e)}`);
  }
  return { ok: true, answer: parsed.answer, draftId };
}

// Try the direct scan on page photos from the computer — no website, no
// database, no quota. Shows what was read, how long it took and the cost.
//
//   npm run scan:test -- page1.jpg page2.jpg
//   npm run scan:test -- page.jpg --model claude-haiku-5-5 --lang en
//
// Reads ANTHROPIC_API_KEY (and SCAN_MODEL) from .env.local.
// The full answer is written to scan-test-output.json (not uploaded to GitHub).
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname } from "node:path";
import { ANSWER_JSON_SCHEMA } from "../lib/scan/answer";
import { DEFAULT_SCAN_MODEL, estimateCostUsd, scanWithClaude, type ScanImage } from "../lib/scan/anthropic";
import { parseScanAnswer } from "../lib/scan/parse";
import { buildScanPrompt } from "../lib/scan/prompt";

const MAX_BYTES = 3.75 * 1024 * 1024; // = 5 MB as base64, the API limit per image
const TYPES: Record<string, ScanImage["mediaType"]> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

function loadEnvFile(path: string) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!match || process.env[match[1]]) continue;
    process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}

function stop(message: string): never {
  console.error(`\n✗ ${message}\n`);
  process.exit(1);
}

async function main() {
  loadEnvFile(".env.local");
  const args = process.argv.slice(2);
  let model = process.env.SCAN_MODEL?.trim() || DEFAULT_SCAN_MODEL;
  let locale: "he" | "en" = "he";
  const files: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--model") model = args[++i] ?? model;
    else if (args[i] === "--lang") locale = args[++i] === "en" ? "en" : "he";
    else files.push(args[i]);
  }

  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) stop("No ANTHROPIC_API_KEY in .env.local (see docs/direct-scan-setup.md).");
  if (files.length === 0) stop("Usage: npm run scan:test -- page1.jpg [page2.jpg ...] [--model NAME] [--lang en]");
  if (files.length > 4) stop("Up to 4 pages per scan.");

  const images: ScanImage[] = files.map((file) => {
    if (!existsSync(file)) stop(`File not found: ${file}`);
    const mediaType = TYPES[extname(file).toLowerCase()];
    if (!mediaType) stop(`Not a JPG / PNG / WebP photo: ${file}`);
    if (statSync(file).size > MAX_BYTES) {
      stop(`${file} is larger than 3.75 MB. Make it smaller (the website does this by itself).`);
    }
    return { mediaType, base64: readFileSync(file).toString("base64") };
  });

  const promptOptions = { pageCount: images.length, locale, tags: [] };
  console.log(`Scanning ${images.length} page(s) with ${model}...`);
  const started = Date.now();
  const result = await scanWithClaude({
    apiKey,
    baseUrl: process.env.SCAN_TEST_API_URL,
    model,
    prompt: buildScanPrompt({ mode: "api", ...promptOptions }),
    fallbackPrompt: buildScanPrompt({ mode: "paste", ...promptOptions }),
    schema: ANSWER_JSON_SCHEMA,
    images,
  });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);

  if (!result.ok) {
    console.log(`\n✗ Failed: ${result.error} — ${result.detail}`);
    if (result.outputTokens) console.log(`  tokens: ${result.inputTokens} in / ${result.outputTokens} out`);
    process.exit(1);
  }

  const cost = estimateCostUsd(result.model, result.inputTokens, result.outputTokens);
  console.log(`\n✓ Answer in ${seconds} s from ${result.model}${result.structured ? "" : " (shape NOT enforced by the API — fallback)"}`);
  console.log(`  tokens: ${result.inputTokens} in / ${result.outputTokens} out · cost ≈ ${cost === null ? "unknown" : `$${cost.toFixed(4)}`}`);

  const parsed = parseScanAnswer(result.text);
  writeFileSync("scan-test-output.json", parsed.ok ? JSON.stringify(parsed.answer, null, 2) : result.text);
  if (!parsed.ok) stop(`The answer is not in the right shape (${parsed.error}). Raw text: scan-test-output.json`);

  const { answer } = parsed;
  console.log(`  status: ${answer.status}${answer.message ? ` — ${answer.message}` : ""}`);
  if (answer.unreadable_parts) console.log(`  not readable: ${answer.unreadable_parts}`);
  for (const recipe of answer.recipes) {
    console.log(`\n  • ${recipe.title}${recipe.page_number ? ` (p. ${recipe.page_number})` : ""} — ${recipe.kosher_type || "?"}`);
    console.log(`    ${recipe.ingredients.length} ingredients, ${recipe.steps.length} steps, ${recipe.checks.length} things to check`);
    for (const check of recipe.checks) console.log(`      - ${check.field}${check.index >= 0 ? ` ${check.index + 1}` : ""}: ${check.reason}`);
  }
  console.log("\nFull answer: scan-test-output.json\n");
}

main().catch((e) => stop(e instanceof Error ? e.message : String(e)));

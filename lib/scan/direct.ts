// Settings of the direct scan (stage 2D), read from the server's environment:
//   ANTHROPIC_API_KEY   the key. Not set -> "scan automatically" is off and
//                       the screens offer the free path. Nothing else changes.
//   SCAN_MODEL          optional, e.g. "claude-haiku-5-5" (cheaper).
//                       Not set -> DEFAULT_SCAN_MODEL.
//   SCAN_TEST_API_URL   only for automatic tests (a fake API). Leave it unset.
// See docs/direct-scan-setup.md (step by step, in Hebrew).
import "server-only";
import { DEFAULT_SCAN_MODEL } from "./anthropic";

export function directScanKey(): string | null {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  return key ? key : null;
}

export function scanModel(): string {
  return process.env.SCAN_MODEL?.trim() || DEFAULT_SCAN_MODEL;
}

export function scanApiBaseUrl(): string | undefined {
  return process.env.SCAN_TEST_API_URL?.trim() || undefined;
}

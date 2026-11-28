// Results and errors of the automatic scan. Safe to import anywhere
// (the review screen uses them to choose a message).
import type { ScanAnswer } from "./answer";
import type { ScanErrorCode } from "./anthropic";

export type DirectScanError =
  | ScanErrorCode
  | "notConfigured"
  | "noPermission" // no scan_allowances row for her
  | "quota" // today's scans are used up
  | "pages"
  | "photos" // a page photo could not be read from Storage
  | "invalidResponse" // an answer came, but not in the right shape
  | "generic";

export type DirectScanResult =
  | { ok: true; answer: ScanAnswer; draftId: string | null }
  | { ok: false; error: DirectScanError };

// Errors that happen before the AI is asked: they don't use a scan
export const FREE_ERRORS: readonly DirectScanError[] = [
  "notConfigured",
  "noPermission",
  "quota",
  "pages",
  "photos",
  "too_large",
];


// Two books with the same name in one kitchen would be impossible to tell
// apart in the lists (Blumi, 29.11). "Same" = the same words, ignoring
// upper/lower case, spaces and punctuation ("עוגות!" = "עוגות"). The same
// name in ANOTHER kitchen is fine (e.g. her copy and the family's).
// Safe to import anywhere (browser, server, tests).
import { normalizeTitle } from "@/lib/scan/review";

export function sameBookTitle(a: string, b: string): boolean {
  const x = normalizeTitle(a);
  return x !== "" && x === normalizeTitle(b);
}

// The book in `books` (one kitchen's) that already has this name, if any
export function bookWithTitle<T extends { id: string; title: string }>(
  books: T[],
  title: string,
  exceptId: string | null,
): T | null {
  return books.find((b) => b.id !== exceptId && sameBookTitle(b.title, title)) ?? null;
}

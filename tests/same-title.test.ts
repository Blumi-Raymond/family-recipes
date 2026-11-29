// Two books with the same name in one kitchen are not allowed (lib/books/same-title.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import { bookWithTitle, sameBookTitle } from "../lib/books/same-title";

test("same name: case, spaces and punctuation don't matter", () => {
  assert.equal(sameBookTitle("עוגות של סבתא", "  עוגות  של סבתא! "), true);
  assert.equal(sameBookTitle("Jewish Cooking", "jewish cooking"), true);
  assert.equal(sameBookTitle("עוגות", "עוגות 2"), false);
  assert.equal(sameBookTitle("", ""), false);
});

test("the book itself (when editing) doesn't count as a duplicate", () => {
  const books = [
    { id: "a", title: "עוגות" },
    { id: "b", title: "סלטים" },
  ];
  assert.equal(bookWithTitle(books, "עוגות", "a"), null);
  assert.equal(bookWithTitle(books, "עוגות", null)?.id, "a");
  assert.equal(bookWithTitle(books, "עוגות", "b")?.id, "a");
  assert.equal(bookWithTitle(books, "מרקים", null), null);
});

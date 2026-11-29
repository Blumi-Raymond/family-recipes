// Run: npm test
// Family sharing: who may edit, where new things go, error messages, and the
// order of steps when moving between kitchens (files first, rows after, undo
// on any failure).
import { test } from "node:test";
import assert from "node:assert/strict";
import { canEdit, defaultKitchenId, familyLabel, hasSeveralKitchens, kitchenName, type Kitchen } from "../lib/family/kitchens";
import { FAMILY_ERRORS, familyErrorKey } from "../lib/family/errors";
import { movedPath, moveWithFiles, type MoveSteps, type MoveStorage } from "../lib/family/move";
import { filtersToQuery, hasFilters, NO_FILTERS, parseFilters } from "../lib/recipes/filters";
import he from "../lib/i18n/dictionaries/he";
import en from "../lib/i18n/dictionaries/en";

const ME = "a0000000-0000-4000-8000-00000000000a";
const SIS = "b0000000-0000-4000-8000-00000000000b";
const PERSONAL = "11111111-1111-4111-8111-111111111111";
const FAM = "22222222-2222-4222-8222-222222222222";
const FAM2 = "33333333-3333-4333-8333-333333333333";

const kitchens: Kitchen[] = [
  { id: PERSONAL, name: "המטבח שלי", isPersonal: true, role: "owner", memberCount: 1 },
  { id: FAM, name: "משפחת כהן", isPersonal: false, role: "member", memberCount: 3 },
  { id: FAM2, name: "Levi", isPersonal: false, role: "owner", memberCount: 2 },
];

test("who may edit: the author, or a manager of the kitchen", () => {
  assert.equal(canEdit({ groupId: FAM, authorId: ME }, ME, kitchens), true, "my recipe in the family");
  assert.equal(canEdit({ groupId: FAM, authorId: SIS }, ME, kitchens), false, "sister's recipe, I'm a member");
  assert.equal(canEdit({ groupId: FAM2, authorId: SIS }, ME, kitchens), true, "sister's recipe, I manage");
  assert.equal(canEdit({ groupId: PERSONAL, authorId: null }, ME, kitchens), true, "old row without author, my kitchen");
  assert.equal(canEdit({ groupId: FAM, authorId: null }, ME, kitchens), false, "author account deleted, I'm a member");
  assert.equal(canEdit({ groupId: "99999999-9999-4999-8999-999999999999", authorId: ME }, ME, kitchens), false, "not my kitchen");
});

test("new things go to the first family, else her own kitchen", () => {
  assert.equal(defaultKitchenId(kitchens), FAM);
  assert.equal(defaultKitchenId([kitchens[0]]), PERSONAL);
  assert.equal(defaultKitchenId([]), null);
  assert.equal(hasSeveralKitchens([kitchens[0]]), false);
  assert.equal(hasSeveralKitchens(kitchens), true);
});

test("kitchen names: the personal one from the dictionary (stored name is Hebrew)", () => {
  assert.equal(kitchenName(kitchens[0], en.family), "My kitchen");
  assert.equal(kitchenName(kitchens[0], he.family), "המטבח שלי");
  assert.equal(kitchenName(kitchens[2], en.family), "Levi family");
  assert.equal(kitchenName(kitchens[1], he.family), "משפחת כהן", "already says it");
  assert.equal(familyLabel("ריימונד", he.family.familyOf), "משפחת ריימונד");
  assert.equal(familyLabel("  ריימונד ", he.family.familyOf), "משפחת ריימונד");
  assert.equal(familyLabel("משפחה מורחבת", he.family.familyOf), "משפחה מורחבת");
  assert.equal(familyLabel("The Cohen Family", en.family.familyOf), "The Cohen Family");
});

test("every database error code has a message in both languages", () => {
  for (const [code, key] of Object.entries(FAMILY_ERRORS)) {
    assert.ok(he.family.errors[key], `he ${code}`);
    assert.ok(en.family.errors[key], `en ${code}`);
    assert.equal(familyErrorKey({ code }), key);
  }
  assert.equal(familyErrorKey({ code: "42501" }), "generic");
  assert.equal(familyErrorKey(null), "generic");
  assert.equal(familyErrorKey({}), "generic");
});

test("the kitchen filter lives in the URL", () => {
  const f = parseFilters({ kitchen: FAM, book: "nope" });
  assert.equal(f.kitchenId, FAM);
  assert.equal(f.bookId, null);
  assert.equal(filtersToQuery(f), `?kitchen=${FAM}`);
  assert.equal(parseFilters({ kitchen: "x' or 1=1" }).kitchenId, null);
  assert.equal(hasFilters(f), true);
  assert.equal(hasFilters(NO_FILTERS), false);
  assert.equal(filtersToQuery(NO_FILTERS), "");
});

// ---------------------------------------------------------------------
// Moving: files first, then rows; undo on failure
// ---------------------------------------------------------------------
test("moved path: same folder and type, in the target kitchen, new name", () => {
  const id = "44444444-4444-4444-8444-444444444444";
  assert.equal(movedPath(`${PERSONAL}/pages/x.webp`, FAM, id), `${FAM}/pages/${id}.webp`);
  assert.equal(movedPath(`${PERSONAL}/dishes/y.jpg`, FAM, id), `${FAM}/dishes/${id}.jpg`);
  assert.equal(movedPath(`${PERSONAL}/covers/z.webp`, FAM, id), `${FAM}/covers/${id}.webp`);
  assert.notEqual(movedPath(`${PERSONAL}/covers/z.webp`, FAM), movedPath(`${PERSONAL}/covers/z.webp`, FAM));
});

function fakeStorage(opts: { existing: string[]; failCopy?: (from: string) => boolean }) {
  const files = new Set(opts.existing);
  const log: string[] = [];
  const storage: MoveStorage = {
    async copy(from, to) {
      if (!files.has(from) || opts.failCopy?.(from)) return { ok: false };
      files.add(to);
      log.push(`copy ${from}`);
      return { ok: true };
    },
    async remove(paths) {
      for (const p of paths) files.delete(p);
      log.push(`remove ${paths.length}`);
    },
  };
  return { storage, files, log };
}

const photo = `${PERSONAL}/dishes/p.webp`;
const photoThumb = `${PERSONAL}/dishes/p-thumb.webp`;
const page = `${PERSONAL}/pages/g.webp`;
const pageThumb = `${PERSONAL}/pages/g-thumb.webp`;

test("move: copies every file and its small copy, moves, then deletes what's unused", async () => {
  const { storage, files } = fakeStorage({ existing: [photo, photoThumb, page, pageThumb] });
  let mapped: Record<string, string> = {};
  const steps: MoveSteps = {
    plan: async () => ({ ok: true, files: [photo, page, photo] }), // a file twice: copied once
    move: async (map) => {
      mapped = map;
      return { ok: true, unused: [photo] }; // the page is still used by another recipe
    },
  };
  const result = await moveWithFiles(FAM, steps, storage);
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(Object.keys(mapped).sort(), [page, photo].sort());
  for (const to of Object.values(mapped)) {
    assert.ok(to.startsWith(`${FAM}/`), to);
    assert.ok(files.has(to), `copied ${to}`);
    assert.ok(files.has(to.replace(".webp", "-thumb.webp")), `thumb of ${to}`);
  }
  assert.equal(files.has(photo), false, "old photo deleted");
  assert.equal(files.has(photoThumb), false, "old photo thumb deleted");
  assert.equal(files.has(page), true, "page kept (still used)");
});

test("move: nothing to copy (a recipe without photos)", async () => {
  const { storage, log } = fakeStorage({ existing: [] });
  let called = false;
  const result = await moveWithFiles(FAM, {
    plan: async () => ({ ok: true, files: [] }),
    move: async (map) => {
      called = true;
      assert.deepEqual(map, {});
      return { ok: true, unused: [] };
    },
  }, storage);
  assert.deepEqual(result, { ok: true });
  assert.equal(called, true);
  assert.deepEqual(log, []);
});

test("move: not allowed -> no file is touched", async () => {
  const { storage, log } = fakeStorage({ existing: [photo] });
  const result = await moveWithFiles(FAM, {
    plan: async () => ({ ok: false, error: "cantMove" }),
    move: async () => assert.fail("must not move"),
  }, storage);
  assert.deepEqual(result, { ok: false, error: "cantMove" });
  assert.deepEqual(log, []);
});

test("move: a copy fails -> the copies made so far are deleted, rows not moved", async () => {
  const { storage, files } = fakeStorage({ existing: [photo, photoThumb, page, pageThumb], failCopy: (f) => f === page });
  const before = new Set(files);
  const result = await moveWithFiles(FAM, {
    plan: async () => ({ ok: true, files: [photo, page] }),
    move: async () => assert.fail("must not move"),
  }, storage);
  assert.deepEqual(result, { ok: false, error: "moveFiles" });
  assert.deepEqual([...files].sort(), [...before].sort(), "back as it was");
});

test("move: a missing small copy doesn't stop the move", async () => {
  const { storage } = fakeStorage({ existing: [photo] }); // no thumb
  const result = await moveWithFiles(FAM, {
    plan: async () => ({ ok: true, files: [photo] }),
    move: async () => ({ ok: true, unused: [photo] }),
  }, storage);
  assert.deepEqual(result, { ok: true });
});

test("move: the database refuses (or the connection drops) -> copies deleted", async () => {
  for (const fail of [
    async () => ({ ok: false as const, error: "moveFiles" as const }),
    async (): Promise<never> => {
      throw new Error("network");
    },
  ]) {
    const { storage, files } = fakeStorage({ existing: [photo, photoThumb] });
    const result = await moveWithFiles(FAM, { plan: async () => ({ ok: true, files: [photo] }), move: fail }, storage);
    assert.equal(result.ok, false);
    assert.deepEqual([...files].sort(), [photo, photoThumb].sort(), "only the originals are left");
  }
});

test("move: deleting old files fails -> the move still counts", async () => {
  const { storage } = fakeStorage({ existing: [photo] });
  storage.remove = async () => {
    throw new Error("storage down");
  };
  const result = await moveWithFiles(FAM, {
    plan: async () => ({ ok: true, files: [photo] }),
    move: async () => ({ ok: true, unused: [photo] }),
  }, storage);
  assert.deepEqual(result, { ok: true });
});

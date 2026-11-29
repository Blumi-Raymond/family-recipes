// Moving a recipe or a whole book to another kitchen — the order of steps.
// Image files live in their kitchen's folder ("<group_id>/..."), and SQL
// can't copy files, so:
//   1. plan     the database checks she may, and lists the files to copy
//   2. copy     every file (and its "-thumb" copy) into the target folder
//   3. move     the database checks the copies exist and moves all the rows
//               in one transaction; it returns the old files nothing uses
//   4. clean    delete those old files (a failure only leaves a spare file,
//               shown under "not in use" on the admin page)
// If anything fails before step 3 succeeds, the copies are deleted again and
// nothing has changed. Written without Next/Supabase so every path can be
// tested (tests/family-move.test.ts).
import { thumbPath } from "@/lib/images/paths";
import type { FamilyErrorKey } from "./errors";

export type MoveStorage = {
  copy(from: string, to: string): Promise<{ ok: boolean }>;
  remove(paths: string[]): Promise<void>;
};

export type MoveSteps = {
  plan(): Promise<{ ok: true; files: string[] } | { ok: false; error: FamilyErrorKey }>;
  move(files: Record<string, string>): Promise<{ ok: true; unused: string[] } | { ok: false; error: FamilyErrorKey }>;
};

// "<old group>/pages/<id>.webp" -> "<target>/pages/<new id>.webp"
export function movedPath(oldPath: string, target: string, newId: string = crypto.randomUUID()): string {
  const [, folder, file = ""] = oldPath.split("/");
  const ext = /\.(webp|jpg)$/.exec(file)?.[1] ?? "webp";
  return `${target}/${folder}/${newId}.${ext}`;
}

const withThumbs = (paths: string[]) => paths.flatMap((p) => [p, thumbPath(p)]);

export async function moveWithFiles(
  target: string,
  steps: MoveSteps,
  storage: MoveStorage,
): Promise<{ ok: true } | { ok: false; error: FamilyErrorKey }> {
  const plan = await steps.plan();
  if (!plan.ok) return plan;

  const files: Record<string, string> = {};
  const copied: string[] = [];
  const undo = async () => {
    if (copied.length > 0) await storage.remove(copied).catch(() => undefined);
  };

  for (const oldPath of [...new Set(plan.files)]) {
    const newPath = movedPath(oldPath, target);
    const main = await storage.copy(oldPath, newPath);
    if (!main.ok) {
      await undo();
      return { ok: false, error: "moveFiles" };
    }
    copied.push(newPath);
    // The small copy: a missing one isn't fatal (the list shows the photo
    // letter instead), so it doesn't stop the move
    const thumb = await storage.copy(thumbPath(oldPath), thumbPath(newPath));
    if (thumb.ok) copied.push(thumbPath(newPath));
    files[oldPath] = newPath;
  }

  let result: Awaited<ReturnType<MoveSteps["move"]>>;
  try {
    result = await steps.move(files);
  } catch {
    result = { ok: false, error: "generic" };
  }
  if (!result.ok) {
    await undo();
    return result;
  }

  if (result.unused.length > 0) {
    await storage.remove(withThumbs(result.unused)).catch(() => undefined);
  }
  return { ok: true };
}

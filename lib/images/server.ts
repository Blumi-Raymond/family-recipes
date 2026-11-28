// Temporary links to images (the bucket is private).
// One request for many images.
//
// Speed (28.11): a new link every time meant the browser downloaded every
// photo again on every visit, even though the files never change (they are
// uploaded with a one-year cache header). So links are kept and reused on
// this server for a while: the same photo gets the SAME link, and the
// browser shows it from its cache.
//   - a link is made for 6 hours and reused while at least 1 hour is left,
//     so a link on a page is always good for at least an hour (as before);
//   - safe to share between users of the server: the image paths come from
//     database rows the user may see (RLS), and a path is a random id inside
//     its group's folder, so nobody can ask for a path that isn't hers.
import "server-only";
import { createClient } from "@/lib/supabase/server";
import { IMAGE_BUCKET, thumbPath } from "./paths";

const LINK_SECONDS = 6 * 60 * 60;
const MIN_LEFT_MS = 60 * 60 * 1000;
const MAX_KEPT = 5000;

const kept = new Map<string, { url: string; expiresAt: number }>();

function remember(file: string, url: string, now: number) {
  if (kept.size >= MAX_KEPT) {
    // Drop the oldest (a Map keeps insertion order)
    for (const key of kept.keys()) {
      kept.delete(key);
      if (kept.size < MAX_KEPT * 0.9) break;
    }
  }
  kept.delete(file);
  kept.set(file, { url, expiresAt: now + LINK_SECONDS * 1000 });
}

// path -> signed URL. Missing/failed paths are simply absent.
export async function signImageUrls(
  paths: (string | null | undefined)[],
  size: "thumb" | "full",
): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter((p): p is string => Boolean(p)))];
  const result = new Map<string, string>();
  if (unique.length === 0) return result;

  const now = Date.now();
  const missing: { path: string; file: string }[] = [];
  for (const path of unique) {
    const file = size === "thumb" ? thumbPath(path) : path;
    const hit = kept.get(file);
    if (hit && hit.expiresAt - now > MIN_LEFT_MS) result.set(path, hit.url);
    else missing.push({ path, file });
  }
  if (missing.length === 0) return result;

  const supabase = await createClient();
  const { data, error } = await supabase.storage.from(IMAGE_BUCKET).createSignedUrls(
    missing.map((m) => m.file),
    LINK_SECONDS,
  );
  if (error) {
    console.error("createSignedUrls error:", error.message);
    return result;
  }
  data.forEach((item, i) => {
    if (!item.signedUrl) return;
    result.set(missing[i].path, item.signedUrl);
    remember(missing[i].file, item.signedUrl, now);
  });
  return result;
}

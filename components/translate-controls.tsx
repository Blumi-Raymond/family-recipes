"use client";
// Buttons that translate recipes into the site's language (29.11):
//   mode "ai"       — with the key, on the server (Claude, the cheap model)
//   mode "browser"  — no key: Chrome's own translator, then stored like an AI
//                     translation (a later AI translation replaces it).
//                     Shown only if this browser can translate.
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import {
  browserJob,
  saveBrowserTranslation,
  translateBatch,
  translateNow,
  untranslatedRecipes,
  type BrowserJob,
} from "@/lib/actions/translate";
import { useI18n } from "@/lib/i18n/client";
import { fmt, plural, type Locale } from "@/lib/i18n/config";
import { browserTranslation, openBrowserTranslator, translateRecipeInBrowser } from "@/lib/translate/browser";

export type TranslateMode = "ai" | "browser";

// Can this browser translate from -> to? (always true for "ai")
function useCanTranslate(mode: TranslateMode, from: Locale, to: Locale) {
  const [can, setCan] = useState(mode === "ai");
  useEffect(() => {
    if (mode !== "browser") return;
    let live = true;
    browserTranslation(from, to).then((s) => live && setCan(s !== "no"));
    return () => {
      live = false;
    };
  }, [mode, from, to]);
  return can;
}

// Translate jobs one by one in the browser, storing each
async function runBrowserJobs(jobs: BrowserJob[], onProgress: (p: number) => void): Promise<boolean> {
  const byPair = new Map<string, Awaited<ReturnType<typeof openBrowserTranslator>>>();
  try {
    for (const job of jobs) {
      const pair = `${job.from}>${job.to}`;
      let translator = byPair.get(pair);
      if (!translator) {
        translator = await openBrowserTranslator(job.from, job.to, onProgress);
        byPair.set(pair, translator);
      }
      const answer = await translateRecipeInBrowser(job.recipe, translator);
      const saved = await saveBrowserTranslation(job.id, answer);
      if (!saved.ok) return false;
    }
    return true;
  } catch (e) {
    console.error("browser translation failed:", e);
    return false;
  } finally {
    for (const t of byPair.values()) t.destroy?.();
  }
}

// ---------------------------------------------------------------------
// One recipe (the recipe page)
// ---------------------------------------------------------------------
export function TranslateButton({
  recipeId,
  mode,
  from,
  to,
  again = false,
}: {
  recipeId: string;
  mode: TranslateMode;
  from: Locale;
  to: Locale;
  again?: boolean; // "translate again" (the recipe changed since)
}) {
  const { t } = useI18n();
  const router = useRouter();
  const can = useCanTranslate(mode, from, to);
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState(false);
  const [download, setDownload] = useState<number | null>(null);

  if (!can) return null;

  const run = () =>
    start(async () => {
      setFailed(false);
      let ok = false;
      try {
        if (mode === "ai") {
          ok = (await translateNow(recipeId)).ok;
        } else {
          const job = await browserJob(recipeId);
          ok = job ? await runBrowserJobs([job], (p) => setDownload(Math.round(p * 100))) : false;
        }
      } catch {
        ok = false;
      }
      setDownload(null);
      if (ok) router.refresh();
      else setFailed(true);
    });

  // A text button, the same height as the line it sits in (nothing moves)
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3">
      {pending ? (
        <span role="status">
          {download !== null && download < 100 ? fmt(t.translation.downloading, { p: download }) : t.translation.translating}
        </span>
      ) : (
        <button
          type="button"
          onClick={run}
          className="rounded-field font-medium text-ink underline decoration-line underline-offset-4 outline-none hover:decoration-ink focus-visible:ring-2 focus-visible:ring-brand/40"
        >
          {again ? t.translation.retranslate : t.translation.translate}
        </button>
      )}
      {failed && (
        <span role="alert" className="text-danger">
          {t.translation.failed}
        </span>
      )}
    </span>
  );
}

// ---------------------------------------------------------------------
// All untranslated recipes (the list page)
// ---------------------------------------------------------------------
export function TranslateAllBar({ count, mode, locale }: { count: number; mode: TranslateMode; locale: Locale }) {
  const { t } = useI18n();
  const router = useRouter();
  const from: Locale = locale === "he" ? "en" : "he";
  const can = useCanTranslate(mode, from, locale);
  const [left, setLeft] = useState<number | null>(null); // while running
  const [stopped, setStopped] = useState(false);
  const [download, setDownload] = useState<number | null>(null);

  if (!can || count === 0) return null;

  async function run() {
    setStopped(false);
    setLeft(count);
    let remaining = count;
    try {
      // Small batches: each call stays short, and the count goes down as she watches
      for (let round = 0; remaining > 0 && round < 500; round++) {
        if (mode === "ai") {
          const r = await translateBatch(locale);
          remaining = r.left;
          if (!r.ok || r.done === 0) break;
        } else {
          const { jobs, left: before } = await untranslatedRecipes(locale, 3);
          if (jobs.length === 0) {
            remaining = before;
            break;
          }
          const ok = await runBrowserJobs(jobs, (p) => setDownload(Math.round(p * 100)));
          remaining = ok ? before - jobs.length : before;
          if (!ok) break;
        }
        setLeft(remaining);
      }
    } catch {
      // connection dropped: stop, she can try again
    }
    setDownload(null);
    setLeft(null);
    if (remaining > 0) setStopped(true);
    router.refresh();
  }

  const running = left !== null;
  // Inline, at the end of the "N recipes" line: it appears without moving anything
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span role="status">
        {running
          ? download !== null && download < 100
            ? fmt(t.translation.downloading, { p: download })
            : fmt(t.translation.listProgress, { n: left })
          : plural(count, t.translation.listOne, t.translation.listOther)}
      </span>
      {!running && (
        <button
          type="button"
          onClick={() => void run()}
          className="rounded-field font-medium text-ink underline decoration-line underline-offset-4 outline-none hover:decoration-ink focus-visible:ring-2 focus-visible:ring-brand/40"
        >
          {t.translation.listTranslate}
        </button>
      )}
      {stopped && (
        <span role="alert" className="text-danger">
          {t.translation.listStopped}
        </span>
      )}
    </span>
  );
}

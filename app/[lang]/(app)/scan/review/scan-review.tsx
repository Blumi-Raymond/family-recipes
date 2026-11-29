"use client";
// The scan review screen (stage 2C — the free path):
//   1. copy the instructions -> paste them into a chat with Claude together
//      with the page photos -> paste the answer back here
//   2. several recipes found -> choose one
//   3. the recipe form, filled in, with "worth checking" marks and a summary,
//      next to the page photo. Nothing is saved until "Save recipe".
// The answer is stored in the database (scan_drafts) together with which of
// its recipes were saved, so she can come back to the rest later: from the
// scan screen ("continue where you stopped") or from a scanned recipe's page.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, useTransition, type FormEvent } from "react";
import { Alert, Badge, Button, CheckNote, Divider, LinkButton, TextArea } from "@/components/ui";
import { markScanRecipeSaved, saveScanDraft } from "@/lib/actions/scan";
import { scanAutomatically } from "@/lib/actions/scan-direct";
import type { Tag } from "@/lib/data/common";
import type { DirectScanStatus, StoredScanDraft } from "@/lib/data/scan";
import { useI18n } from "@/lib/i18n/client";
import { dirOf, fmt, localePath, plural } from "@/lib/i18n/config";
import type { RecipeFormState } from "@/lib/recipes/form-state";
import type { ScanAnswer } from "@/lib/scan/answer";
import { FREE_ERRORS, type DirectScanError } from "@/lib/scan/direct-errors";
import { parseScanAnswer, type ParseResult } from "@/lib/scan/parse";
import { buildScanPrompt } from "@/lib/scan/prompt";
import { reasonText, summarizeChecks, type MarkPlace } from "@/lib/scan/review";
import { scannedRecipeToForm, type ScanReview as Review } from "@/lib/scan/to-form";
import { RecipeForm } from "../../recipes/recipe-form";
import { PagePhotos, type ReviewPage } from "./page-photos";

type Props = {
  pageIds: string[];
  pages: ReviewPage[];
  cookbook: { id: string; title: string } | null;
  groupId: string;
  books: { id: string; title: string; group_id: string }[];
  tags: Tag[];
  draft: StoredScanDraft | null; // an answer stored earlier for these pages
  direct: DirectScanStatus; // "scan automatically" (stage 2D)
};

type View = { kind: "paste" } | { kind: "list" } | { kind: "form"; index: number };
type PasteError = Extract<ParseResult, { ok: false }>["error"];

const CHAT_URL = "https://claude.ai/new";

// Where to go once an answer is known: exactly one recipe left to save ->
// its form; otherwise the list (choose a recipe / all saved / "no recipe")
function viewFor(a: ScanAnswer, saved: Record<string, string>): View {
  if (a.status !== "ok") return { kind: "list" };
  const left = a.recipes.flatMap((_, i) => (saved[i] ? [] : [i]));
  return left.length === 1 ? { kind: "form", index: left[0] } : { kind: "list" };
}

export function ScanReview(props: Props) {
  const { t } = useI18n();
  return (
    <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,30rem)]">
      <aside className="min-w-0 xl:sticky xl:top-[calc(var(--spacing-header)+1.5rem)] xl:order-2" aria-label={t.scanReview.photos}>
        <PagePhotos pages={props.pages} cookbookTitle={props.cookbook?.title ?? null} />
      </aside>
      <div className="min-w-0 xl:order-1">
        <ReviewSteps {...props} />
      </div>
    </div>
  );
}

function ReviewSteps({ pageIds, pages, cookbook, groupId, books, tags, draft, direct }: Props) {
  const { locale, t } = useI18n();
  const router = useRouter();

  const [view, setView] = useState<View>(() => (draft ? viewFor(draft.answer, draft.saved) : { kind: "paste" }));
  const [text, setText] = useState("");
  const [pasteError, setPasteError] = useState<PasteError | null>(null);
  const [answer, setAnswer] = useState<ScanAnswer | null>(draft?.answer ?? null);
  const [saved, setSaved] = useState<Record<string, string>>(draft?.saved ?? {});
  const [draftId, setDraftId] = useState<string | null>(draft?.id ?? null);
  const [notStored, setNotStored] = useState(false); // the answer couldn't be stored
  const [reading, startReading] = useTransition();
  const [scanning, setScanning] = useState(false); // the automatic scan is running
  // With automatic scanning ready, the free path waits behind one quiet
  // button (open from the start when no scans are left today)
  const directReady = direct.allowed && direct.configured;
  const [freeOpen, setFreeOpen] = useState(!directReady || direct.left <= 0);
  const showFree = useCallback(() => setFreeOpen(true), []);
  const [edits, setEdits] = useState<Record<number, RecipeFormState>>({});
  const [justSaved, setJustSaved] = useState<string | null>(null);

  // The answer -> one filled-in form per recipe (the same rules as typing by hand)
  const drafts = useMemo(() => {
    if (!answer) return [];
    const ctx = {
      locale,
      bookId: cookbook?.id ?? "",
      tags,
      handwrittenSource: t.scanReview.handwrittenSource,
    };
    return answer.recipes.map((recipe) => scannedRecipeToForm(recipe, ctx));
  }, [answer, cookbook, locale, tags, t]);

  function readAnswer(e: FormEvent) {
    e.preventDefault();
    if (reading || scanning) return;
    const parsed = parseScanAnswer(text);
    if (!parsed.ok) {
      setPasteError(parsed.error);
      return;
    }
    setPasteError(null);
    startReading(async () => {
      // Stored for later. If that fails she can still go on now.
      let id: string | null = null;
      try {
        const result = await saveScanDraft(pageIds, parsed.answer);
        if (result.ok) id = result.id;
      } catch {
        // no connection: same as a failed save
      }
      applyAnswer(parsed.answer, id);
    });
  }

  // A new answer (pasted or from the automatic scan) starts fresh:
  // nothing saved from it yet. The server already stored it (draftId).
  function applyAnswer(next: ScanAnswer, id: string | null) {
    setDraftId(id);
    setNotStored(id === null);
    setAnswer(next);
    setSaved({});
    setEdits({});
    setJustSaved(null);
    setView(viewFor(next, {}));
    window.scrollTo({ top: 0 });
  }

  const pasteAgain = () => {
    setJustSaved(null);
    setView({ kind: "paste" });
  };

  const openRecipe = (index: number) => {
    setJustSaved(null);
    setView({ kind: "form", index });
    window.scrollTo({ top: 0 });
  };

  // Keep her edits per recipe (stable callback; no update when unchanged)
  const activeIndex = view.kind === "form" ? view.index : -1;
  const onDraftChange = useCallback(
    (form: RecipeFormState) =>
      setEdits((prev) => (prev[activeIndex] === form ? prev : { ...prev, [activeIndex]: form })),
    [activeIndex],
  );

  async function onSaved(index: number, id: string) {
    const next: Record<string, string> = { ...saved, [index]: id };
    setSaved(next);
    if (draftId) {
      // Not saving this mark only means the recipe still shows as "to do";
      // saving it again is caught by the duplicate warning.
      try {
        await markScanRecipeSaved(draftId, index, id);
      } catch {}
    }
    const left = drafts.flatMap((_, i) => (next[i] ? [] : [i]));
    if (left.length === 0) {
      // All done: to the recipe (this screen waits, hidden, for "back")
      router.push(localePath(locale, `/recipes/${id}`));
    } else {
      // Saved recipes leave the list; the last one left opens straight away
      setJustSaved(id);
      setView(left.length === 1 ? { kind: "form", index: left[0] } : { kind: "list" });
      window.scrollTo({ top: 0 });
    }
  }

  // ---------------------------------------------------------------------
  let main;
  if (view.kind === "paste" || !answer) {
    main = (
      <div className="flex flex-col gap-10">
        <DirectScan
          status={direct}
          pageIds={pageIds}
          hasAnswer={answer !== null}
          busy={reading}
          onRunningChange={setScanning}
          onAnswer={applyAnswer}
          onShowFree={showFree}
        />
        {directReady && (
          <div className="flex flex-col gap-4">
            <Divider>{t.directScan.orFree}</Divider>
            {!freeOpen && (
              <div className="flex flex-col items-center gap-2 text-center">
                <p className="max-w-md text-sm text-ink-soft">{t.directScan.freeText}</p>
                <Button variant="secondary" size="sm" block={false} onClick={() => setFreeOpen(true)}>
                  {t.directScan.freeOpen}
                </Button>
              </div>
            )}
          </div>
        )}
        {freeOpen && (
          <PasteSteps
            reading={reading || scanning}
            pageCount={pages.length}
            tags={tags}
            text={text}
            setText={(v) => {
              setText(v);
              setPasteError(null);
            }}
            error={pasteError}
            onSubmit={readAnswer}
          />
        )}
      </div>
    );
  } else if (answer.status !== "ok" || drafts.length === 0) {
    main = (
      <div className="flex flex-col items-start gap-3 rounded-photo bg-brand-tint p-6">
        <p className="text-[17px] font-semibold">
          {answer.status === "unreadable" ? t.scanReview.unreadable : t.scanReview.notRecipe}
        </p>
        {answer.message && <p className="text-[15px] text-ink-soft">{answer.message}</p>}
        {answer.unreadable_parts && (
          <p className="text-[15px] text-ink-soft">{fmt(t.scanReview.unreadableParts, { text: answer.unreadable_parts })}</p>
        )}
        <p className="text-sm text-ink-soft">{t.scanReview.noRecipeHint}</p>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button size="sm" block={false} onClick={pasteAgain}>
            {t.scanReview.pasteAgain}
          </Button>
          <LinkButton href={newScanHref(locale, cookbook)} variant="secondary">
            {t.scan.newScan}
          </LinkButton>
        </div>
      </div>
    );
  } else if (view.kind === "list") {
    const unsaved = drafts.flatMap((_, i) => (saved[i] ? [] : [i]));
    const savedCount = drafts.length - unsaved.length;
    main = (
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h2 className="text-[17px] font-bold tracking-tight">
            {unsaved.length === 0
              ? t.scanReview.allSaved
              : savedCount > 0
              ? plural(unsaved.length, t.scanReview.leftTitleOne, t.scanReview.leftTitle)
              : plural(drafts.length, t.scanReview.chooseTitleOne, t.scanReview.chooseTitle)}
          </h2>
          {unsaved.length > 1 && <p className="text-[15px] text-ink-soft">{t.scanReview.chooseText}</p>}
        </div>
        {answer.unreadable_parts && (
          <CheckNote>{fmt(t.scanReview.unreadableParts, { text: answer.unreadable_parts })}</CheckNote>
        )}
        <ul className="flex flex-col gap-3">
          {/* Saved ones leave the list; once everything is saved, they show as links */}
          {drafts.map(({ form }, i) => {
            const savedId = saved[i];
            if (savedId && unsaved.length > 0) return null;
            const count = form.ingredients.filter((r) => r.kind === "item").length;
            return (
              <li
                key={i}
                className="flex flex-wrap items-center justify-between gap-3 rounded-photo border border-line px-5 py-4"
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span lang={form.language} dir={dirOf(form.language)} className="font-semibold">
                    {form.title || "—"}
                  </span>
                  <span className="text-[13px] text-ink-faint">
                    {plural(count, t.scanReview.ingredientsOne, t.scanReview.ingredientsOther)}
                    {form.page && ` · ${fmt(t.scanReview.pageNumber, { n: form.page })}`}
                  </span>
                </div>
                {savedId ? (
                  <div className="flex items-center gap-3">
                    <Badge tone="brand">{t.scanReview.saved}</Badge>
                    <LinkButton href={localePath(locale, `/recipes/${savedId}`)} variant="secondary">
                      {t.scanReview.viewSaved}
                    </LinkButton>
                  </div>
                ) : (
                  <Button size="sm" block={false} onClick={() => openRecipe(i)}>
                    {t.scanReview.choose}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
        <div>
          <Button variant="secondary" size="sm" block={false} onClick={pasteAgain}>
            {t.scanReview.pasteAgain}
          </Button>
        </div>
      </div>
    );
  } else {
    const index = view.index;
    const draft = drafts[index];
    const current = edits[index] ?? draft.form;
    main = (
      <div className="flex flex-col gap-8">
        <Summary
          review={draft.review}
          form={current}
          unreadableParts={answer.unreadable_parts}
        />
        <RecipeForm
          key={index}
          recipe={null}
          groupId={groupId}
          books={books}
          tags={tags}
          scan={{
            form: current,
            review: draft.review,
            sourcePages: pageIds,
            edited: current !== draft.form,
            onChange: onDraftChange,
            onSaved: (id) => void onSaved(index, id),
            onBack: () => setView(drafts.length > 1 ? { kind: "list" } : { kind: "paste" }),
            // Hidden after saving the LAST recipe (kept for "back"): show the list
            // when she returns. This form is also removed when saving moves on to
            // the next recipe — then the view has already changed: keep it.
            onLeft: () => setView((v) => (v.kind === "form" && v.index === index ? { kind: "list" } : v)),
          }}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {notStored && view.kind !== "paste" && <Alert>{t.scanReview.notStored}</Alert>}
      {justSaved && view.kind !== "paste" && (
        <Alert tone="success">
          {t.scanReview.savedNotice}{" "}
          <Link href={localePath(locale, `/recipes/${justSaved}`)} className="font-semibold underline underline-offset-4">
            {t.scanReview.viewSaved}
          </Link>
        </Alert>
      )}
      {main}
    </div>
  );
}

function newScanHref(locale: "he" | "en", cookbook: { id: string } | null) {
  const base = localePath(locale, "/scan");
  return cookbook ? `${base}?book=${cookbook.id}` : base;
}

// ---------------------------------------------------------------------
// "Scan automatically" (stage 2D). Shown only to someone allowed to scan:
//   key set     -> the button (+ scans left today)
//   no key yet  -> one quiet line; the free path below works as before
// ---------------------------------------------------------------------
function DirectScan({
  status,
  pageIds,
  hasAnswer,
  busy,
  onRunningChange,
  onAnswer,
  onShowFree,
}: {
  status: DirectScanStatus;
  pageIds: string[];
  hasAnswer: boolean;
  busy: boolean; // a pasted answer is being read
  onRunningChange: (running: boolean) => void;
  onAnswer: (answer: ScanAnswer, draftId: string | null) => void;
  onShowFree: () => void; // something went wrong: the free path is the way on
}) {
  const { locale, t } = useI18n();
  const [running, startRunning] = useTransition();
  const [error, setError] = useState<DirectScanError | null>(null);
  const [left, setLeft] = useState(status.left);
  const [seconds, setSeconds] = useState(0);

  // A visible clock while waiting: the answer takes up to a minute or more
  useEffect(() => {
    onRunningChange(running);
    if (!running) return;
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => {
      clearInterval(timer);
      setSeconds(0);
    };
  }, [running, onRunningChange]);
  useEffect(() => () => onRunningChange(false), [onRunningChange]);

  if (!status.allowed) return null;
  if (!status.configured) {
    return <CheckNote tone="info">{t.directScan.off}</CheckNote>;
  }

  function run() {
    if (running || busy) return;
    setError(null);
    startRunning(async () => {
      let result;
      try {
        result = await scanAutomatically(pageIds, locale);
      } catch {
        // The connection to our server dropped (or the server stopped).
        // If the scan still finished there, its answer waits in "Waiting".
        setError("network");
        onShowFree();
        return;
      }
      // Every scan that reached the AI counts, even a failed one
      if (result.ok || !FREE_ERRORS.includes(result.error)) {
        setLeft((n) => Math.max(0, n - 1));
      }
      if (result.ok) onAnswer(result.answer, result.draftId);
      else {
        if (result.error === "quota") setLeft(0); // used up meanwhile (e.g. in another tab)
        setError(result.error);
        onShowFree();
      }
    });
  }

  const noneLeft = left <= 0;
  // The same panel as the family page's invite panel: thin line, paper-light,
  // a serif title
  return (
    <section
      aria-labelledby="direct-scan-title"
      className="flex flex-col items-start gap-3 rounded-photo border border-line bg-surface/60 p-5 sm:p-6"
    >
      <h2 id="direct-scan-title" className="font-serif text-[24px] font-normal leading-tight">
        {t.directScan.title}
      </h2>
      <p className="max-w-xl text-[15px] leading-relaxed text-ink-soft">{t.directScan.text}</p>
      {hasAnswer && <p className="max-w-xl text-sm text-ink-soft">{t.directScan.againHint}</p>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1">
        <Button block={false} onClick={run} disabled={running || busy || noneLeft} aria-describedby="direct-scan-left">
          {running ? fmt(t.directScan.running, { s: seconds }) : hasAnswer ? t.directScan.again : t.directScan.start}
        </Button>
        <span id="direct-scan-left" className="text-sm text-ink-soft">
          {noneLeft ? t.directScan.leftNone : fmt(t.directScan.left, { n: left })}
        </span>
      </div>
      {/* Same height whether or not it shows: nothing jumps when the scan starts */}
      <p className={`text-sm text-ink-soft ${running ? "" : "invisible"}`} aria-hidden={!running}>
        {t.directScan.runningHint}
      </p>
      {error && <Alert>{t.directScan.errors[error]}</Alert>}
    </section>
  );
}

// ---------------------------------------------------------------------
// The free path: copy, chat, paste
// ---------------------------------------------------------------------
function PasteSteps({
  reading,
  pageCount,
  tags,
  text,
  setText,
  error,
  onSubmit,
}: {
  reading: boolean;
  pageCount: number;
  tags: Tag[];
  text: string;
  setText: (text: string) => void;
  error: PasteError | null;
  onSubmit: (e: FormEvent) => void;
}) {
  const { locale, t } = useI18n();
  const [copy, setCopy] = useState<"idle" | "done" | "failed">("idle");
  const prompt = useMemo(
    () => buildScanPrompt({ mode: "paste", pageCount, locale, tags }),
    [pageCount, locale, tags],
  );

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopy("done");
    } catch {
      setCopy("failed"); // shows the text to copy by hand
    }
  }

  const stepNumber = (n: number) => (
    <span
      aria-hidden="true"
      className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-tint text-sm font-semibold text-brand-dark"
    >
      {n}
    </span>
  );

  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-col gap-2">
        <h2 className="font-serif text-[24px] font-normal leading-tight">{t.scanReview.pasteTitle}</h2>
        <p className="max-w-xl text-[15px] text-ink-soft">{t.scanReview.pasteIntro}</p>
      </div>

      <ol className="flex flex-col gap-7">
        <li className="flex gap-3">
          {stepNumber(1)}
          <div className="flex min-w-0 flex-1 flex-col items-start gap-3">
            <h3 className="pt-0.5 font-semibold">{t.scanReview.step1}</h3>
            <Button size="sm" block={false} onClick={copyPrompt}>
              {t.scanReview.copy}
            </Button>
            {copy === "done" && (
              <p role="status" className="text-sm text-brand-dark">
                {t.scanReview.copied}
              </p>
            )}
            {copy === "failed" && (
              <div className="flex w-full flex-col gap-2">
                <p role="alert" className="text-sm text-danger">
                  {t.scanReview.copyFailed}
                </p>
                <TextArea
                  id="scan-instructions"
                  label={t.scanReview.instructionsLabel}
                  value={prompt}
                  readOnly
                  rows={6}
                  dir="ltr"
                  onFocus={(e) => e.currentTarget.select()}
                />
              </div>
            )}
          </div>
        </li>

        <li className="flex gap-3">
          {stepNumber(2)}
          <div className="flex min-w-0 flex-1 flex-col items-start gap-3">
            <h3 className="pt-0.5 font-semibold">{t.scanReview.step2}</h3>
            <p className="max-w-xl text-[15px] text-ink-soft">{t.scanReview.step2Text}</p>
            <div>
              <a
                href={CHAT_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 items-center rounded-field border border-line px-4 text-sm font-semibold text-ink transition-colors hover:bg-brand-tint outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
              >
                {t.scanReview.openChat}
                <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="ms-2 rtl:-scale-x-100">
                  <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
                </svg>
              </a>
              <p className="mt-2 max-w-xl text-[13px] text-ink-faint">{t.scanReview.openChatHint}</p>
            </div>
          </div>
        </li>

        <li className="flex gap-3">
          {stepNumber(3)}
          <form onSubmit={onSubmit} noValidate className="flex min-w-0 flex-1 flex-col items-start gap-3">
            <h3 className="pt-0.5 font-semibold">{t.scanReview.step3}</h3>
            <div className="w-full">
              <TextArea
                id="scan-answer"
                label={t.scanReview.answerLabel}
                hint={t.scanReview.answerHint}
                error={error ? t.scanReview.pasteErrors[error] : undefined}
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={8}
                dir="ltr"
                spellCheck={false}
                className="font-mono text-[13px]"
              />
            </div>
            <Button type="submit" block={false} disabled={reading}>
              {reading ? t.scanReview.reading : t.scanReview.read}
            </Button>
          </form>
        </li>
      </ol>
    </div>
  );
}

// ---------------------------------------------------------------------
// "3 things to check" + a line for each, moving to its field
// ---------------------------------------------------------------------
function Summary({
  review,
  form,
  unreadableParts,
}: {
  review: Review;
  form: RecipeFormState;
  unreadableParts: string;
}) {
  const { t } = useI18n();
  const items = summarizeChecks(review.checks, form);

  const placeName = (place: MarkPlace): string => {
    switch (place.kind) {
      case "field":
        return FIELD_LABEL(t)[place.field];
      case "ingredient":
        return place.name
          ? fmt(t.scanReview.placeIngredientNamed, { n: place.n, name: place.name })
          : fmt(t.scanReview.placeIngredient, { n: place.n });
      case "step":
        return fmt(t.scanReview.placeStep, { n: place.n });
      case "general":
        return t.scanReview.placeGeneral;
    }
  };

  const title =
    items.length === 0
      ? null
      : items.length === 1
        ? t.scanReview.summaryOne
        : fmt(t.scanReview.summaryOther, { n: items.length });

  return (
    <section
      aria-label={title ?? t.scanReview.summaryNone}
      className={`flex flex-col gap-3 rounded-photo p-5 ${items.length ? "bg-notice-tint" : "bg-brand-tint"}`}
    >
      {title ? (
        <h2 className="text-[17px] font-bold tracking-tight text-notice">{title}</h2>
      ) : (
        <p className="text-[15px] text-ink-soft">{t.scanReview.summaryNone}</p>
      )}
      {(review.continuesOnNextPage || unreadableParts) && (
        <div className="flex flex-col gap-1.5">
          {review.continuesOnNextPage && <CheckNote>{t.scanReview.continues}</CheckNote>}
          {unreadableParts && <CheckNote>{fmt(t.scanReview.unreadableParts, { text: unreadableParts })}</CheckNote>}
        </div>
      )}
      {items.length > 0 && (
        <ul className="flex flex-col gap-1">
          {items.map((item) => {
            const content = (
              <>
                <span className="font-semibold">{placeName(item.place)}:</span>{" "}
                {reasonText(item.reason, t.scanReview.reasons)}
              </>
            );
            return (
              <li key={item.key}>
                {item.focusId ? (
                  <button
                    type="button"
                    onClick={() => jumpTo(item.focusId!)}
                    className="w-full rounded-field px-2 py-1.5 text-start text-sm leading-snug text-ink transition-colors hover:bg-surface/70 outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
                  >
                    {content}
                  </button>
                ) : (
                  <p className="px-2 py-1.5 text-sm leading-snug text-ink">{content}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-ink-soft">{t.scanReview.summaryHint}</p>
    </section>
  );
}

const FIELD_LABEL = (t: ReturnType<typeof useI18n>["t"]) => ({
  kosher_type: t.kosher.label,
  title: t.recipeForm.title,
  page_number: t.recipeForm.page,
  yield_text: t.recipeForm.yield,
  servings: t.recipeForm.servings,
  prep_minutes: t.recipeForm.prep,
  cook_minutes: t.recipeForm.cook,
  total_minutes: t.recipeForm.total,
  notes: t.recipeForm.notes,
  tags: t.recipeForm.sectionTags,
});

// Move to a field of the form: scroll it to the middle and focus it.
// A group of choices (meat/dairy/pareve) focuses its selected or first option.
function jumpTo(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const target =
    el.tagName === "FIELDSET"
      ? (el.querySelector<HTMLElement>("input:checked") ?? el.querySelector<HTMLElement>("input") ?? el)
      : el;
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  target.focus({ preventScroll: true });
}

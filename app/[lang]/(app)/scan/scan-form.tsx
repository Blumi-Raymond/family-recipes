"use client";
// Scan screen: choose the book and the page photos (1–4, in order).
// Photos upload as soon as they are chosen; "Continue" creates the page
// rows and moves on to the review screen.
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition, type FormEvent } from "react";
import { BookSelect } from "@/components/book-select";
import { KitchenSelect } from "@/components/kitchen-select";
import { PagePicker, type PickedPage } from "@/components/page-picker";
import { Alert, Button } from "@/components/ui";
import { createScanPages } from "@/lib/actions/scan";
import { useLeaveAfterSave } from "@/lib/forms/use-leave-after-save";
import { useI18n } from "@/lib/i18n/client";
import { fmt, localePath } from "@/lib/i18n/config";
import { MAX_SCAN_PAGES, pageIdsParam } from "@/lib/scan/pages";
import type { Kitchen } from "@/lib/family/kitchens";

type Props = {
  groupId: string; // the default kitchen
  kitchens: Kitchen[];
  books: { id: string; title: string; group_id: string }[];
  initialBookId?: string; // opened from a cookbook
};

export function ScanForm({ groupId: defaultGroupId, kitchens, books: allBooks, initialBookId }: Props) {
  const { locale, t } = useI18n();
  const router = useRouter();
  const initialBook = initialBookId ? allBooks.find((b) => b.id === initialBookId) : undefined;
  // The kitchen the pages (and later the recipes) go to: the book's, if
  // opened from a book
  const [groupId, setGroupId] = useState(initialBook?.group_id ?? defaultGroupId);
  const [bookId, setBookId] = useState(initialBook?.id ?? "");
  const [pages, setPages] = useState<PickedPage[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missingPages, setMissingPages] = useState(false);
  const [pending, startTransition] = useTransition();
  // After "Continue": locked until the review screen shows. Then (hidden,
  // kept for the browser's "back" button) the screen starts fresh, so "back"
  // means a new scan with the same book, and the same pages can't be sent twice.
  const { leaving, startLeaving } = useLeaveAfterSave(() => {
    setPages([]);
    setMissingPages(false);
    setError(null);
  });
  const onBusyChange = useCallback((busy: boolean) => setUploading(busy), []);
  // "Add at least one page" disappears as soon as a page is added
  const showMissing = missingPages && pages.length === 0;

  // Leaving after choosing photos: the browser asks "leave site?"
  const dirty = pages.length > 0 && !leaving;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (uploading || pending || leaving) return;
    if (pages.length === 0) {
      setMissingPages(true);
      return;
    }
    setError(null);

    startTransition(async () => {
      let result;
      try {
        result = await createScanPages({
          cookbook_id: bookId || null,
          paths: pages.map((p) => p.path),
        });
      } catch {
        // No connection / server didn't answer: the photos stay on screen
        setError(t.scan.error);
        return;
      }
      if (!result.ok) {
        setError(t.scan.error);
        return;
      }
      startLeaving();
      router.push(`${localePath(locale, "/scan/review")}?pages=${pageIdsParam(result.pageIds)}`);
    });
  }

  return (
    // Wide: the steps on the start side, "how it works" beside them. Narrow: one column.
    <div className="grid items-start gap-12 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-16">
      <form onSubmit={onSubmit} noValidate className="flex min-w-0 flex-col gap-10">
        <Step n={1}>
          <div className="flex max-w-[420px] flex-col gap-[18px]">
            {/* Locked once pages were uploaded: they are already in that kitchen's folder */}
            <KitchenSelect
              id="scan-kitchen"
              kitchens={kitchens}
              value={groupId}
              onChange={(id) => {
                setGroupId(id);
                // The chosen book stays only if it's in that kitchen
                if (!allBooks.some((b) => b.id === bookId && b.group_id === id)) setBookId("");
              }}
              locked={pages.length > 0 || uploading}
              lockedHint={t.family.kitchenLockedPages}
            />
            <BookSelect
              id="scan-book"
              label={t.scan.book}
              noBook={t.scan.noBook}
              books={allBooks}
              kitchens={kitchens}
              groupId={groupId}
              value={bookId}
              onChange={(id, kitchen) => {
                setBookId(id);
                setGroupId(kitchen);
              }}
              canSwitch={pages.length === 0 && !uploading}
              lockedHint={t.family.kitchenLockedPages}
            />
          </div>
        </Step>

        <Step n={2}>
          <PagePicker
            groupId={groupId}
            pages={pages}
            setPages={setPages}
            max={MAX_SCAN_PAGES}
            onBusyChange={onBusyChange}
            label={t.scan.pages}
            hint={fmt(t.scan.pagesHint, { max: MAX_SCAN_PAGES })}
            invalid={showMissing}
          />
          {showMissing && <Alert>{t.scan.needPage}</Alert>}
        </Step>

        {error && <Alert>{error}</Alert>}

        <div className="flex ps-12">
          <Button type="submit" block={false} className="min-w-48" disabled={uploading || pending || leaving}>
            {pending || leaving ? t.scan.continuing : t.scan.continue}
          </Button>
        </div>
      </form>

      <aside className="flex flex-col gap-6 rounded-photo border border-line bg-surface/60 p-5 sm:p-6 lg:sticky lg:top-[calc(var(--spacing-header)+2rem)]">
        <h2 className="font-serif text-[24px] font-normal">{t.scan.howTitle}</h2>
        <ol className="flex flex-col gap-5">
          {[t.scan.how1, t.scan.how2, t.scan.how3].map((text, i) => (
            <li key={i} className="flex gap-4">
              <span aria-hidden="true" className="w-5 shrink-0 font-serif text-[24px] leading-[1.1] text-gold">
                {i + 1}
              </span>
              <p className="text-[15px] leading-relaxed text-ink-soft">{text}</p>
            </li>
          ))}
        </ol>
      </aside>
    </div>
  );
}

// A numbered step of the form: a quiet serif number beside its fields
function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <section className="flex gap-6">
      <span aria-hidden="true" className="w-6 shrink-0 font-serif text-[30px] leading-none text-gold">
        {n}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-4">{children}</div>
    </section>
  );
}

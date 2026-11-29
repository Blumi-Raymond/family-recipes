"use client";
// Choose the photos of a recipe's pages (1–4), in reading order.
// Each photo is shrunk and uploaded right away to "<group>/pages/" at high
// resolution (see lib/images/upload.ts); the screen keeps only the paths.
import { useEffect, useId, useState, type Dispatch, type SetStateAction } from "react";
import { useI18n } from "@/lib/i18n/client";
import { fmt } from "@/lib/i18n/config";
import { ImageError, uploadImage } from "@/lib/images/upload";
import { Photo } from "./photo";
import { Alert } from "./ui";

export type PickedPage = { path: string; previewUrl: string };

export function PagePicker({
  groupId,
  pages,
  setPages,
  max,
  onBusyChange,
  label,
  hint,
  invalid,
}: {
  groupId: string;
  pages: PickedPage[];
  setPages: Dispatch<SetStateAction<PickedPage[]>>;
  max: number;
  onBusyChange: (busy: boolean) => void;
  label: string;
  hint: string;
  invalid?: boolean;
}) {
  const { t } = useI18n();
  const inputId = useId();
  const hintId = useId();
  const labelId = useId();
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false); // a photo is being dragged over the add zone

  // Tell the screen while uploads are running (it waits before continuing)
  useEffect(() => onBusyChange(uploading > 0), [uploading, onBusyChange]);

  async function onFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setError(null);
    // Dragged files can be anything (the file picker only offers images)
    const images = Array.from(files).filter((f) => f.type.startsWith("image/"));
    if (images.length === 0) {
      setError(t.scan.notImage);
      return;
    }
    const room = Math.max(0, max - pages.length - uploading);
    const chosen = images.slice(0, room);
    if (images.length > room) setError(fmt(t.scan.max, { max }));
    if (chosen.length === 0) return;

    setUploading((n) => n + chosen.length);
    let failed: string | null = null;

    // One at a time, in the order chosen (gentle on memory; keeps the order)
    for (const file of chosen) {
      try {
        const image = await uploadImage(file, groupId, "pages");
        setPages((current) => [...current, { path: image.path, previewUrl: image.previewUrl }]);
      } catch (e) {
        failed = e instanceof ImageError && e.kind === "type" ? t.images.errorType : t.images.errorUpload;
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (failed) setError(failed);
  }

  function move(from: number, to: number) {
    setPages((current) => {
      if (to < 0 || to >= current.length) return current;
      const next = [...current];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  }

  function remove(path: string) {
    setPages((current) => current.filter((p) => p.path !== path));
  }

  const canAdd = pages.length + uploading < max;
  const linkButton =
    "font-medium underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:opacity-40 disabled:no-underline " +
    "rounded outline-none focus-visible:ring-2 focus-visible:ring-brand/40";

  return (
    <div role="group" aria-labelledby={labelId} aria-describedby={hintId} className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <span id={labelId} className="text-[13px] font-medium text-ink">
          {label}
        </span>
        <p id={hintId} className="text-xs text-ink-faint">
          {hint}
        </p>
      </div>

      <ol className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {pages.map((p, i) => {
          const name = fmt(t.scan.page, { n: i + 1 });
          return (
            <li key={p.path} className="flex flex-col gap-2">
              <div className="relative">
                <Photo
                  src={p.previewUrl}
                  alt={name}
                  className="aspect-[3/4] w-full rounded-photo border border-line shadow-[0_14px_30px_-20px_rgb(29_28_26_/_0.4)]"
                />
                <span className="absolute start-2.5 top-2.5 rounded-full bg-ink/85 px-2.5 py-1 text-xs text-white">
                  {name}
                </span>
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
                {pages.length > 1 && (
                  <>
                    <button
                      type="button"
                      className={`${linkButton} text-ink-soft hover:text-ink`}
                      disabled={i === 0}
                      onClick={() => move(i, i - 1)}
                      aria-label={`${t.scan.moveEarlier} — ${name}`}
                    >
                      {t.scan.moveEarlier}
                    </button>
                    <button
                      type="button"
                      className={`${linkButton} text-ink-soft hover:text-ink`}
                      disabled={i === pages.length - 1}
                      onClick={() => move(i, i + 1)}
                      aria-label={`${t.scan.moveLater} — ${name}`}
                    >
                      {t.scan.moveLater}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className={`${linkButton} text-danger`}
                  onClick={() => remove(p.path)}
                  aria-label={`${t.scan.remove} — ${name}`}
                >
                  {t.scan.remove}
                </button>
              </div>
            </li>
          );
        })}

        {Array.from({ length: uploading }, (_, i) => (
          <li key={`uploading-${i}`}>
            <div className="flex aspect-[3/4] w-full animate-pulse items-center justify-center rounded-photo bg-brand-tint text-sm text-ink-soft">
              {t.scan.uploading}
            </div>
          </li>
        ))}

        {canAdd && uploading === 0 && (
          // No pages yet: one wide zone. After that: a tile next to the pages.
          // Photos can also be dragged onto it from the computer.
          <li className={pages.length === 0 ? "col-span-full" : ""}>
            <label
              htmlFor={inputId}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                void onFiles(e.dataTransfer.files);
              }}
              className={
                "flex w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-photo text-center " +
                (pages.length === 0 ? "min-h-64 px-6 py-12 " : "aspect-[3/4] ") +
                `border border-dashed ${invalid ? "border-danger" : dragging ? "border-ink bg-brand-tint" : "border-ink/25"} ` +
                "bg-surface/60 text-[15px] text-ink transition-colors hover:border-ink/50 hover:bg-surface " +
                "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand/30"
              }
            >
              <svg
                width={pages.length === 0 ? 30 : 24}
                height={pages.length === 0 ? 30 : 24}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M6 3h9l4 4v14H6z" />
                <path d="M14 3v5h5" />
                <path d="M12.5 11v6M9.5 14h6" />
              </svg>
              <span className={pages.length === 0 ? "font-serif text-[22px]" : ""}>
                {pages.length === 0 ? t.scan.addPages : t.scan.addPage}
              </span>
              {pages.length === 0 && <span className="text-[13px] text-ink-faint">{t.scan.dropHint}</span>}
              <input
                id={inputId}
                type="file"
                accept="image/*"
                multiple
                aria-describedby={hintId}
                aria-invalid={invalid || undefined}
                className="sr-only"
                onChange={(e) => {
                  void onFiles(e.target.files);
                  e.target.value = ""; // allow choosing the same file again
                }}
              />
            </label>
          </li>
        )}
      </ol>
      {error && <Alert>{error}</Alert>}
    </div>
  );
}

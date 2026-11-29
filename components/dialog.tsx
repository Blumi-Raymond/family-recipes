"use client";
// A window in the middle of the screen (29.11, instead of boxes that opened
// inside the page and pushed it around). Used for every "are you sure?", small
// form (rename, new family, scan allowance...) and choice (where to move).
// The browser's own <dialog>: the page behind can't be clicked or scrolled,
// Tab stays inside, Escape or a click outside closes — unless it's busy saving.
// Focus starts on the element marked data-autofocus (else the first field/button).
import { useEffect, useId, useRef, type ReactNode } from "react";

// The buttons row of a window: at the end side, the main button at the very edge
// (write the main button first). Forms inside a window use it for their own row.
export const DIALOG_ACTIONS = "flex flex-row-reverse flex-wrap justify-start gap-2 pt-1";

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  actions,
  busy = false,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode; // the buttons row at the end
  busy?: boolean; // saving: can't be closed
  wide?: boolean; // forms with fields side by side
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const textId = useId();
  const downOutside = useRef(false);
  const busyRef = useRef(busy);
  const closeRef = useRef(onClose);
  useEffect(() => {
    busyRef.current = busy;
    closeRef.current = onClose;
  });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      const before = document.activeElement as HTMLElement | null;
      el.showModal();
      el.querySelector<HTMLElement>("[data-autofocus]")?.focus();
      return () => {
        if (el.open) el.close();
        // Back to the button that opened it (if it's still on the page)
        if (before?.isConnected) before.focus({ preventScroll: true });
      };
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? textId : undefined}
      className={
        "modal m-auto max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] overflow-visible bg-transparent p-0 text-ink " +
        (wide ? "max-w-xl" : "max-w-md")
      }
      // Escape: the browser asks first ("cancel") — we decide
      onCancel={(e) => {
        e.preventDefault();
        if (!busyRef.current) closeRef.current();
      }}
      // A click on the dimmed area (the <dialog> itself, outside the card).
      // Pressed AND released there — selecting text in a field and letting go
      // outside doesn't close it.
      onPointerDown={(e) => {
        downOutside.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        const outside = downOutside.current && e.target === e.currentTarget;
        downOutside.current = false;
        if (outside && !busyRef.current) closeRef.current();
      }}
    >
      {open && (
        <div className="flex max-h-[calc(100dvh-2rem)] flex-col gap-5 overflow-y-auto overscroll-contain rounded-photo border border-line bg-surface p-6 shadow-[0_30px_80px_-30px_rgb(29_28_26_/_0.45)] sm:p-7">
          <div className="flex flex-col gap-2">
            <h2 id={titleId} className="font-serif text-[26px] font-normal leading-tight">
              {title}
            </h2>
            {description && (
              <div id={textId} className="text-[15px] leading-relaxed text-ink-soft">
                {description}
              </div>
            )}
          </div>
          {children}
          {/* The buttons at the end side (left in Hebrew, right in English), the
              main one on the outer edge — the usual order in windows. Written
              main-first, so Tab reaches it first too. */}
          {actions && <div className={DIALOG_ACTIONS}>{actions}</div>}
        </div>
      )}
    </dialog>
  );
}

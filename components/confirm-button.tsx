"use client";
// A button that asks "are you sure?" before doing something — in a window in
// the middle of the screen (components/dialog.tsx), not a box that pushes the
// page. The window says what will happen; an error stays inside it, so she
// can try again or cancel. Focus starts on "Cancel" (nothing happens by mistake).
import { useState, useTransition, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n/client";
import { Dialog } from "./dialog";
import { Alert, Button } from "./ui";

// A quiet action word inside a row (same look as "Clear" in cooking mode)
export const TEXT_ACTION =
  "rounded-field text-sm text-ink underline decoration-line underline-offset-4 transition-colors hover:decoration-ink outline-none focus-visible:ring-2 focus-visible:ring-brand/40";

export function ConfirmButton({
  label,
  question,
  note,
  confirmLabel,
  cancelLabel,
  onConfirm,
  variant = "danger",
  trigger = "button",
  children,
}: {
  label: string; // the button on the page
  question: string; // the window's title
  note?: ReactNode; // what will happen
  confirmLabel?: string; // the button in the window (default: the same as label)
  cancelLabel?: string; // when "Cancel" would sound like the action itself
  onConfirm: () => Promise<string | null>; // returns an error message, or null when done
  variant?: "danger" | "secondary";
  trigger?: "button" | "text"; // "text": a quiet underlined word (rows in a list)
  children?: ReactNode; // more inside the window
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {trigger === "text" ? (
        <button type="button" onClick={() => setOpen(true)} className={TEXT_ACTION}>
          {label}
        </button>
      ) : (
        <Button variant={variant} size="sm" block={false} onClick={() => setOpen(true)}>
          {label}
        </Button>
      )}
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        question={question}
        note={note}
        confirmLabel={confirmLabel ?? label}
        cancelLabel={cancelLabel}
        variant={variant}
        onConfirm={onConfirm}
      >
        {children}
      </ConfirmDialog>
    </>
  );
}

// The window alone — for a menu item that asks first (components/menu.tsx)
export function ConfirmDialog({
  open,
  onClose,
  question,
  note,
  confirmLabel,
  cancelLabel,
  onConfirm,
  variant = "danger",
  children,
}: {
  open: boolean;
  onClose: () => void;
  question: string;
  note?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => Promise<string | null>;
  variant?: "danger" | "secondary";
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const close = () => {
    setError(null);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      busy={pending}
      title={question}
      description={note}
      actions={
        <>
          <Button
            variant={variant === "danger" ? "danger" : "primary"}
            size="sm"
            block={false}
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                setError(null);
                try {
                  const message = await onConfirm();
                  if (message) setError(message);
                  else close();
                } catch {
                  setError(t.formErrors.generic); // no connection etc.
                }
              })
            }
          >
            {pending ? t.confirm.working : confirmLabel}
          </Button>
          <Button variant="secondary" size="sm" block={false} disabled={pending} data-autofocus onClick={close}>
            {cancelLabel ?? t.common.cancel}
          </Button>
        </>
      }
    >
      {children}
      {error && <Alert>{error}</Alert>}
    </Dialog>
  );
}

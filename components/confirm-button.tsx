"use client";
// A button that asks "are you sure?" in place before doing something
// (no browser pop-ups). Escape or "No" cancels.
import { useState, useTransition } from "react";
import { useI18n } from "@/lib/i18n/client";
import { Alert, Button } from "./ui";

// A quiet action word inside a row (same look as "Clear" in cooking mode)
export const TEXT_ACTION =
  "rounded-field text-sm text-ink underline decoration-line underline-offset-4 transition-colors hover:decoration-ink outline-none focus-visible:ring-2 focus-visible:ring-brand/40";

export function ConfirmButton({
  label,
  question,
  note,
  onConfirm,
  variant = "danger",
  trigger = "button",
}: {
  label: string;
  question: string;
  note?: string;
  onConfirm: () => Promise<string | null>; // returns an error message, or null
  variant?: "danger" | "secondary";
  trigger?: "button" | "text"; // "text": a quiet underlined word (rows in a list)
}) {
  const { t } = useI18n();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!asking && trigger === "text") {
    return (
      <button type="button" onClick={() => setAsking(true)} className={TEXT_ACTION}>
        {label}
      </button>
    );
  }
  if (!asking) {
    return (
      <Button variant={variant} size="sm" block={false} onClick={() => setAsking(true)}>
        {label}
      </Button>
    );
  }

  return (
    <div
      role="group"
      aria-label={question}
      className="flex flex-col gap-3 rounded-photo border border-line p-4"
      onKeyDown={(e) => e.key === "Escape" && !pending && setAsking(false)}
    >
      <p className="text-[15px] font-medium">{question}</p>
      {note && <p className="text-sm text-ink-soft">{note}</p>}
      {error && <Alert>{error}</Alert>}
      <div className="flex gap-2">
        <Button
          variant={variant}
          size="sm"
          block={false}
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              try {
                const message = await onConfirm();
                if (message) setError(message);
              } catch {
                setError(t.formErrors.generic); // no connection etc.
              }
            })
          }
        >
          {t.confirm.yes}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          block={false}
          disabled={pending}
          autoFocus
          onClick={() => {
            setAsking(false);
            setError(null);
          }}
        >
          {t.confirm.no}
        </Button>
      </div>
    </div>
  );
}

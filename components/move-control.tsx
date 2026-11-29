"use client";
// "Move to another kitchen" / "Copy to another kitchen" (a recipe, or a whole
// book): a quiet word that opens a window — where to, what happens, the
// action / Cancel. With `done`, the window stays open afterwards and says
// what happened (with a link, e.g. to the copy).
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { TEXT_ACTION } from "@/components/confirm-button";
import { Dialog } from "@/components/dialog";
import { Alert, Button, LinkButton, Select } from "@/components/ui";
import type { FamilyErrorKey, FamilyResult } from "@/lib/family/errors";
import { kitchenName, type Kitchen } from "@/lib/family/kitchens";
import { useI18n } from "@/lib/i18n/client";

type Done = { text: string; href: string; linkLabel: string };

type MoveProps = {
  label: string;
  note: string; // what goes with it
  targets: Kitchen[]; // her other kitchens
  onMove: (target: string) => Promise<FamilyResult<unknown>>;
  afterMove?: (result: unknown) => void; // default: show the page again with the new data
  done?: (result: unknown, target: Kitchen) => Done; // keep the window open with this
  texts?: { to: string; action: string; working: string }; // default: the "move" words
};

// The quiet word + its window (e.g. below the book form)
export function MoveControl(props: MoveProps) {
  const [open, setOpen] = useState(false);
  if (props.targets.length === 0) return null;
  return (
    <>
      <button type="button" className={TEXT_ACTION} onClick={() => setOpen(true)}>
        {props.label}
      </button>
      <MoveDialog {...props} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

// The window alone — opened from somewhere else (e.g. the "⋯" menu)
export function MoveDialog({
  label,
  note,
  targets,
  onMove,
  afterMove,
  done,
  texts,
  open,
  onClose,
}: MoveProps & { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const [target, setTarget] = useState("");
  const [error, setError] = useState<FamilyErrorKey | null>(null);
  const [result, setResult] = useState<Done | null>(null);
  const [pending, startTransition] = useTransition();
  const words = texts ?? { to: t.family.moveTo, action: t.family.move, working: t.family.moving };

  // The list of kitchens changes after a move (the recipe is somewhere else
  // now), so the choice starts fresh every time the window opens
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setTarget(targets[0]?.id ?? "");
      setError(null);
      setResult(null);
    }
  }
  const close = onClose;
  const chosen = targets.find((k) => k.id === target);

  const run = () =>
    startTransition(async () => {
      if (!chosen) return;
      setError(null);
      let r: FamilyResult<unknown>;
      try {
        r = await onMove(chosen.id);
      } catch {
        r = { ok: false, error: "generic" };
      }
      if (!r.ok) {
        setError(r.error);
        return;
      }
      if (done) {
        setResult(done(r.value, chosen));
        router.refresh();
        return;
      }
      onClose();
      if (afterMove) afterMove(r.value);
      else router.refresh();
    });

  return (
    <Dialog
      open={open}
      onClose={close}
      busy={pending}
      title={label}
      description={result ? result.text : note}
      actions={
        result ? (
          <>
            <LinkButton href={result.href} data-autofocus onClick={close}>
              {result.linkLabel}
            </LinkButton>
            <Button variant="secondary" size="sm" block={false} onClick={close}>
              {t.common.close}
            </Button>
          </>
        ) : (
          <>
            <Button size="sm" block={false} disabled={pending || !chosen} onClick={run}>
              {pending ? words.working : words.action}
            </Button>
            <Button variant="secondary" size="sm" block={false} disabled={pending} onClick={close}>
              {t.common.cancel}
            </Button>
          </>
        )
      }
    >
      {!result && (
        <>
          <Select
            id="move-target"
            label={words.to}
            value={target}
            disabled={pending}
            data-autofocus
            onChange={(e) => setTarget(e.target.value)}
          >
            {targets.map((k) => (
              <option key={k.id} value={k.id}>
                {kitchenName(k, t.family)}
              </option>
            ))}
          </Select>
          {error && <Alert>{t.family.errors[error]}</Alert>}
        </>
      )}
    </Dialog>
  );
}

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

export function MoveControl({
  label,
  note,
  targets,
  onMove,
  afterMove,
  done,
  texts,
}: {
  label: string;
  note: string; // what goes with it
  targets: Kitchen[]; // her other kitchens
  onMove: (target: string) => Promise<FamilyResult<unknown>>;
  afterMove?: (result: unknown) => void; // default: show the page again with the new data
  done?: (result: unknown, target: Kitchen) => Done; // keep the window open with this
  texts?: { to: string; action: string; working: string }; // default: the "move" words
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState("");
  const [error, setError] = useState<FamilyErrorKey | null>(null);
  const [result, setResult] = useState<Done | null>(null);
  const [pending, startTransition] = useTransition();
  const words = texts ?? { to: t.family.moveTo, action: t.family.move, working: t.family.moving };

  if (targets.length === 0) return null;
  // The list of kitchens changes after a move (the recipe is somewhere else
  // now), so the choice starts fresh every time the window opens
  const start = () => {
    setTarget(targets[0].id);
    setError(null);
    setResult(null);
    setOpen(true);
  };
  const close = () => setOpen(false);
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
      setOpen(false);
      if (afterMove) afterMove(r.value);
      else router.refresh();
    });

  return (
    <>
      <button type="button" className={TEXT_ACTION} onClick={start}>
        {label}
      </button>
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
    </>
  );
}

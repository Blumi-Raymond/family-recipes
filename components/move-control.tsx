"use client";
// "Move to another kitchen" (a recipe or a whole book): a quiet word that
// opens a window — where to, what happens, Move / Cancel.
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { TEXT_ACTION } from "@/components/confirm-button";
import { Dialog } from "@/components/dialog";
import { Alert, Button, Select } from "@/components/ui";
import type { FamilyErrorKey, FamilyResult } from "@/lib/family/errors";
import { kitchenName, type Kitchen } from "@/lib/family/kitchens";
import { useI18n } from "@/lib/i18n/client";

export function MoveControl({
  label,
  note,
  targets,
  onMove,
  afterMove,
}: {
  label: string;
  note: string; // what moves with it
  targets: Kitchen[]; // her other kitchens
  onMove: (target: string) => Promise<FamilyResult<unknown>>;
  afterMove?: (result: unknown) => void; // default: show the page again with the new data
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState(targets[0]?.id ?? "");
  const [error, setError] = useState<FamilyErrorKey | null>(null);
  const [pending, startTransition] = useTransition();

  if (targets.length === 0) return null;
  const close = () => {
    setError(null);
    setOpen(false);
  };

  return (
    <>
      <button type="button" className={TEXT_ACTION} onClick={() => setOpen(true)}>
        {label}
      </button>
      <Dialog
        open={open}
        onClose={close}
        busy={pending}
        title={label}
        description={note}
        actions={
          <>
            <Button
              size="sm"
              block={false}
              disabled={pending || !target}
              onClick={() =>
                startTransition(async () => {
                  setError(null);
                  let result: FamilyResult<unknown>;
                  try {
                    result = await onMove(target);
                  } catch {
                    result = { ok: false, error: "generic" };
                  }
                  if (!result.ok) {
                    setError(result.error);
                    return;
                  }
                  setOpen(false);
                  if (afterMove) afterMove(result.value);
                  else router.refresh();
                })
              }
            >
              {pending ? t.family.moving : t.family.move}
            </Button>
            <Button variant="secondary" size="sm" block={false} disabled={pending} onClick={close}>
              {t.common.cancel}
            </Button>
          </>
        }
      >
        <Select
          id="move-target"
          label={t.family.moveTo}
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
      </Dialog>
    </>
  );
}

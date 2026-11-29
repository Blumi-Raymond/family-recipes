"use client";
// Small in-place forms of the admin page. Every action is checked again in
// the database; here only the form, its errors, and "saved".
import { useId, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { Alert, Button, Field, Select } from "@/components/ui";
import { deleteTag, saveTag, setScanAllowance, type AdminResult, type TagInput } from "@/lib/actions/admin";
import { readAllowance } from "@/lib/admin/format";
import { useI18n } from "@/lib/i18n/client";
import { fmt } from "@/lib/i18n/config";
import type { AdminTag } from "@/lib/data/admin";

// "Edit" button that opens a small form in place; closes after saving
function Expander({
  label,
  variant = "secondary",
  children,
}: {
  label: string;
  variant?: "secondary" | "primary";
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <Button variant={variant} size="sm" block={false} onClick={() => setOpen(true)}>
        {label}
      </Button>
    );
  }
  return <div className="w-full">{children(() => setOpen(false))}</div>;
}

// Shared submit logic: pending state, error message, close on success
function useSubmit(onDone: () => void) {
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const run = (action: () => Promise<AdminResult>) =>
    startTransition(async () => {
      setError(null);
      try {
        const result = await action();
        if (result.ok) onDone();
        else setError(t.admin.errors[result.error]);
      } catch {
        setError(t.formErrors.generic); // no connection etc.
      }
    });
  return { error, setError, pending, run };
}

function FormButtons({ pending, onCancel }: { pending: boolean; onCancel: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex gap-2">
      <Button type="submit" size="sm" block={false} disabled={pending}>
        {pending ? t.common.saving : t.common.save}
      </Button>
      <Button size="sm" block={false} variant="secondary" disabled={pending} onClick={onCancel}>
        {t.common.cancel}
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------
// Scanning for one user
// ---------------------------------------------------------------------
export function ScanAllowanceEditor({ userId, limit, credits, note }: { userId: string; limit: string; credits: string; note: string }) {
  const { t } = useI18n();
  const [saved, setSaved] = useState(false);
  return (
    <div className="flex flex-col items-start gap-1 lg:items-end">
      <Expander label={t.admin.editScan}>
        {(close) => (
          <AllowanceForm
            userId={userId}
            initial={{ limit, credits, note }}
            onCancel={close}
            onSaved={() => {
              setSaved(true);
              close();
            }}
          />
        )}
      </Expander>
      <p role="status" className="min-h-5 text-[13px] text-brand-dark">
        {saved ? t.admin.saved : ""}
      </p>
    </div>
  );
}

function AllowanceForm({
  userId,
  initial,
  onCancel,
  onSaved,
}: {
  userId: string;
  initial: { limit: string; credits: string; note: string };
  onCancel: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const [values, setValues] = useState(initial);
  const { error, setError, pending, run } = useSubmit(onSaved);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!readAllowance(values.limit, values.credits)) {
      setError(t.admin.errors.invalid);
      return;
    }
    run(() => setScanAllowance(userId, values.limit, values.credits, values.note));
  };
  const off = values.limit.trim() === "";
  return (
    <form onSubmit={onSubmit} noValidate className="flex w-full flex-col gap-3 rounded-photo border border-line bg-paper p-4 lg:w-80">
      <Field
        id={`${id}-limit`}
        label={t.admin.limitLabel}
        hint={t.admin.limitHint}
        inputMode="numeric"
        dir="ltr"
        value={values.limit}
        onChange={(e) => setValues({ ...values, limit: e.target.value })}
      />
      <Field
        id={`${id}-credits`}
        label={t.admin.creditsLabel}
        inputMode="numeric"
        dir="ltr"
        disabled={off}
        value={off ? "" : values.credits}
        onChange={(e) => setValues({ ...values, credits: e.target.value })}
      />
      <Field
        id={`${id}-note`}
        label={t.admin.noteLabel}
        maxLength={200}
        disabled={off}
        value={off ? "" : values.note}
        onChange={(e) => setValues({ ...values, note: e.target.value })}
      />
      {error && <Alert>{error}</Alert>}
      <FormButtons pending={pending} onCancel={onCancel} />
    </form>
  );
}

// ---------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------
function TagForm({
  tagId,
  initial,
  onCancel,
  onSaved,
}: {
  tagId: string | null;
  initial: TagInput;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const [values, setValues] = useState(initial);
  const { error, setError, pending, run } = useSubmit(onSaved);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!values.name_he.trim() || !values.name_en.trim()) {
      setError(t.admin.errors.invalid);
      return;
    }
    run(() => saveTag(tagId, values));
  };
  return (
    <form onSubmit={onSubmit} noValidate className="flex w-full flex-col gap-3 rounded-photo border border-line bg-paper p-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field
          id={`${id}-he`}
          label={t.admin.nameHe}
          dir="rtl"
          maxLength={40}
          value={values.name_he}
          onChange={(e) => setValues({ ...values, name_he: e.target.value })}
        />
        <Field
          id={`${id}-en`}
          label={t.admin.nameEn}
          dir="ltr"
          maxLength={40}
          value={values.name_en}
          onChange={(e) => setValues({ ...values, name_en: e.target.value })}
        />
        <Select
          id={`${id}-cat`}
          label={t.admin.category}
          value={values.category}
          onChange={(e) => setValues({ ...values, category: e.target.value as TagInput["category"] })}
        >
          {(["protein", "dish", "occasion", "other"] as const).map((c) => (
            <option key={c} value={c}>
              {t.tagCategories[c]}
            </option>
          ))}
        </Select>
      </div>
      {error && <Alert>{error}</Alert>}
      <FormButtons pending={pending} onCancel={onCancel} />
    </form>
  );
}

export function NewTagForm() {
  const { t } = useI18n();
  // A new key after each save: the next form starts empty
  const [round, setRound] = useState(0);
  return (
    <div key={round}>
      <Expander label={t.admin.newTag} variant="primary">
        {(close) => (
          <TagForm
            tagId={null}
            initial={{ name_he: "", name_en: "", category: "dish" }}
            onCancel={close}
            onSaved={() => setRound((r) => r + 1)}
          />
        )}
      </Expander>
    </div>
  );
}

export function TagEditor({ tag }: { tag: AdminTag }) {
  const { t } = useI18n();
  const [round, setRound] = useState(0);
  return (
    <div key={round} className="contents">
      <Expander label={t.admin.edit}>
        {(close) => (
          <TagForm
            tagId={tag.id}
            initial={{ name_he: tag.name_he, name_en: tag.name_en, category: tag.category }}
            onCancel={close}
            onSaved={() => setRound((r) => r + 1)}
          />
        )}
      </Expander>
    </div>
  );
}

export function DeleteTagButton({ id, name, recipes }: { id: string; name: string; recipes: number }) {
  const { t } = useI18n();
  return (
    <ConfirmButton
      label={t.admin.deleteTag}
      question={fmt(t.admin.deleteQuestion, { name })}
      note={recipes > 0 ? fmt(t.admin.deleteNote, { n: recipes }) : t.admin.deleteNoteUnused}
      onConfirm={async () => {
        const result = await deleteTag(id);
        return result.ok ? null : t.admin.errors[result.error];
      }}
    />
  );
}

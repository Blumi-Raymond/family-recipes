"use client";
// Rows of the admin page. Every action is checked again in the database;
// here only the form, its errors, "saved". Editing opens in a window
// (components/dialog.tsx), like every other action on the site.
import { useId, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { ConfirmButton, TEXT_ACTION } from "@/components/confirm-button";
import { Dialog } from "@/components/dialog";
import { Alert, Badge, Button, Field, Select } from "@/components/ui";
import { deleteTag, saveTag, setScanAllowance, type AdminResult, type TagInput } from "@/lib/actions/admin";
import { readAllowance } from "@/lib/admin/format";
import { useI18n } from "@/lib/i18n/client";
import { fmt } from "@/lib/i18n/config";
import type { AdminTag, AdminUser } from "@/lib/data/admin";

// Shared submit logic: pending state, error message, done on success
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
    <div className="flex flex-wrap gap-2 pt-1">
      <Button type="submit" size="sm" block={false} disabled={pending}>
        {pending ? t.common.saving : t.common.save}
      </Button>
      <Button size="sm" block={false} variant="secondary" disabled={pending} onClick={onCancel}>
        {t.common.cancel}
      </Button>
    </div>
  );
}

const formBox = "flex flex-col gap-4";

// The first letter in a thin circle (like a recipe without a photo)
function Initial({ text }: { text: string }) {
  return (
    <span
      aria-hidden="true"
      className="flex size-11 shrink-0 items-center justify-center rounded-full border border-ink/20 font-serif text-[20px] uppercase text-ink-soft"
    >
      {text.trim().charAt(0)}
    </span>
  );
}

// ---------------------------------------------------------------------
// One user
// ---------------------------------------------------------------------
export function UserRow({ user: u }: { user: AdminUser }) {
  const { locale, t } = useI18n();
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const date = new Intl.DateTimeFormat(locale === "he" ? "he-IL" : "en-GB", {
    day: "numeric",
    month: "numeric",
    year: "2-digit",
    timeZone: "Asia/Jerusalem",
  });
  const name = u.display_name || u.email;

  return (
    <li className="px-5 py-5 sm:px-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 gap-4">
          <Initial text={name} />
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <bdi className="font-serif text-[20px] leading-tight">{name}</bdi>
              {u.is_admin && <Badge>{t.admin.adminBadge}</Badge>}
            </div>
            {u.display_name && (
              <bdi dir="ltr" className="self-start text-sm text-ink-soft">
                {u.email}
              </bdi>
            )}
            <p className="text-[13px] text-ink-faint">
              {u.provider === "google" ? t.admin.viaGoogle : t.admin.viaEmail} ·{" "}
              {fmt(t.admin.joined, { date: date.format(new Date(u.created_at)) })} ·{" "}
              {u.last_sign_in_at ? fmt(t.admin.lastSeen, { date: date.format(new Date(u.last_sign_in_at)) }) : t.admin.never}
            </p>
            <p className="text-[13px] text-ink-faint">
              {fmt(t.admin.counts, { recipes: u.recipes, trashed: u.trashed, books: u.books })}
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-1 ps-15 sm:items-end sm:ps-0 sm:text-end">
          <p className="text-sm">
            {u.scan_allowed ? fmt(t.admin.scanOn, { limit: u.daily_limit }) : <span className="text-ink-faint">{t.admin.scanOff}</span>}
            {u.scan_allowed && u.scan_credits > 0 && <span className="text-ink-faint"> {fmt(t.admin.credits, { n: u.scan_credits })}</span>}
          </p>
          {u.scan_allowed && (
            <p className="text-[13px] text-ink-faint">{fmt(t.admin.scanUse, { today: u.scans_today, month: u.scans_30d })}</p>
          )}
          {u.scan_note && <p className="text-[13px] text-ink-faint">{u.scan_note}</p>}
          <div className="mt-1 flex items-center gap-3 sm:justify-end">
            <p role="status" className="text-[13px] text-brand-dark">
              {saved ? t.admin.saved : ""}
            </p>
            <button
              type="button"
              className={TEXT_ACTION}
              onClick={() => {
                setSaved(false);
                setOpen(true);
              }}
            >
              {t.admin.editScan}
            </button>
          </div>
        </div>
      </div>
      <AllowanceForm
        open={open}
        user={u}
        onCancel={() => setOpen(false)}
        onSaved={() => {
          setOpen(false);
          setSaved(true);
        }}
      />
    </li>
  );
}

function AllowanceForm({
  open,
  user,
  onCancel,
  onSaved,
}: {
  open: boolean;
  user: AdminUser;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      wide
      title={fmt(t.admin.scanDialogTitle, { name: user.display_name || user.email })}
    >
      {/* A new form each time it opens: starts from the saved values */}
      {open && <AllowanceFields user={user} onCancel={onCancel} onSaved={onSaved} />}
    </Dialog>
  );
}

function AllowanceFields({ user, onCancel, onSaved }: { user: AdminUser; onCancel: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const id = useId();
  const [limit, setLimit] = useState(user.scan_allowed ? String(user.daily_limit) : "");
  const [note, setNote] = useState(user.scan_note ?? "");
  const { error, setError, pending, run } = useSubmit(onSaved);
  // Bought scans (a future paid feature) are kept as they are
  const credits = String(user.scan_credits);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!readAllowance(limit, credits)) {
      setError(t.admin.errors.invalid);
      return;
    }
    run(() => setScanAllowance(user.user_id, limit, credits, note));
  };
  const off = limit.trim() === "";
  return (
    <form onSubmit={onSubmit} noValidate className={formBox}>
      <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
        <Field
          id={`${id}-limit`}
          label={t.admin.limitLabel}
          hint={t.admin.limitHint}
          inputMode="numeric"
          dir="ltr"
          data-autofocus
          value={limit}
          onChange={(e) => setLimit(e.target.value)}
        />
        <Field
          id={`${id}-note`}
          label={t.admin.noteLabel}
          hint={t.admin.noteHint}
          maxLength={200}
          disabled={off}
          value={off ? "" : note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      {error && <Alert>{error}</Alert>}
      <FormButtons pending={pending} onCancel={onCancel} />
    </form>
  );
}

// ---------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------
function TagForm({
  open,
  tagId,
  initial,
  onCancel,
  onSaved,
}: {
  open: boolean;
  tagId: string | null;
  initial: TagInput;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog open={open} onClose={onCancel} wide title={tagId ? t.admin.editTagTitle : t.admin.newTag}>
      {open && <TagFields tagId={tagId} initial={initial} onCancel={onCancel} onSaved={onSaved} />}
    </Dialog>
  );
}

function TagFields({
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
    <form
      onSubmit={onSubmit}
      noValidate
      className={formBox}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field
          id={`${id}-he`}
          label={t.admin.nameHe}
          dir="rtl"
          maxLength={40}
          data-autofocus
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
      <p className="text-[13px] text-ink-faint">{t.admin.categoryHint}</p>
      {error && <Alert>{error}</Alert>}
      <FormButtons pending={pending} onCancel={onCancel} />
    </form>
  );
}

export function NewTag({ children }: { children?: ReactNode }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      {children}
      <Button size="sm" block={false} onClick={() => setOpen(true)}>
        {t.admin.newTag}
      </Button>
      {/* The form starts empty every time it opens */}
      <TagForm
        open={open}
        tagId={null}
        initial={{ name_he: "", name_en: "", category: "dish" }}
        onCancel={() => setOpen(false)}
        onSaved={() => setOpen(false)}
      />
    </div>
  );
}

export function TagRow({ tag }: { tag: AdminTag }) {
  const { locale, t } = useI18n();
  const [open, setOpen] = useState(false);
  const main = locale === "he" ? tag.name_he : tag.name_en;
  const other = locale === "he" ? tag.name_en : tag.name_he;
  return (
    <li className="px-5 py-4 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="flex min-w-0 flex-col">
          <span className="text-[16px]">{main}</span>
          <span className="text-[13px] text-ink-faint">
            <bdi>{other}</bdi> · {tag.recipes === 0 ? t.admin.inNoRecipes : fmt(t.admin.inRecipes, { n: tag.recipes })}
          </span>
        </div>
        <div className="flex items-start gap-4">
          <button type="button" className={TEXT_ACTION} onClick={() => setOpen(true)}>
            {t.admin.edit}
          </button>
          <ConfirmButton
            trigger="text"
            label={t.admin.deleteTag}
            confirmLabel={t.admin.deleteTagConfirm}
            question={fmt(t.admin.deleteQuestion, { name: main })}
            note={tag.recipes > 0 ? fmt(t.admin.deleteNote, { n: tag.recipes }) : t.admin.deleteNoteUnused}
            onConfirm={async () => {
              const result = await deleteTag(tag.id);
              return result.ok ? null : t.admin.errors[result.error];
            }}
          />
        </div>
      </div>
      <TagForm
        open={open}
        tagId={tag.id}
        initial={{ name_he: tag.name_he, name_en: tag.name_en, category: tag.category }}
        onCancel={() => setOpen(false)}
        onSaved={() => setOpen(false)}
      />
    </li>
  );
}

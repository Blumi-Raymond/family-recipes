"use client";
// Add / edit a cookbook.
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { KitchenSelect } from "@/components/kitchen-select";
import { PhotoPicker, type PickedPhoto } from "@/components/photo-picker";
import { Button, Field, LinkButton, TextArea } from "@/components/ui";
import { deleteCookbook, saveCookbook } from "@/lib/actions/books";
import { useLeaveAfterSave } from "@/lib/forms/use-leave-after-save";
import { cookbookSchema, type CookbookInput } from "@/lib/books/schema";
import { useI18n } from "@/lib/i18n/client";
import { localePath, type Locale } from "@/lib/i18n/config";
import { detectLanguage } from "@/lib/i18n/detect";
import type { Kitchen } from "@/lib/family/kitchens";
import { toFieldErrors, type FieldErrors, type FormErrorKey } from "@/lib/validation";

export type BookFormInitial = {
  id: string;
  title: string;
  author: string | null;
  language: Locale;
  notes: string | null;
  cover_image_path: string | null;
  coverUrl: string | null;
};

// kitchens: a NEW book may go to any of her kitchens (choice shown when 2+)
export function BookForm({
  initial,
  groupId: initialGroupId,
  kitchens = [],
  moreActions,
}: {
  initial: BookFormInitial | null;
  groupId: string;
  kitchens?: Kitchen[];
  moreActions?: ReactNode; // rarely needed, beside "delete" (e.g. move to another kitchen)
}) {
  const { locale, t } = useI18n();
  const router = useRouter();
  const [groupId, setGroupId] = useState(initialGroupId);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [author, setAuthor] = useState(initial?.author ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [cover, setCover] = useState<PickedPhoto[]>(
    initial?.cover_image_path
      ? [{ path: initial.cover_image_path, previewUrl: initial.coverUrl, is_cover: true }]
      : [],
  );
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<FormErrorKey | null>(null);
  const [pending, startTransition] = useTransition();
  // After saving: locked until we've moved on. Then (hidden, kept for the
  // "back" button) a NEW book's form starts fresh, so "back" + "save" can't
  // create the same book twice.
  const { leaving, startLeaving } = useLeaveAfterSave(() => {
    if (!initial) {
      setTitle("");
      setAuthor("");
      setNotes("");
      setCover([]);
    }
    setErrors({});
    setFormError(null);
  });

  const booksPath = localePath(locale, "/books");
  const fieldError = (key: string) => (errors[key] ? t.formErrors[errors[key]] : undefined);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (uploading || pending || leaving) return;

    const input: CookbookInput = {
      title,
      author,
      // Detected from what she typed; no need to ask
      language: detectLanguage([title, author, notes], initial?.language ?? locale),
      notes,
      cover_image_path: cover[0]?.path ?? null,
    };
    const parsed = cookbookSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(toFieldErrors(parsed.error));
      setFormError("summary");
      return;
    }
    setErrors({});
    setFormError(null);

    startTransition(async () => {
      let result;
      try {
        result = await saveCookbook(initial?.id ?? null, parsed.data, initial ? undefined : groupId);
      } catch {
        setFormError("generic");
        return;
      }
      if (result.ok) {
        startLeaving(); // locked until the books page shows
        router.push(booksPath);
      } else {
        setErrors(result.fieldErrors ?? {});
        setFormError(result.error);
      }
    });
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-[18px]">
      {!initial && (
        <KitchenSelect
          kitchens={kitchens}
          value={groupId}
          onChange={setGroupId}
          locked={cover.length > 0 || uploading}
          lockedHint={t.family.kitchenLockedCover}
        />
      )}
      <Field
        id="title"
        label={t.books.fieldTitle}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        error={fieldError("title")}
        dir="auto"
        maxLength={200}
        required
      />
      <Field
        id="author"
        label={t.books.fieldAuthor}
        value={author}
        onChange={(e) => setAuthor(e.target.value)}
        error={fieldError("author")}
        dir="auto"
        maxLength={200}
      />
      <TextArea
        id="notes"
        label={t.books.fieldNotes}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        error={fieldError("notes")}
        dir="auto"
      />
      <PhotoPicker
        label={t.books.fieldCover}
        groupId={groupId}
        folder="covers"
        photos={cover}
        setPhotos={setCover}
        max={1}
        onBusyChange={setUploading}
      />

      {/* Save row: like the recipe form (thin line above, the message in the same row) */}
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-7">
        <div className="flex shrink-0 gap-2">
          <Button type="submit" block={false} disabled={pending || leaving || uploading}>
            {pending || leaving ? t.common.saving : uploading ? t.images.uploadingShort : t.books.save}
          </Button>
          <LinkButton href={booksPath} variant="secondary" size="md">
            {t.common.cancel}
          </LinkButton>
        </div>
        {formError && (
          <p role="alert" className="min-w-0 text-sm leading-snug text-danger">
            {t.formErrors[formError]}
          </p>
        )}
      </div>

      {initial && (
        <div className="mt-6 flex flex-wrap items-center gap-x-8 gap-y-4 border-t border-line pt-6">
          {moreActions}
          <ConfirmButton
            label={t.books.delete}
            question={t.books.deleteConfirm}
            note={t.books.deleteNote}
            onConfirm={async () => {
              const result = await deleteCookbook(initial.id);
              if (result.ok) {
                router.push(booksPath);
                return null;
              }
              return result.error === "inUse" ? t.books.deleteBlocked : t.formErrors.generic;
            }}
          />
        </div>
      )}
    </form>
  );
}

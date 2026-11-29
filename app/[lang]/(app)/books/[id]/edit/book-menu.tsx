"use client";
// "⋯" in the title row of a book's edit page — like the recipe page and a
// family's page: move the whole book (with its recipes) to another kitchen,
// and delete it. Each opens its own window. (They used to sit under the form
// as a quiet word and a red button — Blumi, 29.11: not like the rest.)
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "@/components/confirm-button";
import { MoreMenu, type MenuItem } from "@/components/menu";
import { MoveDialog } from "@/components/move-control";
import { deleteCookbook } from "@/lib/actions/books";
import { moveCookbook } from "@/lib/actions/move";
import type { Kitchen } from "@/lib/family/kitchens";
import { useI18n } from "@/lib/i18n/client";
import { localePath } from "@/lib/i18n/config";

export function BookMenu({ bookId, targets }: { bookId: string; targets: Kitchen[] }) {
  const { locale, t } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState<"move" | "delete" | null>(null);
  const close = () => setOpen(null);
  const booksPath = localePath(locale, "/books");

  const items: MenuItem[] = [
    ...(targets.length > 0 ? [{ label: t.family.moveBook, onSelect: () => setOpen("move") }] : []),
    { label: t.books.delete, onSelect: () => setOpen("delete"), danger: true },
  ];

  return (
    <>
      <MoreMenu label={t.recipe.moreActions} items={items} />
      {targets.length > 0 && (
        <MoveDialog
          open={open === "move"}
          onClose={close}
          label={t.family.moveBook}
          note={t.family.moveBookNote}
          targets={targets}
          onMove={(target) => moveCookbook(bookId, target)}
          afterMove={() => router.push(booksPath)}
        />
      )}
      <ConfirmDialog
        open={open === "delete"}
        onClose={close}
        question={t.books.deleteConfirm}
        note={t.books.deleteNote}
        confirmLabel={t.books.delete}
        onConfirm={async () => {
          const result = await deleteCookbook(bookId);
          if (result.ok) {
            router.push(booksPath);
            return null;
          }
          return result.error === "inUse" ? t.books.deleteBlocked : t.formErrors.generic;
        }}
      />
    </>
  );
}

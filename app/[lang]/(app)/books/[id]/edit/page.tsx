import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FormSkeleton } from "@/components/skeletons";
import { BackLink, PageHeader } from "@/components/ui";
import { localePath } from "@/lib/i18n/config";
import { getUserId } from "@/lib/auth/current-user";
import { getCookbook } from "@/lib/data/cookbooks";
import { getKitchens } from "@/lib/data/kitchens";
import { canEdit } from "@/lib/family/kitchens";
import { getI18n } from "@/lib/i18n/server";
import { BookForm } from "../../book-form";
import { BookMenu } from "./book-menu";
import { Reveal } from "@/components/reveal";

// Moving a whole book copies all its photos first: allow it time
export const maxDuration = 300;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t.books.metaEdit };
}

async function EditBook({ params }: PageProps<"/[lang]/books/[id]/edit">) {
  const { id } = await params;
  const [book, kitchens, userId] = await Promise.all([getCookbook(id), getKitchens(), getUserId()]);
  if (!book) notFound();
  // Only who added it or a manager of its kitchen (the database checks again)
  if (!canEdit({ groupId: book.group_id, authorId: book.created_by }, userId, kitchens)) notFound();
  return <BookForm initial={book} groupId={book.group_id} />;
}

// "⋯" in the title row (move, delete) — only for who may change the book.
// A shortcut, so nothing while loading (in the title row: nothing below moves)
async function Actions({ params }: PageProps<"/[lang]/books/[id]/edit">) {
  const { id } = await params;
  const [book, kitchens, userId] = await Promise.all([getCookbook(id), getKitchens(), getUserId()]);
  if (!book || !canEdit({ groupId: book.group_id, authorId: book.created_by }, userId, kitchens)) return null;
  return <BookMenu bookId={book.id} targets={kitchens.filter((k) => k.id !== book.group_id)} />;
}

export default async function EditBookPage(props: PageProps<"/[lang]/books/[id]/edit">) {
  const { locale, t } = await getI18n();
  return (
    // One column at a comfortable width, in the middle (like the recipe form)
    <div className="mx-auto w-full max-w-3xl">
      <BackLink href={localePath(locale, "/books")}>{t.books.allBooks}</BackLink>
      <PageHeader
        title={t.books.titleEdit}
        actions={
          <Suspense fallback={null}>
            <Actions {...props} />
          </Suspense>
        }
      />
      <Suspense fallback={<Reveal out><FormSkeleton /></Reveal>}>
        <Reveal>
          <EditBook {...props} />
        </Reveal>
      </Suspense>
    </div>
  );
}

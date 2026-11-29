import type { Metadata } from "next";
import { Suspense } from "react";
import { FormSkeleton } from "@/components/skeletons";
import { BackLink, PageHeader } from "@/components/ui";
import { localePath } from "@/lib/i18n/config";
import { getKitchens } from "@/lib/data/kitchens";
import { defaultKitchenId } from "@/lib/family/kitchens";
import { getI18n } from "@/lib/i18n/server";
import { BookForm } from "../book-form";
import { Reveal } from "@/components/reveal";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t.books.metaNew };
}

async function NewBook() {
  const kitchens = await getKitchens();
  const groupId = defaultKitchenId(kitchens);
  if (!groupId) throw new Error("No kitchen for this user");
  return <BookForm initial={null} groupId={groupId} kitchens={kitchens} />;
}

export default async function NewBookPage() {
  const { locale, t } = await getI18n();
  return (
    // One column at a comfortable width, in the middle (like the recipe form)
    <div className="mx-auto w-full max-w-3xl">
      <BackLink href={localePath(locale, "/books")}>{t.books.allBooks}</BackLink>
      <PageHeader title={t.books.titleNew} />
      <Suspense fallback={<Reveal out><FormSkeleton /></Reveal>}>
        <Reveal>
          <NewBook />
        </Reveal>
      </Suspense>
    </div>
  );
}

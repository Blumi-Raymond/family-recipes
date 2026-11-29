// Trash: recipes moved here stay 30 days (then the database deletes them).
import type { Metadata } from "next";
import { Suspense } from "react";
import { EmptyState, PageHeader } from "@/components/ui";
import { getUserId } from "@/lib/auth/current-user";
import { getKitchens } from "@/lib/data/kitchens";
import { listTrash } from "@/lib/data/recipes";
import { canEdit, hasSeveralKitchens, kitchenName } from "@/lib/family/kitchens";
import { dirOf, fmt } from "@/lib/i18n/config";
import { getI18n } from "@/lib/i18n/server";
import { RestoreButton } from "./restore-button";
import { Reveal } from "@/components/reveal";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t.trash.title };
}

async function TrashList() {
  const { locale, t } = await getI18n();
  const [recipes, kitchens, userId] = await Promise.all([listTrash(locale), getKitchens(), getUserId()]);
  // Family recipes in the trash are seen by everyone in the family; only who
  // added the recipe or a manager may restore it (the database checks again)
  const kitchenOf = new Map(kitchens.map((k) => [k.id, kitchenName(k, t.family)]));
  const showKitchen = hasSeveralKitchens(kitchens);
  if (recipes.length === 0) {
    return <EmptyState title={t.trash.emptyTitle} text={t.trash.emptyText} />;
  }
  return (
    <ul className="flex flex-col gap-3">
      {recipes.map((r) => {
        const days = r.daysLeft;
        return (
          <li key={r.id} className="flex items-center justify-between gap-4 rounded-photo border border-line bg-surface/60 px-5 py-4 sm:px-6">
            <div className="flex min-w-0 flex-col gap-0.5">
              <span lang={r.language} dir={dirOf(r.language)} className="truncate font-serif text-[19px] leading-snug">
                {r.title}
              </span>
              <span className="text-[13px] text-ink-faint">
                {days === 0
                  ? t.trash.today
                  : days === 1
                    ? t.trash.daysLeftOne
                    : fmt(t.trash.daysLeftOther, { n: days })}
                {showKitchen && <> · {kitchenOf.get(r.group_id)}</>}
              </span>
            </div>
            {canEdit({ groupId: r.group_id, authorId: r.created_by }, userId, kitchens) ? (
              <RestoreButton id={r.id} />
            ) : (
              <span className="shrink-0 text-[13px] text-ink-faint">{t.family.restoreByOthers}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export default async function TrashPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t.trash.title} subtitle={t.trash.subtitle} />
      <Suspense fallback={<Reveal out><div className="flex flex-col gap-3" aria-hidden="true">{[0, 1, 2].map((i) => <div key={i} className="h-[72px] animate-pulse rounded-photo bg-brand-tint" />)}</div></Reveal>}>
        <Reveal>
          <TrashList />
        </Reveal>
      </Suspense>
    </>
  );
}

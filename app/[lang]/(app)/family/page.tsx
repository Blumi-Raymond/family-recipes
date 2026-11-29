// "Family" (/family): her families as a list of rows — name, how many
// members and recipes, who's in it. A row opens the family's own page
// (/family/<id>) with everything: invites, members, and the "⋯" menu.
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState, PageHeader } from "@/components/ui";
import { Reveal } from "@/components/reveal";
import { getFamilies, type FamilyDetails } from "@/lib/data/kitchens";
import { familyLabel } from "@/lib/family/kitchens";
import { fmt, localePath, plural, type Locale } from "@/lib/i18n/config";
import type { Dictionary } from "@/lib/i18n/dictionaries/he";
import { getI18n } from "@/lib/i18n/server";
import { CreateFamily, NewFamilyButton } from "./family-forms";
import { FamilyInitial, familySummary } from "./family-parts";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t.family.title };
}

async function Families() {
  const [{ locale, t }, families] = await Promise.all([getI18n(), getFamilies()]);
  if (families.length === 0) {
    return <EmptyState title={t.family.emptyTitle} text={t.family.emptyText} action={<CreateFamily />} />;
  }
  return (
    <ul className="flex flex-col gap-3" aria-label={t.family.title}>
      {families.map((f) => (
        <li key={f.kitchen.id}>
          <FamilyRow family={f} locale={locale} t={t} />
        </li>
      ))}
    </ul>
  );
}

// Up to 3 names, then "and 2 more" (her own name last — she knows she's in it)
function memberNames(family: FamilyDetails, t: Dictionary) {
  const sorted = [...family.members].sort((a, b) => Number(a.is_me) - Number(b.is_me));
  const shown = sorted.slice(0, 3).map((m) => (m.is_me ? t.family.you : m.display_name));
  const rest = sorted.length - shown.length;
  const names = shown.join(", ");
  return rest > 0 ? fmt(t.family.andMore, { names, n: rest }) : names;
}

function FamilyRow({ family, locale, t }: { family: FamilyDetails; locale: Locale; t: Dictionary }) {
  const name = familyLabel(family.kitchen.name, t.family.familyOf);
  const open = family.openInvites.length;
  return (
    <Link
      href={localePath(locale, `/family/${family.kitchen.id}`)}
      className={
        "group flex items-center gap-4 rounded-photo border border-line bg-surface/60 px-5 py-5 transition-colors sm:gap-5 sm:px-6 " +
        "hover:border-ink/25 hover:bg-surface outline-none focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:ring-offset-2"
      }
    >
      <FamilyInitial name={family.kitchen.name} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span dir="auto" className="truncate font-serif text-[24px] leading-tight">
          {name}
        </span>
        <span className="text-[14px] text-ink-soft">{familySummary(family, t)}</span>
        <span dir="auto" className="truncate text-[13px] text-ink-faint">
          {memberNames(family, t)}
          {open > 0 && <> · {plural(open, t.family.openLinksOne, t.family.openLinksOther)}</>}
        </span>
      </div>
      {/* An arrow toward the reading direction (left in Hebrew) */}
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="shrink-0 text-ink-faint transition-transform group-hover:text-ink rtl:-scale-x-100 ltr:group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5"
      >
        <path d="M9 6l6 6-6 6" />
      </svg>
    </Link>
  );
}

export default async function FamilyPage() {
  const { t } = await getI18n();
  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader title={t.family.title} subtitle={t.family.subtitle} actions={<NewFamilyButton />} />
      <Suspense
        fallback={
          <Reveal out>
            <div className="flex flex-col gap-3" aria-hidden="true">
              {[0, 1].map((i) => (
                <div key={i} className="h-[106px] animate-pulse rounded-photo bg-brand-tint" />
              ))}
            </div>
          </Reveal>
        }
      >
        <Reveal>
          <Families />
        </Reveal>
      </Suspense>
    </div>
  );
}

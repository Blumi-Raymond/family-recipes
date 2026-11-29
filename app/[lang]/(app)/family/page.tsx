// "Family" (/family): her families — members, invite links, managers.
// Every action is checked again in the database (manager / member rules).
import type { Metadata } from "next";
import { Suspense } from "react";
import { Badge, EmptyState, PageHeader } from "@/components/ui";
import { Reveal } from "@/components/reveal";
import { getFamilies, type FamilyDetails } from "@/lib/data/kitchens";
import { fmt, plural, type Locale } from "@/lib/i18n/config";
import type { Dictionary } from "@/lib/i18n/dictionaries/he";
import { getI18n } from "@/lib/i18n/server";
import { CreateFamily, DeleteFamily, InvitePanel, LeaveFamily, MemberActions, RenameFamily } from "./family-forms";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t.family.title };
}

const list = "flex flex-col divide-y divide-line rounded-photo border border-line bg-surface/40";
const meta = "text-[13px] tracking-wide text-ink-faint";

function dateFormat(locale: Locale) {
  return new Intl.DateTimeFormat(locale === "he" ? "he-IL" : "en-GB", {
    day: "numeric",
    month: "numeric",
    year: "2-digit",
    timeZone: "Asia/Jerusalem",
  });
}

async function Families() {
  const [{ locale, t }, families] = await Promise.all([getI18n(), getFamilies()]);
  if (families.length === 0) {
    return (
      <div className="flex flex-col gap-8">
        <EmptyState title={t.family.emptyTitle} text={t.family.emptyText} />
        <CreateFamily first />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-14">
      {families.map((f) => (
        <Family key={f.kitchen.id} family={f} locale={locale} t={t} />
      ))}
      <div className="border-t border-line pt-8">
        <CreateFamily first={false} />
      </div>
    </div>
  );
}

function Family({ family, locale, t }: { family: FamilyDetails; locale: Locale; t: Dictionary }) {
  const { kitchen, members, openInvites: open } = family;
  const manager = kitchen.role === "owner";
  const when = dateFormat(locale);

  return (
    <section aria-labelledby={`family-${kitchen.id}`} className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id={`family-${kitchen.id}`} dir="auto" className="font-serif text-[30px] font-normal leading-tight">
            {kitchen.name}
          </h2>
          <p className={meta}>
            {plural(members.length, t.family.membersOne, t.family.membersOther)}
            {manager && <> · {t.family.youManage}</>}
          </p>
        </div>
        {manager && <RenameFamily groupId={kitchen.id} name={kitchen.name} />}
      </div>

      <ul className={list} aria-label={t.family.members}>
        {members.map((m) => (
          <li key={m.user_id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-4">
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="flex flex-wrap items-center gap-2">
                <span dir="auto" className="truncate font-medium">
                  {m.display_name}
                </span>
                {m.is_me && <span className={meta}>({t.family.you})</span>}
                {m.role === "owner" && <Badge>{t.family.manager}</Badge>}
              </span>
              <span className={meta}>
                {fmt(t.family.joined, { date: when.format(new Date(m.joined_at)) })}
                {" · "}
                {m.recipes === 0 ? t.family.recipesNone : plural(m.recipes, t.family.recipesOne, t.family.recipesOther)}
              </span>
            </div>
            {manager && !m.is_me && (
              <MemberActions groupId={kitchen.id} userId={m.user_id} name={m.display_name} isManager={m.role === "owner"} />
            )}
          </li>
        ))}
      </ul>

      {manager && (
        <InvitePanel
          groupId={kitchen.id}
          familyName={kitchen.name}
          open={open.map((i) => ({
            id: i.id,
            label: fmt(t.family.inviteRow, {
              created: when.format(new Date(i.created_at)),
              expires: when.format(new Date(i.expires_at)),
            }),
          }))}
        />
      )}

      <div className="flex flex-wrap items-start gap-x-8 gap-y-4 border-t border-line pt-5">
        <LeaveFamily groupId={kitchen.id} name={kitchen.name} />
        {manager && <DeleteFamily groupId={kitchen.id} name={kitchen.name} />}
      </div>
    </section>
  );
}

export default async function FamilyPage() {
  const { t } = await getI18n();
  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader title={t.family.title} subtitle={t.family.subtitle} />
      <Suspense fallback={<Reveal out><div className="h-60 animate-pulse rounded-photo bg-brand-tint" aria-hidden="true" /></Reveal>}>
        <Reveal>
          <Families />
        </Reveal>
      </Suspense>
    </div>
  );
}

// One family (/family/<id>): its name with the "⋯" menu (rename, leave,
// delete), invite links (managers) and the members. Not her family -> "not found".
// Every action is checked again in the database.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BackLink, Badge, Initial, PageHeader } from "@/components/ui";
import { Reveal } from "@/components/reveal";
import { getFamily, type FamilyDetails } from "@/lib/data/kitchens";
import { familyLabel } from "@/lib/family/kitchens";
import { fmt, localePath, plural, type Locale } from "@/lib/i18n/config";
import type { Dictionary } from "@/lib/i18n/dictionaries/he";
import { getI18n } from "@/lib/i18n/server";
import { FamilyMenu, InvitePanel, MemberMenu } from "../family-forms";
import { familySummary } from "../family-parts";

export async function generateMetadata({ params }: PageProps<"/[lang]/family/[id]">): Promise<Metadata> {
  const [{ t }, { id }] = await Promise.all([getI18n(), params]);
  const family = await getFamily(id);
  return { title: family ? familyLabel(family.kitchen.name, t.family.familyOf) : t.family.title };
}

const meta = "text-[13px] tracking-wide text-ink-faint";

function dateFormat(locale: Locale) {
  return new Intl.DateTimeFormat(locale === "he" ? "he-IL" : "en-GB", {
    day: "numeric",
    month: "numeric",
    year: "2-digit",
    timeZone: "Asia/Jerusalem",
  });
}

async function Family({ params }: PageProps<"/[lang]/family/[id]">) {
  const [{ locale, t }, { id }] = await Promise.all([getI18n(), params]);
  const family = await getFamily(id);
  if (!family) notFound();
  return <FamilyView family={family} locale={locale} t={t} />;
}

function FamilyView({ family, locale, t }: { family: FamilyDetails; locale: Locale; t: Dictionary }) {
  const { kitchen, members, openInvites: open } = family;
  const manager = kitchen.role === "owner";
  const when = dateFormat(locale);
  const name = familyLabel(kitchen.name, t.family.familyOf);
  const managers = members.filter((m) => m.role === "owner").length;

  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-4">
            <Initial name={kitchen.name} size="lg" />
            <bdi className="min-w-0">{name}</bdi>
          </span>
        }
        subtitle={familySummary(family, t)}
        actions={
          <FamilyMenu
            groupId={kitchen.id}
            name={kitchen.name}
            label={name}
            manager={manager}
            managers={managers}
            members={members.map((m) => ({
              id: m.user_id,
              name: m.display_name,
              isMe: m.is_me,
              isManager: m.role === "owner",
            }))}
            recipes={family.recipeCount}
          />
        }
      />

      <div className="flex flex-col gap-12">
        {manager && (
          <InvitePanel
            groupId={kitchen.id}
            familyName={name}
            open={open.map((i) => ({
              id: i.id,
              token: i.token,
              label: fmt(t.family.inviteRow, {
                created: when.format(new Date(i.created_at)),
                expires: when.format(new Date(i.expires_at)),
              }),
            }))}
          />
        )}

        <section aria-labelledby="family-members" className="flex flex-col gap-4">
          <h2 id="family-members" className="font-serif text-[24px] font-normal leading-tight">
            {t.family.members}
          </h2>
          <ul className="flex flex-col gap-3">
            {members.map((m) => (
              <li
                key={m.user_id}
                className="flex items-center justify-between gap-4 rounded-photo border border-line bg-surface/60 px-5 py-4 sm:px-6"
              >
                <div className="flex min-w-0 items-center gap-4">
                  <Initial name={m.display_name} />
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 max-w-full truncate font-serif text-[19px] leading-snug">
                        {m.display_name}
                      </span>
                      {m.is_me && <span className={meta}>({t.family.you})</span>}
                      {m.role === "owner" && <Badge>{t.family.manager}</Badge>}
                    </span>
                    <span className={meta}>
                      {fmt(t.family.joined, { date: when.format(new Date(m.joined_at)) })}
                      {" · "}
                      {m.recipes === 0
                        ? t.family.recipesNone
                        : plural(m.recipes, t.family.recipesOne, t.family.recipesOther)}
                    </span>
                  </div>
                </div>
                {manager && !m.is_me && (
                  <MemberMenu
                    groupId={kitchen.id}
                    userId={m.user_id}
                    name={m.display_name}
                    isManager={m.role === "owner"}
                  />
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

export default async function FamilyPage(props: PageProps<"/[lang]/family/[id]">) {
  const { locale, t } = await getI18n();
  return (
    <>
      <BackLink href={localePath(locale, "/family")}>{t.family.allFamilies}</BackLink>
      <Suspense
        fallback={
          <Reveal out>
            <div className="flex flex-col gap-6" aria-hidden="true">
              <div className="h-24 animate-pulse rounded-photo bg-brand-tint" />
              <div className="h-60 animate-pulse rounded-photo bg-brand-tint" />
            </div>
          </Reveal>
        }
      >
        <Reveal>
          <Family {...props} />
        </Reveal>
      </Suspense>
    </>
  );
}

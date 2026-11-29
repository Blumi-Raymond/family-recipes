// Admin page (/admin): only for users in app_admins. Others get "not found"
// — and every admin_* database function refuses them anyway.
// Sections are tabs in the URL (?tab=users|usage|tags|storage|family).
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EmptyState, PageHeader } from "@/components/ui";
import { Reveal } from "@/components/reveal";
import { currentMonth, formatBytes, formatUsd, monthRange, shiftMonth } from "@/lib/admin/format";
import { adminFamilies, adminSetup, adminStorage, adminTags, adminUsage, adminUsers, isAdmin, type AdminUsage } from "@/lib/data/admin";
import { fmt, localePath, type Locale } from "@/lib/i18n/config";
import type { Dictionary } from "@/lib/i18n/dictionaries/he";
import { getI18n } from "@/lib/i18n/server";
import { DEFAULT_SCAN_MODEL } from "@/lib/scan/anthropic";
import { DEFAULT_TRANSLATE_MODEL } from "@/lib/translate/server";
import { NewTag, TagRow, UserRow } from "./admin-forms";

const TABS = ["users", "usage", "tags", "storage", "family"] as const;
type Tab = (typeof TABS)[number];

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t.admin.title };
}

const box = "rounded-photo border border-line bg-surface/60 p-5 sm:p-6";
const list = "flex flex-col divide-y divide-line rounded-photo border border-line bg-surface/40";
const sectionTitle = "font-serif text-[24px] font-normal leading-tight";
const meta = "text-[13px] tracking-wide text-ink-faint";

function dateFormat(locale: Locale, withTime = false) {
  return new Intl.DateTimeFormat(locale === "he" ? "he-IL" : "en-GB", {
    day: "numeric",
    month: "numeric",
    year: "2-digit",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
    timeZone: "Asia/Jerusalem",
  });
}

async function Admin({ searchParams }: PageProps<"/[lang]/admin">) {
  const [{ locale, t }, admin, params] = await Promise.all([getI18n(), isAdmin(), searchParams]);
  if (!admin) notFound();
  const tabParam = typeof params.tab === "string" ? params.tab : "";
  const tab: Tab = (TABS as readonly string[]).includes(tabParam) ? (tabParam as Tab) : "users";
  const monthParam = typeof params.month === "string" ? params.month : "";

  return (
    <div className="flex flex-col">
      <PageHeader title={t.admin.title} subtitle={t.admin.subtitle} />
      <nav aria-label={t.admin.title} className="-mt-6 mb-10 flex flex-wrap gap-x-1 gap-y-0">
        {TABS.map((name) => (
          <Link
            key={name}
            href={`${localePath(locale, "/admin")}?tab=${name}`}
            aria-current={tab === name ? "page" : undefined}
            className={
              "inline-flex h-10 items-center rounded-field px-2.5 text-[15px] first:ps-0 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand/40 " +
              (tab === name ? "font-medium text-ink underline decoration-1 underline-offset-[10px]" : "text-ink-soft hover:text-ink")
            }
          >
            {t.admin.tabs[name]}
          </Link>
        ))}
      </nav>
      {tab === "users" && <Users locale={locale} t={t} />}
      {tab === "usage" && <Usage locale={locale} t={t} month={monthRange(monthParam) ? monthParam : currentMonth()} />}
      {tab === "tags" && <Tags locale={locale} t={t} />}
      {tab === "storage" && <Storage t={t} />}
      {tab === "family" && <Families locale={locale} t={t} />}
    </div>
  );
}

type SectionProps = { locale: Locale; t: Dictionary };

// Families on the site: numbers only (names of the families, no recipes)
async function Families({ locale, t }: SectionProps) {
  const families = await adminFamilies();
  if (families.length === 0) return <EmptyState title={t.admin.tabs.family} text={t.admin.familiesEmpty} />;
  const when = dateFormat(locale);
  return (
    <section className="flex flex-col gap-4">
      <p className={meta}>{fmt(t.admin.familiesCount, { n: families.length })}</p>
      <ul className={list}>
        {families.map((f) => (
          <li key={f.group_id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-5 py-4">
            <span dir="auto" className="font-medium">
              {f.name}
            </span>
            <span className={meta}>
              {fmt(t.admin.familyRow, {
                members: f.members,
                managers: f.managers,
                recipes: f.recipes,
                invites: f.open_invites,
                date: when.format(new Date(f.created_at)),
              })}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function Users({ t }: SectionProps) {
  const users = await adminUsers();
  return (
    <section className="flex flex-col gap-4">
      <p className={meta}>{fmt(t.admin.usersCount, { n: users.length })}</p>
      <ul className={list}>
        {users.map((u) => (
          <UserRow key={u.user_id} user={u} />
        ))}
      </ul>
    </section>
  );
}

function sumOf(rows: AdminUsage["totals"], kind: "scan" | "translate") {
  const mine = rows.filter((r) => r.kind === kind);
  const count = (s: string) => mine.find((r) => r.status === s)?.count ?? 0;
  return {
    succeeded: count("succeeded"),
    failed: count("failed"),
    pending: count("pending"),
    cost: mine.reduce((a, r) => a + r.cost_usd, 0),
    input: mine.reduce((a, r) => a + r.input_tokens, 0),
    output: mine.reduce((a, r) => a + r.output_tokens, 0),
  };
}

async function Usage({ locale, t, month }: SectionProps & { month: string }) {
  const range = monthRange(month)!;
  const usage = await adminUsage(range.from, range.to);
  const setup = adminSetup();
  const now = currentMonth();
  const monthName = new Intl.DateTimeFormat(locale === "he" ? "he-IL" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${range.from}T12:00:00Z`),
  );
  const num = new Intl.NumberFormat(locale === "he" ? "he-IL" : "en-GB");
  const when = dateFormat(locale, true);
  const scans = sumOf(usage.totals, "scan");
  const translations = sumOf(usage.totals, "translate");
  const href = (m: string) => `${localePath(locale, "/admin")}?tab=usage&month=${m}`;
  const monthLink = "inline-flex h-10 items-center rounded-full border border-ink/20 px-4 text-sm transition-colors hover:border-ink/40 outline-none focus-visible:ring-2 focus-visible:ring-brand/40";
  const reason = (code: string | null) =>
    (t.admin.errorCodes as Record<string, string>)[code ?? "other"] ?? `${t.admin.errorCodes.other} (${code})`;

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={href(shiftMonth(month, -1))} className={monthLink}>
          {t.admin.prevMonth}
        </Link>
        <h2 className={`min-w-44 text-center ${sectionTitle}`}>{monthName}</h2>
        {month < now ? (
          <Link href={href(shiftMonth(month, 1))} className={monthLink}>
            {t.admin.nextMonth}
          </Link>
        ) : (
          <span className={`${monthLink} invisible`} aria-hidden="true">
            {t.admin.nextMonth}
          </span>
        )}
      </div>

      {usage.totals.length === 0 ? (
        <EmptyState title={t.admin.noUsage} />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            {([
              [t.admin.scans, scans],
              [t.admin.translations, translations],
            ] as const).map(([title, s]) => (
              <div key={title} className={box}>
                <p className={meta}>{title}</p>
                <p className="mt-2 font-serif text-[40px] leading-none">{s.succeeded + s.failed + s.pending}</p>
                <p className="mt-3 text-sm text-ink-soft">
                  {s.succeeded} {t.admin.succeeded} · {s.failed} {t.admin.failed}
                  {s.pending > 0 && <> · {s.pending} {t.admin.pending}</>}
                </p>
                <p className="mt-1 text-sm text-ink-soft">
                  {t.admin.cost}: {formatUsd(s.cost)}
                </p>
                <p className="mt-1 text-[13px] text-ink-faint">
                  {fmt(t.admin.tokens, { input: num.format(s.input), output: num.format(s.output) })}
                </p>
              </div>
            ))}
          </div>
          <div>
            <p className="font-serif text-[20px]">{fmt(t.admin.totalCost, { cost: formatUsd(scans.cost + translations.cost) })}</p>
            <p className="text-[13px] text-ink-faint">{t.admin.costNote}</p>
          </div>

          <div className="flex flex-col gap-3">
            <h3 className={sectionTitle}>{t.admin.byUser}</h3>
            <ul className={list}>
              {usage.by_user.map((u) => (
                <li key={u.user_id} className="flex flex-wrap justify-between gap-x-6 gap-y-1 px-5 py-3.5 text-sm sm:px-6">
                  <bdi dir="ltr">{u.email ?? u.user_id}</bdi>
                  <span className="text-ink-soft">
                    {fmt(t.admin.userLine, { scans: u.scans, translations: u.translations, cost: formatUsd(u.cost_usd) })}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex flex-col gap-3">
            <h3 className={sectionTitle}>{t.admin.failures}</h3>
            {usage.failures.length === 0 ? (
              <p className="text-sm text-ink-soft">{t.admin.noFailures}</p>
            ) : (
              <ul className={list}>
                {usage.failures.map((f, i) => (
                  <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-5 py-3.5 text-sm sm:px-6">
                    <span>
                      <span className="font-medium">{t.admin.kinds[f.kind]}</span> · {reason(f.error_code)}
                    </span>
                    <span className="text-[13px] text-ink-faint">
                      {when.format(new Date(f.created_at))} · <bdi dir="ltr">{f.email ?? ""}</bdi> · <bdi dir="ltr">{f.model}</bdi>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}

      <div className="flex flex-col gap-1 border-t border-line pt-6 text-[13px] text-ink-faint">
        <p className="font-medium text-ink-soft">{t.admin.setupTitle}</p>
        <p>{setup.scanKey ? t.admin.keyOn : t.admin.keyOff}</p>
        <p>
          {fmt(t.admin.scanModel, { model: setup.scanModel ?? fmt(t.admin.defaultModel, { model: DEFAULT_SCAN_MODEL }) })}
        </p>
        <p>
          {fmt(t.admin.translateModel, {
            model: setup.translateModel ?? fmt(t.admin.defaultModel, { model: DEFAULT_TRANSLATE_MODEL }),
          })}
        </p>
      </div>
    </section>
  );
}

async function Tags({ t }: SectionProps) {
  const tags = await adminTags();
  const categories = ["protein", "dish", "occasion", "other"] as const;
  return (
    <section className="flex flex-col gap-8">
      <NewTag>
        <p className="max-w-xl text-sm text-ink-soft">{t.admin.tagsHint}</p>
      </NewTag>
      {categories.map((cat) => {
        const inCat = tags.filter((x) => x.category === cat);
        if (inCat.length === 0) return null;
        return (
          <div key={cat} className="flex flex-col gap-3">
            <h2 className={sectionTitle}>{t.tagCategories[cat]}</h2>
            <ul className={list}>
              {inCat.map((tag) => (
                <TagRow key={tag.id} tag={tag} />
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

async function Storage({ t }: { t: Dictionary }) {
  const s = await adminStorage();
  const kindName = (k: string) => (t.admin.kindNames as Record<string, string>)[k] ?? k;
  return (
    <section className="flex flex-col gap-4">
      <div className={box}>
        <p className="font-serif text-[28px] leading-tight">{fmt(t.admin.storageTotal, { files: s.files, size: formatBytes(s.bytes) })}</p>
        <p className="mt-2 text-sm text-ink-soft">
          {s.unused_files === 0
            ? t.admin.storageUnusedNone
            : fmt(t.admin.storageUnused, { files: s.unused_files, size: formatBytes(s.unused_bytes) })}
        </p>
        <p className="mt-1 text-[13px] text-ink-faint">{t.admin.storageLimit}</p>
      </div>
      {s.by_kind.length > 0 && (
        <ul className={list}>
          {s.by_kind.map((k) => (
            <li key={k.kind} className="flex flex-wrap justify-between gap-x-6 gap-y-1 px-5 py-3.5 text-sm sm:px-6">
              <span className="font-medium">{kindName(k.kind)}</span>
              <span className="text-ink-soft">
                {fmt(t.admin.storageTotal, { files: k.files, size: formatBytes(k.bytes) })}
                {k.unused_files > 0 && <> · {fmt(t.admin.kindUnused, { n: k.unused_files })}</>}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="max-w-2xl text-[13px] text-ink-faint">{t.admin.storageHint}</p>
    </section>
  );
}

// The title is inside the check too: others see only "not found"
export default function AdminPage(props: PageProps<"/[lang]/admin">) {
  return (
    <>
      <Suspense fallback={<Reveal out><div className="h-40 animate-pulse rounded-photo bg-brand-tint" aria-hidden="true" /></Reveal>}>
        <Reveal>
          <Admin {...props} />
        </Reveal>
      </Suspense>
    </>
  );
}

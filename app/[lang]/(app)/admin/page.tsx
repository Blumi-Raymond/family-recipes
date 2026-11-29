// Admin page (/admin): only for users in app_admins. Others get "not found"
// — and every admin_* database function refuses them anyway.
// Sections are tabs in the URL (?tab=users|usage|tags|storage|family).
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Badge, EmptyState, PageHeader } from "@/components/ui";
import { Reveal } from "@/components/reveal";
import { currentMonth, formatBytes, formatUsd, monthRange, shiftMonth } from "@/lib/admin/format";
import { adminSetup, adminStorage, adminTags, adminUsage, adminUsers, isAdmin, type AdminUsage } from "@/lib/data/admin";
import { fmt, localePath, type Locale } from "@/lib/i18n/config";
import type { Dictionary } from "@/lib/i18n/dictionaries/he";
import { getI18n } from "@/lib/i18n/server";
import { DEFAULT_SCAN_MODEL } from "@/lib/scan/anthropic";
import { DEFAULT_TRANSLATE_MODEL } from "@/lib/translate/server";
import { DeleteTagButton, NewTagForm, ScanAllowanceEditor, TagEditor } from "./admin-forms";

const TABS = ["users", "usage", "tags", "storage", "family"] as const;
type Tab = (typeof TABS)[number];

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t.admin.title };
}

const box = "rounded-photo border border-line bg-surface/60 p-5";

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
      <nav aria-label={t.admin.title} className="-mt-4 mb-8 flex flex-wrap gap-1">
        {TABS.map((name) => (
          <Link
            key={name}
            href={`${localePath(locale, "/admin")}?tab=${name}`}
            aria-current={tab === name ? "page" : undefined}
            className={
              "inline-flex h-10 items-center rounded-field px-3 text-[15px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand/40 " +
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
      {tab === "family" && <EmptyState title={t.admin.tabs.family} text={t.admin.familySoon} />}
    </div>
  );
}

type SectionProps = { locale: Locale; t: Dictionary };

async function Users({ locale, t }: SectionProps) {
  const users = await adminUsers();
  const date = dateFormat(locale);
  return (
    <section className="flex flex-col gap-4">
      <p className="text-[13px] tracking-wide text-ink-faint">{fmt(t.admin.usersCount, { n: users.length })}</p>
      <ul className="flex flex-col divide-y divide-line rounded-photo border border-line">
        {users.map((u) => (
          <li key={u.user_id} className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{u.display_name || u.email}</span>
                {u.is_admin && <Badge>{t.nav.admin}</Badge>}
              </div>
              <bdi dir="ltr" className="text-sm text-ink-soft">{u.email}</bdi>
              <p className="text-[13px] text-ink-faint">
                {u.provider === "google" ? t.admin.viaGoogle : t.admin.viaEmail} ·{" "}
                {fmt(t.admin.joined, { date: date.format(new Date(u.created_at)) })} ·{" "}
                {u.last_sign_in_at ? fmt(t.admin.lastSeen, { date: date.format(new Date(u.last_sign_in_at)) }) : t.admin.never}
              </p>
              <p className="text-[13px] text-ink-faint">
                {fmt(t.admin.counts, { recipes: u.recipes, trashed: u.trashed, books: u.books })}
              </p>
            </div>
            <div className="flex flex-col items-start gap-2 lg:max-w-sm lg:items-end">
              <p className="text-sm">
                {u.scan_allowed
                  ? fmt(t.admin.scanOn, { limit: u.daily_limit, today: u.scans_today, month: u.scans_30d })
                  : t.admin.scanOff}
                {u.scan_allowed && u.scan_credits > 0 && <> {fmt(t.admin.credits, { n: u.scan_credits })}</>}
              </p>
              {u.scan_note && <p className="text-[13px] text-ink-faint">{u.scan_note}</p>}
              <ScanAllowanceEditor
                userId={u.user_id}
                limit={u.scan_allowed ? String(u.daily_limit) : ""}
                credits={u.scan_allowed && u.scan_credits > 0 ? String(u.scan_credits) : ""}
                note={u.scan_note ?? ""}
              />
            </div>
          </li>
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
      <div className={box}>
        <h2 className="mb-2 font-serif text-[22px]">{t.admin.setupTitle}</h2>
        <ul className="flex flex-col gap-1 text-sm text-ink-soft">
          <li>{setup.scanKey ? t.admin.keyOn : t.admin.keyOff}</li>
          <li dir="auto">{fmt(t.admin.scanModel, { model: setup.scanModel ?? fmt(t.admin.defaultModel, { model: DEFAULT_SCAN_MODEL }) })}</li>
          <li dir="auto">{fmt(t.admin.translateModel, { model: setup.translateModel ?? fmt(t.admin.defaultModel, { model: DEFAULT_TRANSLATE_MODEL }) })}</li>
        </ul>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Link href={href(shiftMonth(month, -1))} className={monthLink}>
          {t.admin.prevMonth}
        </Link>
        <h2 className="min-w-40 text-center font-serif text-[24px]">{monthName}</h2>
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
                <h3 className="font-serif text-[22px]">{title}</h3>
                <p className="mt-1 text-sm">
                  {s.succeeded} {t.admin.succeeded} · {s.failed} {t.admin.failed}
                  {s.pending > 0 && <> · {s.pending} {t.admin.pending}</>}
                </p>
                <p className="mt-1 text-sm">
                  {t.admin.cost}: {formatUsd(s.cost)}
                </p>
                <p className="mt-1 text-[13px] text-ink-faint">
                  {fmt(t.admin.tokens, { input: num.format(s.input), output: num.format(s.output) })}
                </p>
              </div>
            ))}
          </div>
          <div>
            <p className="font-medium">{fmt(t.admin.totalCost, { cost: formatUsd(scans.cost + translations.cost) })}</p>
            <p className="text-[13px] text-ink-faint">{t.admin.costNote}</p>
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="font-serif text-[22px]">{t.admin.byUser}</h3>
            <ul className="flex flex-col divide-y divide-line rounded-photo border border-line">
              {usage.by_user.map((u) => (
                <li key={u.user_id} className="flex flex-wrap justify-between gap-x-6 gap-y-1 px-5 py-3 text-sm">
                  <bdi dir="ltr">{u.email ?? u.user_id}</bdi>
                  <span className="text-ink-soft">
                    {fmt(t.admin.userLine, { scans: u.scans, translations: u.translations, cost: formatUsd(u.cost_usd) })}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="font-serif text-[22px]">{t.admin.failures}</h3>
            {usage.failures.length === 0 ? (
              <p className="text-sm text-ink-soft">{t.admin.noFailures}</p>
            ) : (
              <ul className="flex flex-col divide-y divide-line rounded-photo border border-line">
                {usage.failures.map((f, i) => (
                  <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-5 py-3 text-sm">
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
    </section>
  );
}

async function Tags({ locale, t }: SectionProps) {
  const tags = await adminTags();
  const categories = ["protein", "dish", "occasion", "other"] as const;
  return (
    <section className="flex flex-col gap-6">
      <p className="max-w-2xl text-sm text-ink-soft">{t.admin.tagsHint}</p>
      <NewTagForm />
      {categories.map((cat) => {
        const list = tags.filter((x) => x.category === cat);
        if (list.length === 0) return null;
        return (
          <div key={cat} className="flex flex-col gap-3">
            <h2 className="font-serif text-[22px]">{t.tagCategories[cat]}</h2>
            <ul className="flex flex-col divide-y divide-line rounded-photo border border-line">
              {list.map((tag) => (
                <li key={tag.id} className="flex flex-col gap-3 px-5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                    <div className="flex min-w-0 flex-col">
                      <span className="font-medium">{locale === "he" ? tag.name_he : tag.name_en}</span>
                      <span className="text-[13px] text-ink-faint">
                        <bdi>{locale === "he" ? tag.name_en : tag.name_he}</bdi> ·{" "}
                        {tag.recipes === 0 ? t.admin.inNoRecipes : fmt(t.admin.inRecipes, { n: tag.recipes })}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-start gap-2">
                      <TagEditor tag={tag} />
                      <DeleteTagButton id={tag.id} name={locale === "he" ? tag.name_he : tag.name_en} recipes={tag.recipes} />
                    </div>
                  </div>
                </li>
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
        <p className="font-serif text-[22px]">{fmt(t.admin.storageTotal, { files: s.files, size: formatBytes(s.bytes) })}</p>
        <p className="mt-1 text-sm">
          {s.unused_files === 0
            ? t.admin.storageUnusedNone
            : fmt(t.admin.storageUnused, { files: s.unused_files, size: formatBytes(s.unused_bytes) })}
        </p>
        <p className="mt-1 text-[13px] text-ink-faint">{t.admin.storageLimit}</p>
      </div>
      {s.by_kind.length > 0 && (
        <ul className="flex flex-col divide-y divide-line rounded-photo border border-line">
          {s.by_kind.map((k) => (
            <li key={k.kind} className="flex flex-wrap justify-between gap-x-6 gap-y-1 px-5 py-3 text-sm">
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

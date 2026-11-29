"use client";
// Search box and filters above the recipe list. Every change updates the URL;
// the server then sends the matching recipes (the list below dims meanwhile).
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { Chip, Select } from "@/components/ui";
import type { Tag } from "@/lib/data/common";
import { useI18n } from "@/lib/i18n/client";
import { kitchenName, type Kitchen } from "@/lib/family/kitchens";
import { filtersToQuery, hasFilters, NO_FILTERS, type Filters } from "@/lib/recipes/filters";

export function RecipeBrowser({
  filters,
  tags,
  books: allBooks,
  kitchens,
  children,
}: {
  filters: Filters; // from the URL
  tags: Tag[];
  books: { id: string; title: string; group_id: string }[];
  kitchens: Kitchen[]; // the "kitchen" filter shows when she has 2+
  children: ReactNode; // the list (server-rendered)
}) {
  const { locale, t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(filters.q);
  const [showTags, setShowTags] = useState(filters.tagIds.length > 0);
  // One kitchen chosen: only its books
  const books = filters.kitchenId ? allBooks.filter((b) => b.group_id === filters.kitchenId) : allBooks;

  // The search text we last sent to the URL, and the URL's text we last saw.
  // If the URL's text changes for another reason (Back button, a tag link),
  // the box shows the URL's text; our own updates don't overwrite her typing.
  const [sentQ, setSentQ] = useState(filters.q);
  const [seenQ, setSeenQ] = useState(filters.q);
  if (filters.q !== seenQ) {
    setSeenQ(filters.q);
    if (filters.q !== sentQ) {
      setQ(filters.q);
      setSentQ(filters.q);
    }
  }

  const go = (next: Filters) => {
    setSentQ(next.q);
    startTransition(() => router.replace(pathname + filtersToQuery(next), { scroll: false }));
  };

  // Search while typing, after a short pause. While another change is still
  // loading, wait for it (so we build on the newest filters, not old ones).
  useEffect(() => {
    const text = q.trim();
    if (pending || text === filters.q) return;
    const timer = setTimeout(() => {
      setSentQ(text);
      startTransition(() =>
        router.replace(pathname + filtersToQuery({ ...filters, q: text }), { scroll: false }),
      );
    }, 350);
    return () => clearTimeout(timer);
  }, [q, filters, pending, pathname, router]);

  const toggleTag = (id: string) =>
    go({
      ...filters,
      tagIds: filters.tagIds.includes(id)
        ? filters.tagIds.filter((x) => x !== id)
        : [...filters.tagIds, id],
    });

  const kosherOptions = [
    { value: null, label: t.list.all },
    { value: "meat" as const, label: t.kosher.meat },
    { value: "dairy" as const, label: t.kosher.dairy },
    { value: "pareve" as const, label: t.kosher.pareve },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        {/* Search */}
        <div className="relative">
          <label htmlFor="search" className="sr-only">
            {t.list.search}
          </label>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-ink-faint"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" />
          </svg>
          <input
            id="search"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                go({ ...filters, q: q.trim() });
              }
            }}
            placeholder={t.list.searchPlaceholder}
            // Empty: the page's direction (dir="auto" on an empty field = left to right)
            dir={q ? "auto" : undefined}
            className={
              "h-12 w-full rounded-full border border-line bg-surface/80 ps-11 pe-5 text-[15px] text-ink " +
              "placeholder:text-ink-faint outline-none transition-colors focus:border-brand focus:ring-1 focus:ring-brand"
            }
          />
        </div>

        {/* Meat / dairy / pareve + book */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div role="group" aria-label={t.kosher.label} className="flex flex-wrap gap-2">
            {kosherOptions.map((o) => (
              <Chip
                key={o.label}
                selected={filters.kosher === o.value}
                onClick={() => go({ ...filters, kosher: o.value })}
              >
                {o.label}
              </Chip>
            ))}
            {tags.length > 0 && (
              <Chip
                selected={showTags || filters.tagIds.length > 0}
                aria-expanded={showTags}
                onClick={() => setShowTags((s) => !s)}
              >
                {t.list.tags}
                {filters.tagIds.length > 0 && ` (${filters.tagIds.length})`}
              </Chip>
            )}
            {/* Always takes its place (hidden when there's nothing to clear), so the list never moves */}
            <button
              type="button"
              onClick={() => {
                setQ("");
                go(NO_FILTERS);
              }}
              aria-hidden={!hasFilters(filters)}
              tabIndex={hasFilters(filters) ? 0 : -1}
              className={
                "h-9 rounded-full px-2 text-sm text-ink-soft underline-offset-4 hover:text-ink hover:underline " +
                "outline-none focus-visible:ring-2 focus-visible:ring-brand/40 " +
                (hasFilters(filters) ? "" : "invisible")
              }
            >
              {t.list.clear}
            </button>
          </div>
          <div className="flex w-full flex-wrap gap-4 sm:w-auto">
            {kitchens.length > 1 && (
              <div className="w-full sm:w-56">
                <Select
                  id="kitchen-filter"
                  label={t.family.kitchen}
                  value={filters.kitchenId ?? ""}
                  onChange={(e) => {
                    const kitchenId = e.target.value || null;
                    // The chosen book stays only if it's in that kitchen
                    const bookId =
                      kitchenId && filters.bookId && !allBooks.some((b) => b.id === filters.bookId && b.group_id === kitchenId)
                        ? null
                        : filters.bookId;
                    go({ ...filters, kitchenId, bookId });
                  }}
                >
                  <option value="">{t.family.allKitchens}</option>
                  {kitchens.map((k) => (
                    <option key={k.id} value={k.id}>
                      {kitchenName(k, t.family.personalKitchen)}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            {books.length > 0 && (
              <div className="w-full sm:w-64">
                <Select
                  id="book-filter"
                  label={t.list.book}
                  value={filters.bookId ?? ""}
                  onChange={(e) => go({ ...filters, bookId: e.target.value || null })}
                >
                  <option value="">{t.list.allBooks}</option>
                  {books.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title}
                    </option>
                  ))}
                </Select>
              </div>
            )}
          </div>
        </div>

        {/* Tags */}
        {showTags && (
          <div role="group" aria-label={t.list.tags} className="flex flex-wrap gap-2 border-t border-line pt-4">
            {tags.map((tag) => (
              <Chip key={tag.id} selected={filters.tagIds.includes(tag.id)} onClick={() => toggleTag(tag.id)}>
                {locale === "he" ? tag.name_he : tag.name_en}
              </Chip>
            ))}
          </div>
        )}
      </div>

      <div aria-busy={pending} className={`transition-opacity ${pending ? "opacity-50" : ""}`}>
        {children}
      </div>
    </div>
  );
}

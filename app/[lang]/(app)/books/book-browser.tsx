"use client";
// Above the books: search by name or author, and (with 2+ kitchens) which
// kitchen — the same search box, list and "clear" as the recipes page.
// Every change updates the URL (?q=…&kitchen=…); the server sends the
// matching books (the list below dims meanwhile).
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { SearchBox } from "@/components/search-box";
import { Select } from "@/components/ui";
import { kitchenName, type Kitchen } from "@/lib/family/kitchens";
import { useI18n } from "@/lib/i18n/client";

export type BookFilters = { q: string; kitchenId: string | null };

function toQuery(f: BookFilters): string {
  const params = new URLSearchParams();
  if (f.q) params.set("q", f.q);
  if (f.kitchenId) params.set("kitchen", f.kitchenId);
  const s = params.toString();
  return s ? `?${s}` : "";
}

export function BookBrowser({
  filters,
  kitchens,
  children,
}: {
  filters: BookFilters; // from the URL
  kitchens: Kitchen[];
  children: ReactNode; // the list (server-rendered)
}) {
  const { t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(filters.q);
  // The text we last sent to the URL, and the URL's text we last saw: if the
  // URL's text changes for another reason (Back), the box shows it; our own
  // updates don't overwrite her typing (as on the recipes page)
  const [sentQ, setSentQ] = useState(filters.q);
  const [seenQ, setSeenQ] = useState(filters.q);
  if (filters.q !== seenQ) {
    setSeenQ(filters.q);
    if (filters.q !== sentQ) {
      setQ(filters.q);
      setSentQ(filters.q);
    }
  }

  const go = (next: BookFilters) => {
    setSentQ(next.q);
    startTransition(() => router.replace(pathname + toQuery(next), { scroll: false }));
  };

  // Search while typing, after a short pause (waits for a change still loading)
  useEffect(() => {
    const text = q.trim();
    if (pending || text === filters.q) return;
    const timer = setTimeout(() => {
      setSentQ(text);
      startTransition(() => router.replace(pathname + toQuery({ ...filters, q: text }), { scroll: false }));
    }, 350);
    return () => clearTimeout(timer);
  }, [q, filters, pending, pathname, router]);

  const active = Boolean(filters.q || filters.kitchenId);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <SearchBox
          id="book-search"
          label={t.list.search}
          placeholder={t.books.searchPlaceholder}
          value={q}
          onChange={setQ}
          onEnter={() => go({ ...filters, q: q.trim() })}
        />
        {(kitchens.length > 1 || active) && (
          <div className="flex flex-wrap items-end justify-between gap-4">
            {/* Always takes its place (hidden when there's nothing to clear), so the list never moves */}
            <button
              type="button"
              onClick={() => {
                setQ("");
                go({ q: "", kitchenId: null });
              }}
              aria-hidden={!active}
              tabIndex={active ? 0 : -1}
              className={
                "h-9 rounded-full px-2 text-sm text-ink-soft underline-offset-4 hover:text-ink hover:underline " +
                "outline-none focus-visible:ring-2 focus-visible:ring-brand/40 " +
                (active ? "" : "invisible")
              }
            >
              {t.list.clear}
            </button>
            {kitchens.length > 1 && (
              <div className="w-full sm:w-56">
                <Select
                  id="book-kitchen-filter"
                  label={t.family.kitchen}
                  value={filters.kitchenId ?? ""}
                  onChange={(e) => go({ ...filters, kitchenId: e.target.value || null })}
                >
                  <option value="">{t.family.allKitchens}</option>
                  {kitchens.map((k) => (
                    <option key={k.id} value={k.id}>
                      {kitchenName(k, t.family)}
                    </option>
                  ))}
                </Select>
              </div>
            )}
          </div>
        )}
      </div>

      <div aria-busy={pending} className={`transition-opacity ${pending ? "opacity-50" : ""}`}>
        {children}
      </div>
    </div>
  );
}

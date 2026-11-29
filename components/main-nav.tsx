"use client";
// The site's main links. Client component only to mark the current page.
// The current address is known only at request time, so the marked version
// is filled in inside <Suspense> (until then: the same links, none marked).
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n/client";
import { localePath } from "@/lib/i18n/config";
import { HeartIcon } from "@/components/favorite-button";

// scanBadge: how many recipes wait for review, filled in by the server
// (a small number after "Scan")
export function MainNav({ scanBadge }: { scanBadge?: ReactNode }) {
  return (
    <Suspense fallback={<NavLinks pathname={null} scanBadge={scanBadge} />}>
      <CurrentNav scanBadge={scanBadge} />
    </Suspense>
  );
}

function CurrentNav({ scanBadge }: { scanBadge?: ReactNode }) {
  return <NavLinks pathname={usePathname()} scanBadge={scanBadge} />;
}

function NavLinks({ pathname, scanBadge }: { pathname: string | null; scanBadge?: ReactNode }) {
  const { locale, t } = useI18n();

  const home = localePath(locale);
  const items = [
    { href: home, label: t.nav.recipes },
    { href: localePath(locale, "/books"), label: t.nav.books },
    { href: localePath(locale, "/scan"), label: t.nav.scan, icon: "camera" as const },
    // Family: an everyday place now (Blumi, 29.11 evening), not beside the language
    { href: localePath(locale, "/family"), label: t.nav.family },
    { href: localePath(locale, "/trash"), label: t.nav.trash },
  ];
  const newRecipe = localePath(locale, "/recipes/new");

  // "Recipes" is active on the list and on any single recipe page
  const isActive = (href: string) =>
    pathname === null
      ? false
      : href === home
      ? pathname === home || (pathname.startsWith(`${home}/recipes/`) && pathname !== newRecipe)
      : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <nav aria-label={t.nav.main} className="flex items-center gap-0.5 overflow-x-auto max-[370px]:gap-0 lg:gap-1">
      {items.map((item) => {
        const active = isActive(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={
              "inline-flex h-10 shrink-0 items-center rounded-field px-2.5 text-[15px] transition-colors max-[440px]:px-2 max-[370px]:px-1.5 max-[370px]:text-sm lg:px-3 " +
              "outline-none focus-visible:ring-2 focus-visible:ring-brand/40 " +
              (active
                ? // "Scan": no line under it and its number (Blumi, 28.11)
                  "font-medium text-ink " + ("icon" in item ? "" : "underline decoration-1 underline-offset-[10px]")
                : "text-ink-soft hover:text-ink")
            }
          >
            {"icon" in item ? (
              <>
                {/* Small phones: a camera alone (the text is still read out) */}
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className="hidden max-[440px]:block"
                >
                  <path d="M4 8h3l1.5-2h7L17 8h3v11H4z" />
                  <circle cx="12" cy="13" r="3.5" />
                </svg>
                <span className="max-[440px]:sr-only">{item.label}</span>
                {scanBadge}
              </>
            ) : (
              item.label
            )}
          </Link>
        );
      })}
      <Link
        href={newRecipe}
        aria-current={pathname === newRecipe ? "page" : undefined}
        className={
          "ms-auto inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-brand px-3 text-sm font-medium text-white max-[440px]:px-2.5 max-[370px]:px-2 lg:ms-2 lg:px-4 " +
          "transition-colors hover:bg-brand-dark outline-none focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:ring-offset-2"
        }
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M12 5v14M5 12h14" />
        </svg>
        {/* Small phones: the "+" alone (the text is still read out) */}
        <span className="max-[440px]:sr-only">{t.nav.addRecipe}</span>
      </Link>
    </nav>
  );
}

// The heart in the header: "My favorites" (filled on that page)
export function FavoritesLink() {
  return (
    <Suspense fallback={<FavoritesHeart pathname={null} />}>
      <CurrentFavorites />
    </Suspense>
  );
}

function CurrentFavorites() {
  return <FavoritesHeart pathname={usePathname()} />;
}

function FavoritesHeart({ pathname }: { pathname: string | null }) {
  const { locale, t } = useI18n();
  const href = localePath(locale, "/favorites");
  const active = pathname === href;
  return (
    <Link
      href={href}
      aria-label={t.nav.favorites}
      title={t.nav.favorites}
      aria-current={active ? "page" : undefined}
      className={
        "flex size-10 items-center justify-center rounded-full transition-colors outline-none " +
        "focus-visible:ring-2 focus-visible:ring-brand/40 " +
        (active ? "text-danger" : "text-ink-soft hover:text-ink")
      }
    >
      <HeartIcon filled={active} size={20} />
    </Link>
  );
}

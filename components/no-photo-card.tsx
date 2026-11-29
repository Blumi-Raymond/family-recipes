// In place of a photo, for a recipe that has none yet: a quiet paper card with
// the recipe's first letter, large, like a stamp — so every recipe page has the
// same shape, and it never looks empty. Smaller on a phone, so the recipe starts soon.
import Link from "next/link";
import { dirOf, type Locale } from "@/lib/i18n/config";

export function NoPhotoCard({
  title,
  lang,
  text,
  action,
  href,
}: {
  title: string;
  lang: Locale;
  text: string;
  action?: string; // "add a photo" — only for who may edit the recipe
  href?: string;
}) {
  const letter = title.trim().charAt(0);
  return (
    <div className="flex aspect-[5/2] w-full flex-col items-center justify-center gap-3 rounded-photo border border-line bg-surface/70 sm:aspect-[2/1] lg:aspect-[4/5] lg:gap-5">
      <span
        lang={lang}
        dir={dirOf(lang)}
        aria-hidden="true"
        className="flex size-16 items-center justify-center rounded-full border border-ink/15 font-serif text-[36px] leading-none text-ink/30 lg:size-36 lg:text-[76px]"
      >
        {letter}
      </span>
      <p className="flex flex-col items-center gap-1 text-[14px] text-ink-faint">
        {text}
        {action && href && (
          <Link href={href} className="text-ink underline decoration-line underline-offset-4 hover:decoration-ink">
            {action}
          </Link>
        )}
      </p>
    </div>
  );
}

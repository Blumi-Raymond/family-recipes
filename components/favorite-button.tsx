"use client";
// The heart. Fills at once; if saving fails it goes back and says so in its
// label. A second click while saving waits for the first.
//   variant "card":   a small white circle on a recipe card's photo
//   variant "inline": the round outlined button beside "Edit" / "⋯"
import { useState, useTransition } from "react";
import { setFavorite } from "@/lib/actions/favorites";
import { useI18n } from "@/lib/i18n/client";

export function FavoriteButton({
  recipeId,
  initial,
  variant = "inline",
  className = "",
}: {
  recipeId: string;
  initial: boolean;
  variant?: "card" | "inline";
  className?: string;
}) {
  const { t } = useI18n();
  const [on, setOn] = useState(initial);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();
  // The server's value wins when it changes (e.g. after a refresh)
  const [seen, setSeen] = useState(initial);
  if (initial !== seen) {
    setSeen(initial);
    setOn(initial);
  }

  const toggle = () => {
    if (pending) return;
    const next = !on;
    setOn(next);
    setFailed(false);
    startTransition(async () => {
      let ok = false;
      try {
        ok = (await setFavorite(recipeId, next)).ok;
      } catch {
        ok = false;
      }
      if (!ok) {
        setOn(!next);
        setFailed(true);
      }
    });
  };

  const label = failed ? t.favorites.failed : on ? t.favorites.remove : t.favorites.add;
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={on}
      aria-label={label}
      title={label}
      className={
        "flex items-center justify-center rounded-full transition-colors outline-none " +
        "focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:ring-offset-2 " +
        (variant === "card"
          ? "size-9 bg-surface/90 shadow-[0_6px_16px_-8px_rgb(29_28_26_/_0.45)] backdrop-blur hover:bg-surface "
          : "size-10 border border-ink/20 hover:border-ink/40 hover:bg-surface ") +
        (failed ? "text-danger " : on ? "text-danger " : "text-ink ") +
        className
      }
    >
      <HeartIcon filled={on} size={variant === "card" ? 17 : 18} />
    </button>
  );
}

export function HeartIcon({ filled, size = 18 }: { filled: boolean; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 20s-7.5-4.6-9.2-9.3C1.7 7.4 3.8 4.5 7 4.5c2 0 3.4 1.1 5 3 1.6-1.9 3-3 5-3 3.2 0 5.3 2.9 4.2 6.2C19.5 15.4 12 20 12 20z" />
    </svg>
  );
}

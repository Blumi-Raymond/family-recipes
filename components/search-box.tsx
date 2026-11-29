"use client";
// The round search box above a list (recipes, books) — one look everywhere
import type { ChangeEvent } from "react";

export function SearchBox({
  id,
  label,
  placeholder,
  value,
  onChange,
  onEnter,
}: {
  id: string;
  label: string; // for screen readers
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onEnter?: () => void; // search now, without waiting for the pause
}) {
  return (
    <div className="relative">
      <label htmlFor={id} className="sr-only">
        {label}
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
        id={id}
        type="search"
        value={value}
        onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && onEnter) {
            e.preventDefault();
            onEnter();
          }
        }}
        placeholder={placeholder}
        // Empty: the page's direction (dir="auto" on an empty field = left to right)
        dir={value ? "auto" : undefined}
        className={
          "h-12 w-full rounded-full border border-line bg-surface/80 ps-11 pe-5 text-[15px] text-ink " +
          "placeholder:text-ink-faint outline-none transition-colors focus:border-brand focus:ring-1 focus:ring-brand"
        }
      />
    </div>
  );
}

"use client";
// Ingredients she can tick off while cooking: a tap marks one as "already in",
// it fades and gets a thin line through it. Only for this visit (nothing saved).
import { useState } from "react";

type Item = { amount: string; name: string; note: string | null; optional: boolean };

export function IngredientChecklist({
  groups,
  optionalLabel,
}: {
  groups: { section: string | null; items: Item[] }[];
  optionalLabel: string;
}) {
  const [done, setDone] = useState<Set<string>>(new Set());
  const toggle = (key: string) =>
    setDone((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <div className="flex flex-col gap-4">
      {groups.map((group, gi) => (
        <div key={gi} className="flex flex-col">
          {group.section && <h3 className="pb-1 pt-3 text-[13px] tracking-[0.12em] text-gold">{group.section}</h3>}
          <ul className="flex flex-col">
            {group.items.map((ing, i) => {
              const key = `${gi}-${i}`;
              const checked = done.has(key);
              return (
                <li key={key} className="border-b border-line last:border-0">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    onClick={() => toggle(key)}
                    className="group flex w-full items-start gap-3.5 py-3 text-start outline-none focus-visible:ring-2 focus-visible:ring-brand/30"
                  >
                    <span
                      aria-hidden="true"
                      className={
                        "mt-[3px] flex size-[18px] shrink-0 items-center justify-center rounded-full border transition-colors " +
                        (checked ? "border-ink bg-ink text-white" : "border-ink/25 group-hover:border-ink/50")
                      }
                    >
                      {checked && (
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M5 12.5l4.5 4.5L19 7.5" />
                        </svg>
                      )}
                    </span>
                    <span
                      className={
                        "text-[16px] leading-snug transition-colors " +
                        (checked ? "text-ink-faint line-through decoration-1" : "text-ink")
                      }
                    >
                      {ing.amount && (
                        <span className="font-medium">
                          <bdi>{ing.amount}</bdi>{" "}
                        </span>
                      )}
                      {ing.name}
                      {ing.note && <span className="text-ink-soft">, {ing.note}</span>}
                      {ing.optional && <span className="text-ink-faint"> ({optionalLabel})</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

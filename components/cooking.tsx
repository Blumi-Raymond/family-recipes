"use client";
// Cooking mode (29.11): while cooking she ticks off ingredients ("already in")
// and steps ("done"). The marks:
//   - are kept on THIS device per recipe (localStorage), so a refresh, a closed
//     tab or a locked phone loses nothing;
//   - clear themselves 12 hours after the last tick, so the next time she
//     cooks it starts clean — or at once with "Clear" (each list clears only
//     itself: clearing the steps keeps the ingredients she already put in);
//   - are dropped if the recipe changed (a different number of lines);
//   - are not in the database: they are hers, on her device.
// The next step that isn't done yet is shown a little stronger.
import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n/client";
import { fmt } from "@/lib/i18n/config";

const KEEP_MS = 12 * 60 * 60 * 1000;
const storageKey = (id: string) => `cooking:${id}`;

type Saved = { v: 1; at: number; n: [number, number]; i: number[]; s: number[] };

type Cooking = {
  ing: Set<number>;
  steps: Set<number>;
  counts: [number, number];
  toggleIng: (i: number) => void;
  toggleStep: (i: number) => void;
  clear: (kind: "ing" | "steps") => void;
};

const CookingContext = createContext<Cooking | null>(null);

const CHANGED = "cooking-marks-change"; // this tab; other tabs get "storage"

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

function readRaw(id: string): string | null {
  try {
    return localStorage.getItem(storageKey(id));
  } catch {
    return null; // storage blocked: marks just aren't kept
  }
}

const EMPTY = { ing: new Set<number>(), steps: new Set<number>() };

// The saved marks, if they still fit (not too old, same number of lines)
function parse(raw: string | null, counts: [number, number]): { ing: Set<number>; steps: Set<number> } {
  if (!raw) return EMPTY;
  try {
    const saved = JSON.parse(raw) as Saved;
    const fits =
      saved?.v === 1 &&
      Date.now() - saved.at < KEEP_MS &&
      saved.n?.[0] === counts[0] &&
      saved.n?.[1] === counts[1] &&
      Array.isArray(saved.i) &&
      Array.isArray(saved.s);
    if (!fits) return EMPTY;
    return {
      ing: new Set(saved.i.filter((x) => Number.isInteger(x) && x >= 0 && x < counts[0])),
      steps: new Set(saved.s.filter((x) => Number.isInteger(x) && x >= 0 && x < counts[1])),
    };
  } catch {
    return EMPTY;
  }
}

function write(id: string, counts: [number, number], ing: Set<number>, steps: Set<number>) {
  try {
    if (ing.size === 0 && steps.size === 0) localStorage.removeItem(storageKey(id));
    else {
      const saved: Saved = { v: 1, at: Date.now(), n: counts, i: [...ing], s: [...steps] };
      localStorage.setItem(storageKey(id), JSON.stringify(saved));
    }
  } catch {
    // storage full or blocked: nothing kept
  }
  window.dispatchEvent(new Event(CHANGED));
}

export function CookingProvider({
  recipeId,
  ingredients,
  steps,
  children,
}: {
  recipeId: string;
  ingredients: number;
  steps: number;
  children: ReactNode;
}) {
  const counts = useMemo<[number, number]>(() => [ingredients, steps], [ingredients, steps]);
  // The server has no marks (they live on the device): none until the page shows
  const raw = useSyncExternalStore(subscribe, () => readRaw(recipeId), () => null);
  const marks = useMemo(() => parse(raw, counts), [raw, counts]);

  const value = useMemo<Cooking>(() => {
    const flip = (set: Set<number>, i: number) => {
      const next = new Set(set);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    };
    return {
      ...marks,
      counts,
      toggleIng: (i) => write(recipeId, counts, flip(marks.ing, i), marks.steps),
      toggleStep: (i) => write(recipeId, counts, marks.ing, flip(marks.steps, i)),
      clear: (kind) =>
        kind === "ing"
          ? write(recipeId, counts, new Set(), marks.steps)
          : write(recipeId, counts, marks.ing, new Set()),
    };
  }, [marks, counts, recipeId]);

  return <CookingContext.Provider value={value}>{children}</CookingContext.Provider>;
}

function useCooking(): Cooking {
  const c = useContext(CookingContext);
  if (!c) throw new Error("useCooking outside CookingProvider");
  return c;
}

// The small line next to "Ingredients" / "Method": a hint until something in
// THIS list is marked, then "4 of 9 · Clear" — and Clear empties only this
// list. Same height either way (nothing moves).
export function CookingStatus({ kind, hint }: { kind: "ing" | "steps"; hint: string }) {
  const { t } = useI18n();
  const c = useCooking();
  const done = kind === "ing" ? c.ing.size : c.steps.size;
  const total = kind === "ing" ? c.counts[0] : c.counts[1];
  if (done === 0) return <span className="text-[12px] text-ink-faint">{hint}</span>;
  return (
    <span className="flex items-center gap-2 text-[12px] text-ink-faint">
      <span role="status">{fmt(t.recipe.progress, { n: done, total })}</span>
      <span aria-hidden="true">·</span>
      <button
        type="button"
        onClick={() => c.clear(kind)}
        className="rounded-field text-ink underline decoration-line underline-offset-4 outline-none hover:decoration-ink focus-visible:ring-2 focus-visible:ring-brand/40"
      >
        {t.recipe.clearMarks}
      </button>
    </span>
  );
}

function Tick({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={
        "mt-[3px] flex size-[18px] shrink-0 items-center justify-center rounded-full border transition-colors " +
        (checked ? "border-ink bg-ink text-white" : "border-ink/25 group-hover:border-ink/50")
      }
    >
      {checked && <CheckIcon size={10} />}
    </span>
  );
}

function CheckIcon({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

// ---------------------------------------------------------------------
// Ingredients: a tap marks one as "already in" (faded, a thin line through)
// ---------------------------------------------------------------------
type Item = { index: number; amount: string; name: string; note: string | null; optional: boolean };

export function IngredientChecklist({
  groups,
  optionalLabel,
}: {
  groups: { section: string | null; items: Item[] }[];
  optionalLabel: string;
}) {
  const c = useCooking();
  return (
    <div className="flex flex-col gap-4">
      {groups.map((group, gi) => (
        <div key={gi} className="flex flex-col">
          {group.section && <h3 className="pb-1 pt-3 text-[13px] tracking-[0.12em] text-gold">{group.section}</h3>}
          <ul className="flex flex-col">
            {group.items.map((ing) => {
              const checked = c.ing.has(ing.index);
              return (
                <li key={ing.index} className="border-b border-line last:border-0">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    onClick={() => c.toggleIng(ing.index)}
                    className="group flex w-full items-start gap-3.5 py-3 text-start outline-none focus-visible:ring-2 focus-visible:ring-brand/30"
                  >
                    <Tick checked={checked} />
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

// ---------------------------------------------------------------------
// Steps: the number is a button — tap when the step is done.
// Numbering continues across headings.
// ---------------------------------------------------------------------
export function StepsChecklist({ groups }: { groups: { section: string | null; items: { index: number; text: string }[] }[] }) {
  const { t } = useI18n();
  const c = useCooking();
  const started = c.ing.size + c.steps.size > 0;
  // The next step not done yet (only once she started cooking)
  let next = -1;
  if (started) {
    for (let i = 0; i < c.counts[1]; i++) {
      if (!c.steps.has(i)) {
        next = i;
        break;
      }
    }
  }
  return (
    <div className="flex flex-col gap-5">
      {groups.map((group, gi) => (
        <div key={gi} className="flex flex-col gap-3">
          {group.section && <h3 className="text-[13px] tracking-[0.12em] text-gold">{group.section}</h3>}
          <ol className="flex flex-col gap-5">
            {group.items.map((step) => {
              const done = c.steps.has(step.index);
              const isNext = step.index === next;
              const n = step.index + 1;
              return (
                <li key={step.index} value={n} className="flex gap-4">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={done}
                    aria-label={fmt(t.recipe.stepLabel, { n })}
                    onClick={() => c.toggleStep(step.index)}
                    className={
                      "flex size-8 shrink-0 items-center justify-center rounded-full font-serif text-[20px] leading-none transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand/40 " +
                      (done
                        ? "bg-ink text-white"
                        : isNext
                          ? "border border-ink text-ink"
                          : "text-gold hover:bg-brand-tint hover:text-ink")
                    }
                  >
                    {done ? <CheckIcon size={13} /> : n}
                  </button>
                  <p
                    className={
                      "whitespace-pre-line pt-0.5 text-[16px] leading-[1.75] transition-colors " +
                      (done ? "text-ink-faint" : "text-ink")
                    }
                  >
                    {step.text}
                  </p>
                </li>
              );
            })}
          </ol>
        </div>
      ))}
    </div>
  );
}

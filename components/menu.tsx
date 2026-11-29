"use client";
// "⋯" — a small round button that opens a short list of actions that are
// rarely needed (rename, leave, delete...). Keeps them off the page itself.
// Closes on a choice, Escape, or a click anywhere else. Arrow keys move
// between the actions. A choice usually opens a window (components/dialog.tsx).
import { useEffect, useId, useRef, useState } from "react";

export type MenuItem = { label: string; onSelect: () => void; danger?: boolean };

// Each action is 44px high + the list's padding and gap. Below the button
// unless that would run past the bottom of the window and there's more room
// above (e.g. the last row on the page) — then above it.
const ITEM_HEIGHT = 44;
function opensUp(button: HTMLElement | null, count: number): boolean {
  if (!button) return false;
  const height = count * ITEM_HEIGHT + 12 + 8;
  const rect = button.getBoundingClientRect();
  const below = window.innerHeight - rect.bottom;
  return below < height && rect.top > below;
}

export function MoreMenu({ label, items }: { label: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false); // opens above the button (no room below)
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const list = () => [...(box.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    list()[0]?.focus();
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
        return;
      }
      if (e.key === "Tab") {
        setOpen(false);
        return;
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
      e.preventDefault();
      const items = list();
      const at = items.indexOf(document.activeElement as HTMLElement);
      const next =
        e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (items.length === 0) return null;
  return (
    <div ref={box} className="relative">
      <button
        ref={button}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => {
          if (!open) setUp(opensUp(button.current, items.length));
          setOpen(!open);
        }}
        className={
          "flex size-10 items-center justify-center rounded-full border text-ink transition-colors outline-none " +
          "focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:ring-offset-2 " +
          (open ? "border-ink/40 bg-surface" : "border-ink/20 hover:border-ink/40 hover:bg-surface")
        }
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="1.6" />
          <circle cx="12" cy="12" r="1.6" />
          <circle cx="19" cy="12" r="1.6" />
        </svg>
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={label}
          className={
            "menu-pop absolute end-0 z-30 flex " +
            (up ? "bottom-full mb-2 [--pop-from:-8px] " : "top-full mt-2 ") +
            " min-w-52 flex-col rounded-[14px] border border-line bg-surface py-1.5 shadow-[0_20px_50px_-25px_rgb(29_28_26_/_0.4)]"
          }
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                button.current?.focus(); // a window that opens returns here when it closes
                setOpen(false);
                item.onSelect();
              }}
              className={
                "flex h-11 items-center px-4 text-start text-[15px] whitespace-nowrap transition-colors outline-none " +
                "hover:bg-brand-tint focus-visible:bg-brand-tint " +
                (item.danger ? "text-danger" : "text-ink")
              }
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

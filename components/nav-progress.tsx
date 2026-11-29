"use client";
// A thin line at the top of the window from the moment a link is clicked
// until the new page is on screen (29.11). Usually the new page shows at
// once (its frame is prefetched) and the line never appears. On a slow or
// filtered connection the whole page can arrive only after a second — the
// line shows the click was received, like every modern site.
//
// Start: a click on an inner link (not a new tab, not the same address).
// Shown only if the page didn't change within 150ms (no flash on fast pages).
// Done: the content of <main> changed and no loading frame is waiting in it
// (Reveal's .fallback-delay) — so the line stays while the shapes are hidden.
// (The address itself changes at once in Next, so it can't tell "done".)
// Safety stop after 15 seconds.
import { useEffect, useState } from "react";

const SHOW_AFTER_MS = 150;
const GIVE_UP_MS = 15000;

export function NavProgress() {
  const [active, setActive] = useState(false);

  useEffect(() => {
    let observer: MutationObserver | null = null;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const stop = () => {
      observer?.disconnect();
      observer = null;
      timers.splice(0).forEach(clearTimeout);
      setActive(false);
    };

    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return; // same page (or #anchor)
      const main = document.querySelector("main");
      if (!main) return;

      stop();
      observer = new MutationObserver(() => {
        if (!main.querySelector(".fallback-delay")) stop();
      });
      observer.observe(main, { childList: true, subtree: true });
      timers.push(setTimeout(() => observer && setActive(true), SHOW_AFTER_MS));
      timers.push(setTimeout(stop, GIVE_UP_MS));
    };

    // Capture: runs before the link itself starts the navigation
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      stop();
    };
  }, []);

  if (!active) return null;
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-50 h-[2px] overflow-hidden">
      <div className="nav-progress h-full bg-ink/70" />
    </div>
  );
}

"use client";
// A new page always opens at its top (29.11). Next tries to do this itself,
// but here the page first shows a short loading frame: the window "sees" the
// top of the new page already on screen, keeps the old scroll position, and
// the recipe then opens in the middle. So: every time the address (path) changes
// by a click, go to the top. Back / forward keep the place she was at
// (the browser and Next restore it). Filter changes on the same page
// (only the ?query changes) don't move anything.
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

export function ScrollToTop() {
  const pathname = usePathname();
  const first = useRef(true);
  const backOrForward = useRef(false);

  useEffect(() => {
    const onPop = () => {
      backOrForward.current = true;
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    if (first.current) {
      first.current = false; // the first load: the browser decides
      return;
    }
    if (backOrForward.current) {
      backOrForward.current = false;
      return;
    }
    if (window.location.hash) return; // a link to a place inside the page
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [pathname]);

  return null;
}

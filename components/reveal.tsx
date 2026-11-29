// Gentle page arrival: the loading shapes appear only if loading takes more
// than 300ms (a fast page never flashes them), the real content fades in
// quickly with a small rise (29.11: shorter, so the page feels immediate).
// Used as <Suspense fallback={<Reveal out>…</Reveal>}>
// <Reveal>…</Reveal></Suspense>. Browsers without View Transitions just swap.
import { ViewTransition, type ReactNode } from "react";

export function Reveal({ out = false, children }: { out?: boolean; children: ReactNode }) {
  return out ? (
    <ViewTransition exit="reveal-out" default="none">
      {/* Shown only if loading takes more than a moment (globals.css) */}
      <div className="fallback-delay">{children}</div>
    </ViewTransition>
  ) : (
    <ViewTransition enter="reveal-in" default="none">
      {children}
    </ViewTransition>
  );
}

// Gentle page arrival: the loading shapes leave quickly, the real content
// fades in with a small rise. Used as <Suspense fallback={<Reveal out>…</Reveal>}>
// <Reveal>…</Reveal></Suspense>. Browsers without View Transitions just swap.
import { ViewTransition, type ReactNode } from "react";

export function Reveal({ out = false, children }: { out?: boolean; children: ReactNode }) {
  return out ? (
    <ViewTransition exit="reveal-out" default="none">
      {children}
    </ViewTransition>
  ) : (
    <ViewTransition enter="reveal-in" default="none">
      {children}
    </ViewTransition>
  );
}

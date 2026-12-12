// A jump bar (the Kitchen and Cut list tabs): chips that stay at the top of a side-panel tab and
// bring a place in it (a panel, the plugin list, Nesting) to the top in one click; the chip of
// the place being read is lit.
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

/** A jump chip's word: the panel title's first word ("Rows and base frames" is Rows), so four fit the narrowest panel. */
export const jumpLabel = (title: string) => title.trim().split(/\s+/)[0] || title;


/**
 * Where a jump bar's chips go: `place(key)` is the ref of each place (a folded <details> is
 * opened when jumped to), `go(key)` brings it to the top of its pane, and `here` is the place
 * at the top. Watched by an IntersectionObserver, so scrolling does no work of its own.
 */
export function useJumps(keys: string[]) {
  const bar = useRef<HTMLElement>(null);
  const places = useRef(new Map<string, HTMLElement>());
  const [here, setHere] = useState<string | null>(null);
  const keyList = keys.join("\n");
  useEffect(() => {
    const root = bar.current?.closest(".pane") ?? null;
    if (!root || typeof IntersectionObserver === "undefined") return;
    const order = keyList.split("\n");
    const inBand = new Set<string>();
    // A band just under the bar: the panel crossing it is the one being read.
    const io = new IntersectionObserver(
      (seen) => {
        for (const s of seen) {
          const k = (s.target as HTMLElement).dataset.jump;
          if (!k) continue;
          if (s.isIntersecting) inBand.add(k);
          else inBand.delete(k);
        }
        const first = order.find((k) => inBand.has(k));
        if (first) setHere(first);
      },
      { root, rootMargin: "-48px 0px -80% 0px" },
    );
    for (const k of order) {
      const el = places.current.get(k);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, [keyList]);
  const place = (key: string) => (el: HTMLElement | null) => {
    if (el) places.current.set(key, el);
    else places.current.delete(key);
  };
  const go = useCallback((key: string) => {
    const el = places.current.get(key);
    if (!el) return;
    if (el instanceof HTMLDetailsElement) {
      el.open = true;
      // Tab continues into the chosen tool, skipping all the preceding controls.
      el.querySelector("summary")?.focus({ preventScroll: true });
    }
    el.scrollIntoView?.({ block: "start" });
    setHere(key);
  }, []);
  return { bar, place, go, here };
}

export interface Jump {
  key: string;
  /** Its full name: the chip's tooltip and, as "Go to …", its accessible name. */
  title: string;
  /** Nothing to go to yet (no parts to nest). */
  disabled?: boolean;
}

export function JumpBar({ jumps, here, go, bar }: { jumps: Jump[]; here: string | null; go: (key: string) => void; bar: RefObject<HTMLElement> }) {
  return (
    <nav className="jumps" ref={bar} aria-label="Go to">
      {jumps.map((j) => (
        <button key={j.key} type="button" className="jump" data-jump-to={j.key} aria-current={here === j.key ? "true" : undefined} aria-label={`Go to ${j.title}`} title={j.title} disabled={j.disabled} onClick={() => go(j.key)}>
          {jumpLabel(j.title)}
        </button>
      ))}
    </nav>
  );
}

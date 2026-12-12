// A jump bar (the Kitchen and Cut list tabs): chips that stay at the top of a side-panel tab and
// bring a place in it (a panel, the plugin list, Nesting) to the top in one click; the chip of
// the place being read is lit.
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

/** A jump chip's word: the panel title's first word ("Rows and base frames" is Rows), so four fit the narrowest panel. */
export const jumpLabel = (title: string) => title.trim().split(/\s+/)[0] || title;


/**
 * Where a jump bar's chips go: `place(key)` is the ref of each place (a folded <details> is
 * opened when jumped to), `go(key)` brings it to the top of its pane, and `here` is the place
 * at the top. Watched by an IntersectionObserver, so scrolling does no work of its own.
 */
export function useJumps(keys: string[], pages = false) {
  const bar = useRef<HTMLElement>(null);
  const places = useRef(new Map<string, HTMLElement>());
  const [here, setHere] = useState<string | null>(null);
  const keyList = keys.join("\n");
  useEffect(() => {
    const root = bar.current?.closest(".pane") ?? null;
    if (!root || typeof IntersectionObserver === "undefined") return;
    const order = keyList.split("\n");
    const inBand = new Set<string>();
    // Kitchen pages snap side by side. Cut list sections cross a band just under the bar.
    const io = new IntersectionObserver(
      (seen) => {
        for (const s of seen) {
          const k = (s.target as HTMLElement).dataset.jump;
          if (!k) continue;
          if (s.isIntersecting && (!pages || s.intersectionRatio >= 0.5)) inBand.add(k);
          else inBand.delete(k);
        }
        const first = order.find((k) => inBand.has(k));
        if (first) setHere(first);
      },
      pages ? { root, threshold: 0.5 } : { root, rootMargin: "-48px 0px -80% 0px" },
    );
    for (const k of order) {
      const el = places.current.get(k);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, [keyList, pages]);
  const place = (key: string) => (el: HTMLElement | null) => {
    if (el) places.current.set(key, el);
    else places.current.delete(key);
  };
  const go = useCallback((key: string, focus = true) => {
    const el = places.current.get(key);
    if (!el) return;
    if (el instanceof HTMLDetailsElement) {
      el.open = true;
      // Tab continues into the chosen tool, skipping all the preceding controls.
      if (focus) el.querySelector("summary")?.focus({ preventScroll: true });
    } else if (pages && focus) el.focus({ preventScroll: true });
    el.scrollIntoView?.(pages ? { block: "nearest", inline: "start" } : { block: "start" });
    setHere(key);
  }, [pages]);
  return { bar, place, go, here };
}

export interface Jump {
  key: string;
  /** Its full name: the chip's tooltip and, as "Go to …", its accessible name. */
  title: string;
  /** Nothing to go to yet (no parts to nest). */
  disabled?: boolean;
}

export function JumpBar({ jumps, here, go, bar, children }: { children?: ReactNode; jumps: Jump[]; here: string | null; go: (key: string) => void; bar: RefObject<HTMLElement> }) {
  return (
    <nav className="jumps" ref={bar} aria-label="Go to">
      {jumps.map((j) => (
        <button key={j.key} type="button" className="jump" data-jump-to={j.key} aria-current={here === j.key ? "true" : undefined} aria-label={`Go to ${j.title}`} title={j.title} disabled={j.disabled} onClick={() => go(j.key)}>
          {jumpLabel(j.title)}
        </button>
      ))}
      {children}
    </nav>
  );
}

// Menus and dialogs kept inside the window (#223). At 150 % (Edit > Settings…, Interface
// size) the longest menus are taller than a small window, and a menu opened near the right
// or bottom edge ran past it at any size. Places and heights are worked out here, from the
// menu's or dialog's own size, and set before the browser paints. One that is still too tall
// is marked `data-tall`, and src/styles/app.css scrolls it. Only then: a box that can scroll
// is drawn on its own layer, which moves its text by a fraction of a pixel.
import { useEffect, useLayoutEffect, useState, type RefObject } from "react";

/** The room left between a menu bar menu and the window's edge (px). */
export const EDGE_GAP = 4;

/** Where a box `size` px long that would start at `at` starts, so that it ends inside a
 * window `room` px long with `gap` px to spare; at the near edge when it is longer. */
export function within(at: number, size: number, room: number, gap = 0): number {
  return Math.max(gap, Math.min(at, room - gap - size));
}

/** The place of a right-click menu opened at page point `at`: there, or as far left and up
 * as keeps it in the window. `ref` is the menu's element, null while none is open. */
export function useMenuPlace(ref: RefObject<HTMLElement>, at: { x: number; y: number } | null): { left: number; top: number } | undefined {
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const [, again] = useState(0);
  // After every render: what is in the menu, and so its size, can change while it is open.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!at || !el) return;
    fitHeight(el, 0, 0);
    const r = el.getBoundingClientRect();
    const left = within(at.x, r.width, window.innerWidth);
    const top = within(at.y, r.height, window.innerHeight);
    setPlace((p) => (p && p.left === left && p.top === top ? p : { left, top }));
  });
  const open = at !== null;
  useEffect(() => {
    if (!open) return;
    const onResize = () => again((n) => n + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [open]);
  return at ? (place ?? { left: at.x, top: at.y }) : undefined;
}

/** `el`, a menu whose top is at `top`, scrolls inside when it is taller than the room below
 * that. */
function fitHeight(el: HTMLElement, top: number, gap = EDGE_GAP): void {
  const room = window.innerHeight - top - gap;
  const whole = el.scrollHeight + el.offsetHeight - el.clientHeight;
  const tall = whole > room;
  el.toggleAttribute("data-tall", tall);
  el.style.maxHeight = tall ? `${room}px` : "";
}

/** A menu bar menu, hung under its title: no taller than the window has room for. */
export function useDropFit(ref: RefObject<HTMLElement>, open: boolean): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    const fit = () => fitHeight(el, el.getBoundingClientRect().top);
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  });
}

/** A flyout beside its entry in a menu bar menu. It is fixed to the window, not laid out in
 * the menu, since a menu that scrolls cuts off what is laid out in it; so it is put beside
 * its entry here, and again when the menu scrolls under it. It moves up when it would end
 * below the window, and to the menu's other side when it would end right of it. */
export function useFlyoutPlace(ref: RefObject<HTMLElement>): void {
  useLayoutEffect(() => {
    const el = ref.current;
    const entry = el?.parentElement;
    const menu = entry?.closest<HTMLElement>(".drop");
    if (!el || !entry || !menu) return;
    const put = () => {
      const e = entry.getBoundingClientRect();
      const m = menu.getBoundingClientRect();
      fitHeight(el, EDGE_GAP);
      const r = el.getBoundingClientRect();
      // 3 px over the menu's edge and 5 px above the entry: its border and padding, so the
      // flyout's first entry is level with its own.
      let left = m.right - 3;
      if (left + r.width > window.innerWidth && m.left + 3 - r.width >= 0) left = m.left + 3 - r.width;
      el.style.left = `${within(left, r.width, window.innerWidth)}px`;
      el.style.top = `${within(e.top - 5, r.height, window.innerHeight, EDGE_GAP)}px`;
    };
    put();
    menu.addEventListener("scroll", put, { passive: true });
    window.addEventListener("resize", put);
    return () => {
      menu.removeEventListener("scroll", put);
      window.removeEventListener("resize", put);
    };
  });
}

/** A dialog (`.name-dialog`), no taller than the window (its `max-height`): one with more in
 * it is marked `data-tall`, and scrolls between its title and its buttons. Returns the ref for
 * the dialog's element. */
export function useDialogFit<T extends HTMLElement>(ref: RefObject<T>): RefObject<T> {
  // After every render: what is in it can change while it is open.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.toggleAttribute("data-tall", el.scrollHeight > el.clientHeight + 1);
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  });
  return ref;
}

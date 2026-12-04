// The front view of a cabinet to scale: its parts as they stand (sides, top or stretchers, bottom,
// shelves, the back's outline dotted, the toe kick, a blind stile, the drawer boxes), the doors and
// drawer fronts outlined over them (dashed) with each door's hinge side marked, a letter on each
// part (keyed to the parts table), and the carcass's width and height. Points, y down.
import type { Assembly, PartItem, Placed } from "./assembly";
import { labelIn, type Box } from "./labels";
import { dashedBox, GRAY, INK, line, MIN_PT, rect, text, type RGB, type Shape } from "./shapes";
import type { Lengths } from "./units";

const FILL: Record<PartItem["kind"], RGB | undefined> = { carcass: [240, 228, 205], back: undefined, drawer: [246, 240, 228], end: [212, 212, 212], front: undefined };
const ACCENT: RGB = [190, 55, 35];
const FRONT: RGB = [40, 70, 150];
const BADGE = 10;

export interface View {
  shapes: Shape[];
  /** Points per metre. */
  scale: number;
  /** The box each badge took, with its letter, for tests. */
  badges: { letter: string; box: Box }[];
}

/** Where the badge goes: first free spot at or beside its anchor, so no two badges touch. */
function free(anchor: [number, number], taken: Box[]): [number, number] {
  for (let k = 0; k < 14; k++) {
    const dx = k === 0 ? 0 : (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (BADGE + 1.5);
    const b = { x: anchor[0] + dx - BADGE / 2, y: anchor[1] - BADGE / 2, w: BADGE, h: BADGE };
    if (!taken.some((t) => b.x < t.x + t.w && t.x < b.x + b.w && b.y < t.y + t.h && t.y < b.y + b.h)) return [anchor[0] + dx, anchor[1]];
  }
  return anchor;
}

/** The view in `box` (its top-left and size); `L` writes the carcass's width and height. */
export function frontView(a: Assembly, L: Lengths, box: Box): View {
  const all: Placed[] = a.parts.flatMap((p) => p.copies);
  const x0 = Math.min(0, ...all.map((c) => c.x0));
  const x1 = Math.max(a.width, ...all.map((c) => c.x1));
  const z1 = Math.max(a.height, ...all.map((c) => c.z1));
  const z0 = Math.min(0, ...all.map((c) => c.z0));
  // Room kept round the cabinet for the badges and the two dimensions.
  const padL = 30;
  const padB = 26;
  const padR = 18;
  const scale = Math.min((box.w - padL - padR) / (x1 - x0), (box.h - padB - 6) / (z1 - z0));
  const X = (m: number) => box.x + padL + (m - x0) * scale;
  const Y = (m: number) => box.y + 4 + (z1 - m) * scale;
  const shapes: Shape[] = [];
  const badges: View["badges"] = [];
  const taken: Box[] = [];
  // Badges go on top of everything: a part drawn later must not cover one.
  const top: Shape[] = [];
  const R = (c: Placed): Box => ({ x: X(c.x0), y: Y(c.z1), w: (c.x1 - c.x0) * scale, h: (c.z1 - c.z0) * scale });
  const order: PartItem["kind"][] = ["back", "drawer", "carcass", "end", "front"];
  const left = X(x0);
  const right = X(x1);
  const badge = (letter: string, anchor: [number, number], to?: [number, number]) => {
    const [bx, by] = free(anchor, taken);
    const b = { x: bx - BADGE / 2, y: by - BADGE / 2, w: BADGE, h: BADGE };
    taken.push(b);
    badges.push({ letter, box: b });
    if (to) top.push(line(bx, by, to[0], to[1], { width: 0.4, rgb: GRAY }));
    top.push(rect(b.x, b.y, b.w, b.h, { fill: [255, 255, 255], stroke: INK, width: 0.5, tag: `badge:${letter}` }), text(bx, by + 2.6, letter, { size: MIN_PT, bold: true, align: "center", tag: `letter:${letter}` }));
  };
  for (const kind of order)
    for (const p of a.parts.filter((x) => x.kind === kind)) {
      p.copies.forEach((c, k) => {
        const r = R(c);
        const tag = `part:${p.letter}`;
        if (kind === "back") shapes.push(...dashedBox(r.x, r.y, r.w, r.h, { width: 0.6, rgb: GRAY, dash: [1.2, 2.2], tag }));
        else if (kind === "front") shapes.push(...dashedBox(r.x, r.y, r.w, r.h, { width: 1, rgb: FRONT, dash: [4, 2.5], tag }));
        else shapes.push(rect(r.x, r.y, r.w, r.h, { fill: FILL[kind], stroke: kind === "drawer" ? GRAY : INK, width: kind === "drawer" ? 0.4 : 0.7, tag }));
        // One badge per copy of a carcass part or a front; one per part for the drawer boxes and the back.
        if (k > 0 && (kind === "drawer" || kind === "back")) return;
        const cx = r.x + r.w / 2;
        const cy = r.y + r.h / 2;
        if (kind === "front") badge(p.letter, [cx, r.y + Math.min(14, r.h / 2)]);
        else if (kind === "back") badge(p.letter, [r.x + 9, r.y + 9]);
        else if (Math.min(r.w, r.h) >= BADGE + 1 && kind !== "drawer") badge(p.letter, [cx, cy]);
        else if (r.h > r.w && kind !== "drawer") {
          const leftSide = cx < (left + right) / 2;
          badge(p.letter, [leftSide ? left - 12 : right + 12, cy], [leftSide ? left : right, cy]);
        } else badge(p.letter, [r.x + Math.min(r.w / 2, 14), cy]);
      });
    }
  // Each door's hinge side.
  for (const d of a.doors) {
    const r = R(d);
    const hx = d.hinge === "left" ? r.x : r.x + r.w;
    shapes.push(line(hx, r.y, hx, r.y + r.h, { width: 2.6, rgb: ACCENT, tag: `hinge:${d.name}` }));
    if (r.w >= 16) shapes.push(text(d.hinge === "left" ? hx + 9 : hx - 5, r.y + r.h / 2, "hinge side", { size: MIN_PT, angle: 90, align: "center", rgb: ACCENT, tag: `hinge-text:${d.name}` }));
  }
  shapes.push(...top);
  // The carcass's width under it and its height at its left.
  const cb = Y(z0) + 12;
  shapes.push(line(X(0), cb, X(a.width), cb, { width: 0.6, rgb: GRAY }), line(X(0), cb - 3, X(0), cb + 3, { width: 0.6, rgb: GRAY }), line(X(a.width), cb - 3, X(a.width), cb + 3, { width: 0.6, rgb: GRAY }));
  shapes.push(...labelIn({ x: X(0), y: cb + 1, w: X(a.width) - X(0), h: 11 }, L.len(a.width), { rgb: INK, tag: "dim:width" }));
  const hx = box.x + 8;
  shapes.push(line(hx, Y(0), hx, Y(a.height), { width: 0.6, rgb: GRAY }), line(hx - 3, Y(0), hx + 3, Y(0), { width: 0.6, rgb: GRAY }), line(hx - 3, Y(a.height), hx + 3, Y(a.height), { width: 0.6, rgb: GRAY }));
  shapes.push(text(hx - 2, (Y(0) + Y(a.height)) / 2, L.len(a.height), { size: MIN_PT, angle: 90, align: "center", tag: "dim:height" }));
  return { shapes, scale, badges };
}

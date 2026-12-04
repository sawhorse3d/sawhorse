// The elevation's dimensions: running distances from the wall's left end under it (a tick at each
// edge, its distance turned to read upward, staggered so neighbours do not touch) and the heights
// up its right side (the floor, tops and bottoms of the cabinets, the wall).
import { fit, textWidth } from "../cutlist/pdf";
import { GRAY, INK, MIN_PT, line, text, type Shape } from "./shapes";

const S = MIN_PT;
const GAP = S + 2.5;

/** The lane (0, 1, 2 ...) each tick's text goes in, so texts in a lane stay GAP points apart. */
export function lanes(xs: number[]): number[] {
  const last: number[] = [];
  return xs.map((x) => {
    let k = last.findIndex((v) => x - v >= GAP);
    if (k < 0) k = last.length < 3 ? last.length : last.indexOf(Math.min(...last));
    last[k] = x;
    return k;
  });
}

/** The room the dimensions under a wall need, points: its tallest text, once per lane. */
export function dimHeight(values: string[], xs: number[]): number {
  const n = Math.max(1, ...lanes(xs).map((k) => k + 1));
  return 16 + n * (Math.max(0, ...values.map((v) => textWidth(v, S))) + 4);
}

/** Ticks and texts under a wall whose left end is at `x0` and bottom at `y`; `at(m)` maps metres to points. */
export function runningDims(dims: number[], values: string[], at: (m: number) => number, y: number, from: number, to: number): Shape[] {
  const out: Shape[] = [line(at(from), y, at(to), y, { width: 0.6, rgb: GRAY })];
  const xs = dims.map(at);
  const lane = lanes(xs);
  const tw = Math.max(0, ...values.map((v) => textWidth(v, S))) + 4;
  dims.forEach((d, i) => {
    if (d < from - 1e-9 || d > to + 1e-9) return;
    const x = xs[i];
    const y1 = y + 4 + lane[i] * tw;
    out.push(line(x, y, x, y1, { width: 0.5, rgb: GRAY }));
    out.push(text(x + S * 0.35, y1 + tw - 3.5, values[i], { size: S, angle: 90, align: "right", rgb: INK, tag: `dim:${i}` }));
  });
  return out;
}

/** The levels up the right side: a tick at each height and its label; labels are kept 9 points apart. */
export function levelMarks(levels: { z: number; label: string }[], values: string[], atZ: (m: number) => number, xEdge: number, maxW: number): Shape[] {
  const out: Shape[] = [];
  let prev = Infinity;
  levels.forEach((l, i) => {
    const y = atZ(l.z);
    out.push(line(xEdge, y, xEdge + 8, y, { width: 0.6, rgb: GRAY }));
    const ty = Math.min(y + 2.5, prev - S - 2);
    prev = ty;
    out.push(text(xEdge + 11, ty, `${fit(l.label, S, maxW - textWidth(values[i], S) - 4)} ${values[i]}`, { size: S, rgb: INK, tag: `level:${i}` }));
  });
  return out;
}

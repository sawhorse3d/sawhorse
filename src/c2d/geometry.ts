// A Carbide Create path as polygons. Point types, as the build-876 files show them: 0 starts a
// sub-path, 1 is a line to the point, 3 is a cubic bezier to the point whose handles are
// cp1[i] (after the previous point) and cp2[i] (before this one), 4 closes the sub-path (a line
// to the point, which repeats the start). Any other type, or a handle missing, is not
// understood and the path is null. Bezier handles are flattened to 32 chords each.
import type { C2dShape } from "./model";

export type Pt = [number, number];
export interface Ring { pts: Pt[]; closed: boolean }

const STEPS = 32;

function bezier(a: Pt, b: Pt, c: Pt, d: Pt, out: Pt[]): void {
  // Handles on the chord (a rotated rectangle's sides): a line, so no chords between.
  const len = Math.hypot(d[0] - a[0], d[1] - a[1]) || 1;
  const off = (p: Pt) => Math.abs((d[0] - a[0]) * (p[1] - a[1]) - (d[1] - a[1]) * (p[0] - a[0])) / len;
  if (off(b) < 1e-6 && off(c) < 1e-6) return void out.push(d);
  for (let i = 1; i <= STEPS; i++) {
    const t = i / STEPS;
    const u = 1 - t;
    const k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    out.push([k[0] * a[0] + k[1] * b[0] + k[2] * c[0] + k[3] * d[0], k[0] * a[1] + k[1] * b[1] + k[2] * c[1] + k[3] * d[1]]);
  }
}

/** The sub-paths of a shape, the move added, with no point repeated twice running; or null. */
export function flatten(s: C2dShape): Ring[] | null {
  const [dx, dy] = s.position;
  const at = (p: number[]): Pt => [p[0] + dx, p[1] + dy];
  const rings: Ring[] = [];
  let cur: Ring | null = null;
  const push = (p: Pt) => {
    const last = cur!.pts[cur!.pts.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) cur!.pts.push(p);
  };
  for (let i = 0; i < s.points.length; i++) {
    const t = s.pointType[i];
    const p = at(s.points[i]);
    if (t === 0) {
      cur = { pts: [], closed: false };
      rings.push(cur);
      push(p);
    } else if (!cur) return null;
    else if (t === 1) push(p);
    else if (t === 3) {
      if (!s.cp1[i] || !s.cp2[i] || !cur.pts.length) return null;
      const tmp: Pt[] = [];
      bezier(cur.pts[cur.pts.length - 1], at(s.cp1[i]), at(s.cp2[i]), p, tmp);
      tmp.forEach(push);
    } else if (t === 4) {
      push(p);
      cur.closed = true;
      cur = null;
    } else return null;
  }
  for (const r of rings) {
    const f = r.pts[0];
    const l = r.pts[r.pts.length - 1];
    if (r.pts.length > 1 && f[0] === l[0] && f[1] === l[1]) {
      r.pts.pop();
      r.closed = true;
    }
  }
  return rings.length && rings.every((r) => r.pts.length >= 2) ? rings : null;
}

export function bounds(rings: Ring[]): { minX: number; minY: number; maxX: number; maxY: number } {
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const r of rings)
    for (const [x, y] of r.pts) {
      b.minX = Math.min(b.minX, x);
      b.maxX = Math.max(b.maxX, x);
      b.minY = Math.min(b.minY, y);
      b.maxY = Math.max(b.maxY, y);
    }
  return b;
}

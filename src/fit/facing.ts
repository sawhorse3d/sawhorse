// Every pair of faces that face each other between two pieces (src/fit/pieces.ts), with the gap
// between them, along each axis. Each facing is measured from the meshes alone (src/fit/runs.ts):
// a gap below zero means the two pieces are in each other by that much. Nothing here draws or moves a part.
import { type Run } from "../plugins/solid";
import { pieceBounds, pieceRuns, type Piece } from "./pieces";

export interface Facing {
  axis: 0 | 1 | 2;
  /** The piece whose face is lower on the axis, and the one above it (their `name`). */
  low: string;
  high: string;
  lowFace: number;
  highFace: number;
  /** highFace - lowFace. Negative: the two are in each other by that much. */
  gap: number;
  /** The patch where they face each other: its area, and its extent on the two other axes. */
  area: number;
  u: [number, number];
  v: [number, number];
}

/** Display value, not a cut number: faces further apart than this are not listed. */
export const NEAR = 0.025;

/** lo, hi and every vertex coordinate of every solid of both pieces, on one axis, merged within 1e-6 m. */
function gridOf(a: Piece, b: Piece, axis: 0 | 1 | 2, lo: number, hi: number): number[] {
  const xs = [lo, hi];
  for (const p of [a, b]) {
    for (const s of p.solids) {
      for (const q of s.mesh.positions) {
        const x = q[axis] + s.at[axis];
        if (x > lo && x < hi) xs.push(x);
      }
    }
  }
  xs.sort((p, q) => p - q);
  const out = [xs[0]];
  for (const x of xs) {
    if (x - out[out.length - 1] > 1e-6) out.push(x);
  }
  return out;
}

/** The facings between a and b, on each axis, whose faces are within `near` of each other. */
export function facingsOf(a: Piece, b: Piece, near = NEAR): Facing[] {
  const A = pieceBounds(a);
  const B = pieceBounds(b);
  const out = new Map<string, Facing>();
  for (let k = 0; k < 3; k++) {
    const axis = k as 0 | 1 | 2;
    const u = ((k + 1) % 3) as 0 | 1 | 2;
    const v = ((k + 2) % 3) as 0 | 1 | 2;
    const ulo = Math.max(A.lo[u], B.lo[u]);
    const uhi = Math.min(A.hi[u], B.hi[u]);
    const vlo = Math.max(A.lo[v], B.lo[v]);
    const vhi = Math.min(A.hi[v], B.hi[v]);
    if (uhi - ulo <= 1e-6 || vhi - vlo <= 1e-6) continue;
    if (Math.max(A.lo[k], B.lo[k]) - Math.min(A.hi[k], B.hi[k]) > near) continue;
    const us = gridOf(a, b, u, ulo, uhi);
    const vs = gridOf(a, b, v, vlo, vhi);
    for (let i = 0; i + 1 < us.length; i++) {
      for (let j = 0; j + 1 < vs.length; j++) {
        const pu = (us[i] + us[i + 1]) / 2;
        const pv = (vs[j] + vs[j + 1]) / 2;
        const ra: Run[] = pieceRuns(a, axis, pu, pv);
        if (!ra.length) continue;
        const rb: Run[] = pieceRuns(b, axis, pu, pv);
        if (!rb.length) continue;
        const all = [...ra.map((r) => ({ r, o: a })), ...rb.map((r) => ({ r, o: b }))].sort((p, q) => p.r[0] - q.r[0]);
        for (let m = 0; m + 1 < all.length; m++) {
          const p = all[m];
          const q = all[m + 1];
          if (p.o === q.o) continue;
          const gap = q.r[0] - p.r[1];
          if (gap > near) continue;
          const key = `${k}|${p.o.name}|${Math.round(p.r[1] * 1e6)}|${Math.round(q.r[0] * 1e6)}`;
          const area = (us[i + 1] - us[i]) * (vs[j + 1] - vs[j]);
          const f = out.get(key);
          if (f) {
            f.area += area;
            f.u = [Math.min(f.u[0], us[i]), Math.max(f.u[1], us[i + 1])];
            f.v = [Math.min(f.v[0], vs[j]), Math.max(f.v[1], vs[j + 1])];
          } else {
            out.set(key, {
              axis,
              low: p.o.name,
              high: q.o.name,
              lowFace: p.r[1],
              highFace: q.r[0],
              gap,
              area,
              u: [us[i], us[i + 1]],
              v: [vs[j], vs[j + 1]],
            });
          }
        }
      }
    }
  }
  return [...out.values()];
}

// Can a round bit's centre go anywhere inside a shape? A pocket toolpath with a bit of radius r
// and stock to leave L keeps the centre R = r + L from every edge; when no point of the shape is
// R from its edge, the inward offset by R is empty and Carbide Create makes no path for it.
// That is the largest inscribed circle: found by splitting the box into cells and dropping a
// cell when its centre's clearance plus its half-diagonal is under R (the clearance changes by
// no more than the distance moved, so no point in it can reach R). Exact for convex and for
// L-shaped or notched polygons alike; a hole ring (even-odd) is respected.
import { bounds, type Pt, type Ring } from "./geometry";

/** A point this close to R counts as reaching it (mm): a bit 0.01 mm too wide is not flagged. */
const SLACK = 0.01;
/** Cells looked at before the search gives up ("unsure", which the checker reports as a problem).
 * Only a long shape within about 0.05 mm of the bit's width needs this many. */
const BUDGET = 300_000;

function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Distance from p to the nearest edge: positive inside the shape (even-odd), negative outside. */
export function clearance(rings: Ring[], p: Pt): number {
  let d = Infinity;
  let inside = false;
  for (const r of rings)
    for (let i = 0, j = r.pts.length - 1; i < r.pts.length; j = i++) {
      const a = r.pts[i];
      const b = r.pts[j];
      d = Math.min(d, segDist(p, a, b));
      if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
  return inside ? d : -d;
}

export type Fit = "fits" | "no" | "unsure";

/** Does a bit with centre clearance `reach` (mm) fit somewhere in the shape, give or take `slack`?
 * "unsure" when the search runs out of budget or resolution: a caller that guards a cut treats
 * that as a problem, never as "fits". */
export function fitBit(rings: Ring[], reach: number, slack = SLACK): Fit {
  const b = bounds(rings);
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  if (!(w > 0 && h > 0)) return "no";
  const need = reach - slack;
  const cell = Math.min(w, h);
  const stack: [number, number, number][] = [];
  for (let x = b.minX; x < b.maxX; x += cell) for (let y = b.minY; y < b.maxY; y += cell) stack.push([x + cell / 2, y + cell / 2, cell / 2]);
  for (let looked = 0; stack.length; looked++) {
    if (looked > BUDGET) return "unsure";
    const [x, y, half] = stack.pop()!;
    const d = clearance(rings, [x, y]);
    if (d >= need) return "fits";
    if (d + half * Math.SQRT2 < need) continue;
    if (half < 1e-4) return "unsure";
    const q = half / 2;
    stack.push([x - q, y - q, q], [x + q, y - q, q], [x - q, y + q, q], [x + q, y + q, q]);
  }
  return "no";
}

/** True only when it is sure the bit fits (an unsure search is false). */
export const bitFits = (rings: Ring[], reach: number, slack = SLACK): boolean => fitBit(rings, reach, slack) === "fits";

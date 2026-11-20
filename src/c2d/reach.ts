// Can the bit reach all of a pocket, or does a narrow arm or neck stay uncut? The bit's centre
// can sit wherever the shape's clearance is at least R (bit radius plus stock to leave), and
// the cut is everything within R of those centres. So: walk the outline in small steps, build
// the centres that touch R (one step in from each outline point, and a rounded sweep round each
// vertex), keep the ones that are really R clear, and ask how far each outline point is beyond
// the nearest kept centre. Ordinary square inside corners are left 0.414 R short; much more
// than that is a part the bit cannot get to. Uses only `clearance`; no polygon library.
import { clearance } from "./fit";
import type { Pt, Ring } from "./geometry";

export interface Unreached {
  /** mm of cut left beyond the cut's edge, at worst */
  left: number;
  /** mm: the narrowest width where the bit cannot go, or null when not measurable */
  width: number | null;
}

/** How far either side of an outline point is probed to learn which side is inside (mm). */
const PROBE = 1e-4;
/** Share of outline points whose inside side cannot be told before the answer is "unsure". */
const MAX_SKIPPED = 0.02;
/** A chord narrower than this is not reported as a width (mm). */
const MIN_WIDTH = 0.5;

interface Edge { a: Pt; b: Pt; len: number }
interface Sample { q: Pt; n: Pt }

function ringEdges(ring: Ring): Edge[] {
  return ring.pts.map((a, i) => {
    const b = ring.pts[(i + 1) % ring.pts.length];
    return { a, b, len: Math.hypot(b[0] - a[0], b[1] - a[1]) };
  });
}

/** The unit normal at q (on edge e) that points into the shape, or null if it cannot be told. */
function inwardNormal(rings: Ring[], q: Pt, e: Edge): Pt | null {
  if (e.len === 0) return null;
  const n: Pt = [-(e.b[1] - e.a[1]) / e.len, (e.b[0] - e.a[0]) / e.len];
  const forward = clearance(rings, [q[0] + PROBE * n[0], q[1] + PROBE * n[1]]) > 0;
  const back = clearance(rings, [q[0] - PROBE * n[0], q[1] - PROBE * n[1]]) > 0;
  if (forward === back) return null;
  return forward ? n : [-n[0], -n[1]];
}

/** Points along every edge, `h` apart, each with its inward normal; `skipped` counts the rest. */
function sampleOutline(rings: Ring[], edges: Edge[][], h: number): { samples: Sample[]; skipped: number; total: number } {
  const samples: Sample[] = [];
  let skipped = 0;
  let total = 0;
  for (const list of edges)
    for (const e of list) {
      if (e.len === 0) continue;
      const count = Math.max(1, Math.ceil(e.len / h));
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count;
        const q: Pt = [e.a[0] + t * (e.b[0] - e.a[0]), e.a[1] + t * (e.b[1] - e.a[1])];
        const n = inwardNormal(rings, q, e);
        total++;
        if (n) samples.push({ q, n });
        else skipped++;
      }
    }
  return { samples, skipped, total };
}

/** The centres on the sweep round vertex v, from normal n1 to normal n2 the short way. */
function arcCentres(v: Pt, n1: Pt, n2: Pt, r: number, h: number): Pt[] {
  const a1 = Math.atan2(n1[1], n1[0]);
  let turn = Math.atan2(n2[1], n2[0]) - a1;
  while (turn > Math.PI) turn -= 2 * Math.PI;
  while (turn < -Math.PI) turn += 2 * Math.PI;
  const steps = Math.max(1, Math.ceil((r * Math.abs(turn)) / h));
  const out: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = a1 + (turn * i) / steps;
    out.push([v[0] + r * Math.cos(a), v[1] + r * Math.sin(a)]);
  }
  return out;
}

/** The sweep centres round every vertex whose two edges both have an inward normal. */
function vertexCentres(edges: Edge[][], normals: (Pt | null)[][], r: number, h: number): Pt[] {
  const out: Pt[] = [];
  edges.forEach((list, k) =>
    list.forEach((e, i) => {
      const before = normals[k][(i - 1 + list.length) % list.length];
      const after = normals[k][i];
      if (before && after) out.push(...arcCentres(e.a, before, after, r, h));
    }),
  );
  return out;
}

/** Distance along the ray from q in direction n to the nearest outline edge, or Infinity. */
function rayHit(edges: Edge[][], q: Pt, n: Pt): number {
  let best = Infinity;
  for (const list of edges)
    for (const e of list) {
      const dx = e.b[0] - e.a[0];
      const dy = e.b[1] - e.a[1];
      const denom = n[0] * dy - n[1] * dx;
      if (Math.abs(denom) < 1e-12) continue;
      const wx = e.a[0] - q[0];
      const wy = e.a[1] - q[1];
      const t = (wx * dy - wy * dx) / denom;
      const s = (wx * n[1] - wy * n[0]) / denom;
      if (s >= 0 && s <= 1 && t > 1e-6 && t < best) best = t;
    }
  return best;
}

/** Is any part of the shape out of the bit's reach beyond what an ordinary inside corner leaves?
 * `reach` is the centre clearance R, as for `fitBit`. null: no. "unsure": could not decide (a
 * caller treats that as a problem). Every ring must be closed. */
export function unreached(rings: Ring[], reach: number, slack = 0.01): Unreached | "unsure" | null {
  const r = reach - slack;
  if (r <= 0) return null;
  const edges = rings.map(ringEdges);
  const perimeter = edges.reduce((sum, list) => sum + list.reduce((s, e) => s + e.len, 0), 0);
  const h = Math.max(0.1, perimeter / 4000);

  const { samples, skipped, total } = sampleOutline(rings, edges, h);
  if (skipped > MAX_SKIPPED * total) return "unsure";
  const normals = edges.map((list) => list.map((e) => inwardNormal(rings, [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2], e)));

  // A centre one step in from a point on a flattened curve is a hair under r clear (the next
  // chord is nearer), so a centre counts when it is within half the slack of r.
  const tolerance = Math.max(1e-9, slack / 2);
  const isValid = (c: Pt) => clearance(rings, c) >= r - tolerance;
  const centres: Pt[] = [];
  const reached: boolean[] = samples.map((s) => {
    const c: Pt = [s.q[0] + r * s.n[0], s.q[1] + r * s.n[1]];
    const ok = isValid(c);
    if (ok) centres.push(c);
    return ok;
  });
  for (const c of vertexCentres(edges, normals, r, h)) if (isValid(c)) centres.push(c);
  if (centres.length === 0) return "unsure";

  const threshold = (Math.SQRT2 - 1) * r + h + 0.05;
  let left = 0;
  let width = Infinity;
  samples.forEach((s, i) => {
    if (reached[i]) return;
    let nearest = Infinity;
    for (const c of centres) nearest = Math.min(nearest, (s.q[0] - c[0]) ** 2 + (s.q[1] - c[1]) ** 2);
    const g = Math.sqrt(nearest) - r;
    if (g <= threshold) return;
    left = Math.max(left, g);
    width = Math.min(width, rayHit(edges, s.q, s.n));
  });
  if (left === 0) return null;
  return { left, width: width >= MIN_WIDTH && width < Infinity ? width : null };
}

// Issue #78: a board's own sizes, and giving it another one without scaling it. Pure geometry:
// no host, no DOM; unit-tested on the real kernel in resize.test.ts.
//
// Scale stretches everything, so a tenon on a longer rail comes out longer too. Here the board
// is cut across in a place where every edge that crosses runs straight along the direction
// that changes, and everything past the cut moves as one: the faces along the board stretch,
// and what lies on either side of the cut (dados, tenons, holes, mitres) keeps its shape.
import type { FaceInfo, PartBox, V3 } from "../kernel/types";
import { add, cross, dot, len, mul, sub, unit } from "./draw";

/** A board's box: its directions (unit, in the order its sizes are read and typed: length,
 * width, and for a solid thickness) and how far it reaches along each. The end at `lo` is the
 * one that stays. */
export interface Board {
  axes: V3[];
  lo: number[];
  hi: number[];
}

/** A shape's corners and the edges between them (indices into `points`). */
export interface Wire {
  points: V3[];
  edges: { ends: [number, number]; /** A segment of something round ({@link isFacet}). */ round: boolean }[];
}

/** Two directions this close (the sine of the angle between them) are one. */
const PARALLEL = 1e-9;
/** An edge that drifts sideways by no more than this runs along (the kernel's planarity, 1 µm);
 * corners this close along a direction are at one place on it. */
const DRIFT = 1e-6;
/** The kernel's merge distance, 0.01 mm: nothing shorter is an edge. */
export const LEAST = 1e-5;

const WORLD: V3[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

const parallel = (a: V3, b: V3) => len(cross(a, b)) <= PARALLEL;
const square = (a: V3, b: V3) => Math.abs(dot(a, b)) <= PARALLEL;

export const sizesOf = (b: Board): number[] => b.axes.map((_, k) => b.hi[k] - b.lo[k]);

/** Face directions, either sense, with their area, largest first (equal ones in face order);
 * none when there are more than `most`, found without comparing every face with every other. */
function directions(faces: FaceInfo[], most = Infinity): { dir: V3; area: number }[] {
  const out: { dir: V3; area: number }[] = [];
  for (const f of faces) {
    const d = unit(f.normal);
    const had = out.find((x) => parallel(x.dir, d));
    if (had) had.area += Math.abs(f.area);
    else if (out.push({ dir: d, area: Math.abs(f.area) }) > most) return [];
  }
  return out.sort((a, b) => b.area - a.area);
}

function reach(points: V3[], a: V3): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of points) {
    const t = dot(p, a);
    lo = Math.min(lo, t);
    hi = Math.max(hi, t);
  }
  return [lo, hi];
}

export function boardAlong(axes: V3[], points: V3[]): Board {
  const r = axes.map((a) => reach(points, a));
  return { axes, lo: r.map((x) => x[0]), hi: r.map((x) => x[1]) };
}

/**
 * The box of a solid whose faces all lie along three directions square to each other (boards,
 * dados, rabbets, tenons), which is how the cut list measures one (crates/kernel/src/cutlist.rs
 * `min_box`): its outermost faces along each, so the faces alone say it. Null for any other
 * solid: a taper, a mitre, a round.
 */
export function boxOfFaces(faces: FaceInfo[]): Board | null {
  const dirs = directions(faces, 3);
  if (dirs.length !== 3) return null;
  const axes = dirs.map(({ dir }) => WORLD.find((w) => parallel(w, dir)) ?? dir);
  if (!square(axes[0], axes[1]) || !square(axes[0], axes[2]) || !square(axes[1], axes[2])) return null;
  const r = axes.map((a) =>
    reach(
      faces.filter((f) => parallel(unit(f.normal), a)).map((f) => f.centroid),
      a,
    ),
  );
  return { axes, lo: r.map((x) => x[0]), hi: r.map((x) => x[1]) };
}

/** The box the cut list gives a part. */
export function boxOfPart(p: PartBox): Board {
  const mid = p.axes.map((a) => dot(p.center, a));
  return { axes: [...p.axes], lo: mid.map((m, k) => m - p.size[k] / 2), hi: mid.map((m, k) => m + p.size[k] / 2) };
}

/** The box of a shaped solid the cut list has no row for (one piece of a glue-up): along its
 * largest face direction, the largest one square to that, and the one square to both. */
export function boxOfShape(faces: FaceInfo[], points: V3[]): Board | null {
  const dirs = directions(faces).map((d) => d.dir);
  const a = dirs[0];
  const b = dirs.find((d) => a && square(d, a));
  return a && b ? boardAlong([a, b, unit(cross(a, b))], points) : null;
}

/** The most edge directions tried for a flat shape's box. */
const MAX_TRIED = 64;

/** A flat shape's box in its plane: the smallest rectangle round it with a side along one of
 * its edges, the direction with the most edge length first. */
export function flatBox(w: Wire, normal: V3): Board | null {
  const dirs: { dir: V3; length: number }[] = [];
  for (const { ends: [i, j] } of w.edges) {
    const e = sub(w.points[j], w.points[i]);
    const l = len(e);
    if (!(l > 0)) continue;
    const d = mul(e, 1 / l);
    const had = dirs.find((x) => parallel(x.dir, d) || Math.abs(dot(x.dir, d)) <= PARALLEL);
    if (had) had.length += l;
    else dirs.push({ dir: d, length: l });
  }
  dirs.sort((a, b) => b.length - a.length);
  let best: { board: Board; area: number } | null = null;
  for (const { dir } of dirs.slice(0, MAX_TRIED)) {
    const a = WORLD.find((x) => parallel(x, dir)) ?? dir;
    const c = unit(cross(normal, a));
    const board = boardAlong([a, WORLD.find((x) => parallel(x, c)) ?? c], w.points);
    const [l, k] = sizesOf(board);
    if (!best || l * k < best.area * (1 - 1e-9)) best = { board, area: l * k };
  }
  return best?.board ?? null;
}

/**
 * The board as its own frame counts it, longest first. `linear`: the frame's map into the
 * world, in rows (the placement of the group or component a solid is in); none for a solid in
 * the model itself, whose frame is the model.
 *
 * Each direction runs toward plus along the axis of that frame it is nearest to (the first on
 * a tie), so the end that stays (`lo`) is the one nearer the origin there, and the same end on
 * every copy of a component however the copy is turned or mirrored. Sizes that are equal go in
 * the order of those axes, so they too are the same on every copy.
 */
export function ownWay(b: Board, linear?: [V3, V3, V3] | null): Board {
  const inverse = linear ? invert(linear) : null;
  const sides = b.axes.map((a, k) => {
    const own = unit(inverse ? [dot(inverse[0], a), dot(inverse[1], a), dot(inverse[2], a)] : a);
    const big = Math.max(...own.map(Math.abs));
    const nearest = own.findIndex((x) => Math.abs(x) >= big - PARALLEL);
    const [lo, hi] = [b.lo[k], b.hi[k]];
    return own[nearest] < 0 ? { nearest, axis: [0 - a[0], 0 - a[1], 0 - a[2]] as V3, lo: -hi, hi: -lo } : { nearest, axis: a, lo, hi };
  });
  sides.sort((p, q) => {
    const d = q.hi - q.lo - (p.hi - p.lo);
    return Math.abs(d) > DRIFT ? d : p.nearest - q.nearest;
  });
  return { axes: sides.map((s) => s.axis), lo: sides.map((s) => s.lo), hi: sides.map((s) => s.hi) };
}

/** The inverse of a linear map (rows in, rows out); null when it flattens. */
function invert([a, b, c]: [V3, V3, V3]): [V3, V3, V3] | null {
  const [x, y, z] = [cross(b, c), cross(c, a), cross(a, b)];
  const det = dot(a, x);
  if (!(Math.abs(det) > 1e-12)) return null;
  const row = (k: number): V3 => [x[k] / det, y[k] / det, z[k] / det];
  return [row(0), row(1), row(2)];
}

function inOrder(b: Board, order: number[]): Board {
  return { axes: order.map((k) => b.axes[k]), lo: order.map((k) => b.lo[k]), hi: order.map((k) => b.hi[k]) };
}

/** `b` with its directions in the order `axes` has them, or null when they are not the same
 * ones (the board was turned). */
export function orderedAs(b: Board, axes: V3[]): Board | null {
  const order = axes.map((a) => b.axes.findIndex((x) => parallel(x, a)));
  return order.length === b.axes.length && !order.includes(-1) && new Set(order).size === order.length ? inOrder(b, order) : null;
}

/**
 * Edge `b` to `c`, between its neighbours `a` to `b` and `c` to `d` in a ring, is a segment of
 * something round: the ring turns the same way at both its ends, by 30 degrees or less, and it
 * is no longer than its neighbours by half. A circle has such segments that run exactly along
 * a direction; cut there, a dowel would get flat sides. The long side of a board with rounded
 * edges is far longer than the segments beside it.
 */
function isFacet(a: V3, b: V3, c: V3, d: V3): boolean {
  const [p, e, n] = [sub(b, a), sub(c, b), sub(d, c)];
  const [lp, le, ln] = [len(p), len(e), len(n)];
  if (le > 1.5 * Math.min(lp, ln)) return false;
  const [s, t] = [cross(p, e), cross(e, n)];
  const gentle = (turn: V3, along: number, l: number) => along > 0 && len(turn) > PARALLEL * l && len(turn) <= (0.5 + 1e-6) * l;
  return dot(s, t) > 0 && gentle(s, dot(p, e), lp * le) && gentle(t, dot(e, n), le * ln);
}

/** The corners and edges of some rings (each shared corner once: a solid's faces and a
 * region's rings name a corner by the very same numbers). */
export function wireOf(rings: V3[][]): Wire {
  const at = new Map<string, number>();
  const points: V3[] = [];
  const edges = new Map<string, Wire["edges"][number]>();
  for (const ring of rings) {
    const ids = ring.map((p) => {
      const key = p.join();
      let k = at.get(key);
      if (k === undefined) {
        at.set(key, (k = points.length));
        points.push(p);
      }
      return k;
    });
    ids.forEach((i, n) => {
      const m = ids.length;
      const j = ids[(n + 1) % m];
      if (i === j) return;
      const key = i < j ? `${i},${j}` : `${j},${i}`;
      const round = isFacet(ring[(n + m - 1) % m], ring[n], ring[(n + 1) % m], ring[(n + 2) % m]);
      edges.set(key, { ends: [i, j], round: round || !!edges.get(key)?.round });
    });
  }
  return { points, edges: [...edges.values()] };
}

/**
 * Where a shape can be cut across `a`: the longest stretch along it with no corner in it, where
 * every edge that crosses runs straight along `a`. Of stretches as long as each other, the one
 * farthest from the end that stays, so that a dado in the middle keeps its place. Null when
 * there is none: something sloped or curved crosses everywhere.
 */
export function cutAcross(w: Wire, a: V3): { at: number; room: number } | null {
  const t = w.points.map((p) => dot(p, a));
  const stops = [...t].sort((x, y) => x - y);
  const gaps: [number, number][] = [];
  for (let k = 1; k < stops.length; k++) if (stops[k] - stops[k - 1] > DRIFT) gaps.push([stops[k - 1], stops[k]]);
  const sloped = w.edges
    .filter(({ ends: [i, j], round }) => {
      const e = sub(w.points[j], w.points[i]);
      return Math.abs(t[j] - t[i]) > DRIFT && (round || len(sub(e, mul(a, t[j] - t[i]))) > DRIFT);
    })
    .map(({ ends: [i, j] }) => [Math.min(t[i], t[j]), Math.max(t[i], t[j])]);
  let best: [number, number] | null = null;
  for (const g of gaps) {
    const mid = (g[0] + g[1]) / 2;
    if (sloped.some(([lo, hi]) => lo < mid && mid < hi)) continue;
    if (!best || g[1] - g[0] >= best[1] - best[0] - DRIFT) best = g;
  }
  return best && { at: (best[0] + best[1]) / 2, room: best[1] - best[0] };
}

/** One move of a resize: the corners past the cut, and how they move. */
export interface Shift {
  points: V3[];
  by: V3;
  /** A point (as it was before this move) lies past the cut. */
  past: (p: V3) => boolean;
}

export type Resize =
  | { ok: true; shifts: Shift[] }
  /** Which size (its place in the order) is refused: `sloped`, no place to cut; `joints`, no
   * room, with the size it must stay above. */
  | { ok: false; why: "sloped"; size: number }
  | { ok: false; why: "joints"; size: number; above: number };

/** The moves that give `w` the sizes `want` along `axes` (null: as it is). */
export function resize(w: Wire, axes: V3[], want: (number | null)[]): Resize {
  let points = w.points;
  const shifts: Shift[] = [];
  for (let k = 0; k < axes.length; k++) {
    const to = want[k];
    if (to === null || to === undefined) continue;
    const a = axes[k];
    const [lo, hi] = reach(points, a);
    const by = to - (hi - lo);
    if (Math.abs(by) <= 1e-12) continue;
    const cut = cutAcross({ points, edges: w.edges }, a);
    if (!cut) return { ok: false, why: "sloped", size: k };
    if (cut.room + by <= LEAST) return { ok: false, why: "joints", size: k, above: hi - lo - cut.room };
    const step = mul(a, by);
    const past = (p: V3) => dot(p, a) > cut.at;
    shifts.push({ points: points.filter(past), by: step, past });
    points = points.map((p) => (past(p) ? add(p, step) : p));
  }
  return { ok: true, shifts };
}

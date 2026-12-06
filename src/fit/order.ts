// An order of straight moves that takes a cabinet apart, or says which parts are locked in, from the
// meshes alone (src/fit/pieces.ts, src/fit/runs.ts). A unit is a list of pieces that move as one.
// Nothing here draws or moves a part.
import { pieceBounds, pieceRuns, type Piece } from "./pieces";

export type Way = { axis: 0 | 1 | 2; sign: 1 | -1 };
/** The six ways out, in the order tried: out the front, up, left, right, out the back, down. */
export const WAYS: Way[] = [
  { axis: 1, sign: -1 },
  { axis: 2, sign: 1 },
  { axis: 0, sign: -1 },
  { axis: 0, sign: 1 },
  { axis: 1, sign: 1 },
  { axis: 2, sign: -1 },
];
export interface Unit {
  name: string;
  pieces: Piece[];
}
export interface Move {
  unit: string;
  ways: Way[];
}
export interface Order {
  rounds: Move[][];
  locked: string[];
}

/** A tolerance, not a cut number: wood that stands ahead by no more than this does not block a way. */
const TOL = 2e-6;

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

/** How far b's wood stands ahead of a's on the worst line along the way. More than 2e-6 m: a cannot leave that way while b is there. */
export function blocks(a: Piece, b: Piece, way: Way): number {
  const k = way.axis;
  const sign = way.sign;
  const A = pieceBounds(a);
  const B = pieceBounds(b);
  const u = ((k + 1) % 3) as 0 | 1 | 2;
  const v = ((k + 2) % 3) as 0 | 1 | 2;
  const ulo = Math.max(A.lo[u], B.lo[u]);
  const uhi = Math.min(A.hi[u], B.hi[u]);
  const vlo = Math.max(A.lo[v], B.lo[v]);
  const vhi = Math.min(A.hi[v], B.hi[v]);
  if (uhi - ulo <= 1e-6 || vhi - vlo <= 1e-6) return 0;
  if (sign > 0 ? B.hi[k] <= A.lo[k] + 1e-6 : B.lo[k] >= A.hi[k] - 1e-6) return 0;
  const us = gridOf(a, b, u, ulo, uhi);
  const vs = gridOf(a, b, v, vlo, vhi);
  let worst = 0;
  for (let i = 0; i + 1 < us.length; i++) {
    for (let j = 0; j + 1 < vs.length; j++) {
      const pu = (us[i] + us[i + 1]) / 2;
      const pv = (vs[j] + vs[j + 1]) / 2;
      const ra = pieceRuns(a, k, pu, pv);
      if (!ra.length) continue;
      const rb = pieceRuns(b, k, pu, pv);
      if (!rb.length) continue;
      const over = sign > 0 ? rb[rb.length - 1][1] - ra[0][0] : ra[ra.length - 1][1] - rb[0][0];
      if (over > worst) worst = over;
    }
  }
  return worst;
}

/**
 * Rounds of units that can each leave by a straight move while the others of the round are still
 * there. Each round takes every unit that can leave by at least one way; the last unit left is a
 * round of its own with no ways. If a round finds no unit, `locked` names the units left.
 */
export function takeApart(units: Unit[]): Order {
  let left = [...units];
  const rounds: Move[][] = [];
  while (left.length > 1) {
    const round: { unit: Unit; ways: Way[] }[] = [];
    for (const u of left) {
      const others = left.filter((o) => o !== u).flatMap((o) => o.pieces);
      const ways = WAYS.filter((w) => u.pieces.every((p) => others.every((q) => blocks(p, q, w) <= TOL)));
      if (ways.length) round.push({ unit: u, ways });
    }
    if (!round.length) return { rounds, locked: left.map((u) => u.name) };
    rounds.push(round.map((m) => ({ unit: m.unit.name, ways: m.ways })));
    const gone = new Set(round.map((m) => m.unit));
    left = left.filter((u) => !gone.has(u));
  }
  if (left.length) rounds.push([{ unit: left[0].name, ways: [] }]);
  return { rounds, locked: [] };
}

export interface Step {
  piece: string;
  /** The way out the piece was taken by: it comes in from that side, moving against it. */
  from: Way;
}

/** Ways out, in the order tried: front, back, right, up, down, left. */
const OUT: Way[] = [
  { axis: 1, sign: -1 },
  { axis: 1, sign: 1 },
  { axis: 0, sign: 1 },
  { axis: 2, sign: 1 },
  { axis: 2, sign: -1 },
  { axis: 0, sign: -1 },
];

/**
 * One part at a time: with the base kept, take one piece off at a time, then read the list in reverse.
 * At each turn the first way out by which any piece can leave is tried, and the piece latest in
 * `pieces` that can leave by it is taken. A piece that never can leave is `locked`.
 */
export function buildOrder(pieces: Piece[], base: Piece): { steps: Step[]; locked: string[] } {
  let left = pieces.filter((p) => p !== base);
  const taken: Step[] = [];
  while (left.length) {
    let hit: { piece: Piece; from: Way } | null = null;
    for (const way of OUT) {
      for (const p of [...left].reverse()) {
        if ([base, ...left].every((q) => q === p || blocks(p, q, way) <= TOL)) {
          hit = { piece: p, from: way };
          break;
        }
      }
      if (hit) break;
    }
    if (!hit) return { steps: taken.reverse(), locked: left.map((p) => p.name) };
    taken.push({ piece: hit.piece.name, from: hit.from });
    const gone = hit.piece;
    left = left.filter((p) => p !== gone);
  }
  return { steps: taken.reverse(), locked: [] };
}

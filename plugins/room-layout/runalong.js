// @ts-check
// A run along a whole wall in one step: any room wall, or either face of a half or invisible wall. It stops at what
// it would cross: a door or walkway (and, for uppers, a window), a run already on the same face, and another face's
// run whose floor strip (or wall strip, for uppers) it would overlap at a corner. What is left in pieces of at least
// 9 in each becomes a run. Pure.
import { face, halfOf, MIN_RUN, nextRunId, project, runRect, spansLeft, TOL } from "./room.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").Run} Run */
/** @typedef {import("./room.js").V2} V2 */

/** A polygon cut to the band `d0 <= d <= d1` of its second coordinate. @param {V2[]} poly @param {number} d0 @param {number} d1 @returns {V2[]} */
function band(poly, d0, d1) {
  /** @param {V2[]} p @param {boolean} keepAbove @param {number} at @returns {V2[]} */
  const cut = (p, keepAbove, at) => {
    /** @type {V2[]} */
    const out = [];
    p.forEach((a, i) => {
      const b = p[(i + 1) % p.length];
      const ina = keepAbove ? a[1] >= at : a[1] <= at;
      const inb = keepAbove ? b[1] >= at : b[1] <= at;
      if (ina) out.push(a);
      if (ina !== inb) out.push([a[0] + ((at - a[1]) / (b[1] - a[1])) * (b[0] - a[0]), at]);
    });
    return out;
  };
  return cut(cut(poly, true, d0), false, d1);
}

/** Whether two runs share space: base and tall share the floor, wall and tall the wall above. @param {Run["kind"]} a @param {Run["kind"]} b */
const shares = (a, b) => a === b || a === "tall" || b === "tall";

/** The spans of a face (from its first point, metres) a new run of `sz`'s depth could take: the face's length less what it
 * would cross. @param {Room} room @param {import("./room.js").WallKey} key @param {Run["kind"]} kind @param {{ depth: number, height: number, bottom: number }} sz @returns {[number, number][]} */
export function freeAlong(room, key, kind, sz) {
  const g = face(room, key);
  const top = sz.bottom + sz.height;
  /** @type {[number, number][]} */
  const cut = [];
  for (const o of room.openings) if (o.wall === key && (kind === "wall" ? o.sill < top - TOL && o.head > sz.bottom + TOL : o.kind !== "window")) cut.push([o.from, o.to]);
  for (const x of room.runs) {
    if (!shares(kind, x.kind)) continue;
    if (x.wall === key) cut.push([x.from, x.to]);
    else {
      // The other run's rectangle in this face's terms (s along it, d into the room): the part within this run's depth is taken.
      const poly = band(runRect(room, x).map((p) => { const q = project(g, p); return /** @type {V2} */ ([q.s, q.d]); }), 0, sz.depth);
      const area = Math.abs(poly.reduce((s, p, i) => s + p[0] * poly[(i + 1) % poly.length][1] - poly[(i + 1) % poly.length][0] * p[1], 0)) / 2;
      if (poly.length >= 3 && area > TOL * TOL) cut.push([Math.min(...poly.map((p) => p[0])), Math.max(...poly.map((p) => p[0]))]);
    }
  }
  return spansLeft(g.len, cut).filter(([a, b]) => b - a >= MIN_RUN - TOL);
}

/** The runs along `key`, one per free piece, lettered after the room's own. `why` says what is wrong when there are none.
 * @param {Room} room @param {import("./room.js").WallKey} key @param {Run["kind"]} kind @param {{ depth: number, height: number, bottom: number }} sz
 * @returns {{ runs: Run[], why: string }} */
export function runsAlong(room, key, kind, sz) {
  const h = halfOf(room, key);
  if (kind === "wall" && (h || typeof key !== "number")) return { runs: [], why: "Uppers hang on a full wall, not on a half or invisible wall." };
  const spans = freeAlong(room, key, kind, sz);
  /** @type {Run[]} */
  const all = [...room.runs];
  const runs = spans.map(([from, to]) => {
    /** @type {Run} */
    const r = { id: nextRunId(all), wall: key, from, to, kind, depth: sz.depth, height: sz.height, bottom: kind === "wall" ? sz.bottom : 0 };
    all.push(r);
    return r;
  });
  return { runs, why: runs.length ? "" : "Nothing is free along it: runs, doors or windows take all of it." };
}

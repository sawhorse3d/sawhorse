// @ts-check
import { fillPlan, fillStart } from "./fillrun.js";
import { membership, runEnds, TOL, uppersOver } from "./room.js";

/** @typedef {import("./fillrun.js").Offer} Offer */
/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").Cab} Cab */
/** @typedef {import("./room.js").Run} Run */
/** @typedef {{ r: Run, a: number, b: number, left: boolean, right: boolean, where: string, length: number }} Target */
/** @typedef {{ bottom: number, depth: number, height: number }} Sizes */

/** Prefer an even division near the shop's 30 inch starting width. Only ranks
 * already validated choices. The drawing and the planner supply every dimension.
 * @param {Offer[]} offers */
export function suggested(offers) {
  const score = (/** @type {Offer} */ o) => Math.abs(o.width - 30 * 0.0254);
  return offers.slice().sort((a, b) => score(a) - score(b))[0];
}

/** @param {Offer} o */
const widths = (o) => o.widths ?? /** @type {number[]} */ (Array(o.count).fill(o.width));
/** @param {Offer} a @param {Offer} b */
export const matches = (a, b) => a.count === b.count && widths(a).every((w, i) => Math.abs(w - widths(b)[i]) < 1e-6);

/** The measured stretch before scribe allowances, from the left facing the wall.
 * @param {Target} t @param {number} scribe */
const edge = (t, scribe) => t.a - (t.left ? scribe : 0);

/** Keep a gap local to its row. No partial match across a window, tall cabinet or other upper.
 * @param {Room} room @param {Target} t @param {Sizes} sizes @param {number} scribe */
export function above(room, t, sizes, scribe) {
  const r = t.r;
  const start = edge(t, scribe);
  const from = runEnds(room, r).forward ? r.from + start : r.to - start - t.length;
  const span = { ...r, from, to: from + t.length };
  const [wall] = uppersOver(room, [span], sizes);
  return wall && Math.abs(wall.to - wall.from - t.length) < TOL ? wall : null;
}

/** Match the occupied edges again before offering to copy a previously built row.
 * @param {Room} room @param {Cab[]} cabs @param {Target} t @param {Offer} offer */
export function stillThere(room, cabs, t, offer) {
  const r = room.runs.find((x) => x.id === t.r.id);
  if (!r || r.wall !== t.r.wall || r.kind !== "base" || Math.abs(r.from - t.r.from) > TOL || Math.abs(r.to - t.r.to) > TOL) return false;
  const row = membership(room, cabs).byRun.get(r.id) ?? [];
  const ws = widths(offer);
  let at = fillStart(t, ws.reduce((s, w) => s + w, 0));
  return ws.every((w) => {
    const found = row.some((m) => Math.abs(m.t0 - at) < TOL && Math.abs(m.t1 - at - w) < TOL);
    at += w;
    return found;
  });
}

/** @param {Room} room @param {Target} t @param {Run} upper @param {Offer} offer @param {Cab[]} cabs @param {number} scribe @param {boolean} replace */
export function wallPlan(room, t, upper, offer, cabs, scribe, replace) {
  const r = replace ? { ...upper, id: t.r.id } : upper;
  const next = { ...room, runs: replace ? room.runs.map((x) => x.id === r.id ? r : x) : [...room.runs, r] };
  const total = widths(offer).reduce((s, w) => s + w, 0);
  const a = fillStart(t, total) - edge(t, scribe);
  const plan = fillPlan(next, r, offer, cabs, { a, b: a + total });
  return { ...plan, next, run: r };
}

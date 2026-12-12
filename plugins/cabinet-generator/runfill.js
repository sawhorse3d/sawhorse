// @ts-check
// Space left over on a run: the gap between an end of a row of cabinets (counting what stands
// beside the end cabinet: its end panel, filler, opening) and the nearest thing along the run on
// that side, the run strip's end or another cabinet's box that stands in the way. Pure; main.js
// reads the model and calls these. The run is the Room layout plugin's: a strip named `Run A`
// (plugins/room-layout/README.md "What it makes"), a thin prism on the floor (base and tall runs)
// or on the wall's face (wall runs), its sides square to the wall.
//
// Boxes are in the row's axes: x along the row from its first cabinet's left side, y from that
// cabinet's carcass front (its backs at the largest y, on the wall), z up in the model.
import { apply, invert, reach, rowLayout, TOUCH } from "./row.js";
import { frontProud } from "./trim.js";

const IN = 0.0254;
/** How far in front of the wall a cabinet's back may stand and still be on its run (room.js ON_WALL). */
const ON_WALL = 1.5 * IN;
/** Base and tall runs take cabinets standing below this, wall runs ones above it (room.js bandTakes). */
const BAND = 12 * IN;

/** @typedef {import("./row.js").Cab} Cab */
/** @typedef {import("./row.js").Frame} Frame */
/** @typedef {{ x0: number, x1: number, y0: number, y1: number, z0: number, z1: number }} Box */
/** @typedef {{ name: string } & Box} RunBox */

const lap = (/** @type {number} */ a0, /** @type {number} */ a1, /** @type {number} */ b0, /** @type {number} */ b1) => Math.min(a1, b1) - Math.max(a0, b0);

/** A cabinet's box in the row's axes (`inv` is the first cabinet's world inverted), z in the model;
 * `pieces`: the width of what stands beside its sides counts (an end panel, a filler, an opening);
 * `proud`: how far its fronts stand in front of its carcass (trim.js frontProud), which counts too
 * for a cabinet in the way: a filler strip that butts its door face has no space left to fill.
 * @param {Frame} inv @param {Cab} c @param {boolean} [pieces] @param {number} [proud] @param {boolean} [localZ] use cabinet-relative heights for door checks @returns {Box} */
export function boxOf(inv, c, pieces = false, proud = 0, localZ = false) {
  const xs = [-(pieces ? reach(c, "left") : 0), c.width + (pieces ? reach(c, "right") : 0)];
  const pts = xs.flatMap((x) => [-proud, c.depth].flatMap((y) => [0, c.height].map((z) => apply(c.world, [x, y, z]))));
  const q = pts.map((p) => localZ ? apply(inv, p) : [...apply(inv, p).slice(0, 2), p[2]]);
  const r = (/** @type {number} */ k) => [Math.min(...q.map((p) => p[k])), Math.max(...q.map((p) => p[k]))];
  return { x0: r(0)[0], x1: r(0)[1], y0: r(1)[0], y1: r(1)[1], z0: r(2)[0], z1: r(2)[1] };
}

/**
 * The run strip's box in the row's axes, from its solid (`min`, `max` in the model) and its faces
 * (each face's centroid and outward normal, in the model), or null when it is not a prism with
 * sides square to the row, or is not as expected (a normal that points inward, or sides missing).
 * @param {{ min: number[], max: number[] }} solid @param {{ normal: number[], centroid: number[] }[]} faces @param {Frame} world the first cabinet's
 * @returns {Box | null}
 */
export function stripBox(solid, faces, world) {
  const col = (/** @type {number} */ k) => world.linear.map((r) => r[k]);
  const dot = (/** @type {number[]} */ a, /** @type {number[]} */ b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const ex = col(0);
  const ey = col(1);
  /** @type {Record<string, number[]>} */
  const at = { x0: [], x1: [], y0: [], y1: [] };
  for (const f of faces) {
    if (Math.abs(f.normal[2]) > 1e-6) continue;
    const p = f.centroid.map((v, k) => v - world.translation[k]);
    const [nx, ny] = [dot(f.normal, ex), dot(f.normal, ey)];
    const key = nx > 1 - 1e-6 ? "x1" : nx < -1 + 1e-6 ? "x0" : ny > 1 - 1e-6 ? "y1" : ny < -1 + 1e-6 ? "y0" : null;
    if (!key) return null;
    at[key].push(dot(p, key[0] === "x" ? ex : ey));
  }
  if (Object.values(at).some((v) => !v.length)) return null;
  const box = { x0: Math.min(...at.x0), x1: Math.max(...at.x1), y0: Math.min(...at.y0), y1: Math.max(...at.y1), z0: solid.min[2], z1: solid.max[2] };
  return box.x1 > box.x0 + TOUCH && box.y1 > box.y0 + TOUCH ? box : null;
}

/** The run a row stands on, if any: every cabinet's back on the run's wall or up to 1 1/2 in in
 * front of it (never in it), at the run's height (a floor strip takes cabinets standing below
 * 12 in, a wall strip ones above), and the row overlapping it along its length; the one it
 * overlaps most when several do. @param {Cab[]} row @param {RunBox[]} runs @returns {RunBox | null} */
export function runUnder(row, runs) {
  const inv = invert(row[0].world);
  const boxes = row.map((c) => boxOf(inv, c));
  const { items } = rowLayout(row);
  const [x0, x1] = [Math.min(...items.map((i) => i.x0)), Math.max(...items.map((i) => i.x1))];
  /** @type {RunBox | null} */
  let best = null;
  let most = TOUCH;
  for (const r of runs) {
    const floor = r.z0 <= TOUCH;
    const ok = boxes.every((b) => r.y1 - b.y1 >= -TOUCH && r.y1 - b.y1 <= ON_WALL + TOUCH && (floor ? b.z0 <= BAND + TOUCH : b.z0 > BAND));
    const over = lap(x0, x1, r.x0, r.x1);
    if (ok && over > most) {
      most = over;
      best = r;
    }
  }
  return best;
}

/**
 * A room appliance's box (a placeholder solid in the model, `min` and `max`) in the row's axes, named as the room
 * names it: what stands in a run's way, the same as a cabinet beside the row. @param {Frame} world the first cabinet's
 * @param {{ min: number[], max: number[] }} s @param {string} name @param {boolean} [localZ] use cabinet-relative heights for door checks @returns {RunBox & { name: string }}
 */
export function solidBlocker(world, s, name, localZ = false) {
  const inv = invert(world);
  const pts = /** @type {[number, number, number][]} */ ([0, 1].flatMap((i) => [0, 1].flatMap((j) => [0, 1].map((k) => [i ? s.max[0] : s.min[0], j ? s.max[1] : s.min[1], k ? s.max[2] : s.min[2]]))));
  const q = pts.map((p) => localZ ? apply(inv, p) : [...apply(inv, p).slice(0, 2), p[2]]);
  const r = (/** @type {number} */ k) => [Math.min(...q.map((p) => p[k])), Math.max(...q.map((p) => p[k]))];
  return { name, x0: r(0)[0], x1: r(0)[1], y0: r(1)[0], y1: r(1)[1], z0: r(2)[0], z1: r(2)[1] };
}

/**
 * What is left over at each end of a row on a run: the row's end (past its end panel, filler or
 * opening) to the nearest of the run strip's end and the boxes of the other cabinets that stand
 * in its way (overlapping the row's band in front and in height, beyond the end: a cabinet
 * round a corner, another row; what stands beside them counts, and so do their doors and drawer
 * fronts when their settings are given), and the room's appliance boxes (`blockers`, `solidBlocker`).
 * `gap` is 0 or more; under half a millimetre it is 0.
 * `stop` names what stops it: the run, or the cabinet.
 * @param {Cab[]} row @param {RunBox} run @param {(Cab & { sizes?: import("./cabinet.js").Sizes })[]} others @param {(RunBox & { name: string })[]} [blockers]
 * @returns {{ left: { gap: number, stop: string }, right: { gap: number, stop: string }, x0: number, x1: number }}
 */
export function runGaps(row, run, others, blockers = []) {
  const inv = invert(row[0].world);
  const { items } = rowLayout(row);
  const [x0, x1] = [Math.min(...items.map((i) => i.x0)), Math.max(...items.map((i) => i.x1))];
  const boxes = row.map((c) => boxOf(inv, c));
  const band = { y0: Math.min(...boxes.map((b) => b.y0)), y1: Math.max(...boxes.map((b) => b.y1)), z0: Math.min(...boxes.map((b) => b.z0)), z1: Math.max(...boxes.map((b) => b.z1)) };
  let right = { at: run.x1, stop: run.name };
  let left = { at: run.x0, stop: run.name };
  for (const o of others) {
    const b = boxOf(inv, o, true, o.sizes ? frontProud(o.sizes) : 0);
    if (!(lap(b.y0, b.y1, band.y0, band.y1) > TOUCH && lap(b.z0, b.z1, band.z0, band.z1) > TOUCH)) continue;
    if (b.x1 > x1 + TOUCH && b.x0 < right.at) right = { at: b.x0, stop: o.name };
    if (b.x0 < x0 - TOUCH && b.x1 > left.at) left = { at: b.x1, stop: o.name };
  }
  for (const b of blockers) {
    if (!(lap(b.y0, b.y1, band.y0, band.y1) > TOUCH && lap(b.z0, b.z1, band.z0, band.z1) > TOUCH)) continue;
    if (b.x1 > x1 + TOUCH && b.x0 < right.at) right = { at: b.x0, stop: b.name };
    if (b.x0 < x0 - TOUCH && b.x1 > left.at) left = { at: b.x1, stop: b.name };
  }
  const gap = (/** @type {number} */ g) => (g >= TOUCH - 1e-9 ? g : 0);
  return { left: { gap: gap(x0 - left.at), stop: left.stop }, right: { gap: gap(right.at - x1), stop: right.stop }, x0, x1 };
}

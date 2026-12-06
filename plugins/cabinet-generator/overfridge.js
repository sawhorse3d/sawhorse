// @ts-check
// A cabinet over a refrigerator, between the cabinets either side of it. Pure (no app calls): main.js reads the model
// (the refrigerator's solids, the cabinets of ours) and passes the numbers here. Metres, along the wall (x, across, from
// the left) and up (z). The refrigerator's side and above clearances are the room plugin's refrigerator figures
// (plugins/room-layout/appliancekinds.js, 0.5 in each side and 1 in above): starting values, copied here because one plugin
// cannot read another's.
import { TOUCH } from "./row.js";

const IN = 0.0254;
/** The room plugin's starting clearances for a refrigerator: each side, and above it. */
export const FRIDGE_SIDE = 0.5 * IN;
export const FRIDGE_ABOVE = 1 * IN;

/** A cabinet that may stand beside the new one: its two faces along the wall (`from` its left face, `to` its right
 * face), its back (`back`, the wall line) and its height's span up the wall (`z0`..`z1`).
 * @typedef {{ name: string, from: number, to: number, back: number, z0: number, z1: number }} Beside */

/** The space over a refrigerator: the new cabinet's inner faces along the wall, its bottom and height.
 * The cabinets beside it are the nearest ones in the refrigerator's side space that reach up into the new cabinet's
 * height; with none, the refrigerator's box plus its side clearance is the edge (`left`/`right` null: no cabinet there).
 * @param {{ left: number, right: number, top: number, upperTop: number, side?: number, above?: number, beside: Beside[], fmt?: (m: number) => string }} p  `fmt` writes a length with the document's unit (none: eighths of an inch)
 * @returns {{ error: string } | { x0: number, x1: number, width: number, z0: number, height: number, left: Beside | null, right: Beside | null }}
 */
export function overFridgeSpace(p) {
  const side = p.side ?? FRIDGE_SIDE;
  const above = p.above ?? FRIDGE_ABOVE;
  const z0 = p.top + above;
  const fmt = p.fmt ?? ((/** @type {number} */ m) => `${Math.round((m / IN) * 8) / 8} in`);
  if (!(p.upperTop > z0 + TOUCH)) return { error: `There is no room above the refrigerator: its top with its clearance is ${fmt(z0)}, the upper top ${fmt(p.upperTop)}: set the project's ceiling higher, or the gap smaller.` };
  // Beside it: reaching up into the new cabinet's height (its span up the wall overlaps z0..upperTop).
  const reaches = p.beside.filter((c) => Math.min(c.z1, p.upperTop) - Math.max(c.z0, z0) > TOUCH);
  // The left one: its right face in the refrigerator's left side space, nearest to it.
  const leftOk = reaches.filter((c) => c.to >= p.left - side - TOUCH && c.to <= p.left + TOUCH);
  /** @type {Beside | null} */
  const left = leftOk.reduce((/** @type {Beside | null} */ best, c) => (best === null || c.to > best.to ? c : best), null);
  const rightOk = reaches.filter((c) => c.from >= p.right - TOUCH && c.from <= p.right + side + TOUCH);
  /** @type {Beside | null} */
  const right = rightOk.reduce((/** @type {Beside | null} */ best, c) => (best === null || c.from < best.from ? c : best), null);
  const x0 = left ? left.to : p.left - side;
  const x1 = right ? right.from : p.right + side;
  const width = x1 - x0;
  if (!(width > TOUCH)) return { error: `There is no space over the refrigerator: the cabinets either side leave ${fmt(width)} between them: move one of them away from the refrigerator.` };
  return { x0, x1, width, z0, height: p.upperTop - z0, left, right };
}

/** A cabinet's frame over a refrigerator: its axes (x across, seen from its front; y front to back, into the wall; z up),
 * its origin set so its left side is at `x0`, its back on the wall line `wall` (a coordinate along y) and its bottom at `z0`.
 * `front` is the horizontal unit direction the front faces (into the room). Its frame is the cabinet's own axes in the model.
 * @param {[number, number, number]} front @param {number} x0 @param {number} wall @param {number} depth @param {number} z0
 * @returns {{ linear: number[][], translation: [number, number, number] }} */
export function frameOver(front, x0, wall, depth, z0) {
  // (+ 0 turns a minus zero into zero, so the frame reads the same as an identity.)
  const y = [-front[0] + 0, -front[1] + 0, 0];
  const z = [0, 0, 1];
  // x = y x z: seen from the front (looking into the wall), with z up, the right hand.
  const x = [y[1] * z[2] - y[2] * z[1], y[2] * z[0] - y[0] * z[2], y[0] * z[1] - y[1] * z[0]];
  const t = [0, 1, 2].map((i) => x0 * x[i] + (wall - depth) * y[i] + z0 * z[i]);
  return { linear: [0, 1, 2].map((r) => [x[r] + 0, y[r] + 0, z[r] + 0]), translation: /** @type {[number, number, number]} */ (t) };
}

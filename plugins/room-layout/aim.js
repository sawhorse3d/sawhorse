// @ts-check
// Aiming at a wall that is not drawn: with the walls hidden (or only a low stand-in of them shown) a
// tool still catches a wall when the cursor is over where it would stand. Pure: no app calls.
// Drawn on screen only, never cut and never read by a check.
import { faces } from "./room.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").V2} V2 */
/** @typedef {import("./room.js").V3} V3 */
/** @typedef {{ a: V2, b: V2, dir: V2, n: V2, len: number }} Target */

const IN = 0.0254;

/** How tall a wall that is not drawn counts when the cursor looks for it: the height of the low stand-ins
 * (lowwall.js), 6 in (150 mm in a metric document). Only aimed at, never cut and never read by a check.
 * Not the wall's full height: a full wall would stand between the eye and the floor behind it, and the
 * whole room behind the near walls could not be aimed at. @param {boolean} metric */
export const aimHeight = (metric) => (metric ? 0.15 : 6 * IN);

/** Every wall face of the room, worked out once per room (not on every pointer move). @type {WeakMap<object, Target[]>} */
const cache = new WeakMap();
/** @param {Room} room @returns {Target[]} */
export function targets(room) {
  let c = cache.get(room);
  if (!c) {
    c = faces(room).map((g) => ({ a: g.a, b: g.b, dir: g.dir, n: g.n, len: g.len }));
    cache.set(room, c);
  }
  return c;
}

/** The floor point straight under where the eye ray meets a wall's face (a stretch of face from the floor up to
 * `height`), when that is before the ray reaches the floor; null when it meets none. The nearest face wins.
 * @param {Room} room @param {{ origin: V3, dir: V3 }} ray @param {number} height @returns {V2 | null} */
export function wallUnderRay(room, ray, height) {
  const { origin: o, dir: d } = ray;
  const floorT = Math.abs(d[2]) > 1e-9 ? -o[2] / d[2] : Infinity;
  /** @type {V2 | null} */
  let best = null;
  let bestT = floorT > 0 ? floorT : Infinity;
  for (const g of targets(room)) {
    const den = d[0] * g.n[0] + d[1] * g.n[1];
    if (Math.abs(den) < 1e-12) continue;
    const t = ((g.a[0] - o[0]) * g.n[0] + (g.a[1] - o[1]) * g.n[1]) / den;
    if (!(t > 0) || t >= bestT) continue;
    const z = o[2] + d[2] * t;
    if (z < 0 || z > height) continue;
    const x = o[0] + d[0] * t;
    const y = o[1] + d[1] * t;
    const s = (x - g.a[0]) * g.dir[0] + (y - g.a[1]) * g.dir[1];
    if (s < 0 || s > g.len) continue;
    bestT = t;
    best = [x, y];
  }
  return best;
}

/** One line on the floor for each wall face, so a wall that is not drawn can be aimed at: [from, to] pairs.
 * @param {Room} room @returns {[V2, V2][]} */
export const faceLines = (room) => targets(room).map((g) => /** @type {[V2, V2]} */ ([g.a, g.b]));

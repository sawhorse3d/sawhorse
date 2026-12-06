// @ts-check
// What an appliance beside a cabinet needs from the room's geometry (beside.js): a wall's own axis (left to right as you
// face it, from its left end), whether two kinds of run may overlap, what an opening or another thing stands in the way.
// Pure; every length is metres.
import { applianceBox, at, bareName, face, footprint, overlaps, TOL } from "./room.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").Run} Run */
/** @typedef {import("./room.js").Cab} Cab */
/** @typedef {import("./room.js").V2} V2 */

/** A face's axis: `x` is a floor point's place along it from its left end as you face it (the way a run's `t` runs), `span` a
 * run's two ends in `x`, `ends` the `from` and `to` of a run that spans `x0` to `x1`, `poly` a floor outline `x0` to `x1` along it
 * and `depth` out from it. @param {Room} room @param {Run["wall"]} wall */
export function axis(room, wall) {
  const g = face(room, wall);
  const forward = g.u[0] * g.dir[0] + g.u[1] * g.dir[1] > 0;
  const o = forward ? g.a : g.b;
  const s = (/** @type {number} */ x0, /** @type {number} */ x1) => (forward ? [x0, x1] : [g.len - x1, g.len - x0]);
  return {
    g,
    len: g.len,
    x: (/** @type {V2} */ p) => (p[0] - o[0]) * g.u[0] + (p[1] - o[1]) * g.u[1],
    span: (/** @type {Run} */ r) => /** @type {[number, number]} */ (forward ? [r.from, r.to] : [g.len - r.to, g.len - r.from]),
    ends: (/** @type {number} */ x0, /** @type {number} */ x1) => {
      const [from, to] = s(x0, x1);
      return { from, to };
    },
    poly: (/** @type {number} */ x0, /** @type {number} */ x1, /** @type {number} */ depth) => {
      const [a, b] = s(x0, x1);
      return [at(g, a), at(g, b), at(g, b, depth), at(g, a, depth)];
    },
  };
}

/** Whether two runs share space: base and tall runs share the floor, a tall run reaches the uppers' band, so only a base run
 * under uppers is as meant. The rule `check` in room.js uses for "Runs A and B overlap". @param {Run} a @param {Run} b */
export const shares = (a, b) => a.kind === b.kind || a.kind === "tall" || b.kind === "tall";

/** The door, walkway or window of a wall (a room wall) that the box from `x0` to `x1` and `z0` to `z1` would stand in, or null.
 * A door and a walkway start at the floor; a window is in the way where the box reaches into its height.
 * @param {Room} room @param {ReturnType<typeof axis>} ax @param {Run["wall"]} wall @param {number} x0 @param {number} x1 @param {number} z0 @param {number} z1 */
export function inOpening(room, ax, wall, x0, x1, z0, z1) {
  const { from, to } = ax.ends(x0, x1);
  return room.openings.find((o) => o.wall === wall && Math.min(o.to, to) - Math.max(o.from, from) > TOL && Math.min(o.head, z1) - Math.max(o.sill, z0) > TOL) ?? null;
}

/** What stands in the space an appliance would take (`x0` to `x1` along the wall, `depth` out, `z0` to `z1` up): the nearest
 * cabinet (but `skip`) or other appliance of `room`, with its name and its two ends along the wall. Null when nothing does.
 * @param {Room} room @param {Cab[]} cabs @param {number} skip a cabinet that is not in the way @param {ReturnType<typeof axis>} ax
 * @param {number} x0 @param {number} x1 @param {number} depth @param {number} z0 @param {number} z1 @param {number} from the end of the cabinet the appliance is beside
 * @param {boolean} right it goes right of that cabinet @returns {{ name: string, gap: number, cab: boolean } | null} */
export function blocker(room, cabs, skip, ax, x0, x1, depth, z0, z1, from, right) {
  const space = ax.poly(x0, x1, depth);
  /** @type {{ name: string, xs: number[], cab: boolean }[]} */
  const hits = [];
  for (const c of cabs) {
    const f = footprint(c);
    if (c.id !== skip && Math.min(f.z1, z1) - Math.max(f.z0, z0) > TOL && overlaps(f.corners, space)) hits.push({ name: bareName(c.name), xs: f.corners.map(ax.x), cab: true });
  }
  for (const a of room.appliances ?? []) {
    const b = applianceBox(room, a);
    if (b && Math.min(b.box.z1, z1) - Math.max(b.box.z0, z0) > TOL && overlaps(b.space.poly, space)) hits.push({ name: a.name, xs: b.space.poly.map(ax.x), cab: false });
  }
  const gaps = hits.map((h) => ({ name: h.name, cab: h.cab, gap: Math.max(0, right ? Math.min(...h.xs) - from : from - Math.max(...h.xs)) }));
  return gaps.sort((p, q) => p.gap - q.gap)[0] ?? null;
}

// @ts-check
// "Put the cabinet against this face": where the selected cabinet goes for a face the person right-clicked, or why it cannot.
// A wall's face (a wall, half wall or invisible wall of the room): the cabinet's back goes on it, at the clicked place, as Place
// would put it for the floor point under the click. A cabinet's side: the cabinet goes beside it on its run. Pure: main.js reads
// the model and passes in what it found (which kind of solid was clicked), so each answer can be tested.
import { alongRun, apply, at, bareName, faces, invert, membership, project, runEnds, runTakes, TOL, wallLabel, wrongKind } from "./room.js";
import { spotFor, spotOnRun, startSpot } from "./placespot.js";
import { placeNo } from "./words.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").Cab} Cab */
/** @typedef {import("./room.js").V2} V2 */
/** @typedef {import("./room.js").V3} V3 */
/** The face that was right-clicked, as main.js found it. `part`: a wall solid of the room ("wall"), a cabinet's ("cabinet", `cab` its id), or
 * anything else; `normal` and `point` are the face's own, in the model's axes. @typedef {{ part: "wall" | "cabinet" | "other", cab?: number, normal: V3, point: V3 }} Face */
/** What Place reads from the panel: how far a wall is felt from, and the snap (0 with Snap off). @typedef {{ reach: number, grid: number, near: number, hangAt?: number }} Settings `hangAt`: the uppers' bottom, where an upper standing low hangs */

export const SELECT_FIRST = "Select one cabinet first, then right-click the face it goes against.";
export const NOT_BACK_FACE = "That is not a face a cabinet's back goes on.";
export const WALL_OR_SIDE = "Right-click a wall, or the side of a cabinet.";
/** @param {string} target the cabinet clicked @param {string} mover the cabinet that was selected */
export const placeFirst = (target, mover) => `Place ${target} first: ${mover} goes beside it on its run.`;

/** How near the box's edge a face must be to count as the cabinet's side, not a panel inside it (1 in). Only decides what is accepted: nothing is cut from it. */
const SIDE_NEAR = 0.0254;
/** How far into the room the clicked point is moved off a wall's face, to say which of two faces at one place was meant (0.1 mm; an
 * invisible wall's two faces are the same place). Smaller than any snap and than the 0.5 mm touching tolerance. */
const NUDGE = 0.0001;
/** How far off a face's plane a clicked point may be and still be on it (2 mm): the pick's own rounding. */
const ON_PLANE = 0.002;

/** @param {V3} v @returns {V3} */
const unit = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** Where the selected cabinet goes against the clicked face, as `drop` takes it (`spot`), or the one line that says why not. `selectedId`:
 * the one cabinet that was selected, or null when the selection was not exactly one cabinet of the room.
 * @template {Cab} C
 * @param {Room} room @param {C[]} cabs every cabinet @param {import("./room.js").FrameBox[]} frames @param {number | null} selectedId
 * @param {Face | null} surface @param {Settings} settings
 * @returns {{ spot: import("./placespot.js").Spot, cab: C } | { error: string }} */
export function against(room, cabs, frames, selectedId, surface, settings) {
  const cab = cabs.find((c) => c.id === selectedId);
  if (!cab) return { error: SELECT_FIRST };
  if (!surface || surface.part === "other" || (surface.part === "cabinet" && surface.cab === cab.id)) return { error: WALL_OR_SIDE };
  const ctx = { room, frames, ...settings };
  const n = unit(surface.normal);
  if (surface.part === "wall") {
    // An upright face whose normal points into the room along one of the room's faces, the point on its plane and along its length.
    const g = Math.abs(n[2]) > 1e-3 ? undefined : faces(room).find((f) => {
      const q = project(f, [surface.point[0], surface.point[1]]);
      return n[0] * f.n[0] + n[1] * f.n[1] > 0.999 && Math.abs(q.d) <= ON_PLANE && q.s >= -ON_PLANE && q.s <= f.len + ON_PLANE;
    });
    if (!g) return { error: NOT_BACK_FACE };
    const s = Math.min(Math.max(project(g, [surface.point[0], surface.point[1]]).s, 0), g.len);
    const spot = spotFor(ctx, at(g, s, NUDGE), cab, cabs, g.i);
    if (!spot) return { error: NOT_BACK_FACE };
    return said(cab, spot);
  }
  // A cabinet's side: along its width, pointing out of its left or right side, at the edge of its box.
  const target = cabs.find((c) => c.id === surface.cab);
  if (!target) return { error: WALL_OR_SIDE };
  const x = unit([target.world.linear[0][0], target.world.linear[1][0], target.world.linear[2][0]]);
  const along = n[0] * x[0] + n[1] * x[1] + n[2] * x[2];
  const edge = apply(invert(target.world), surface.point)[0];
  const right = along > 0;
  if (Math.abs(along) < 0.999 || Math.abs(edge - (right ? target.max[0] : target.min[0])) > SIDE_NEAR) return { error: WALL_OR_SIDE };
  const on = [...membership(room, cabs).byRun].find(([, list]) => list.some((m) => m.cab.id === target.id));
  const run = room.runs.find((r) => r.id === on?.[0]);
  if (!run) return { error: placeFirst(bareName(target.name), bareName(cab.name)) };
  if (!runTakes(run, cab)) return { error: wrongKind(run, cab) };
  // Side to side: beyond the target's box, which holds its end panel or filler. Past the run's end it joins the run or starts one (as
  // Place does at a run's end), with no snap, so it is exactly side to side.
  const { g, left, length } = runEnds(room, run);
  const a = alongRun(room, run, target);
  const w = cab.max[0] - cab.min[0];
  const t = right ? a.t1 : a.t0 - w;
  const others = cabs.filter((c) => c.id !== cab.id);
  if (right ? t < length - TOL : t + w > TOL) {
    const spot = spotOnRun(ctx, run, t, cab, others);
    return said(cab, spot);
  }
  const p = /** @type {V2} */ ([left[0] + g.u[0] * (t + w / 2) + g.n[0] * NUDGE, left[1] + g.u[1] * (t + w / 2) + g.n[1] * NUDGE]);
  const s = project(g, p).s;
  if (s - w / 2 < -TOL || s + w / 2 > g.len + TOL) return { error: placeNo(bareName(cab.name), `past ${wallLabel(run.wall)}'s end`) };
  const spot = startSpot({ ...ctx, grid: 0, near: TOL }, p, cab, cabs, run.wall);
  return spot ? said(cab, spot) : { error: NOT_BACK_FACE };
}

/** The spot, or the line Place gives for the same spot when the room's rules refuse it. @template {Cab} C @param {C} cab @param {import("./placespot.js").Spot} spot */
function said(cab, spot) {
  return spot.ok ? { spot, cab } : { error: spot.refused ? spot.why : placeNo(bareName(cab.name), spot.why) };
}

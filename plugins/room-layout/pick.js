// @ts-check
// Pick a wall to change its length: the wall under the cursor, its name, its length, the faces it is drawn by, and the
// status line the Pick tool says (short: a line that wraps shrinks the view). A room wall is picked by its index, a half
// wall or invisible wall by its id, as the panel's Change wall and Change half wall selects hold them. Pure.
import { faces, halfOf, isLine, nearestWall, wallCount } from "./room.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").V2} V2 */
/** @typedef {import("./room.js").WallKey} WallKey */
/** @typedef {import("./room.js").Seg} Seg */
/** A picked wall: a room wall's index, or a half wall's id. @typedef {{ wall: number } | { half: number }} Pick */

/** The wall nearest the point within `reach`, as a face key (a room wall's index, a half wall's face), or null. @param {Room} room @param {V2} p @param {number} reach @returns {WallKey | null} */
export const wallUnder = (room, p, reach) => nearestWall(room, p, reach)?.wall ?? null;

/** The pick a face key names; null when the half wall it names is gone. @param {Room} room @param {WallKey} key @returns {Pick | null} */
export function pickOf(room, key) {
  if (typeof key === "number") return { wall: key };
  const h = halfOf(room, key);
  return h ? { half: h.half.id } : null;
}

/** The pick the panel's selects hold (one of them set), when that wall is still in the room. @param {Room} room @param {string} editWall @param {string} editHalf @returns {Pick | null} */
export function pickFrom(room, editWall, editHalf) {
  if (editWall !== "") {
    const w = Number(editWall);
    return Number.isInteger(w) && w >= 0 && w < wallCount(room.walls) ? { wall: w } : null;
  }
  const h = room.halves.find((x) => `${x.id}` === editHalf);
  return h ? { half: h.id } : null;
}

/** The faces a pick is drawn by: a room wall's one face, a half wall's two. @param {Room} room @param {Pick} p @returns {Seg[]} */
export function facesOf(room, p) {
  return faces(room).filter((g) => ("wall" in p ? g.i === p.wall : g.i === `h${p.half}a` || g.i === `h${p.half}b`));
}

/** A picked wall's length (a half wall's is its line's), or null when it is gone. @param {Room} room @param {Pick} p @returns {number | null} */
export function lengthOf(room, p) {
  const g = facesOf(room, p)[0];
  return g ? g.len : null;
}

/** A pick's name as the app writes it: "Wall 2", "Half wall H1", "Invisible wall H1". @param {Room} room @param {Pick} p */
export function nameOf(room, p) {
  if ("wall" in p) return `Wall ${p.wall + 1}`;
  const h = room.halves.find((x) => x.id === p.half);
  return `${h && isLine(h) ? "Invisible wall" : "Half wall"} H${p.half}`;
}

/** The status line for the Pick tool: the picked wall, else the wall under the cursor, else what to do. Under 70 characters.
 * @param {Room} room @param {Pick | null} picked @param {WallKey | null} hover */
export function pickStatus(room, picked, hover) {
  if (picked) return `${nameOf(room, picked)} picked: type its new length, Enter. Esc clears.`;
  const under = hover == null ? null : pickOf(room, hover);
  if (under) return `${nameOf(room, under)}: click to pick it, then type its length.`;
  return "Click a wall, half wall or invisible wall to pick it.";
}

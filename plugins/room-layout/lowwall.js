// @ts-check
// The low view of the walls: short stand-ins drawn in place of the walls so the floor and the cabinets show
// over them. Worked out from the room alone and built only while the Room panel's Walls says Low.
// The same pieces as the full walls, cut off at LOW_WALL (room.js wallPieces, halfPieces). Pure: no app calls.
import { halfLines, halfPieces, prism, TOL, wallPieces } from "./room.js";
import { sketchMarks } from "./sketch.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {{ name: string, tag: "low", mat: "wall" | "wall_run", positions: import("./room.js").V3[], faces: number[][][] }} LowItem */

const IN = 0.0254;
/** The tag the stand-ins are on: their own, so the full walls' tag stays exactly as it was (the cabinet plugin reads it). */
export const LOW_TAG = "Room walls (low)";

/** How tall a low stand-in is: 6 in (150 mm in a metric document). Only drawn (and aimed at, aim.js), never cut and never
 * read by a check: nothing may take a wall's height from it. @param {boolean} metric */
export const lowWall = (metric) => (metric ? 0.15 : 6 * IN);

/** The stand-ins for a room's walls, `height` high (lowWall): each stretch of wall as thick and as long as the wall, with
 * doors and walkways left open and a window whose sill is at or above `height` no hole; a half wall at its own height when
 * lower; an invisible wall's mark and a sketch's flat marks as they are. @param {Room} room @param {number} height @returns {LowItem[]} */
export function lowItems(room, height) {
  /** @param {string} name @param {"wall" | "wall_run"} mat @param {import("./room.js").V2[]} poly @param {number} z0 @param {number} z1 @returns {LowItem[]} */
  const one = (name, mat, poly, z0, z1) => (z1 - z0 > TOL / 100 ? [{ name, tag: /** @type {const} */ ("low"), mat, ...prism(poly, z0, z1) }] : []);
  if (room.sketch) return sketchMarks(room).flatMap((m) => one(m.name, m.style === "invisible" ? "wall_run" : "wall", m.poly, m.z0, m.z1));
  return [
    ...wallPieces(room, height).flatMap((p) => one(`Wall ${p.wall + 1} (low)`, "wall", p.poly, p.z0, p.z1)),
    ...halfPieces(room, height).flatMap((p) => one(`Half wall H${p.half} (low)`, "wall", p.poly, p.z0, p.z1)),
    ...halfLines(room).flatMap((l) => one(`Invisible wall H${l.half}`, "wall_run", l.poly, l.z0, l.z1)),
  ];
}

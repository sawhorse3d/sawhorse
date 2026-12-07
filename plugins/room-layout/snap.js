// @ts-check
// The snap switch and the catch distance: what the Room panel keeps (`snapOn`, `snapNear`), how the tools read them, and the
// words the status line says for what a snap caught. Pure.

/** @typedef {import("./room.js").Caught} Caught */

/** The snap settings a new document starts with: Snap on, catching within 2 in (50 mm in a metric document: a starting value).
 * @param {boolean} metric */
export const snapDefaults = (metric) => ({ snapOn: true, snapNear: metric ? 0.05 : 2 * 0.0254 });

/** The snap settings a saved settings object gives: a boolean and a length that is a finite number above 0, else the starting
 * values `d`. Old saved settings have neither. @param {unknown} saved @param {{ snapOn: boolean, snapNear: number }} d */
export function readSnap(saved, d) {
  const o = saved && typeof saved === "object" ? /** @type {Record<string, unknown>} */ (saved) : {};
  const n = o.snapNear;
  return { snapOn: typeof o.snapOn === "boolean" ? o.snapOn : d.snapOn, snapNear: typeof n === "number" && Number.isFinite(n) && n > 0 ? n : d.snapNear };
}

/** How near a wall, an end or a neighbour catches: 0 with Snap off. @param {{ snapOn: boolean, snapNear: number }} s */
export const nearOf = (s) => (s.snapOn ? s.snapNear : 0);

/** The grid a point rounds to: none (0) with Snap off, so it is where it is. @param {{ snapOn: boolean, grid: number }} s */
export const gridOf = (s) => (s.snapOn ? s.grid : 0);

/** What a snap caught, in one short line: "Flush on wall 2.", "Against Pantry 17.", "In line with Base 3.", "At run A's end.", "On the grid.", "Free."
 * @param {Caught | undefined} c */
export function caughtLine(c) {
  if (!c) return "";
  if (c.kind === "wall") return c.name ? `Flush on ${c.name}.` : "Flush on the wall.";
  if (c.kind === "cabinet") return c.name ? `Against ${c.name}.` : "Against a cabinet.";
  if (c.kind === "inLine") return c.name ? `In line with ${c.name}.` : "In line with a cabinet.";
  if (c.kind === "runEnd") return c.name ? `At ${c.name}'s end.` : "At the run's end.";
  return c.kind === "grid" ? "On the grid." : "Free.";
}

/** The painter's tail for a point the pen did not catch on an end, a line-up or a wall (those it already names): on the grid, or
 * free with Snap off. @param {string | undefined} how the pen's `how` @param {number} step the pen's step */
export const penTail = (how, step) => (how === "step" || how === "square" || how === "free" ? caughtLine({ kind: step > 0 ? "grid" : "free" }) : "");

/** A line to add to the end of a status: a space and the line, or nothing when there is none. @param {string} line */
export const sayAfter = (line) => (line ? ` ${line}` : "");

// @ts-check
// A dead corner: two rows stop at a corner and the square between them stays empty. Two filler
// strips, one on each row's end cabinet, meet at a right angle and close it (JLC: fillers "at
// least 2 1/2 inches of clearance in each direction"; KraftMaid ships a 3 in filler: see
// docs/research/blind-corner-sources.md). Pure: main.js reads the model and makes the parts.
//
// Axes are the anchor's (cabinet.js): x across from its left side, y = 0 its carcass front with
// the fronts at negative y, back at y = depth. Written for "right" (the new row on the anchor's
// right); "left" is the exact mirror about x = W/2. With F the corner filler, W the anchor's
// width and T its carcass (filler) thickness:
// - the anchor gets a right filler F wide: the strip x from W to W + F, y from 0 to T;
// - the new cabinet is turned a quarter right, its carcass front plane at x = W + F, its near
//   side's outer face at y = -F, running toward negative y from there;
// - its near-side filler is F + T wide: the strip x from W + F to W + F + T, y from -F to T. Its
//   face butts the end of the anchor's strip (x = W + F, y from 0 to T): no overlap, no gap.
// Each row's fronts so end F short of the other row's front plane.
import { blindOn } from "./blind.js";
import { compose, TURN_LEFT, TURN_RIGHT } from "./row.js";
import { frontProud, planCabinet } from "./trim.js";

const IN = 0.0254;
const MM = 0.001;
const E = 1e-6;

/** @typedef {import("./cabinet.js").Sizes} Sizes */
/** @typedef {import("./row.js").Frame} Frame */
/** @typedef {import("./row.js").Cab} Cab */

/** A length in the document's system. @param {number} m @param {boolean} metric */
const len = (m, metric) => (metric ? `${Math.round((m / MM) * 10) / 10} mm` : `${Math.round((m / IN) * 1000) / 1000} in`);

/** The places a dead corner is chosen by. @param {string} place @returns {"right" | "left" | null} */
export const deadSide = (place) => (place === "deadRight" ? "right" : place === "deadLeft" ? "left" : null);

/**
 * Where a new cabinet (`made`) stands at a dead corner of `end`, the cabinet at the end of the
 * row on `side`, and the settings both strips need: `endSizes` (the anchor with its filler on
 * that side, F wide) and `sizes` (the new cabinet with its near-side filler, F plus the anchor's
 * strip thickness wide, so the strip reaches the anchor's strip's back face) and the new
 * cabinet's world `frame`. Refused (`error`, saying what to change) when F is not more than 0,
 * or not more than how far either row's fronts stand out (the fronts would cross); when the
 * anchor's end or the new cabinet's near side already has an end panel, filler or opening, or
 * is blind (the corner is where a blind end would be); or when the planner refuses a strip.
 * @param {Cab & { sizes: Sizes, name: string }} end @param {Sizes} made @param {"right" | "left"} side
 * @param {number} F the corner filler @param {boolean} metric
 * @param {(metres: number) => string} [say] how a length is written in the messages (default: decimal, with its unit)
 * @returns {{ error: string | null, endSizes: Sizes, sizes: Sizes, frame: Frame | null }}
 */
export function deadCorner(end, made, side, F, metric, say) {
  const l = say ?? ((/** @type {number} */ m) => len(m, metric));
  const no = (/** @type {string} */ error) => ({ error, endSizes: end.sizes, sizes: made, frame: null });
  const cap = side === "right" ? "Right" : "Left";
  const near = side === "right" ? "left" : "right";
  const taken = (/** @type {Sizes} */ s, /** @type {"left" | "right"} */ at) => (at === "left" ? s.endLeft !== "none" || s.openLeft !== "none" : s.endRight !== "none" || s.openRight !== "none");
  if (!(F > E)) return no(`The corner filler must be more than 0: it is the strip each row ends with at a dead corner.`);
  const proud = Math.max(frontProud(end.sizes), frontProud(made));
  if (!(F > proud + E)) return no(`The corner filler, ${l(F)}, is not more than the ${l(proud)} the fronts stand out: make it bigger, so the two rows' fronts clear each other.`);
  if (blindOn(end.sizes) && end.sizes.blind === side) return no(`${end.name} is blind at its ${side} end, which is where the dead corner goes: set its Blind corner to the other end or None, or choose Around the corner.`);
  if (taken(end.sizes, side)) return no(`${end.name}'s ${side} side already has an end panel, filler or opening: set ${cap} side and its opening to nothing in 11 · Ends, fillers and openings, then place the dead corner.`);
  if (blindOn(made) && made.blind === near) return no(`The new cabinet is blind at its ${near} end, which faces the dead corner: set its Blind corner to the other end or None.`);
  if (taken(made, near)) return no(`The dead corner takes the new cabinet's ${near} side: set ${near === "left" ? "Left" : "Right"} side and its opening to nothing in 11 · Ends, fillers and openings.`);
  const T = end.sizes.thickness;
  const endSizes = side === "right" ? { ...end.sizes, endRight: /** @type {const} */ ("filler"), fillerRight: F } : { ...end.sizes, endLeft: /** @type {const} */ ("filler"), fillerLeft: F };
  const sizes = near === "left" ? { ...made, endLeft: /** @type {const} */ ("filler"), fillerLeft: F + T } : { ...made, endRight: /** @type {const} */ ("filler"), fillerRight: F + T };
  const badEnd = planCabinet(endSizes, metric).error;
  if (badEnd) return no(`${end.name} cannot take the ${l(F)} filler: ${badEnd}`);
  const badNew = planCabinet(sizes, metric).error;
  if (badNew) return no(`The new cabinet cannot take its ${l(F + T)} filler: ${badNew}`);
  const local = side === "right" ? { linear: TURN_RIGHT, translation: [end.width + F, -F, 0] } : { linear: TURN_LEFT, translation: [-F, -F - made.width, 0] };
  return { error: null, endSizes, sizes, frame: compose(end.world, /** @type {Frame} */ (local)) };
}

// @ts-check
// A refrigerator drawn like one: its case, its doors (split for its style: French door, side-by-side, top or bottom
// freezer, single), the gaps between them, a toe grille at the bottom and a handle on each door. Pure: items.js turns each
// part into a solid, on its own tag, never cut. Every number here is a STARTING VALUE in inches (the owner's models are
// not known, and no brand's look is copied): the door thickness, the gaps, the grille and the handles.
import { applianceRect, TOL } from "./room.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").V2} V2 */
/** @typedef {import("./appliancekinds.js").Appliance} Appliance */
/** A part of a fridge: its name (the case keeps the appliance's own), its material, and its outline and height.
 * @typedef {{ name: string, mat: "appliance" | "appliance_door" | "appliance_trim", poly: V2[], z0: number, z1: number }} Part */

const IN = 0.0254;
/** Starting values, in inches. */
const DOOR = 0.75;
const GAP = 0.125;
const GRILLE = 3;
const GRILLE_RECESS = 1;
const GRILLE_SLAB = 0.25;
const HANDLE_W = 0.75;
const HANDLE_LEN = 12;
const HANDLE_PROUD = 1;
const HANDLE_IN = 2;
const HANDLE_UP = 4;
/** The share of the height above the grille that a freezer drawer or top freezer takes (starting value). */
const FREEZER = 0.35;

/** A door or drawer on the fridge's front: from `t0` to `t1` along the run, from `z0` to `z1`. */
/** @typedef {{ t0: number, t1: number, z0: number, z1: number, drawer: boolean }} Front */

/** The fronts a style has, for a fridge `w` wide and `zb`..`h` above its grille, with the freezer's `split` height.
 * @param {"french" | "side" | "top" | "bottom" | "single"} style @param {number} w @param {number} zb @param {number} split @param {number} h
 * @returns {Front[]} */
function frontsOf(style, w, zb, split, h) {
  const half = w / 2;
  const door = (/** @type {number} */ t0, /** @type {number} */ t1, /** @type {number} */ z0, /** @type {number} */ z1) => ({ t0, t1, z0, z1, drawer: false });
  const drawer = (/** @type {number} */ t0, /** @type {number} */ t1, /** @type {number} */ z0, /** @type {number} */ z1) => ({ t0, t1, z0, z1, drawer: true });
  switch (style) {
    case "side":
      return [door(0, half, zb, h), door(half, w, zb, h)];
    case "top":
      return [door(0, w, split, h), door(0, w, zb, split)];
    case "bottom":
      return [door(0, w, split, h), drawer(0, w, zb, split)];
    case "single":
      return [door(0, w, zb, h)];
    default:
      return [door(0, half, split, h), door(half, w, split, h), drawer(0, w, zb, split)];
  }
}

/** The parts of a refrigerator, in metres (its box from `a`). Null when its run is gone.
 * @param {Room} room @param {Appliance} a @returns {Part[] | null} */
export function fridgeParts(room, a) {
  const w = a.width;
  const h = a.height;
  const door = Math.min(DOOR * IN, a.depth / 4);
  const front = a.depth - door;
  const zb = Math.min(GRILLE * IN, h / 10);
  const split = zb + (h - zb) * FREEZER;
  const recess = Math.min(GRILLE_RECESS * IN, front / 2);
  /** @type {Part[]} */
  const out = [];
  const add = (/** @type {string} */ name, /** @type {Part["mat"]} */ mat, /** @type {number} */ t0, /** @type {number} */ t1, /** @type {number} */ d0, /** @type {number} */ d1, /** @type {number} */ z0, /** @type {number} */ z1) => {
    const p = applianceRect(room, a, a.at + t0, a.at + t1, d0, d1, z0, z1);
    if (!p) return false;
    out.push({ name, mat, ...p });
    return true;
  };
  // The case: the body to the front, and under it the toe kick set back by the recess; the grille is a dark slab in the recess.
  if (!add(a.name, "appliance", 0, w, 0, front, zb, h)) return null;
  add(`${a.name}, toe`, "appliance", 0, w, 0, front - recess, 0, zb);
  const inset = 1 * IN;
  add(`${a.name}, toe grille`, "appliance_trim", inset, w - inset, front - recess, front - recess + GRILLE_SLAB * IN, zb * 0.25, zb * 0.75);
  // The fronts: each a door or drawer, with its gap, standing proud of the case.
  const mid = w / 2;
  for (const [i, f] of frontsOf(a.style ?? "french", w, zb, split, h).entries()) {
    const t0 = f.t0 + GAP * IN / 2;
    const t1 = f.t1 - GAP * IN / 2;
    const z0 = f.z0 + GAP * IN / 2;
    const z1 = f.z1 - GAP * IN / 2;
    const name = `${a.name}, ${f.drawer ? "drawer" : "door"} ${i + 1}`;
    add(name, "appliance_door", t0, t1, front, a.depth, z0, z1);
    const hz = HANDLE_W * IN;
    if (f.drawer) {
      // A drawer's handle: a bar across its top, near the middle.
      const top = z1 - HANDLE_UP * IN;
      add(`${a.name}, handle ${i + 1}`, "appliance_trim", mid - HANDLE_LEN * IN / 2, mid + HANDLE_LEN * IN / 2, a.depth, a.depth + HANDLE_PROUD * IN, top - hz, top);
    } else {
      // A door's handle: a bar near its edge toward the middle (or the right, for a door across the whole front).
      const x = f.t1 <= mid + TOL ? t1 - HANDLE_IN * IN : f.t0 >= mid - TOL ? t0 + HANDLE_IN * IN : t1 - HANDLE_IN * IN;
      const top = z1 - HANDLE_UP * IN;
      add(`${a.name}, handle ${i + 1}`, "appliance_trim", x - hz / 2, x + hz / 2, a.depth, a.depth + HANDLE_PROUD * IN, top - HANDLE_LEN * IN, top);
    }
  }
  return out;
}

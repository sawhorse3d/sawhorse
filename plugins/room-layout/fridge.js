// @ts-check
// A refrigerator drawn like one: its case, its doors (split for its style: French door, side-by-side, top or bottom
// freezer, single), the gaps between them, a toe grille at the bottom and a handle on each door. Pure: items.js turns each
// part into a solid, on its own tag, never cut. Its details (the door's thickness, the gap, the grille, the handles and the
// freezer's shares) are the fridge's own `look`, or the starting values (appliancekinds.js FRIDGE_START). Every number is a
// STARTING VALUE: the owner's models are not known, and no brand's look is copied.
import { applianceRect, TOL } from "./room.js";
import { FRIDGE_KEYS, FRIDGE_START } from "./appliancekinds.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").V2} V2 */
/** @typedef {import("./appliancekinds.js").Appliance} Appliance */
/** @typedef {import("./appliancekinds.js").FridgeLook} FridgeLook */
/** A part of a fridge: its name (the case keeps the appliance's own), its material, and its outline and height.
 * @typedef {{ name: string, mat: "appliance" | "appliance_door" | "appliance_trim", poly: V2[], z0: number, z1: number }} Part */

const IN = 0.0254;
/** Fixed proportions of the drawing (inches), not panel fields. */
const GRILLE_RECESS = 1;
const GRILLE_SLAB = 0.25;
const HANDLE_W = 0.75;
const HANDLE_IN = 2;
const HANDLE_UP = 4;

/** A refrigerator's details: the one saved with it, its starting values where it does not say. A fridge saved before details
 * existed (no `look` key) draws a side-by-side's doors at half the width, as it always did; any other starts at the values.
 * @param {Appliance} a @returns {FridgeLook} */
export function lookFor(a) {
  const base = a.look === undefined ? { ...FRIDGE_START, sideFreezer: 0.5 } : FRIDGE_START;
  return { ...base, ...(a.look ?? {}) };
}

/** The details that differ from the starting values, as saved (a fridge's `look`).
 * @param {FridgeLook} look @returns {Partial<FridgeLook>} */
export function lookDiff(look) {
  /** @type {Partial<FridgeLook>} */
  const out = {};
  for (const k of FRIDGE_KEYS) if (look[k] !== FRIDGE_START[k]) out[k] = look[k];
  return out;
}

/** A door or drawer on the fridge's front: from `t0` to `t1` along the run, from `z0` to `z1`. */
/** @typedef {{ t0: number, t1: number, z0: number, z1: number, drawer: boolean }} Front */

/** The fronts a style has, for a fridge `w` wide and `zb`..`h` above its grille, with the freezer's `split` height, and a
 * side-by-side's `sideAt` (its left door's right edge, the freezer's share of the width).
 * @param {"french" | "side" | "top" | "bottom" | "single"} style @param {number} w @param {number} zb @param {number} split @param {number} h @param {number} sideAt
 * @returns {Front[]} */
function frontsOf(style, w, zb, split, h, sideAt) {
  const half = w / 2;
  const door = (/** @type {number} */ t0, /** @type {number} */ t1, /** @type {number} */ z0, /** @type {number} */ z1) => ({ t0, t1, z0, z1, drawer: false });
  const drawer = (/** @type {number} */ t0, /** @type {number} */ t1, /** @type {number} */ z0, /** @type {number} */ z1) => ({ t0, t1, z0, z1, drawer: true });
  switch (style) {
    case "side":
      return [door(0, sideAt, zb, h), door(sideAt, w, zb, h)];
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

/** The fridge's layout from its look: the fronts, the grille's top and the freezer's split, as the drawing makes them (the
 * door thickness and the grille are kept within their room, as before).
 * @param {Appliance} a @param {FridgeLook} look */
function layoutOf(a, look) {
  const w = a.width;
  const h = a.height;
  const door = Math.min(look.door, a.depth / 4);
  const front = a.depth - door;
  const zb = Math.min(look.grille, h / 10);
  const split = zb + (h - zb) * look.freezer;
  const sideAt = w * look.sideFreezer;
  return { w, h, door, front, zb, split, sideAt, fronts: frontsOf(a.style ?? "french", w, zb, split, h, sideAt) };
}

/** Why a refrigerator's details cannot be, in one line (what to change), or null when they can.
 * @param {Appliance} a @param {FridgeLook} look */
export function lookError(a, look) {
  const fmt = (/** @type {number} */ m) => `${Math.round((m / IN) * 8) / 8} in`;
  const style = a.style ?? "french";
  if (!(look.door > 0 && look.door <= a.depth / 4)) return `The door is more than a quarter of the depth (${fmt(a.depth / 4)}) or none: type a thickness between 0 and that.`;
  if (style !== "single" && style !== "side" && !(look.freezer > 0 && look.freezer < 1)) return "The freezer's share of the height must be between 0% and 100%: type a percent in that range.";
  if (style === "side" && !(look.sideFreezer > 0 && look.sideFreezer < 1)) return "The freezer door's share of the width must be between 0% and 100%: type a percent in that range.";
  if (!(look.grille >= 0 && look.grille < a.height / 2)) return `The toe grille is half the height or more (${fmt(a.height / 2)}): type a shorter grille.`;
  if (!(look.out > 0 && look.out < a.depth / 2)) return `A handle stands out between 0 and half the depth (${fmt(a.depth / 2)}): type a smaller amount.`;
  if (!(look.gap >= 0)) return "The gap between doors cannot be less than 0: type 0 or more.";
  const lay = layoutOf(a, look);
  const gap = look.gap;
  const narrow = Math.min(...lay.fronts.map((f) => f.t1 - f.t0));
  const short = Math.min(...lay.fronts.map((f) => f.z1 - f.z0));
  if (gap * 2 >= narrow || gap * 2 >= short) return `The gap is half a front or more (the narrowest is ${fmt(Math.min(narrow, short))}): type a narrower gap.`;
  for (const f of lay.fronts) {
    if (f.drawer) {
      if (look.handle >= f.t1 - f.t0 - gap) return `The handle is longer than the drawer it is on (${fmt(f.t1 - f.t0 - gap)}): type a shorter handle.`;
    } else if (look.handle >= f.z1 - f.z0 - gap) return `The handle is longer than the door it is on (${fmt(f.z1 - f.z0 - gap)}): type a shorter handle.`;
  }
  return null;
}

/** The parts of a refrigerator, in metres (its box from `a`). Null when its run is gone.
 * @param {Room} room @param {Appliance} a @returns {Part[] | null} */
export function fridgeParts(room, a) {
  const look = lookFor(a);
  const { w, h, front, zb, sideAt, fronts } = layoutOf(a, look);
  const gap = look.gap;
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
  // The fronts: each a door or drawer, with its gap, standing proud of the case. A side-by-side's doors meet at `sideAt`
  // (its handles on the edges toward it); every other style's at the middle.
  const mid = w / 2;
  const meet = a.style === "side" ? sideAt : mid;
  for (const [i, f] of fronts.entries()) {
    const t0 = f.t0 + gap / 2;
    const t1 = f.t1 - gap / 2;
    const z0 = f.z0 + gap / 2;
    const z1 = f.z1 - gap / 2;
    const name = `${a.name}, ${f.drawer ? "drawer" : "door"} ${i + 1}`;
    add(name, "appliance_door", t0, t1, front, a.depth, z0, z1);
    const hz = HANDLE_W * IN;
    if (f.drawer) {
      // A drawer's handle: a bar across its top, near the middle.
      const top = z1 - HANDLE_UP * IN;
      add(`${a.name}, handle ${i + 1}`, "appliance_trim", mid - look.handle / 2, mid + look.handle / 2, a.depth, a.depth + look.out, top - hz, top);
    } else {
      // A door's handle: a bar near its edge toward the middle (or the right, for a door across the whole front).
      const x = f.t1 <= meet + TOL ? t1 - HANDLE_IN * IN : f.t0 >= meet - TOL ? t0 + HANDLE_IN * IN : t1 - HANDLE_IN * IN;
      const top = z1 - HANDLE_UP * IN;
      add(`${a.name}, handle ${i + 1}`, "appliance_trim", x - hz / 2, x + hz / 2, a.depth, a.depth + look.out, top - look.handle, top);
    }
  }
  return out;
}

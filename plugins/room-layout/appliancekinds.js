// @ts-check
// The appliances a room can hold: each kind's name, the run it goes on, its starting size and the space it needs
// round it, and how a read-back appliance is checked. Pure data, no imports, so room.js can read a saved room with it.
//
// Every size and clearance here is a STARTING VALUE typed into the panel, not a maker's figure: the owner's models
// are not known. docs/research/appliance-clearance-sources.md has no figure for a range, refrigerator, dishwasher or
// wine fridge (its air fryer and coffee notes do not apply to these). Replace them with the owner's own numbers.
// The wine fridge is the exception: TCL TRW052S3AS, from TCL's manual (docs/research/hardware-sources.md): unit
// 23.4 x 33.1 x 22.4 in (W x H x D, p. 10) in a cut-out of more than 23.8 W x 33.2 H in (p. 13). That leaves 0.4 in
// across, 0.2 in a side, and 0.1 in over it: room to slide it out for service, under a countertop that runs over it.

/** @typedef {"range" | "refrigerator" | "dishwasher" | "wine" | "microwave" | "other"} ApplianceKind */
/** The run kind a kind goes on: base (a floor strip), tall (floor to the upper top) or wall (a microwave in the uppers' band).
 * `counter`: a countertop over a base run passes `over` the appliance (a dishwasher under the counter) or `stop`s at it.
 * Sizes in inches here (starting values); room.js keeps metres. @type {Record<ApplianceKind, { label: string, run: "base" | "tall" | "wall", width: number, height: number, depth: number, left: number, right: number, above: number, counter: "over" | "stop" }>} */
export const KINDS = {
  range: { label: "Range", run: "base", width: 30, height: 36, depth: 25, left: 0, right: 0, above: 0, counter: "stop" },
  refrigerator: { label: "Refrigerator", run: "tall", width: 36, height: 70, depth: 29, left: 0.5, right: 0.5, above: 1, counter: "stop" },
  dishwasher: { label: "Dishwasher", run: "base", width: 24, height: 34, depth: 24, left: 0, right: 0, above: 0, counter: "over" },
  // TCL TRW052S3AS (above): it slides in under the countertop, which runs over it.
  wine: { label: "Wine fridge", run: "base", width: 23.4, height: 33.1, depth: 22.4, left: 0.2, right: 0.2, above: 0.1, counter: "over" },
  microwave: { label: "Microwave over the range", run: "wall", width: 30, height: 17, depth: 16, left: 0, right: 0, above: 1, counter: "stop" },
  other: { label: "Other appliance", run: "base", width: 24, height: 34, depth: 24, left: 0, right: 0, above: 0, counter: "stop" },
};

/** A kind's name inside a sentence, with its article: "a refrigerator", "another appliance". @param {ApplianceKind} kind @param {boolean} [capital] at a sentence's start */
export const aKind = (kind, capital = false) => {
  const s = kind === "other" ? "another appliance" : `a ${KINDS[kind].label.toLowerCase()}`;
  return capital ? s[0].toUpperCase() + s.slice(1) : s;
};

/** Where an appliance's door opens: toward the room (the front) or to a side as you face the wall. */
export const OPENS = ["front", "left", "right"];

/** A refrigerator's style: how its doors are split. French door: two doors over a freezer drawer. Side-by-side: two full-height
 * doors. Top freezer: a freezer door over a fridge door. Bottom freezer: a fridge door over a freezer drawer. Single: one door.
 * @typedef {"french" | "side" | "top" | "bottom" | "single"} FridgeStyle */
export const FRIDGE_STYLES = /** @type {FridgeStyle[]} */ (["french", "side", "top", "bottom", "single"]);
/** The panel's name for each style. @type {Record<FridgeStyle, string>} */
export const FRIDGE_LABEL = { french: "French door", side: "Side by side", top: "Top freezer", bottom: "Bottom freezer", single: "Single door" };

/** A refrigerator's details, in metres: the door's thickness, the gap between doors, the toe grille's height, a handle's length
 * and how far it stands out, and the freezer's share of the height (a French door, top or bottom freezer) and of the width
 * (side by side). The shares are fractions. @typedef {{ door: number, gap: number, grille: number, handle: number, out: number, freezer: number, sideFreezer: number }} FridgeLook */
/** The starting values of a refrigerator's details. Labelled starting values, not a maker's figures: the owner's models are not
 * known, and docs/research/refrigerator-enclosure-sources.md gives none of these. The freezer door's share of a side-by-side's
 * width is a starting value too (a real one is narrower than half; no source read gives it). @type {FridgeLook} */
export const FRIDGE_START = { door: 0.75 * 0.0254, gap: 0.125 * 0.0254, grille: 3 * 0.0254, handle: 12 * 0.0254, out: 1 * 0.0254, freezer: 0.35, sideFreezer: 0.35 };
/** The keys of a refrigerator's details, in the panel's order. @type {(keyof FridgeLook)[]} */
export const FRIDGE_KEYS = /** @type {(keyof FridgeLook)[]} */ (Object.keys(FRIDGE_START));

/** The kinds, in the order the panel lists them. @type {ApplianceKind[]} */
export const KIND_KEYS = /** @type {ApplianceKind[]} */ (Object.keys(KINDS));

/** An appliance placed on a run: `at` its left side from the run's left end (metres), `width`, `height`, `depth` its box
 * (depth from the wall), `bottom` its floor height (wall-run appliances: their own height), `clear` the space it needs
 * round it (left and right along the run, above it), `counter` and `opens` as above. `style` is a refrigerator's door
 * split (absent: French door, as drawn before styles existed). `look` is a refrigerator's details (FRIDGE_START), kept only
 * where they differ from the start: absent on a fridge saved before details existed (fridge.js lookFor), `{}` on a new one.
 * @typedef {{ id: number, kind: ApplianceKind, name: string, run: string, at: number, width: number, height: number, depth: number, bottom: number, clear: { left: number, right: number, above: number }, counter: "over" | "stop", opens: "front" | "left" | "right", style?: FridgeStyle, look?: Partial<FridgeLook> }} Appliance */

const finite = (/** @type {unknown} */ v) => typeof v === "number" && Number.isFinite(v);
const nonneg = (/** @type {unknown} */ v) => finite(v) && /** @type {number} */ (v) >= 0;
const pos = (/** @type {unknown} */ v) => finite(v) && /** @type {number} */ (v) > 0;

/** A refrigerator's details as saved: the keys that are numbers in range (a share strictly between 0 and 1, the others more
 * than 0 or none at all), the rest dropped. Absent (a fridge saved before details) stays absent; a non-object is absent too.
 * @param {unknown} raw @returns {Partial<FridgeLook> | undefined} */
export function readLook(raw) {
  if (!raw || typeof raw !== "object") return undefined;
  const r = /** @type {Record<string, unknown>} */ (raw);
  /** @type {Partial<FridgeLook>} */
  const out = {};
  for (const k of FRIDGE_KEYS) {
    const v = r[k];
    if (!finite(v)) continue;
    const x = /** @type {number} */ (v);
    const share = k === "freezer" || k === "sideFreezer";
    if (share ? x > 0 && x < 1 : k === "door" || k === "handle" || k === "out" ? x > 0 : x >= 0) out[k] = x;
  }
  return out;
}

/** An appliance read back from the document: null when any part of it is not one (the rest of the room is kept).
 * @param {unknown} raw @returns {Appliance | null} */
export function readAppliance(raw) {
  if (!raw || typeof raw !== "object") return null;
  const a = /** @type {Record<string, any>} */ (raw);
  const c = a.clear;
  if (!Number.isInteger(a.id) || !KIND_KEYS.includes(a.kind) || typeof a.name !== "string" || typeof a.run !== "string") return null;
  if (!finite(a.at) || !pos(a.width) || !pos(a.height) || !pos(a.depth) || !nonneg(a.bottom)) return null;
  if (!c || typeof c !== "object" || !nonneg(c.left) || !nonneg(c.right) || !nonneg(c.above)) return null;
  if (a.counter !== "over" && a.counter !== "stop") return null;
  if (!OPENS.includes(a.opens)) return null;
  const style = a.kind === "refrigerator" && FRIDGE_STYLES.includes(a.style) ? { style: a.style } : {};
  const look = a.kind === "refrigerator" ? readLook(a.look) : undefined;
  return { id: a.id, kind: a.kind, name: a.name.slice(0, 40), run: a.run, at: a.at, width: a.width, height: a.height, depth: a.depth, bottom: a.bottom, clear: { left: c.left, right: c.right, above: c.above }, counter: a.counter, opens: a.opens, ...style, ...(look ? { look } : {}) };
}

/** The appliances a saved room holds, the valid ones. Absent in a room saved before appliances existed: [].
 * @param {unknown} raw @returns {Appliance[]} */
export function readAppliances(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x) => {
    const a = readAppliance(x);
    return a ? [a] : [];
  });
}

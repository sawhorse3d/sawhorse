// @ts-check
// Where the next new cabinet goes (the Place choice), said on the Generate button, and the
// three settings that go with it (the corner filler, the depth over the fridge) as they are kept:
// with the document, falling back to the app's value for a document that has none. A stored
// value can come from anyone: each is checked before it is used. Pure; no imports.

/** Every place a new cabinet can go, as stored. */
export const PLACES = ["right", "left", "cornerRight", "cornerLeft", "deadRight", "deadLeft", "apart"];

/** The place as stored, or "right" (the one a new document starts with). @param {unknown} v @returns {string} */
export const readPlace = (v) => (typeof v === "string" && PLACES.includes(v) ? v : "right");

/** A stored length: a finite number under 10 m, above 0 (or 0 itself where `zero` says it is a length), else `fallback`.
 * @param {unknown} v @param {number} fallback @param {boolean} [zero] */
export const readLength = (v, fallback, zero = false) => (typeof v === "number" && Number.isFinite(v) && (zero ? v >= 0 : v > 0) && v < 10 ? v : fallback);

/**
 * What the Generate button says, from where the cabinet goes: "Generate right of Pantry 1",
 * "Generate around the corner, right of Pantry 1", "Generate apart". "Generate cabinet" with no
 * cabinet to go against, and while a cabinet is edited (the button then makes a copy of it:
 * "Add another like this").
 * @param {string} place @param {string | null} anchor the cabinet it goes against, by name @param {boolean} editing
 */
export function generateLabel(place, anchor, editing) {
  if (editing) return "Add another like this";
  if (!anchor) return "Generate cabinet";
  if (place === "apart") return "Generate apart";
  const side = place.endsWith("Left") || place === "left" ? "left" : "right";
  if (place === "cornerRight" || place === "cornerLeft") return `Generate around the corner, ${side} of ${anchor}`;
  if (place === "deadRight" || place === "deadLeft") return `Generate closing a dead corner, ${side} of ${anchor}`;
  return `Generate ${side} of ${anchor}`;
}

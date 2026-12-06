// @ts-check
// A cabinet's row features, as settings: what covers its left and right sides (a finished end
// panel or a filler), an appliance opening beside it, a skin on its toe kick, the sink it takes,
// and whether an over-the-range microwave hangs under it. Their defaults are "none", so a cabinet
// that leaves them alone is built, kept and cut exactly as before they came. No imports:
// cabinet.js reads these for its defaults and normalize, and trim.js plans the parts
// (docs/research/row-features-sources.md).

const IN = 0.0254;
const MM = 0.001;
/** The width a filler starts at: 3 in, 50 mm. The one place: trimDefaults below and the corner filler
 * the cabinet panel asks for (main.js) both start from it. A starting value, not a standard.
 * @param {boolean} metric */
export const fillerStart = (metric) => (metric ? 50 * MM : 3 * IN);
/** A hand-laminated side's laminate: the thickness of a measured edge band (0.1 mm to 1/4 in).
 * A starting value: no maker's or standard's figure was found (audit 2026-12-05). */
export const LAMINATE_MIN = 0.1 * MM;
export const LAMINATE_MAX = 6.35 * MM;

/** What covers a side: nothing, a finished end panel, a filler, a scribe filler (a filler cut
 * wider by the scribe allowance, to scribe to the wall by hand), or laminate glued to the side's
 * outer face by hand after the cabinet is built (no plywood part: the row leaves its thickness).
 * @typedef {"none" | "panel" | "filler" | "scribe" | "laminate"} EndKind */
/** An appliance opening beside a cabinet: none, a preset (trim.js APPLIANCES), or another
 * opening of a typed width. An over-the-range microwave is not an opening in a row: it hangs
 * under a wall cabinet, which says so (`otr`).
 * @typedef {"none" | "dw-ge" | "dw-bosch" | "dw-bosch-int" | "range-free" | "range-slide" | "cooler-tcl" | "fridge" | "other"} OpenKind */
/** Which end of a cabinet stands in an inside corner as a blind corner base: neither, or the left or right end.
 * @typedef {"none" | "left" | "right"} BlindEnd */
/** The stock a toe-kick skin is cut from: the cabinet's carcass, door or back plywood, or none.
 * @typedef {"none" | "carcass" | "doors" | "back"} SkinStock */
/**
 * @typedef {{
 *   endLeft: EndKind, endRight: EndKind,
 *   endStock: "carcass" | "doors", endDown: "floor" | "box", endFront: "doors" | "carcass",
 *   endBand: "front" | "frontBottom" | "frontTopBottom" | "none", endScribe: number, endLaminate: number,
 *   fillerLeft: number, fillerRight: number,
 *   openLeft: OpenKind, openRight: OpenKind, openLeftWidth: number, openRightWidth: number,
 *   kickSkin: SkinStock,
 *   blind: BlindEnd, blindWidth: number, blindPanel: number,
 *   sinkWidth: number, sinkApron: boolean, otr: boolean,
 * }} TrimSizes
 */

export const END_KINDS = /** @type {const} */ (["none", "panel", "filler", "scribe", "laminate"]);
export const OPEN_KINDS = /** @type {const} */ (["none", "dw-ge", "dw-bosch", "dw-bosch-int", "range-free", "range-slide", "cooler-tcl", "fridge", "other"]);
export const SKIN_STOCKS = /** @type {const} */ (["none", "carcass", "doors", "back"]);
export const BLIND_ENDS = /** @type {const} */ (["none", "left", "right"]);

/**
 * Where a cabinet's row features start: none of them. The filler width is what a filler starts
 * at once one is picked: 3 in in an inch document, a width KraftMaid sells (BF3) and the filler it
 * ships with each blind corner base; 50 mm in a metric one, IKEA's planning guide's least filler
 * between a cabinet and a wall. Starting values, not a general standard (no table of filler widths
 * was found, and IKEA's Canadian checklist says 1 in). The scribe allowance starts at 0: none.
 * An opening's width is set from its preset when one is picked (trim.js APPLIANCES).
 * The laminate on a hand-laminated side starts at 0.9 mm in both unit systems: the owner's
 * starting value, to be measured (0.9 mm is what he expects his high-pressure laminate to be),
 * not a standard.
 * A blind corner base starts at none. Its blind width (the end of the carcass to the door's edge
 * line) starts at the base depth plus the corner filler: 23 1/4 + 3 = 26 1/4 in, 560 + 75 = 635
 * mm: Sawhorse's rule, no source. Its fixed panel starts at 8 in (200 mm): KraftMaid's 2016 Spec
 * Book p. 247 says "Blind panel (stile) is 8" wide" (a face-frame stile; medium confidence; the
 * 200 mm is Sawhorse's rounding of it). Starting values, not a standard
 * (docs/research/blind-corner-sources.md).
 * @param {boolean} metric @returns {TrimSizes}
 */
export function trimDefaults(metric) {
  return {
    endLeft: "none",
    endRight: "none",
    endStock: "carcass",
    endDown: "floor",
    endFront: "doors",
    endBand: "front",
    endScribe: 0,
    endLaminate: 0.9 * MM,
    fillerLeft: fillerStart(metric),
    fillerRight: fillerStart(metric),
    openLeft: "none",
    openRight: "none",
    openLeftWidth: 0,
    openRightWidth: 0,
    kickSkin: "none",
    blind: "none",
    blindWidth: metric ? 635 * MM : 26.25 * IN,
    blindPanel: metric ? 200 * MM : 8 * IN,
    sinkWidth: 0,
    sinkApron: false,
    otr: false,
  };
}

/**
 * The row features of saved settings, each one checked (a document can come from anyone):
 * a choice not offered, or a number that is not finite, takes its default.
 * @param {Record<string, unknown>} s the saved settings over the defaults @param {TrimSizes} d the defaults
 * @returns {TrimSizes}
 */
export function normalizeTrim(s, d) {
  /** @param {keyof TrimSizes} k */
  const num = (k) => {
    const v = s[k];
    return typeof v === "number" && Number.isFinite(v) ? v : /** @type {number} */ (d[k]);
  };
  /** @template {string} T @param {keyof TrimSizes} k @param {readonly T[]} options @returns {T} */
  const pick = (k, options) => (options.includes(/** @type {T} */ (s[k])) ? /** @type {T} */ (s[k]) : /** @type {T} */ (d[k]));
  const endLeft = pick("endLeft", END_KINDS);
  const endRight = pick("endRight", END_KINDS);
  // The laminate's thickness is kept only while a side uses it (else it is the default, so a
  // cabinet that does not laminate stores nothing for it); out of its limits it is the default.
  const typed = s.endLaminate;
  const laminate = (endLeft === "laminate" || endRight === "laminate") && typeof typed === "number" && Number.isFinite(typed) && typed >= LAMINATE_MIN - 1e-9 && typed <= LAMINATE_MAX + 1e-9 ? typed : d.endLaminate;
  return {
    endLeft,
    endRight,
    endStock: pick("endStock", /** @type {const} */ (["carcass", "doors"])),
    endDown: pick("endDown", /** @type {const} */ (["floor", "box"])),
    endFront: pick("endFront", /** @type {const} */ (["doors", "carcass"])),
    endBand: pick("endBand", /** @type {const} */ (["front", "frontBottom", "frontTopBottom", "none"])),
    endScribe: num("endScribe"),
    endLaminate: laminate,
    fillerLeft: num("fillerLeft"),
    fillerRight: num("fillerRight"),
    openLeft: pick("openLeft", OPEN_KINDS),
    openRight: pick("openRight", OPEN_KINDS),
    openLeftWidth: num("openLeftWidth"),
    openRightWidth: num("openRightWidth"),
    kickSkin: pick("kickSkin", SKIN_STOCKS),
    blind: pick("blind", BLIND_ENDS),
    blindWidth: num("blindWidth"),
    blindPanel: num("blindPanel"),
    sinkWidth: num("sinkWidth"),
    sinkApron: s.sinkApron === true,
    otr: s.otr === true,
  };
}

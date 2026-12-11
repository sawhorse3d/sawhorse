// @ts-check
// A blind corner base in a row: the filler strip a cabinet standing round the corner takes (a
// strip on its near side that butts the blind panel's face), and the check that warns of a cabinet
// standing in front of another's fronts when that one is not blind enough. Pure, so it is tested
// on its own; main.js reads the model and calls these. Kept apart from trim.js so that rowChecks'
// own callers are unchanged (docs/research/blind-corner-sources.md).
import { apply, compose, invert, placeNext, TOUCH } from "./row.js";
import { frontProud, rowChecks, trimEnds } from "./trim.js";

const IN = 0.0254;
const MM = 0.001;
const E = 1e-6;

/**
 * The widest corner filler a read source names: JLC, "Setting Kitchen Cabinets": fillers come "in 3-inch and 6-inch widths". A starting value for how far a neighbour may stand off the fronts and still be round the corner, not a standard.
 */
export const CORNER_REACH = 6 * IN;

/** @typedef {import("./cabinet.js").Sizes} Sizes */
/** @typedef {import("./trim.js").Checked} Checked */
/** @typedef {import("./row.js").Place} Place */
/** @typedef {import("./row.js").Frame} Frame */

/** A length in the document's system. @param {number} m @param {boolean} metric */
const len = (m, metric) => (metric ? `${Math.round((m / MM) * 10) / 10} mm` : `${Math.round((m / IN) * 1000) / 1000} in`);
/** How the messages write a length: the caller's `say` (the document's own way), else `len` (decimal, with its unit). @param {boolean} metric @param {((metres: number) => string) | undefined} say @returns {(m: number) => string} */
const writer = (metric, say) => say ?? ((m) => len(m, metric));

/** Whether the filler strip starts ticked: the cabinet a new one goes round the corner of is blind
 * at that end (a right turn at its right end, a left turn at its left). @param {{ blind: string }} end @param {Place | "apart"} place */
export const stripDefault = (end, place) => (place === "cornerRight" && end.blind === "right") || (place === "cornerLeft" && end.blind === "left");

/**
 * Where a new cabinet (`made`) stands round the corner of `end`, a cabinet of the row's end, and
 * what it is made with. With the strip on, its near side (a right turn: its left; a left turn: its
 * right) is a filler `filler` - proud wide, proud being how far `end`'s fronts stand out, and the
 * cabinet is placed with that proud as its offset, so its side ends up exactly `filler` in front of
 * the carcass front and the strip runs from the side to the blind panel's face. Refused (`error`)
 * when that width is not more than 0, or the near side already has an end or an opening.
 * With the strip off, or not round a corner: `made` and placeNext as before.
 * @param {{ sizes: Sizes, name: string } & import("./row.js").Cab} end @param {Sizes} made
 * @param {Place | "apart"} place @param {number} filler the corner filler @param {boolean} on @param {boolean} metric
 * @param {(metres: number) => string} [say] how a length is written in the messages (default: decimal, with its unit)
 * @returns {{ error: string | null, sizes: Sizes, frame: Frame | null }}
 */
export function cornerPlace(end, made, place, filler, on, metric, say) {
  const l = writer(metric, say);
  if (place === "apart") return { error: null, sizes: made, frame: null };
  const place0 = (/** @type {Sizes} */ s) => placeNext(end, { ...s, ends: trimEnds(s) }, place, filler);
  if (!on || (place !== "cornerRight" && place !== "cornerLeft")) return { error: null, sizes: made, frame: place0(made) };
  const proud = frontProud(end.sizes);
  const width = filler - proud;
  const near = place === "cornerRight" ? "left" : "right";
  const cap = near === "left" ? "Left" : "Right";
  if (!(width > E)) return { error: `The corner filler, ${l(filler)}, is not more than the ${l(proud)} ${end.name}'s fronts stand out: make the corner filler bigger, or untick Add the filler strip.`, sizes: made, frame: null };
  if ((near === "left" ? made.endLeft : made.endRight) !== "none" || (near === "left" ? made.openLeft : made.openRight) !== "none")
    return { error: `The filler strip takes the new cabinet's ${near} side: set ${cap} side and its opening to nothing in 11 · Ends, fillers and openings, or untick Add the filler strip.`, sizes: made, frame: null };
  const sizes = near === "left" ? { ...made, endLeft: /** @type {const} */ ("filler"), fillerLeft: width } : { ...made, endRight: /** @type {const} */ ("filler"), fillerRight: width };
  return { error: null, sizes, frame: placeNext(end, { ...sizes, ends: trimEnds(sizes) }, place, proud) };
}

/** Turned a quarter about the vertical: its x and y axes are the other's y and x. @param {Frame} r */
const quarter = (r) => {
  const L = r.linear;
  const near = (/** @type {number} */ a, /** @type {number} */ b) => Math.abs(a - b) < 1e-6;
  return near(L[2][2], 1) && near(L[0][0], 0) && near(L[1][1], 0) && near(Math.abs(L[0][1]), 1) && near(Math.abs(L[1][0]), 1);
};

/**
 * Each cabinet standing round a corner in front of another's door or drawer fronts (turned a
 * quarter, in front of its carcass, over its width and height) when that one is not blind at that
 * end, or its blind width is less than the neighbour's depth plus how far the neighbour's fronts
 * stand out. `c` is the one in front of which it stands, `o` the one that stands there, `side` the
 * end of `c`, `need` the least blind width, `give` the width to make it. The neighbour's box clears the
 * door from where it stands: its near edge across `c` (c.width - lo[0] at the right end, hi[0] at the
 * left), plus the corner filler (the gap in front of `c`) for `give`. `need` adds how far the neighbour's
 * fronts stand out (they are what the door must clear), and `give` is not less than the least.
 * @param {Checked[]} row the row, left to right @param {Checked[]} all every cabinet of ours
 * @returns {{ c: Checked, o: Checked, side: "left" | "right", need: number, give: number }[]}
 */
function blindGaps(row, all) {
  /** @type {{ c: Checked, o: Checked, side: "left" | "right", need: number, give: number }[]} */
  const out = [];
  for (const c of row) {
    if (c.sizes.layout === "shelves") continue;
    const inv = invert(c.world);
    for (const o of all) {
      if (o === c || row.includes(o)) continue;
      const r = compose(inv, o.world);
      if (!quarter(r)) continue;
      /** @type {number[][]} */
      const pts = [];
      for (const x of [0, o.width]) for (const y of [0, o.depth]) for (const z of [0, o.height]) pts.push(apply(r, [x, y, z]));
      const lo = [0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k])));
      const hi = [0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k])));
      const inFront = hi[1] <= TOUCH && Math.min(hi[0], c.width) - Math.max(lo[0], 0) > TOUCH && Math.min(hi[2], c.height) - Math.max(lo[2], 0) > TOUCH;
      if (!inFront) continue;
      // A cabinet standing further off than the corner's reach is across the room, not round the corner.
      if (-hi[1] > CORNER_REACH + E) continue;
      // The end is the one the neighbour's back points to: its depth axis (y) in c's axes, column 1 of r.
      const side = r.linear[0][1] > 0 ? "right" : "left";
      // The box's edge across c, from the end the blind width starts at; the fronts stand proud of the box toward c's door.
      const box = side === "right" ? c.width - lo[0] : hi[0];
      const need = box + frontProud(o.sizes);
      if (c.sizes.blind === side && c.sizes.blindWidth >= need - E) continue;
      out.push({ c, o, side, need, give: Math.max(box + Math.max(0, -hi[1]), need) });
    }
  }
  return out;
}

/**
 * A warning for each such cabinet (blindGaps). Each names both cabinets and the blind width it needs.
 * @param {Checked[]} row the row, left to right @param {Checked[]} all every cabinet of ours @param {boolean} metric
 * @param {(metres: number) => string} [say] how a length is written (default: decimal, with its unit)
 * @returns {string[]}
 */
export function blindChecks(row, all, metric, say) {
  const l = writer(metric, say);
  return blindGaps(row, all).map(({ c, o, side, need, give }) => {
    const why = c.sizes.blind === side ? `its blind width is ${l(c.sizes.blindWidth)}, less than the ${l(need)} that ${o.name}'s depth and fronts take` : `${c.name} is not blind at its ${side} end`;
    return `${o.name} stands round the corner in front of ${c.name}'s fronts, and ${why}. Make ${c.name} blind ${side} with a blind width of at least ${l(give)} (${o.name}'s depth plus the corner filler), in 11 · Ends, fillers and openings.`;
  });
}

/**
 * The fix for each of those warnings: the cabinet to make blind (`id`, `name`), at which end, and
 * the blind width the warning names. One for each cabinet and end (two neighbours in front of the
 * same end ask for the wider).
 * @param {Checked[]} row @param {Checked[]} all
 * @returns {{ id: number, name: string, side: "left" | "right", width: number }[]}
 */
export function blindFixes(row, all) {
  /** @type {{ id: number, name: string, side: "left" | "right", width: number }[]} */
  const out = [];
  for (const { c, side, give } of blindGaps(row, all)) {
    const same = out.find((f) => f.id === c.id && f.side === side);
    if (same) same.width = Math.max(same.width, give);
    else out.push({ id: c.id, name: c.name, side, width: give });
  }
  return out;
}

/** The row checks and the blind corner's, together. `say` writes the blind corner's lengths; the row checks (trim.js) keep their own decimal text. @param {Checked[]} row @param {Checked[]} all @param {boolean} metric @param {(metres: number) => string} [say] */
export const checksAround = (row, all, metric, say) => [...rowChecks(row, all, metric, say), ...blindChecks(row, all, metric, say)];

// @ts-check
// What fills the space left over at the end of a row on a run (runfill.js runGaps): for each end
// with a gap, one line and the changes that fit, each a new set of settings for the end cabinet
// that the planner accepts (a change the planner refuses is not offered). Pure; main.js shows the
// lines and makes a change as one undo step.
import { blindOn } from "./blind.js";
import { runGaps } from "./runfill.js";
import { planCabinet } from "./trim.js";
import { TOUCH } from "./row.js";

const IN = 0.0254;
const MM = 0.001;
/** A scribe allowance of 0 is a plain filler: it starts at 1/2 in, or 12 mm (the owner's setting). */
const scribeStart = (/** @type {boolean} */ metric) => (metric ? 12 * MM : 0.5 * IN);
/** The narrowest cabinet worth adding: 9 in (229 mm), as the Room layout's smallest. A starting value: no maker's or standard's figure was found (audit 2026-12-05). */
const newLeast = (/** @type {boolean} */ metric) => (metric ? 229 * MM : 9 * IN);

/** @typedef {import("./cabinet.js").Sizes} Sizes */
/** @typedef {import("./trim.js").Checked} Checked */
/** One change that fits: `sizes` the end cabinet's new settings (none for a new cabinet), `used`
 * how much of the gap it fills, `shift` how far the whole row moves along itself afterwards (the
 * left end grows left, so the row, which stays where its left cabinet is, moves left by `used`).
 * @typedef {{ id: "filler" | "scribe" | "wider" | "panel" | "new", label: string, help?: string, sizes?: Sizes, used: number, shift: number, width?: number }} Offer */
/** @typedef {{ side: "left" | "right", gap: number, stop: string, line: string, why?: string, offers: Offer[] }} End */

/** A length as the document shows it (units.format has no unit: the fields carry it), with the document's unit after it, for a sentence that stands alone. Feet and inches carry their own marks. @param {string} shown units.format's text @param {string} system units.system() @param {string} short units.short() */
export const withUnit = (shown, system, short) => (system === "ft-in" || !short ? shown : `${shown} ${short}`);

/** "Run A: 2 3/8 in left over at the right end" (", before Base 3" when a cabinet stops it). @param {string} run @param {"left" | "right"} side @param {number} gap @param {string} stop @param {(m: number) => string} fmt */
export const lineOf = (run, side, gap, stop, fmt) => `${run}: ${fmt(gap)} left over at the ${side} end${stop === run ? "" : `, before ${stop}`}`;

/**
 * The ends of the row with a gap, each with what fits. At a side that already has an end panel
 * or filler only a wider cabinet or a new one fit (they go past what stands there); a blind
 * end is never made wider. `draft` is the settings a new cabinet would start from: it is offered
 * when the gap, less what stands beside it, is at least 9 in (229 mm) and the planner takes it.
 * `blockers`: the room's appliance boxes on the run (runfill.js solidBlocker), which the gap stops at.
 * @param {{ row: Checked[], run: { name: string } & import("./runfill.js").Box, others: Checked[], metric: boolean, fmt: (m: number) => string, draft?: Sizes, blockers?: (import("./runfill.js").Box & { name: string })[] }} a
 * @returns {End[]}
 */
export function fillOffers({ row, run, others, metric, fmt, draft, blockers = [] }) {
  const g = runGaps(row, run, others, blockers);
  /** @type {End[]} */
  const out = [];
  for (const side of /** @type {const} */ (["left", "right"])) {
    const { gap, stop } = g[side];
    if (!(gap > 0)) continue;
    const c = side === "right" ? row[row.length - 1] : row[0];
    const m = c.metric ?? metric;
    const s = c.sizes;
    const [slot, wide, key] = side === "right" ? /** @type {const} */ (["endRight", "fillerRight", "Right"]) : /** @type {const} */ (["endLeft", "fillerLeft", "Left"]); // the end piece, its width, the side as said
    const free = s[slot] === "none";
    const shift = (/** @type {number} */ used) => (side === "left" ? -used : 0);
    /** @type {Offer[]} */
    const list = [];
    /** @param {Offer["id"]} id @param {string} label @param {Sizes} sizes @param {number} used @param {string} [help] */
    const add = (id, label, sizes, used, help) => {
      if (!planCabinet(sizes, m).error) list.push({ id, label, ...(help ? { help } : {}), sizes, used, shift: shift(used) });
    };
    if (free) {
      add("filler", "Filler", { ...s, [slot]: "filler", [wide]: gap }, gap);
      const allowance = s.endScribe > 0 ? s.endScribe : scribeStart(m);
      add("scribe", "Scribe filler", { ...s, [slot]: "scribe", [wide]: gap, endScribe: allowance }, gap, s.endScribe > 0 ? `Cut ${fmt(allowance)} wider, scribed to the wall.` : `Your setting: the scribe allowance is 0, so it is set to ${fmt(allowance)}.`);
    }
    if (!(blindOn(s) && s.blind === side)) add("wider", `Make ${c.name} wider`, { ...s, width: s.width + gap }, gap);
    if (free && Math.abs(gap - s.thickness) <= 0.5 * MM) add("panel", "End panel", { ...s, [slot]: "panel" }, s.thickness);
    if (draft) {
      // What stands beside the draft's sides: nothing for a bare side or one laminated by hand (the
      // laminate is within the cabinet's width), the stock for an end panel, else the filler.
      const beside = (/** @type {string} */ kind, /** @type {number} */ filler) => (kind === "none" || kind === "laminate" ? 0 : kind === "panel" ? draft.thickness : filler);
      const pieces = beside(draft.endLeft, draft.fillerLeft) + beside(draft.endRight, draft.fillerRight);
      const open = (draft.openLeft === "none" ? 0 : draft.openLeftWidth) + (draft.openRight === "none" ? 0 : draft.openRightWidth);
      const width = gap - pieces - open;
      if (gap >= newLeast(m) - TOUCH && width >= newLeast(m) - TOUCH && !planCabinet({ ...draft, width }, m).error) list.push({ id: "new", label: "New cabinet", used: gap, shift: 0, width });
    }
    const line = lineOf(run.name, side, gap, stop, fmt);
    const why = list.length ? undefined : free ? `Nothing fits: the planner takes no change here.` : `${key} side already has an end panel or filler: clear it in 11 · Ends, fillers and openings for a filler.`;
    out.push({ side, gap, stop, line, ...(why ? { why } : {}), offers: list });
  }
  return out;
}

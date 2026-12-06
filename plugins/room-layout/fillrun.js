// @ts-check
// A run just drawn asks what to fill it with (docs/ONE-FLOW.md, F2): the pure part. What the Cabinet generator is asked (its
// "run-offers" and "make-on-run", plugins/cabinet-generator/runmake.js), where each cabinet of a fill stands on the run and what it
// is called, whether the room lets it stand there, and the words the block and the status say. main.js asks, shows the block and
// presses the buttons. Nothing here is saved in the room: a fill is the cabinet plugin's undo steps. Unit-tested in
// src/plugins/room-fillrun.test.ts.
import { alongRun, frameOnRun, membership, runEnds, TOL, wallName, whyNot } from "./room.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").Run} Run */
/** @typedef {import("./room.js").Cab} Cab */
/** @typedef {import("./room.js").Frame} Frame */
/** What the Cabinet generator offers for a count: the width, depth and height of each cabinet. @typedef {{ count: number, width: number, depth: number, height: number }} Offer */

/** The plugin that answers, and what the room asks of it (its plugin.json `contributes.requests`). */
export const CABINETS = "com.sawhorse3d.cabinet-generator";
export const OFFERS = "run-offers";
export const MAKE = "make-on-run";
/** How many cabinets a run is offered to be filled with. */
export const COUNTS = [1, 2, 3];
/** The button that puts the block away; the others are `fillRun_<count>`. */
export const LEAVE_ID = "fillRun_0";

/** A length as the document shows it with its unit after it, for a line that stands alone ("57 in", "1450 mm"): `units.format` writes a number with no unit, and feet and inches carry their own marks. Same rule as the Cabinet panel's (cabinet-generator unitsay.js). @param {string} shown units.format's text @param {string} system units.system() @param {string} short units.short() */
export const withUnit = (shown, system, short) => (system === "ft-in" || !short ? shown : `${shown} ${short}`);

/** The question for the Cabinet generator. @param {Run} r */
export const offersAsk = (r) => ({ kind: r.kind, length: r.to - r.from, counts: COUNTS });

/**
 * What the block says: the run is empty and these fill it, or the Cabinet plugin did not answer (`offers` null), or no count fits
 * (`why` is the planner's line, folded under "Why?"). `length` and each width are written by the caller (`fmt`).
 * @param {string} id @param {string} length @param {Offer[] | null} offers @param {string} [why]
 * @returns {{ text: string, more?: string }}
 */
export function fillNote(id, length, offers, why) {
  if (offers === null) return { text: `Run ${id} is empty · ${length}. Make a cabinet in the Cabinet panel, then Place it.` };
  if (!offers.length) return { text: `Run ${id} is ${length}: no cabinet fits it.`, ...(why ? { more: why } : {}) };
  return { text: `Run ${id} is empty · ${length}. Fill with:` };
}

/** The longest line of the planner's the block shows. */
const WHY_MAX = 300;
/**
 * The Cabinet generator's answer to "run-offers", checked (it is another plugin's data): each offer a whole count of the ones asked
 * with a width, depth and height that are finite and more than 0 and whose count of widths is the run's length. Anything else is
 * left out; an answer that is not a list of offers at all is no answer (`offers` null, as when the plugin does not answer).
 * @param {unknown} answer @param {number} length the run's, in metres
 * @returns {{ offers: Offer[] | null, why: string }}
 */
export function readOffers(answer, length) {
  const a = answer && typeof answer === "object" ? /** @type {{ offers?: unknown, why?: unknown }} */ (answer) : {};
  if (!Array.isArray(a.offers)) return { offers: null, why: "" };
  const num = (/** @type {unknown} */ v) => typeof v === "number" && Number.isFinite(v) && v > 0;
  /** @type {Offer[]} */
  const offers = [];
  for (const o of a.offers) {
    if (!o || typeof o !== "object" || !COUNTS.includes(o.count) || offers.some((x) => x.count === o.count)) continue;
    if (num(o.width) && num(o.depth) && num(o.height) && Math.abs(o.width * o.count - length) < 1e-6) offers.push({ count: o.count, width: o.width, depth: o.depth, height: o.height });
  }
  offers.sort((x, y) => x.count - y.count);
  return { offers, why: typeof a.why === "string" ? a.why.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").trim().slice(0, WHY_MAX) : "" };
}

/** The name of the ladder base the Cabinet generator says it put the row on, or null (it is shown, never used). @param {unknown} answer */
export function ladderOf(answer) {
  const l = answer && typeof answer === "object" ? /** @type {{ ladder?: unknown }} */ (answer).ladder : null;
  return typeof l === "string" && l.trim() ? l.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").trim().slice(0, 60) : null;
}

/** The buttons under the note: one for each offer ("2 × 28 1/2 in"), then "Leave it empty". @param {Offer[]} offers @param {(m: number) => string} fmt */
export function fillButtons(offers, fmt) {
  return [...offers.map((o) => ({ id: `fillRun_${o.count}`, label: `${o.count} × ${fmt(o.width)}` })), { id: LEAVE_ID, label: "Leave it empty" }];
}

/** The status after a fill: "Run B: 2 cabinets, 28 1/2 in each, on Base frame 1." @param {string} id @param {number} count @param {string} width @param {string | null} ladder */
export const doneLine = (id, count, width, ladder) => `Run ${id}: ${count} ${count === 1 ? "cabinet" : "cabinets"}, ${width}${count === 1 ? "" : " each"}${ladder ? `, on ${ladder}` : ""}.`;

/**
 * How deep run `r` must be to take the cabinets standing on it, each measured front to back as it was made (a wall cabinet is its
 * box and its door), or null when the run is as deep as the deepest already.
 * @param {Room} room @param {Run} r @param {Cab[]} cabs every cabinet in the model @returns {number | null}
 */
export function runNeeds(room, r, cabs) {
  const deepest = Math.max(0, ...(membership(room, cabs).byRun.get(r.id) ?? []).map((m) => m.cab.max[1] - m.cab.min[1]));
  return deepest > r.depth + TOL ? deepest : null;
}

/** Why the room refuses a cabinet where it would stand, as one line. @param {string} label @param {string} why as `whyNot` says it */
const refusal = (label, why) => (why.startsWith("past ") ? `${label} would stick ${why}: pick a narrower fill.` : `${label} would be ${why}: move it off the run first.`);

/**
 * What the room asks the Cabinet generator to make, or the one line that refuses: each cabinet of `offer` side by side from the run's
 * left end, its back on the wall, on the floor (a wall run's cabinets at its bottom), labelled as `relabel` labels (the run's letters
 * and 1, 2, 3). Each is checked by the room's own rules: the run must be empty, nothing past its end or in another cabinet, nothing
 * in a door or walkway, nor over a window. The cabinet plugin checks again whatever it is sent.
 * @param {Room} room @param {Run} r @param {Offer} offer @param {Cab[]} cabs every cabinet in the model
 * @returns {{ error: string } | { error?: undefined, data: { kind: string, count: number, width: number, frames: Frame[], labels: string[], title: string }, cabs: Cab[] }}
 */
export function fillPlan(room, r, offer, cabs) {
  if ((membership(room, cabs).byRun.get(r.id) ?? []).length) return { error: `Run ${r.id} has a cabinet on it now: the fill was for an empty run.` };
  const { count, width, depth, height } = offer;
  const z0 = r.kind === "wall" ? r.bottom : 0;
  const frames = Array.from({ length: count }, (_, i) => frameOnRun(room, r, { min: [0, 0, 0], max: [width, depth, height] }, i * width, z0));
  const labels = frames.map((_, i) => `${r.id}${i + 1}`);
  const made = frames.map((world, i) => /** @type {Cab} */ ({ id: -(i + 1), name: labels[i], min: [0, 0, 0], max: [width, depth, height], world }));
  const { forward } = runEnds(room, r);
  for (const c of made) {
    const why = whyNot(room, r, c, [...cabs, ...made.filter((x) => x !== c && x.id > c.id)]);
    if (why) return { error: refusal(c.name, why) };
    const a = alongRun(room, r, c);
    const [s0, s1] = forward ? [r.from + a.t0, r.from + a.t1] : [r.to - a.t1, r.to - a.t0];
    for (const o of room.openings) {
      if (o.wall !== r.wall || o.to <= s0 + TOL || o.from >= s1 - TOL) continue;
      if (o.kind !== "window" ? a.z0 < o.head - TOL : a.z1 > o.sill + TOL && a.z0 < o.head - TOL) return { error: `${c.name} would ${o.kind === "window" ? "cover" : "stand in"} the ${o.kind} on wall ${wallName(r.wall)}: pick another fill, or shorten run ${r.id}.` };
    }
  }
  return { data: { kind: r.kind, count, width, frames, labels, title: `Fill run ${r.id} with ${count} ${count === 1 ? "cabinet" : "cabinets"}` }, cabs: made };
}

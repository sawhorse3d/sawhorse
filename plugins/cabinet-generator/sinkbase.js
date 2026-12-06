// @ts-check
// A farmhouse (apron-front) sink's base. The sink's body drops between the sides; its apron is wider and laps the
// sides' front edges, so a frameless side needs no cut. What changes is in front and inside: the doors start under the
// apron, the front stretcher goes under the bowl, the rear one stops behind the sink, and a rail with two posts on each
// side carries it. Every size is the maker's (docs/research/sink-base-sources.md), or typed from the sink's own sheet.
// A cabinet with `apron: "none"` never uses this.
//
// Axes are the cabinet's (cabinet.js): y = 0 the carcass front, z up from the floor.
import { partMesh } from "./mesh.js";

const IN = 0.0254;
const MM = 0.001;

/** @typedef {{ body: number, deep: number, high: number, doors: number, rail: number, base: number }} ApronSink metres */

/** Kohler's spec sheets, page 3 (inches): the body behind the apron across and front to back, the sink's whole height, the
 * least from the cabinet's top to the doors' (its "IMPORTANT!" note), and the narrowest base. `rail` is how far below the
 * cabinet's top the support goes: installation guide 1159656-2-C p. 5 (K-6487, K-6489) and 1400422-2-A p. 4 (short apron). */
export const APRONS = {
  k6489: { label: "Kohler Whitehaven K-6489, 36 in base", body: 34, deep: 19.3125, high: 9.625, doors: 9, rail: 0.625, base: 36, apron: [35.6875, 8.8125] },
  k6488: { label: "Kohler Whitehaven K-6488, short apron, 36 in base", body: 34, deep: 19.3125, high: 9.625, doors: 6.875, rail: 0.5, base: 36, apron: [35.5, 6.6875] },
  k6487: { label: "Kohler Whitehaven K-6487, 30 in base", body: 28, deep: 19.3125, high: 9.625, doors: 9, rail: 0.625, base: 30, apron: [29.6875, 8.8125] },
};
export const APRON_KINDS = /** @type {const} */ (["none", "k6489", "k6488", "k6487", "other"]);

/** Starting values, not a maker's: a support rail and post as wide as a 2 x 4's face (Kohler draws framing lumber and gives no
 * width), the room over the doors past the maker's least, the room behind the sink, and how much of its rim lies on each rail. */
const FRAME = 3.5 * IN;
const OVER_DOORS = 3 * MM;
const BEHIND = 3 * MM;
const BEARING = 6 * MM;
/** The front post starts behind the hinges: an open 71B3550 reaches 66.5 mm in (Blum's CLIP top brochure p. 21). */
const PAST_HINGE = 70 * MM;
/** From the doors' top to the front stretcher: room for the top hinge over it, so short doors keep their hinges far apart
 * (a cup 1 in from the door's end, half its plate's 52 mm, and a little).
 * The 54 mm is a starting value: no maker's or standard's figure was found (audit 2026-12-05). */
const HINGE_ROOM = 54 * MM;

/** @typedef {{ apron: typeof APRON_KINDS[number], apronBody: number, apronDeep: number, apronHigh: number, apronDoors: number, apronRail: number }} ApronSizes */
/** @typedef {import("./cabinet.js").Sizes} Sizes */

/** None. An "other" sink has no sizes until they are typed from its sheet. @returns {ApronSizes} */
export const apronDefaults = () => ({ apron: "none", apronBody: 0, apronDeep: 0, apronHigh: 0, apronDoors: 0, apronRail: 0 });

/** Saved settings, checked. @param {Record<string, unknown>} s @returns {ApronSizes} */
export function normalizeApron(s) {
  const apron = APRON_KINDS.find((k) => k === s.apron) ?? "none";
  const num = (/** @type {unknown} */ v) => (apron === "other" && typeof v === "number" && Number.isFinite(v) && v > 0 && v < 2 ? v : 0);
  return { apron, apronBody: num(s.apronBody), apronDeep: num(s.apronDeep), apronHigh: num(s.apronHigh), apronDoors: num(s.apronDoors), apronRail: num(s.apronRail) };
}

/** @param {{ apron?: string }} s */
export const apronOn = (s) => !!s.apron && s.apron !== "none";

/** The sink's sizes, in metres. @param {Sizes} s @returns {ApronSink} */
function sinkOf(s) {
  if (s.apron === "other" || s.apron === "none") return { body: s.apronBody, deep: s.apronDeep, high: s.apronHigh, doors: s.apronDoors, rail: s.apronRail, base: 0 };
  const { label: _, apron: __, ...k } = APRONS[s.apron];
  return /** @type {ApronSink} */ (Object.fromEntries(Object.entries(k).map(([n, v]) => [n, v * IN])));
}

/** How far from the doors' top their pull goes, in inches: past the front stretcher behind them. Under a short apron the doors
 * are taller and that stretcher is lower on them. A starting value. @param {{ apron?: string }} s */
export const apronPull = (s) => (s.apron === "k6488" ? 2.5 : 3.25);

/** Where the doors end: the maker's least under the cabinet's top, and a little. @param {Sizes} s */
export const apronDoorTop = (s) => s.height - sinkOf(s).doors - OVER_DOORS;

/**
 * What the sink changes inside. `railEnd` is where the rear stretcher ends, `wide` the stretchers' width.
 * `under`: the front stretcher, below the bowl. `rear`: the rear one, front and back. `rails` and `posts`: what carries the sink
 * on each side, [front, back, bottom, top].
 * @param {Sizes} s @param {number} railEnd @param {number} wide
 */
export function apronLayout(s, railEnd, wide) {
  const k = sinkOf(s);
  const t = s.thickness;
  const under = Math.min(s.height - k.rail - k.high, apronDoorTop(s) - HINGE_ROOM) - t;
  const back = Math.max(k.deep + BEHIND, railEnd - wide);
  const top = s.height - k.rail;
  const floor = (s.base === "toekick" ? s.toeKick : 0) + t;
  const front = Math.max(PAST_HINGE, wide + 1 * MM);
  return {
    under,
    rear: /** @type {[number, number]} */ ([back, railEnd]),
    rail: /** @type {[number, number, number, number]} */ ([0, back, top - FRAME, top]),
    posts: /** @type {[number, number, number, number][]} */ ([[front, front + FRAME, floor, top - FRAME], [back - FRAME, back, floor, top - FRAME]]),
  };
}

/**
 * What cannot be built, with what to change, or null.
 * @param {Sizes} s @param {number} railEnd @param {number} wide the stretchers' width @param {number} least the narrowest rear stretcher @param {(m: number) => string} say
 */
export function apronIssue(s, railEnd, wide, least, say) {
  if (!apronOn(s)) return null;
  const k = sinkOf(s);
  if (s.layout !== "doors" || s.front !== "overlay" || (s.blind ?? "none") !== "none") return "A farmhouse sink goes over full overlay doors: set Style to Doors and shelves, Mounting to Full overlay and Blind corner to None.";
  if (s.shelves > 0) return "The sink and its drain fill this cabinet: set Shelves to 0.";
  if (s.top !== "stretchers") return "The sink drops in from above: set Top to Two stretchers.";
  if (!(k.body > 0 && k.deep > 0 && k.high > 0 && k.doors > 0 && k.rail > 0)) return "Type the farmhouse sink's five sizes from its maker's sheet, or pick one of the listed sinks.";
  if (s.width < k.base - 0.5 * MM) return `This sink needs a base cabinet at least ${say(k.base)} wide; this one is ${say(s.width)}.`;
  const inner = s.width - 2 * s.thickness;
  if (inner < k.body) return `The sink's body is ${say(k.body)} wide and the cabinet is ${say(inner)} inside: make the cabinet at least ${say(k.body + 2 * s.thickness)} wide.`;
  const widest = k.body + 4 * s.thickness - 2 * BEARING;
  if (s.width > widest + 1e-9) return `The sink would miss its support rails: make the cabinet at most ${say(widest)} wide.`;
  if (railEnd - k.deep - BEHIND < least - 1e-9) {
    // Three dowels or screws need a wide stretcher, and Häfele's chart ends at 24 in deep: deeper is no way out there.
    if (s.fastener !== "none" && !s.dados) return "The sink leaves no room for three dowels or screws in the rear stretcher: use blind dados.";
    return `The sink leaves no room for the rear stretcher: make the cabinet ${say(least + k.deep + BEHIND - railEnd)} deeper.`;
  }
  const L = apronLayout(s, railEnd, wide);
  const floor = L.posts[0][2];
  if (!(L.under - floor > 4 * IN) || !(apronDoorTop(s) - floor > 4 * IN)) return "The cabinet is too short for a door under this sink: make it taller.";
  if (L.posts[0][1] > L.posts[1][0]) return "The cabinet is too shallow for the sink's posts: make it deeper.";
  return null;
}

/** The shop sheet's rows. @param {Sizes} s @param {(m: number) => string} say @param {boolean} narrowed the rear stretcher was made narrower @returns {[string, string, string, string, string][]} */
export function apronRows(s, say, narrowed) {
  const k = sinkOf(s);
  /** @type {[string, string, string, string, string][]} */
  const rows = [
    ["Sink support", `A rail ${say(k.rail)} below the top on each side, on two posts: construction adhesive and screws, shorter than the two thicknesses. Kohler asks the frame to hold 300 lb (136 kg)`, "-", "-", "Hand"],
    ["Sink support", "The sink goes in before the countertop, its apron against the sides' front edges. Its rim may not stand above the cabinet's top: check with the sink itself before the rails are fixed", "-", "-", "Hand"],
  ];
  if (narrowed) rows.push(["Stretchers", `The rear one is narrower, to stand behind the sink (${say(k.deep)} deep behind its apron)`, "-", "-", "Hand"]);
  return rows;
}

/** The sink's material in the model. @type {{ name: string, color: [number, number, number, number] }} */
export const SINK = { name: "Farmhouse sink", color: [246, 246, 242, 255] };
/** How far the apron stands in front of the cabinet, and the rim's thickness: the same on all three sheets. */
const APRON_DEEP = 2.25 * IN;
const RIM = 0.4375 * IN;
/** The bowl's walls as drawn: for the eye only. */
const WALL = 1.75 * IN;

/** The sink where it stands, to look at: never cut, and left out of the cut list. A typed sink's apron is not known, so it is not
 * drawn. @param {Sizes} s @returns {import("./cabinet.js").Part[]} */
export function sinkShown(s) {
  if (!apronOn(s) || s.apron === "other" || s.apron === "none") return [];
  const k = sinkOf(s);
  const [w, h] = APRONS[s.apron].apron.map((v) => v * IN);
  const side = (w - k.body) / 2;
  const deep = APRON_DEEP + k.deep;
  const size = /** @type {[number, number, number]} */ ([w, deep, k.high]);
  const mesh = partMesh(SINK.name, size, [
    { min: [0, APRON_DEEP, 0], max: [side, deep, k.high] },
    { min: [w - side, APRON_DEEP, 0], max: [w, deep, k.high] },
    // Under the rim, which lies on the rails: the bowl is an inch in.
    { min: [0, APRON_DEEP, 0], max: [side + 1 * IN, deep, k.high - RIM] },
    { min: [w - side - 1 * IN, APRON_DEEP, 0], max: [w, deep, k.high - RIM] },
    { min: [0, 0, 0], max: [w, APRON_DEEP, k.high - h] },
    { min: [side + WALL, APRON_DEEP, WALL / 2], max: [w - side - WALL, deep - WALL, k.high] },
  ]);
  return [{ name: SINK.name, material: SINK.name, blank: size, copies: [{ at: [(s.width - w) / 2, -APRON_DEEP, s.height - k.rail + RIM - k.high], name: SINK.name }], mesh, grain: "none", bought: true }];
}

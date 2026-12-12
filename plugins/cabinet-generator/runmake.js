// @ts-check
// A new run asks what to fill it with, and the cabinets are made on it (docs/ONE-FLOW.md, F2). The two requests the Room layout
// plugin makes of this one (plugin.ask; docs/adr/0015-plugins-asking-plugins.md): "run-offers" (what widths of a cabinet of a kind fit
// a run of a length) and "make-on-run" (make cabinets at the frames the room worked out). What comes in is another plugin's data:
// everything is checked here before anything is planned, and a bad request throws one plain line. Pure (no app calls): main.js reads
// the model, passes it in, and makes what planMake returns in one batch. Each cabinet is started as the panel starts one
// (overrowplan.js startedOver: a preset, the project's height for its kind, no toe kick under a ladder base, the project's pulls),
// at the width given, and planned by the planner. Unit-tested in src/plugins/cabinet-runmake.test.ts.
import { validFrame } from "./keep.js";
import { FIRST, standingIn, startedOver } from "./overrowplan.js";
import { freeName, rigid } from "./row.js";
import { planCabinet } from "./trim.js";

/** @typedef {import("./cabinet.js").Sizes} Sizes */
/** @typedef {import("./row.js").Frame} Frame */
/** @typedef {"base" | "wall" | "tall"} Kind */
/** The most equal widths a run is offered to be filled with. */
export const MOST = 3;
/** The most cabinets one request makes: a pack of standard widths on a long wall. A limit on one step, not a size. */
export const MOST_MADE = 8;
const IN = 0.0254;
/**
 * The shop's standard widths for a fill, widest first, in an inch document: bases 36 and 30 in and pantries 25 in, the owner's
 * own (docs/ONE-FLOW.md, F2 "Fill with"); uppers the bases' widths, so their joints line up with the cabinets under them.
 * Starting values until Project setup holds them. A metric document has none and is offered equal widths only.
 * @type {Record<Kind, number[]>}
 */
export const STANDARD = { base: [36 * IN, 30 * IN], wall: [36 * IN, 30 * IN], tall: [25 * IN] };
/** The narrowest cabinet a pack ends on: 9 in, the Room layout's smallest run (room.js MIN_RUN). Less is added to the last cabinet. */
export const NARROWEST = 9 * IN;

/**
 * A run's length in standard widths, one pack for each: as many of the width as fit from the run's left end, then what is left as
 * a last cabinet when it is 9 in or more, else added to the last one (never a sliver). None for a width longer than the run.
 * @param {number} length @param {number[]} widths @returns {number[][]} each pack's widths, left to right, summing to `length`
 */
export function standardPacks(length, widths) {
  const EPS = 1e-6;
  /** @type {number[][]} */
  const out = [];
  for (const w of widths) {
    const n = Math.floor((length + EPS) / w);
    if (n < 1) continue;
    const rest = length - n * w;
    const pack = rest <= EPS ? Array(n).fill(w) : rest >= NARROWEST - EPS ? [...Array(n).fill(w), rest] : [...Array(n - 1).fill(w), w + rest];
    if (!out.some((p) => p.length === pack.length && p.every((x, i) => Math.abs(x - pack[i]) <= EPS))) out.push(pack);
  }
  return out;
}
/** The room's label for a cabinet on a run: the run's letters and its place ("B1"; room.js LABEL, without the dot). */
const LABEL = /^[A-Z]{1,2}\d{1,3}$/;
/** The longest title kept for the undo step. */
const TITLE_MAX = 60;

/** Throws the one line. @param {string} line @returns {never} */
const refuse = (line) => {
  throw new Error(line);
};
/** @param {unknown} v @returns {v is Record<string, unknown>} */
const plain = (v) => !!v && typeof v === "object" && !Array.isArray(v);
/** @param {unknown} v @returns {v is number} */
const finite = (v) => typeof v === "number" && Number.isFinite(v);
/** @param {unknown} k @returns {k is Kind} */
const kindOk = (k) => k === "base" || k === "wall" || k === "tall";

/** A frame that stands upright and only turns: z up, axes unit length and square, no mirror. @param {Frame} f */
const upright = (f) => rigid(f) && Math.abs(f.linear[2][0]) < 1e-6 && Math.abs(f.linear[2][1]) < 1e-6 && Math.abs(f.linear[2][2] - 1) < 1e-6;

/** "run-offers": what the room asked, checked. @param {unknown} data @returns {{ kind: Kind, length: number, counts: number[] }} */
export function readOffers(data) {
  if (!plain(data)) return refuse("Say which kind of run, how long, and how many cabinets.");
  const { kind, length, counts } = data;
  if (!kindOk(kind)) return refuse("The kind of run is base, wall or tall.");
  if (!finite(length) || !(length > 0)) return refuse("The run's length must be more than 0.");
  if (!Array.isArray(counts) || !counts.length || counts.length > MOST) return refuse(`Ask for 1 to ${MOST} counts.`);
  if (!counts.every((n) => Number.isInteger(n) && n >= 1 && n <= MOST) || new Set(counts).size !== counts.length) return refuse(`Each count is a whole number from 1 to ${MOST}, none twice.`);
  return { kind, length, counts: [...counts].sort((a, b) => a - b) };
}

/** A new cabinet of a kind at a width, started and planned as the panel does (its depth and height from the start). @param {Kind} kind @param {Sizes} draft
 * @param {import("./project.js").Project | null} project @param {boolean} metric @param {string} name @param {number} width */
export function planned(kind, draft, project, metric, name, width) {
  const sizes = startedOver(draft, kind, project, metric, name, width, null);
  return { sizes, planned: planCabinet(sizes, metric) };
}

/**
 * "run-offers": for each count, the cabinet of that kind `length / count` wide, when the planner accepts it (its width, depth
 * and height as it would be made). A count it refuses is left out; with none left, `offers` is empty and `why` is the planner's
 * line for the first count. `packs`, in an inch document: the run in the shop's standard widths (`standardPacks`), each pack
 * only when the planner accepts every width in it, it is no more than `MOST_MADE` cabinets, and it is not one of the equal
 * widths already offered; the key is absent when there is none. Nothing is changed. Throws the one line when the data is not a question.
 * @param {unknown} data @param {{ draft: Sizes, project: import("./project.js").Project | null, metric: boolean }} at
 * @returns {{ offers: { count: number, width: number, depth: number, height: number }[], packs?: { widths: number[], depth: number, height: number }[], why?: string }}
 */
export function runOffers(data, at) {
  const { kind, length, counts } = readOffers(data);
  /** @type {{ count: number, width: number, depth: number, height: number }[]} */
  const offers = [];
  let why = "";
  for (const count of counts) {
    const p = planned(kind, at.draft, at.project, at.metric, FIRST[kind], length / count);
    if (p.planned.error) why ||= p.planned.error;
    else offers.push({ count, width: p.sizes.width, depth: p.sizes.depth, height: p.sizes.height });
  }
  /** @type {{ widths: number[], depth: number, height: number }[]} */
  const packs = [];
  if (!at.metric)
    for (const widths of standardPacks(length, STANDARD[kind])) {
      if (widths.length > MOST_MADE) continue;
      if (widths.every((w) => Math.abs(w - widths[0]) <= 1e-6) && offers.some((o) => o.count === widths.length)) continue;
      const each = [...new Set(widths)].map((w) => planned(kind, at.draft, at.project, at.metric, FIRST[kind], w));
      if (each.some((p) => p.planned.error)) continue;
      packs.push({ widths, depth: each[0].sizes.depth, height: each[0].sizes.height });
    }
  return { offers, ...(packs.length ? { packs } : {}), ...(offers.length ? {} : { why }) };
}

/** "make-on-run": what the room asked, checked, each frame as a frame of ours. `widths` is each cabinet's width: the request's
 * own list when it has one (a pack of standard widths), else `width` for every cabinet. @param {unknown} data
 * @returns {{ kind: Kind, count: number, width: number, widths: number[], frames: Frame[], labels: string[], title: string }} */
export function readMake(data) {
  if (!plain(data)) return refuse("Say which kind, how many, how wide, where and what each is called.");
  const { kind, count, width, frames, labels, title } = data;
  if (!kindOk(kind)) return refuse("The kind of run is base, wall or tall.");
  if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > MOST_MADE) return refuse(`Make 1 to ${MOST_MADE} cabinets.`);
  if (!Array.isArray(frames) || frames.length !== count || !Array.isArray(labels) || labels.length !== count) return refuse("Give each cabinet a place and a label.");
  if (!finite(width) || !(width > 0)) return refuse("The width must be more than 0.");
  const each = data.widths;
  if (each !== undefined && !(Array.isArray(each) && each.length === count && each.every((w) => finite(w) && w > 0))) return refuse("Give each cabinet a width more than 0.");
  const widths = /** @type {number[]} */ (each ?? Array(count).fill(width));
  const seen = new Set();
  for (const l of labels) {
    if (typeof l !== "string" || !LABEL.test(l) || seen.has(l)) return refuse("Each label is the run's letters and a number, such as B1, none twice.");
    seen.add(l);
  }
  const own = frames.map((f) => validFrame(f));
  if (!own.every((f) => f && upright(f))) return refuse("Each cabinet's place must stand upright and square, with finite numbers.");
  const said = typeof title === "string" ? title.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ").trim().slice(0, TITLE_MAX) : "";
  return { kind, count, width, widths, frames: /** @type {Frame[]} */ (own), labels: /** @type {string[]} */ (labels), title: said || `Fill run with ${count} ${count === 1 ? "cabinet" : "cabinets"}` };
}

/**
 * "make-on-run": the cabinets for checked data. The plan is worked out here from `kind` and `width` (never from an earlier answer);
 * each is named `<label> · <free bare name>`; none may stand in a cabinet already in the model, nor in each other. `ladder`: the
 * project stands cabinets on a ladder base and the kind is one that does (never an upper). Throws the one line when nothing may be made.
 * @param {unknown} data @param {{ draft: Sizes, project: import("./project.js").Project | null, metric: boolean, others: import("./row.js").Cab[], taken: Set<string> }} at
 * @returns {{ title: string, kind: Kind, ladder: boolean, lowerCount?: number, made: { sizes: Sizes, planned: ReturnType<typeof planCabinet>, frame: Frame, name: string }[] }}
 */
export function planMake(data, at) {
  const row = planRow(data, at);
  if (!plain(data) || data.uppers === undefined) return row;
  // Plan both rows before a single part enters the batch. Only the floor row
  // is selected for the existing ladder operation.
  const bases = row.made.map((m, i) => ({ id: -i - 1, name: m.name, width: m.sizes.width, depth: m.sizes.depth, height: m.sizes.height, world: m.frame }));
  const upper = planRow(data.uppers, { ...at, others: [...at.others, ...bases] });
  if (row.kind !== "base" || upper.kind !== "wall" || upper.made.length !== bases.length ||
    upper.made.some((m, i) => Math.abs(m.sizes.width - bases[i].width) > 1e-6))
    return refuse("Match each upper to the width of its lower cabinet.");
  return { ...row, title: "Build matching lowers and uppers", made: [...row.made, ...upper.made], lowerCount: bases.length };
}

/** @param {unknown} data @param {{ draft: Sizes, project: import("./project.js").Project | null, metric: boolean, others: import("./row.js").Cab[], taken: Set<string> }} at */
function planRow(data, at) {
  const { kind, count, widths, frames, labels, title } = readMake(data);
  const names = new Set(at.taken);
  /** @type {{ sizes: Sizes, planned: ReturnType<typeof planCabinet>, frame: Frame, name: string }[]} */
  const made = [];
  for (let i = 0; i < count; i++) {
    const bare = freeName(FIRST[kind], names);
    names.add(bare);
    const p = planned(kind, at.draft, at.project, at.metric, bare, widths[i]);
    if (p.planned.error) return refuse(`${labels[i]} · ${bare}: ${p.planned.error}`);
    made.push({ ...p, frame: frames[i], name: `${labels[i]} · ${bare}` });
  }
  const stuck = standingIn(made, at.others);
  if (stuck) return refuse(stuck);
  for (const [i, m] of made.entries()) {
    const hit = standingIn([m], made.slice(0, i).map((x, k) => ({ id: -k - 1, name: x.name, width: x.sizes.width, depth: x.sizes.depth, height: x.sizes.height, world: x.frame })));
    if (hit) return refuse(hit);
  }
  return { title, kind, ladder: kind !== "wall" && at.project?.base === "frame", made };
}

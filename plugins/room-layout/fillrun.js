// @ts-check
// A run just drawn asks what to fill it with (docs/ONE-FLOW.md, F2): the pure part. What the Cabinet generator is asked (its
// "run-offers" and "make-on-run", plugins/cabinet-generator/runmake.js), where each cabinet of a fill stands on the run and what it
// is called, whether the room lets it stand there, and the words the block and the status say. main.js asks, shows the block and
// presses the buttons. Nothing here is saved in the room: a fill is the cabinet plugin's undo steps. Unit-tested in
// src/plugins/room-fillrun.test.ts.
import { alongRun, applianceRunSpans, floorFor, footprint, frameOnRun, frameUnder, halfPieces, membership, MIN_RUN, overlaps, packPlan, runEnds, spansLeft, TOL, wallName, wallsAt, whyNot } from "./room.js";

export { wallsAt };

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").Run} Run */
/** @typedef {import("./room.js").Cab} Cab */
/** @typedef {import("./room.js").Frame} Frame */
/** What the Cabinet generator offers: for a count, the width, depth and height of each cabinet; for a pack of the shop's standard
 * widths, `widths` too, each cabinet's from the run's left end (`count` is how many, `width` the first).
 * @typedef {{ count: number, width: number, depth: number, height: number, widths?: number[] }} Offer */

/** The plugin that answers, and what the room asks of it (its plugin.json `contributes.requests`). */
export const CABINETS = "com.sawhorse3d.cabinet-generator";
export const OFFERS = "run-offers";
export const MAKE = "make-on-run";
/** How many cabinets a run is offered to be filled with. */
export const COUNTS = [1, 2, 3];
/** The button that puts the block away; the others are `fillRun_<count>`, and `fillRun_p<n>` for the nth pack of standard widths. */
export const LEAVE_ID = "fillRun_0";
/** The most cabinets a pack makes (the Cabinet generator's own limit, runmake.js MOST_MADE). */
export const PACK_MOST = 8;
/** A pack's button. @param {number} k its place in the list */
export const packId = (k) => `fillRun_p${k}`;

/** A length as the document shows it with its unit after it, for a line that stands alone ("57 in", "1450 mm"): `units.format` writes a number with no unit, and feet and inches carry their own marks. Same rule as the Cabinet panel's (cabinet-generator unitsay.js). @param {string} shown units.format's text @param {string} system units.system() @param {string} short units.short() */
export const withUnit = (shown, system, short) => (system === "ft-in" || !short ? shown : `${shown} ${short}`);

/** Free space on a run: from `a` to `b` from its left end. @typedef {{ a: number, b: number }} Span */

const IN = 0.0254;
const MM = 0.001;
/** What a fill leaves where it meets a wall, to scribe its end to the wall's line: 1/2 in, or 12 mm. A starting value: the Cabinet
 * generator's own scribe allowance (cabinet-generator filloffers.js). A wall may be 3/8 in out of plumb in 32 in (NAHB, as quoted in
 * docs/research/shop-tolerance-sources.md), so a box cut to the wall's measured length may not go in. @param {boolean} metric */
export const scribeRoom = (metric) => (metric ? 12 * MM : IN / 2);
/** The step a fill's widths are rounded down to when a wall end takes what is left: 1/16 in, or 1 mm. A starting value. @param {boolean} metric */
export const widthStep = (metric) => (metric ? MM : IN / 16);
/** The space a fill takes: `a` to `b` less `scribeRoom` at each end that meets a wall (`left`, `right`). A space that would be left
 * shorter than the smallest run (MIN_RUN) is taken whole, as before: its one cabinet is scribed itself. @param {Room} room @param {Run} r
 * @param {number} a @param {number} b @param {boolean} metric */
export function scribeSpan(room, r, a, b, metric) {
  const w = wallsAt(room, r, a, b);
  const s = scribeRoom(metric);
  const kept = { a: a + (w.left ? s : 0), b: b - (w.right ? s : 0), left: w.left, right: w.right };
  return kept.b - kept.a >= MIN_RUN - TOL ? kept : { a, b, left: false, right: false };
}

/** Offers and packs with each width rounded down to `step`, when a wall end takes what is left (`walled`); as they are when not, so
 * nothing opens between cabinets. @param {{ offers: Offer[] | null, packs: Offer[], why: string }} read @param {number} step @param {boolean} walled */
export function roundOffers(read, step, walled) {
  if (!walled || !(step > 0)) return read;
  const down = (/** @type {number} */ w) => Math.floor(w / step + 1e-6) * step;
  return {
    ...read,
    offers: read.offers && read.offers.map((o) => ({ ...o, width: down(o.width) })),
    packs: read.packs.map((p) => {
      const widths = (p.widths ?? []).map(down);
      return { ...p, widths, width: widths[0] ?? p.width };
    }),
  };
}

/** Where a fill `total` wide starts in its space: what it leaves over goes to the walls, half each when both ends meet one, and none
 * between it and a cabinet. @param {{ a: number, b: number, left: boolean, right: boolean }} s @param {number} total */
export function fillStart(s, total) {
  const slack = Math.max(0, s.b - s.a - total);
  return s.a + (s.left && s.right ? slack / 2 : s.left ? slack : 0);
}

/** What the note adds for the room kept at walls: " (1/2 in kept at the wall)", or "". @param {{ left: boolean, right: boolean }} s @param {string} room as `fmt` writes `scribeRoom` */
export const scribeWords = (s, room) => (s.left && s.right ? ` (${room} kept at each wall)` : s.left || s.right ? ` (${room} kept at the wall)` : "");

/** The question for the Cabinet generator. @param {Run} r @param {number} [length] the space to fill (the whole run when not given) */
export const offersAsk = (r, length = r.to - r.from) => ({ kind: r.kind, length, counts: COUNTS });

/** Whether the space from `a` to `b` on run `r` is still free: on the run, with none of the run's cabinets or appliances in it.
 * @param {Room} room @param {Run} r @param {Cab[]} cabs every cabinet in the model @param {number} a @param {number} b */
export function spanFree(room, r, cabs, a, b) {
  if (!(b - a > TOL) || a < -TOL || b > r.to - r.from + TOL) return false;
  const taken = [...(membership(room, cabs).byRun.get(r.id) ?? []).map((m) => [m.t0, m.t1]), ...applianceRunSpans(room, r)];
  return !taken.some(([p, q]) => q > a + TOL && p < b - TOL);
}

/**
 * What the block says: the run is empty and these fill it, or the Cabinet plugin did not answer (`offers` null), or no count fits
 * (`why` is the planner's line, folded under "Why?"). `length` and each width are written by the caller (`fmt`).
 * `where`: the block is for free space on a run with cabinets on it, there ("at its right end"), not for an empty run.
 * `kept`: what `scribeWords` says, after the length when a fill fits.
 * @param {string} id @param {string} length @param {Offer[] | null} offers @param {string} [why] @param {string} [where] @param {string} [kept]
 * @returns {{ text: string, more?: string }}
 */
export function fillNote(id, length, offers, why, where, kept = "") {
  if (where) {
    if (offers === null) return { text: `Run ${id}: ${length} free ${where}. Make a cabinet in the Cabinet panel, then Place it.` };
    if (!offers.length) return { text: `Run ${id}: no cabinet fits the ${length} ${where}.`, ...(why ? { more: why } : {}) };
    return { text: `Run ${id} · ${length} free ${where}${kept}` };
  }
  if (offers === null) return { text: `Run ${id} is empty · ${length}. Make a cabinet in the Cabinet panel, then Place it.` };
  if (!offers.length) return { text: `Run ${id} is ${length}: no cabinet fits it.`, ...(why ? { more: why } : {}) };
  return { text: `Run ${id} · ${length}${kept}` };
}

/** The longest line of the planner's the block shows. */
const WHY_MAX = 300;
/**
 * The Cabinet generator's answer to "run-offers", checked (it is another plugin's data): each offer a whole count of the ones asked
 * with a width, depth and height that are finite and more than 0 and whose count of widths is the run's length. Anything else is
 * left out; an answer that is not a list of offers at all is no answer (`offers` null, as when the plugin does not answer).
 * `packs`: the run in the shop's standard widths, each kept only when it is 1 to 8 widths, all finite and more than 0, that add
 * up to the run's length, with a depth and height; none when the answer has none.
 * @param {unknown} answer @param {number} length the run's, in metres
 * @returns {{ offers: Offer[] | null, packs: Offer[], why: string }}
 */
export function readOffers(answer, length) {
  const a = answer && typeof answer === "object" ? /** @type {{ offers?: unknown, packs?: unknown, why?: unknown }} */ (answer) : {};
  if (!Array.isArray(a.offers)) return { offers: null, packs: [], why: "" };
  const num = (/** @type {unknown} */ v) => typeof v === "number" && Number.isFinite(v) && v > 0;
  /** @type {Offer[]} */
  const offers = [];
  for (const o of a.offers) {
    if (!o || typeof o !== "object" || !COUNTS.includes(o.count) || offers.some((x) => x.count === o.count)) continue;
    if (num(o.width) && num(o.depth) && num(o.height) && Math.abs(o.width * o.count - length) < 1e-6) offers.push({ count: o.count, width: o.width, depth: o.depth, height: o.height });
  }
  offers.sort((x, y) => x.count - y.count);
  /** @type {Offer[]} */
  const packs = [];
  for (const p of Array.isArray(a.packs) ? a.packs : []) {
    const ws = p && typeof p === "object" ? p.widths : null;
    if (!Array.isArray(ws) || ws.length < 1 || ws.length > PACK_MOST || !ws.every(num) || !num(p.depth) || !num(p.height)) continue;
    if (Math.abs(ws.reduce((s, w) => s + w, 0) - length) < 1e-6) packs.push({ count: ws.length, width: ws[0], depth: p.depth, height: p.height, widths: [...ws] });
  }
  return { offers, packs, why: typeof a.why === "string" ? a.why.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").trim().slice(0, WHY_MAX) : "" };
}

/** The name of the ladder base the Cabinet generator says it put the row on, or null (it is shown, never used). @param {unknown} answer */
export function ladderOf(answer) {
  const l = answer && typeof answer === "object" ? /** @type {{ ladder?: unknown }} */ (answer).ladder : null;
  return typeof l === "string" && l.trim() ? l.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").trim().slice(0, 60) : null;
}

/** A pack's widths as a button says them, the same ones side by side counted: "2 × 36 in + 24 in", "36 in + 21 in". @param {number[]} widths @param {(m: number) => string} fmt */
export function packLabel(widths, fmt) {
  /** @type {[number, number][]} */
  const groups = [];
  for (const w of widths) {
    const last = groups[groups.length - 1];
    if (last && Math.abs(last[0] - w) < 1e-6) last[1]++;
    else groups.push([w, 1]);
  }
  return groups.map(([w, n]) => (n > 1 ? `${n} × ${fmt(w)}` : fmt(w))).join(" + ");
}

/** The buttons under the note: the packs of standard widths first ("36 in + 21 in"), one for each equal width ("2 × 28 1/2 in"), then "Leave it empty". @param {Offer[]} offers @param {(m: number) => string} fmt @param {Offer[]} [packs] */
export function fillButtons(offers, fmt, packs = []) {
  return [...packs.map((p, k) => ({ id: packId(k), label: packLabel(p.widths ?? [], fmt) })), ...offers.map((o) => ({ id: `fillRun_${o.count}`, label: `${o.count} × ${fmt(o.width)}` })), { id: LEAVE_ID, label: "Leave it empty" }];
}

/** The status after a fill: "Run B: 2 cabinets, 28 1/2 in each, on Base frame 1." @param {string} id @param {number} count @param {string} width @param {string | null} ladder */
export const doneLine = (id, count, width, ladder) => `Run ${id}: ${count} ${count === 1 ? "cabinet" : "cabinets"}, ${width}${count === 1 ? "" : " each"}${ladder ? `, on ${ladder}` : ""}.`;

/** The status after a pack: "Run B: 3 cabinets, 2 × 36 in + 24 in, on Base frame 1." @param {string} id @param {number} count @param {string} widths as the button said them @param {string | null} ladder */
export const packDoneLine = (id, count, widths, ladder) => `Run ${id}: ${count} ${count === 1 ? "cabinet" : "cabinets"}, ${widths}${ladder ? `, on ${ladder}` : ""}.`;

/**
 * The space to fill on each run with no cabinet on it, 9 in or more (the smallest run): the whole run (`where` ""), or, with an
 * appliance or another run's corner cabinet on it, each space beside them and where it is. The room says each as a line with the
 * fill's button, so a run emptied by a fix, or in a file opened again, is filled where it is said and not from a menu.
 * @param {Room} room @param {Cab[]} cabs every cabinet in the model @returns {{ run: string, a: number, b: number, where: string }[]}
 */
export function emptySpans(room, cabs) {
  const { byRun } = membership(room, cabs);
  /** @type {{ run: string, a: number, b: number, where: string }[]} */
  const out = [];
  for (const r of room.runs) {
    if ((byRun.get(r.id) ?? []).length) continue;
    const length = r.to - r.from;
    for (const [a, b] of spansLeft(length, packPlan(room, r, cabs, byRun).block)) {
      if (b - a < MIN_RUN - TOL) continue;
      const left = a <= TOL;
      const right = b >= length - TOL;
      out.push({ run: r.id, a, b, where: left && right ? "" : right ? "at its right end" : left ? "at its left end" : "in its middle" });
    }
  }
  return out;
}

/** The line for one of `emptySpans`. @param {{ run: string, a: number, b: number, where: string }} s @param {(m: number) => string} fmt */
export const emptyLine = (s, fmt) => (s.where ? `Run ${s.run}: ${fmt(s.b - s.a)} free ${s.where}.` : `Run ${s.run} is empty: ${fmt(s.b - s.a)}.`);

/**
 * How deep run `r` must be to take the cabinets standing on it, each measured front to back as it was made (a wall cabinet is its
 * box and its door), or null when the run is as deep as the deepest already.
 * @param {Room} room @param {Run} r @param {Cab[]} cabs every cabinet in the model @returns {number | null}
 */
export function runNeeds(room, r, cabs) {
  const deepest = Math.max(0, ...(membership(room, cabs).byRun.get(r.id) ?? []).map((m) => m.cab.max[1] - m.cab.min[1]));
  return deepest > r.depth + TOL ? deepest : null;
}

/**
 * The runs of `next` (the layout a fill was planned on) as deep as the cabinets just made need: run `id` and the runs the fill
 * added (those `room`, the layout as it is read now, does not have). Every other run keeps the depth it was given.
 * @param {Room} next @param {Room} room @param {string} id @param {Cab[]} cabs every cabinet in the model @returns {Run[]}
 */
export function filledRuns(next, room, id, cabs) {
  const had = new Set(room.runs.map((r) => r.id));
  return next.runs.map((r) => {
    const depth = r.id !== id && had.has(r.id) ? null : runNeeds(next, r, cabs);
    return depth == null ? r : { ...r, depth };
  });
}

/** Why the room refuses a cabinet where it would stand, as one line. @param {string} label @param {string} why as `whyNot` says it */
const refusal = (label, why) => (why.startsWith("past ") ? `${label} would stick ${why}: pick a narrower fill.` : `${label} would be ${why}: move it off the run first.`);

/**
 * What the room asks the Cabinet generator to make, or the one line that refuses: each cabinet of `offer` side by side from the run's
 * left end, its back on the wall, on the floor (a wall run's cabinets at its bottom), labelled as `relabel` labels (the run's letters
 * and 1, 2, 3). Each is checked by the room's own rules: the run must be empty, nothing past its end or in another cabinet, nothing
 * in a door or walkway, nor over a window. The cabinet plugin checks again whatever it is sent.
 * With `span` the cabinets go in that free space of a run that has cabinets: side by side from its left end, the space still free,
 * each labelled by its place among the run's cabinets (the room then labels the ones after it again).
 * No cabinet may stand where an appliance of the run does, nor in a half wall, and nothing is made beside a cabinet of the run
 * that sticks out past the run's end.
 * `floor`: the base frames (ladders) standing in the model, and whether the project stands cabinets on one. A base or tall fill
 * stands on a frame that is on the floor where it goes (never inside it); else, on a ladder project, at the top of the one frame
 * the cabinets touching the space stand on, so the Cabinet generator runs that frame under the new ones and makes no second
 * ladder; else on the floor.
 * @param {Room} room @param {Run} r @param {Offer} offer @param {Cab[]} cabs every cabinet in the model @param {Span} [span]
 * @param {{ frames: import("./room.js").FrameBox[], ladder: boolean }} [floor]
 * @returns {{ error: string } | { error?: undefined, data: { kind: string, count: number, width: number, widths?: number[], frames: Frame[], labels: string[], title: string }, cabs: Cab[] }}
 */
export function fillPlan(room, r, offer, cabs, span, floor = { frames: [], ladder: false }) {
  const on = membership(room, cabs).byRun.get(r.id) ?? [];
  if (!span && on.length) return { error: `Run ${r.id} has a cabinet on it now: the fill was for an empty run.` };
  if (span && !spanFree(room, r, cabs, span.a, span.b)) return { error: `Run ${r.id}: that space is not free any more.` };
  // A cabinet of the run past its end takes more than it shows on the run: the space beside it is not what it seems.
  const past = on.find((m) => m.t0 < -TOL || m.t1 > r.to - r.from + TOL);
  if (past) return { error: `${past.cab.name} sticks out past run ${r.id}'s end: put that right first.` };
  const { count, width, depth, height } = offer;
  const from = span ? span.a : 0;
  // Each cabinet's width (a pack's own, else the one width) and where its left side is from the run's left end.
  const ws = offer.widths ?? /** @type {number[]} */ (Array(count).fill(width));
  const at = ws.map((_, i) => from + ws.slice(0, i).reduce((s, w) => s + w, 0));
  const end = from + ws.reduce((s, w) => s + w, 0);
  const boxes = ws.map((w) => /** @type {{ min: [number, number, number], max: [number, number, number] }} */ ({ min: [0, 0, 0], max: [w, depth, height] }));
  const place = (/** @type {number} */ z) => boxes.map((box, i) => frameOnRun(room, r, box, at[i], z));
  let z0 = r.kind === "wall" ? r.bottom : 0;
  if (r.kind !== "wall" && floor.frames.length) {
    const under = place(0).map((world, i) => floorFor({ id: 0, name: "", ...boxes[i], world }, floor.frames)).filter((z) => z > TOL);
    const beside = new Set(floor.ladder && span ? on.filter((m) => Math.abs(m.t1 - span.a) <= TOL || Math.abs(m.t0 - span.b) <= TOL).flatMap((m) => frameUnder(m.cab, floor.frames) ?? []) : []);
    z0 = under.length ? Math.max(...under) : beside.size === 1 ? footprint([...beside][0]).z1 : 0;
  }
  const frames = place(z0);
  // Its place among the run's cabinets, counted from the left end: the ones left of it, then the new ones before it.
  const labels = frames.map((_, i) => `${r.id}${on.filter((m) => m.t0 < at[i] - TOL).length + i + 1}`);
  const stands = applianceRunSpans(room, r).find(([p, q]) => q > from + TOL && p < end - TOL);
  if (stands) return { error: `Run ${r.id} has an appliance in that space: fill the space beside it.` };
  const made = frames.map((world, i) => /** @type {Cab} */ ({ id: -(i + 1), name: labels[i], ...boxes[i], world }));
  const { forward } = runEnds(room, r);
  for (const c of made) {
    const why = whyNot(room, r, c, [...cabs, ...made.filter((x) => x !== c && x.id > c.id)]);
    if (why) return { error: refusal(c.name, why) };
    const fp = footprint(c);
    const half = halfPieces(room).find((h) => fp.z0 < h.z1 - TOL && overlaps(fp.corners, h.poly));
    if (half) return { error: `${c.name} would stand in half wall H${half.half}: pick a narrower fill, or shorten run ${r.id}.` };
    const a = alongRun(room, r, c);
    const [s0, s1] = forward ? [r.from + a.t0, r.from + a.t1] : [r.to - a.t1, r.to - a.t0];
    for (const o of room.openings) {
      if (o.wall !== r.wall || o.to <= s0 + TOL || o.from >= s1 - TOL) continue;
      if (o.kind !== "window" ? a.z0 < o.head - TOL : a.z1 > o.sill + TOL && a.z0 < o.head - TOL) return { error: `${c.name} would ${o.kind === "window" ? "cover" : "stand in"} the ${o.kind} on wall ${wallName(r.wall)}: pick another fill, or shorten run ${r.id}.` };
    }
  }
  return { data: { kind: r.kind, count, width, ...(offer.widths ? { widths: ws } : {}), frames, labels, title: `Fill run ${r.id} with ${count} ${count === 1 ? "cabinet" : "cabinets"}` }, cabs: made };
}

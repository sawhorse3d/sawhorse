// @ts-check
// "Uppers over it" / "Base under it" (docs/ONE-FLOW.md, F6): what the button would make for a selected row, or the one line that
// says why not. Pure (no app calls): main.js passes the row, the project, the draft and the cabinets already in the model, and
// makes what comes back in one batch. One new cabinet per span of overrow.js, started as a new cabinet is started from the panel
// (a preset, the project's height for its kind, no toe kick under a ladder base, the project's pulls; the draft carries the
// project's sheet and facing), at the span's width. Its depth is typed (a starting value: the preset's), its bottom the
// project's upper bottom (uppers) or the floor (base). Unit-tested in src/plugins/cabinet-overrowplan.test.ts.
import { applyPreset } from "./cabinet.js";
import { framesOverRow, spansOverRow } from "./overrow.js";
import { heightKind, projectHeight, shopPatch, withoutKick } from "./project.js";
import { pullPatch } from "./pulls.js";
import { apply, freeName, TOUCH } from "./row.js";
import { planCabinet } from "./trim.js";

/** @typedef {import("./cabinet.js").Sizes} Sizes */
/** @typedef {import("./row.js").Frame} Frame */
/** A cabinet of the model, with its settings. @typedef {import("./row.js").Cab & { sizes: Sizes }} Standing */
/** What the button makes: for each span, the new cabinet's settings, plan and frame (in the model's axes).
 * @typedef {{ sizes: Sizes, planned: ReturnType<typeof planCabinet>, frame: Frame, over: string[] }} Made */
/** @typedef {{ mode: "uppers" | "base", error: string } | { mode: "uppers" | "base", error?: undefined, line: string, depth: number, made: Made[], label: string, done: string }} Offer */

/** The name a new cabinet of each starting point starts with (the panel's own: PRESETS). */
export const FIRST = { wall: "Wall 1", base: "Base 1", tall: "Pantry 1" };

/** A new cabinet of `preset` as the panel starts one from `draft` under `project`: its kind's height from the project, no toe kick
 * under a ladder base, the project's pulls; then the width and depth (and name) given. @param {Sizes} draft @param {"wall" | "base" | "tall"} preset
 * @param {import("./project.js").Project | null} project @param {boolean} metric @param {string} name @param {number} width @param {number | null} depth */
export function startedOver(draft, preset, project, metric, name, width, depth) {
  const started = applyPreset({ ...draft, name: FIRST[preset] }, preset, metric);
  let s = project?.base === "frame" ? withoutKick(started) : started;
  const h = projectHeight(project, heightKind(started));
  if (h !== null) s = { ...s, height: h };
  s = { ...s, ...pullPatch(s, project?.pulls ?? null) };
  s = { ...s, ...shopPatch(project) };
  return { ...s, name, width, depth: depth ?? started.depth };
}

/** Whether a frame stands upright and square to the model's axes (turned in quarters at most): what a row on a wall is. @param {Frame} w */
const plain = (w) => Math.abs(w.linear[2][0]) < 1e-6 && Math.abs(w.linear[2][1]) < 1e-6 && Math.abs(w.linear[2][2] - 1) < 1e-6 && w.linear.every((r) => r.every((v) => Math.min(Math.abs(v), Math.abs(Math.abs(v) - 1)) < 1e-6));

/** The box a cabinet takes in the model, min and max per axis. @param {Frame} w @param {Sizes | import("./row.js").Cab} c */
const box = (w, c) => {
  const pts = [0, 1].flatMap((x) => [0, 1].flatMap((y) => [0, 1].map((z) => apply(w, [x * c.width, y * c.depth, z * c.height]))));
  return [0, 1, 2].map((i) => /** @type {[number, number]} */ ([Math.min(...pts.map((p) => p[i])), Math.max(...pts.map((p) => p[i]))]));
};

/**
 * The line that refuses, when a new cabinet would stand in one already in the model, else "". A box that only touches does not count.
 * @param {{ sizes: Sizes, frame: Frame }[]} made @param {import("./row.js").Cab[]} others
 */
export function standingIn(made, others) {
  for (const m of made) {
    const b = box(m.frame, m.sizes);
    const hit = others.find((o) => box(o.world, o).every(([lo, hi], i) => Math.min(hi, b[i][1]) - Math.max(lo, b[i][0]) > TOUCH));
    if (hit) return `${hit.name} already stands where ${m.sizes.name} would go: move it, or delete it first.`;
  }
  return "";
}

/**
 * The offer for a selected row. Null when it is not a row of one kind (all base, or all wall; talls are left out) so there is
 * nothing to offer; else the line the note says and what is made, or the one line saying what to change.
 * @param {{ row: Standing[], others: Standing[], project: import("./project.js").Project | null, draft: Sizes, metric: boolean, taken: Set<string>, say: (m: number) => string, depths?: { uppers?: number | null, base?: number | null } }} p
 * @returns {Offer | null}
 */
export function overRowOffer(p) {
  const row = p.row.map((c) => ({ ...c, kind: heightKind(c.sizes) }));
  const bases = row.filter((c) => c.kind === "base").length;
  const walls = row.filter((c) => c.kind === "wall").length;
  if (!bases && !walls) return null;
  const mode = bases ? "uppers" : "base";
  if (bases && walls) return { mode, error: "This row has base and wall cabinets together: select a row of one kind." };
  const preset = mode === "uppers" ? "wall" : "base";
  const heights = p.project?.heights;
  if (!heights) return { mode, error: "Set the heights in Project setup first." };
  if (!row.every((c) => plain(c.world))) return { mode, error: "This row is turned off the room's axes: set it square in Room layout first." };
  const { spans, skipped } = spansOverRow(row, mode === "uppers" ? "base" : "wall");
  const gone = skipped.map((s) => `${s.name} ${s.why}: it is left out.`);
  if (!spans.length) return { mode, error: `Nothing to make here. ${gone.join(" ")}`.trim() };
  const bottom = mode === "uppers" ? heights.upperBottom : 0;
  const names = new Set(p.taken);
  const first = startedOver(p.draft, preset, p.project, p.metric, "x", spans[0].x1 - spans[0].x0, p.depths?.[mode] ?? null);
  if (!(first.depth > 0 && Number.isFinite(first.depth))) return { mode, error: "Type a depth more than 0." };
  const frames = framesOverRow(row, spans, first.depth, bottom);
  /** @type {Made[]} */
  const made = [];
  for (const [i, s] of spans.entries()) {
    const name = freeName(FIRST[preset], names);
    names.add(name);
    const sizes = startedOver(p.draft, preset, p.project, p.metric, name, s.x1 - s.x0, first.depth);
    const planned = planCabinet(sizes, p.metric);
    if (planned.error) return { mode, error: `${name} (${p.say(sizes.width)} over ${s.over.join(", ")}): ${planned.error}` };
    made.push({ sizes, planned, frame: frames[i], over: s.over });
  }
  // Nothing is made where a cabinet already stands.
  const stuck = standingIn(made, p.others);
  if (stuck) return { mode, error: stuck };
  const total = made.reduce((t, m) => t + m.sizes.width, 0);
  const h = made[0].sizes.height;
  const line =
    mode === "uppers"
      ? `Uppers over this row: ${p.say(total)}, ${p.say(first.depth)} deep, ${p.say(h)} high, from ${p.say(bottom)}.`
      : `Base cabinets under this row: ${p.say(total)}, ${p.say(first.depth)} deep, ${p.say(h)} high. A ladder base is made from the Rows panel as for any row.`;
  const n = made.length;
  return { mode, line: [line, ...gone].join(" "), depth: first.depth, made, label: mode === "uppers" ? "Uppers over it" : "Base under it", done: `Made ${n} ${mode === "uppers" ? (n === 1 ? "upper" : "uppers") : n === 1 ? "base cabinet" : "base cabinets"} ${mode === "uppers" ? "over" : "under"} the row.` };
}

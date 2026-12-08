// The fit report of a cabinet: every joint, gap and take-apart check of src/fit as one list of rows. Each
// row has its verdict (error, ok or note), the measured and the expected number, and one line a person
// reads that says what to change. The expected numbers come from src/fit/expected.ts, with their source in
// plain words. Lengths are metres, in the model's axes (x across, y back, z up). Nothing here draws or moves a part.
import type { Part, Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { field } from "../cutlist/csv";
import { expectedFor, expectedGapFor, type Num } from "./expected";
import { facingsOf, type Facing } from "./facing";
import { jointsOf, type Joint } from "./joints";
import { blocks, takeApart, type Order, type Way } from "./order";
import { groupsOf, piecesOf, type Piece } from "./pieces";

export type Level = "error" | "ok" | "note";
export interface Row {
  /** The group both pieces are in (`box`, `drawer-1`, `doors` ...), else `whole`. */
  group: string;
  /** in-each-other | cheek | floor | depth | end | reveal | shelf-side | runner-space | gap | locked | leaves-by-front | unrecognised */
  id: string;
  level: Level;
  a: string;
  b: string;
  /** Metres. */
  measured: number | null;
  expected: number | null;
  /** Where the expected number comes from, in plain words. */
  source: string | null;
  /** One line a person reads. */
  text: string;
}
export interface Report { cabinet: string; error: string | null; pieces: number; joints: number; rows: Row[]; order: Order; ms: number }

type Say = (metres: number) => string;
type Axis = 0 | 1 | 2;
type Grouper = (a: string, b: string) => string;

/** A tolerance, not a cut number: a facing with a gap below minus this is wood in wood. */
const IN_EACH_OTHER = 1e-6;
/** A tolerance, not a cut number: a measured number is its expected one when within this. */
const SAME = 1e-5;
/** A tolerance, not a cut number: wood that stands ahead by no more than this does not block a way. */
const BLOCKED = 2e-6;

const FRONT: Way = { axis: 1, sign: -1 };
const JOINT_NOTE = " Measured only.";
const AXIS_WORD = ["side to side", "front to back", "up and down"];
const MM_SAY: Say = (m) => `${(m * 1000).toFixed(3)} mm`;
const plain = (say: Say, m: number) => say(m);

/** A row's text, as a function of the way numbers are written. Rows made here keep it, so reportText can say them again. */
const rendered = new WeakMap<Row, (say: Say) => string>();

function makeRow(fields: Omit<Row, "text">, render: (say: Say) => string): Row {
  const row: Row = { ...fields, text: render(MM_SAY) };
  rendered.set(row, render);
  return row;
}

/** The verdict and the text of one number. `lead` is the words before it, `missing` the whole line when it was not found. */
interface Judged {
  level: Level;
  render: (say: Say) => string;
}

/** The verdict helper: ok within SAME of the expected number, error beyond it or when not found, note when nothing is expected. */
function judge(lead: string, missing: string, measured: number | null, expected: Num | null, shown: (say: Say, m: number) => string, note: string): Judged {
  if (measured === null) {
    if (!expected) throw new Error("a row needs a measured or an expected number");
    const e = expected;
    return { level: "error", render: (say) => `${missing}, the settings give ${say(e.value)} (${e.source}).` };
  }
  const m = measured;
  if (!expected) return { level: "note", render: (say) => `${lead}${shown(say, m)}.${note}` };
  const e = expected;
  const hi = e.upTo ?? e.value;
  if (m >= e.value - SAME && m <= hi + SAME) return { level: "ok", render: (say) => `${lead}${shown(say, m)}, as the settings give.` };
  const want = (say: Say) => (e.upTo === undefined ? say(e.value) : `${say(e.value)} to ${say(hi)}`);
  return { level: "error", render: (say) => `${lead}${shown(say, m)}, the settings give ${want(say)} (${e.source}).` };
}

function rowOf(group: string, id: string, a: string, b: string, measured: number | null, expected: Num | null, j: Judged): Row {
  return makeRow({ group, id, level: j.level, a, b, measured, expected: expected ? expected.value : null, source: expected ? expected.source : null }, j.render);
}

/** Which side of a thing a gap is on: the low side first. */
function sideWord(axis: Axis, low: boolean): string {
  if (axis === 0) return low ? "on its left" : "on its right";
  if (axis === 1) return low ? "in front of it" : "behind it";
  return low ? "below it" : "above it";
}

/** The gap between two faces, as a row of kind `id`, with the expected number when there is one. */
function facingRow(f: Facing, id: string, grp: Grouper, expected: Num | null): Row {
  const lead = `${f.low} to ${f.high}, ${AXIS_WORD[f.axis]}: `;
  return rowOf(grp(f.low, f.high), id, f.low, f.high, f.gap, expected, judge(lead, `${lead}no facing faces found`, f.gap, expected, plain, ""));
}

/** A pair with no facing on an axis where a gap is expected. */
function missingFacingRow(a: string, b: string, axis: Axis, id: string, grp: Grouper, expected: Num): Row {
  const lead = `${a} to ${b}, ${AXIS_WORD[axis]}: `;
  return rowOf(grp(a, b), id, a, b, null, expected, judge(lead, `${lead}no facing faces found`, null, expected, plain, ""));
}

/** The rows of one joint: the unrecognised note and its gaps, or the cheeks, floor, depth and ends. */
function jointRows(j: Joint, ps: Piece[], s: Sizes, grp: Grouper): Row[] {
  const t = j.tongue;
  const k = j.socket;
  const g = grp(t, k);
  if (j.entry === null) {
    const head = makeRow({ group: g, id: "unrecognised", level: "note", a: t, b: k, measured: null, expected: null, source: null }, () => `${t} and ${k} overlap in a way that is not a dado or a groove. Their faces are listed as gaps.`);
    return [head, ...j.facings.map((f) => facingRow(f, "gap", grp, null))];
  }
  const e = expectedFor(j, ps, s);
  const out: Row[] = [];
  if (e.cheekAxis !== null && j.cheekAxis !== e.cheekAxis) {
    out.push(makeRow({ group: g, id: "cheek", level: "error", a: t, b: k, measured: null, expected: null, source: null }, () => `${t} in ${k}: the sides of the dado were found on a different axis than the settings give.`));
  } else {
    const axis = j.cheekAxis ?? e.cheekAxis;
    for (const i of [0, 1]) {
      const m = j.cheeks[i];
      const x = e.cheeks[i];
      if (axis === null || (m === null && x === null)) continue;
      const side = sideWord(axis, i === 0);
      const lead = `${t} in ${k}, ${side}: `;
      out.push(rowOf(g, "cheek", t, k, m, x, judge(lead, `${t} in ${k}, ${side}: no side of the dado found`, m, x, plain, JOINT_NOTE)));
    }
  }
  if (j.floorGap !== null || e.floorGap !== null) {
    const lead = `${t} in ${k}, between its end and the bottom of the dado: `;
    out.push(rowOf(g, "floor", t, k, j.floorGap, e.floorGap, judge(lead, `${lead}no gap at the floor found`, j.floorGap, e.floorGap, plain, JOINT_NOTE)));
  }
  if (j.depth !== null || e.depth !== null) {
    const lead = `${k}'s dado for ${t} is `;
    const shown = (say: Say, m: number) => `${say(m)} deep${j.engaged === null ? "" : ` and ${t} is in it by ${say(j.engaged)}`}`;
    out.push(rowOf(g, "depth", t, k, j.depth, e.depth, judge(lead, `${k}'s dado for ${t}: no depth found`, j.depth, e.depth, shown, JOINT_NOTE)));
  }
  j.ends.forEach((end, i) => {
    const x = e.ends[i] ?? null;
    const lead = `${t} in ${k}, at the dado's end ${sideWord(end.axis, end.low === k)}: `;
    out.push(rowOf(g, "end", t, k, end.gap, x, judge(lead, `${lead}no gap found`, end.gap, x, plain, JOINT_NOTE)));
  });
  return out;
}

/** The largest-area facing of a pair on one axis, or undefined. */
function largestOn(fs: Facing[], axis: Axis): Facing | undefined {
  let best: Facing | undefined;
  for (const f of fs) if (f.axis === axis && (!best || f.area > best.area)) best = f;
  return best;
}

/** Each pair's key, whichever way round its two names are given. */
const keyOf = (a: string, b: string) => (a < b ? `${a}\n${b}` : `${b}\n${a}`);

interface Pair {
  a: Piece;
  b: Piece;
  /** The joint of the pair, or null when the two are not a joint. */
  joint: Joint | null;
  facings: Facing[];
}

/** The fit report of one cabinet: `planned` is the planner's answer, `sizes` its settings. `pieces` may replace the pieces made from the parts. */
export function fitReport(name: string, planned: { error?: string | null; parts: Part[] }, sizes: Sizes, pieces?: Piece[]): Report {
  const t0 = performance.now();
  const ms = () => Math.round(performance.now() - t0);
  if (planned.error) return { cabinet: name, error: planned.error, pieces: 0, joints: 0, rows: [], order: { rounds: [], locked: [] }, ms: ms() };
  const ps = pieces ?? piecesOf(planned.parts);
  const joints = jointsOf(ps);
  const groupOf = new Map(ps.map((p) => [p.name, p.group]));
  const kindOf = new Map(groupsOf(ps).map((g) => [g.id, g.kind]));
  const grp: Grouper = (a, b) => {
    const ga = groupOf.get(a);
    return ga !== undefined && ga === groupOf.get(b) ? ga : "whole";
  };
  const jointBy = new Map(joints.map((j) => [keyOf(j.socket, j.tongue), j]));
  const pairs: Pair[] = [];
  for (let i = 0; i < ps.length; i++) {
    for (let k = i + 1; k < ps.length; k++) {
      const a = ps[i];
      const b = ps[k];
      const joint = jointBy.get(keyOf(a.name, b.name)) ?? null;
      pairs.push({ a, b, joint, facings: joint ? joint.facings : facingsOf(a, b) });
    }
  }
  const rows: Row[] = [];
  // a. Wood in wood.
  for (const pr of pairs) {
    for (const f of pr.facings) {
      if (f.gap >= -IN_EACH_OTHER) continue;
      rows.push(makeRow({ group: grp(f.low, f.high), id: "in-each-other", level: "error", a: f.low, b: f.high, measured: f.gap, expected: null, source: null }, (say) => `${f.low} and ${f.high} are in each other by ${say(-f.gap)}.`));
    }
  }
  // b. Each joint against its settings.
  for (const j of joints) {
    rows.push(...jointRows(j, ps, sizes, grp));
  }
  // c. Each other pair's largest facing on each axis, against the gap its settings give.
  for (const pr of pairs) {
    if (pr.joint) continue;
    const g = expectedGapFor(pr.a, pr.b, sizes);
    for (const axis of [0, 1, 2] as Axis[]) {
      const f = largestOn(pr.facings, axis);
      const want = g.gap[axis];
      if (f) rows.push(facingRow(f, want ? g.kind : "gap", grp, want));
      // Two fronts face each other only where they are neighbours (side by side, or one over the other):
      // no facing on an axis is not a fault. A shelf beside its side and a drawer beside its side always face.
      else if (want && g.kind !== "reveal") rows.push(missingFacingRow(pr.a.name, pr.b.name, axis, g.kind, grp, want));
    }
  }
  // d. Parts that cannot be taken out.
  const order = takeApart(ps.map((p) => ({ name: p.name, pieces: [p] })));
  for (const n of order.locked) {
    rows.push(makeRow({ group: groupOf.get(n) ?? "whole", id: "locked", level: "error", a: n, b: "", measured: null, expected: null, source: null }, () => `${n} has no straight way out past the parts around it: it cannot be put in either.`));
  }
  // e. Drawers and trays that cannot be pulled out the front, past what is not a door.
  for (const g of groupsOf(ps)) {
    if (g.kind !== "drawer" && g.kind !== "tray") continue;
    const others = ps.filter((q) => q.group !== g.id && kindOf.get(q.group) !== "doors");
    const blockers = others.filter((q) => g.pieces.some((p) => blocks(p, q, FRONT) > BLOCKED));
    if (blockers.length === 0) continue;
    const q = blockers[0];
    const measured = Math.max(...g.pieces.map((p) => blocks(p, q, FRONT)));
    const label = g.title || g.id;
    rows.push(makeRow({ group: g.id, id: "leaves-by-front", level: "error", a: label, b: q.name, measured, expected: null, source: null }, (say) => `${label} cannot be pulled straight out the front: ${q.name} is in its way by ${say(measured)}.`));
  }
  return { cabinet: name, error: null, pieces: ps.length, joints: joints.length, rows, order, ms: ms() };
}

/** Where a row's text is read: its group's own lines, with the numbers in the given way. */
function textOf(row: Row, say: Say): string {
  return rendered.get(row)?.(say) ?? row.text;
}

/** The report as text a person reads: the name, the count, the rows to look at, then the rest by group. */
export function reportText(r: Report, say: (metres: number) => string): string {
  const lines = [r.cabinet];
  if (r.error) return [...lines, `Not built: ${r.error}`].join("\n");
  const errors = r.rows.filter((x) => x.level === "error");
  lines.push(`${r.pieces} parts, ${r.joints} joints, ${errors.length} to look at`);
  if (errors.length) {
    lines.push("To look at");
    for (const e of errors) lines.push(`  ${textOf(e, say)}`);
  }
  const ids: string[] = [];
  for (const x of r.rows) if (!ids.includes(x.group)) ids.push(x.group);
  const ordered = [...ids.filter((id) => id !== "whole"), ...ids.filter((id) => id === "whole")];
  for (const id of ordered) {
    const texts = r.rows.filter((x) => x.group === id && x.level !== "error" && x.id !== "gap").map((x) => `  ${textOf(x, say)}`);
    if (texts.length) lines.push(id, ...texts);
  }
  return lines.join("\n");
}

const CSV_HEADER = ["cabinet", "group", "id", "level", "a", "b", "measured_mm", "expected_mm", "source", "text"];
const mm = (m: number | null) => (m === null ? "" : (m * 1000).toFixed(3));

/** The reports as CSV: one line per row, lengths in mm to three places, every cell through the app's one CSV writer. */
export function reportCsv(reports: Report[]): string {
  const lines: string[] = [CSV_HEADER.join(",")];
  for (const r of reports) {
    if (r.error) {
      lines.push([r.cabinet, "whole", "not-built", "error", "", "", "", "", "", r.error].map(field).join(","));
      continue;
    }
    for (const x of r.rows) {
      lines.push([r.cabinet, x.group, x.id, x.level, x.a, x.b, mm(x.measured), mm(x.expected), x.source ?? "", x.text].map(field).join(","));
    }
  }
  return lines.map((l) => `${l}\r\n`).join("");
}

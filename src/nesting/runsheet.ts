// The run sheet: one short page per router sheet to follow at the machine when the sheet's
// Carbide Create file is already set up (c2dJob.ts). What to check before cutting, the toolpaths
// in the file's own order and names with each bit change, where to stop, a map of the sheet with
// every part's tag where it lies, and the parts to label as they come off; then every part by
// cabinet, for assembly. The long job sheet (jobsheet.ts) stays what goes with a DXF, where the
// toolpaths are still to be built by hand.
import { minutesText } from "./cutTime";
import type { Nesting, Placement, StockPiece } from "../kernel/types";
import type { C2dStep, SheetC2d } from "./c2dJob";
import { dims, exactU, fineU, placedSize, sizeUnit, type Units } from "./format";
import { HAND_DRILL, type JobSheet } from "./jobsheet";
import { SAW_ORDER_NOTE } from "./sawFinish";
import { THICKNESS_TOLERANCE } from "./cnc";


export interface RunSheet {
  /** The sheet as nested, its job sheet, and its Carbide Create file as saved. */
  piece: StockPiece;
  job: JobSheet;
  c2d: SheetC2d;
}

const WIDTH = 80;
const rule = (c: string) => c.repeat(WIDTH);
const num = (v: number) => Math.round(v).toLocaleString("en-US");

function wrap(s: string, indent: string, first = indent): string[] {
  const out: string[] = [];
  let line = first;
  for (const word of s.split(" ")) {
    if (line.trim() && line.length + 1 + word.length > WIDTH) {
      out.push(line);
      line = indent + word;
    } else line = line.trim() && line !== first ? `${line} ${word}` : line + word;
  }
  if (line.trim()) out.push(line);
  return out;
}

/** "BIT 1: 1/8 in end mill - router dial 3 (18,250 RPM)": the number is the tool number the file asks for. */
function bitLine(s: C2dStep): string {
  return `BIT ${s.toolNumber}: ${s.bit} - ${s.dial !== null ? `router dial ${s.dial} (${num(s.rpm)} RPM)` : `${num(s.rpm)} RPM`}`;
}
const feedLine = (s: C2dStep): string => `feed ${num(s.feed)} mm/min${Math.abs(s.push - 1) > 1e-9 ? ` (pushed ${Math.round(s.push * 100)}%)` : ""}, plunge ${num(s.plunge)}, ${Number(s.passDepth.toFixed(2))} mm a pass`;

/** What a step cuts, counted in its own words: "20 holes", "2 parts". */
function countOf(s: C2dStep): string {
  const one = s.what.startsWith("Holes") ? "hole" : s.what.startsWith("Score") || s.what === "Outlines" ? "part" : s.what === "Notches" ? "notch" : s.what === "Openings" ? "opening" : "cut";
  return `${s.shapes} ${s.shapes === 1 ? one : one === "notch" ? "notches" : `${one}s`}`;
}

/** The toolpaths in order, a line before each run with one bit. */
function cutLines(steps: C2dStep[], finish: boolean): string[] {
  const out: string[] = [];
  const on = steps.filter((x) => x.enabled);
  on.forEach((s, i) => {
    // A run of toolpaths with one bit: its feeds once under the bit when they are all the same.
    const first = i === 0 || on[i - 1].toolNumber !== s.toolNumber;
    let end = i;
    while (end + 1 < on.length && on[end + 1].toolNumber === s.toolNumber) end++;
    let start = i;
    while (start > 0 && on[start - 1].toolNumber === s.toolNumber) start--;
    const oneFeed = on.slice(start, end + 1).every((x) => feedLine(x) === feedLine(on[start]));
    if (first) out.push(`  ${i === 0 ? "LOAD" : "CHANGE TO"} ${bitLine(s)}`, ...(oneFeed ? [`        ${feedLine(s)}`] : []));
    const text = `  [ ] ${s.name}`;
    const count = `${countOf(s)}, ${s.minutes < 1 ? "<1" : Math.round(s.minutes)} min`;
    out.push(text.length + count.length + 2 <= WIDTH ? `${text}${" ".repeat(WIDTH - text.length - count.length)}${count}` : `${text} (${count})`);
    if (!oneFeed) out.push(`        ${feedLine(s)}`);
  });
  const off = steps.filter((x) => !x.enabled);
  if (finish) out.push("", "  STOP: the router is done. Finish on the saw.", ...SAW_ORDER_NOTE.slice(1).map((l) => `  ${l}`));
  for (const s of off) out.push(...wrap(`"${s.name}" is in the file switched off: ${s.off}.`, "  ", "  "));
  return out;
}

/** A part's box on the map, in character cells: columns c0..c1, rows r0..r1 (row 0 is the far edge). */
type Cell = { tag: string; c0: number; c1: number; r0: number; r1: number };

/** The sheet seen from above as it lies on the machine, 0,0 at the lower left: each part a box
 * with its tag. A character is about twice as tall as wide, so a row stands for two columns' length. */
export function sheetMap(piece: StockPiece): string[] {
  const cols = 48;
  const rows = Math.max(6, Math.round((cols * piece.width) / piece.length / 2));
  const grid = Array.from({ length: rows + 1 }, () => Array<string>(cols + 1).fill(" "));
  // The sheet's own edge, dotted: what lies between it and a part is waste.
  for (let c = 0; c <= cols; c++) grid[0][c] = grid[rows][c] = ".";
  for (let r = 0; r <= rows; r++) grid[r][0] = grid[r][cols] = ".";
  const cx = (x: number) => Math.max(0, Math.min(cols, Math.round((x / piece.length) * cols)));
  // The nesting measures y from the sheet's far edge, which is the map's top row.
  const cy = (y: number) => Math.max(0, Math.min(rows, Math.round((y / piece.width) * rows)));
  const cells: Cell[] = piece.placements.map((q) => ({ tag: q.tag, c0: cx(q.x), c1: cx(q.x + q.dx), r0: cy(q.y), r1: cy(q.y + q.dy) }));
  for (const b of cells) {
    for (let c = b.c0; c <= b.c1; c++) for (const r of [b.r0, b.r1]) grid[r][c] = "-";
    for (let r = b.r0; r <= b.r1; r++) for (const c of [b.c0, b.c1]) grid[r][c] = r === b.r0 || r === b.r1 ? "+" : grid[r][c] === "-" || grid[r][c] === "+" ? "+" : "|";
  }
  for (const b of cells) {
    const r = Math.floor((b.r0 + b.r1) / 2);
    const room = b.c1 - b.c0 - 1;
    const tag = b.tag.slice(0, Math.max(0, room));
    const at = b.c0 + 1 + Math.floor((room - tag.length) / 2);
    // A part one row tall has no row of its own: its tag goes on its top edge.
    [...tag].forEach((ch, i) => (grid[b.r1 - b.r0 >= 2 ? r : b.r0][at + i] = ch));
  }
  return [...grid.map((g) => `  ${g.join("").trimEnd()}`), "  0,0: the lower-left corner, toward you on the left"];
}

/** The parts in the order they lie: front row first, left to right. */
function inOrder(piece: StockPiece): Placement[] {
  return [...piece.placements].sort((a, b) => b.y + b.dy - (a.y + a.dy) || a.x - b.x);
}

function partLines(q: Placement, js: JobSheet, units: Units): string[] {
  const p = js.parts.find((x) => x.tag === q.tag);
  const [w, l] = placedSize(q);
  const head = `  [ ] ${q.tag}  ${q.name}${p?.cabinet ? `  (${p.cabinet})` : ""}`;
  const size = p?.size ?? `${dims(w, l, units)} × ${fineU(q.size[0], units)}`;
  const out = [head.length + size.length + 2 <= WIDTH ? `${head}${" ".repeat(WIDTH - head.length - size.length)}${size}` : `${head}: ${size}`];
  if (p?.banding) out.push(...wrap(`Edge band: ${p.banding}`, "        ", "        "));
  return out;
}

/** One router sheet's page. */
export function runSheetText(r: RunSheet, n: Pick<Nesting, "settings">, units: Units): string[] {
  const { piece, job, c2d } = r;
  const finish = n.settings.finishSaw === true;
  const metric = sizeUnit(units) === "mm";
  const thick = `${Number(c2d.thickness.toFixed(2))} mm${metric ? "" : ` (${exactU(piece.thickness, units)})`}`;
  const faceDown = job.parts.some((p) => p.faceUp.startsWith("Back face up"));
  const out = [rule("="), job.number.toUpperCase(), ...wrap(job.stock, "", ""), `File: ${c2d.name}`, rule("=")];
  out.push("", "BEFORE YOU CUT");
  const tol = `${Number((THICKNESS_TOLERANCE * 1000).toFixed(2))} mm${metric ? "" : ` (${exactU(THICKNESS_TOLERANCE, units)})`}`;
  out.push(...wrap(`Measure the thickness at four spots; the file is set to ${thick}. A spot over ${tol} off: set the stock's thickness in Sawhorse and save the files again (the joints and through cuts are cut for it).`, "      ", "  [ ] "));
  if (faceDown) out.push(...wrap("Lay the sheet show face DOWN: the hinge cups are cut in the back of the doors.", "      ", "  [ ] "));
  out.push(...wrap("Zero X and Y at the sheet's lower-left corner, Z on the top of the sheet.", "      ", "  [ ] "));
  out.push(...wrap("Open the file in Carbide Create, watch the simulation, and save it there (that makes its G-code).", "      ", "  [ ] "));
  out.push(...wrap("Screws and clamps only where the map below shows no part.", "      ", "  [ ] "));
  const t = c2d.time;
  out.push("", ...wrap(`ROUTER TIME: ${minutesText(t.total)} of cutting (Sawhorse's estimate: moves between cuts not counted, so expect more).`, "  ", ""));
  if (t.sawSaves !== null && t.sawSaves >= 1) out.push(...wrap(`The outlines take ${minutesText(t.outlines)}. Finish on the saw (Nesting) and it is ${minutesText(t.sawSaves)} less: score the outlines, pull the sheet, cut them on the track saw while the next sheet runs.`, "  ", "  "));
  out.push("", "CUTS: already set up in the file, in this order", ...cutLines(c2d.steps, finish));
  for (const w of c2d.check.warnings.filter((x) => x.layer !== "PROFILE_THRU" || !finish)) out.push(...wrap(`Check: ${w.layer ? `${w.layer}: ` : ""}${w.text}. ${w.fix}.`, "    ", "  ! "));
  for (const note of job.notes.filter((x) => x.startsWith(HAND_DRILL))) out.push(...wrap(note, "    ", "  ! "));
  out.push("", "THE SHEET, from above", ...sheetMap(piece));
  out.push("", `PARTS (${piece.placements.length}): label each as it comes off, front row first, left to right`);
  for (const q of inOrder(piece)) out.push(...partLines(q, job, units));
  const hold = job.parts.filter((p) => p.holdDown).map((p) => p.tag);
  if (hold.length && !finish) out.push("", ...wrap(`Narrow parts, hold them down most: ${hold.join(", ")}.`, "  ", "  "));
  return out;
}

/** Every part of the job by cabinet, with the sheet it is cut from: the checklist for assembly. */
function byCabinet(all: Nesting, ownerOf: (q: Placement) => string | null): string[] {
  const groups = new Map<string, string[]>();
  for (const p of all.pieces) {
    for (const q of p.placements) {
      const key = ownerOf(q) ?? "No cabinet";
      groups.set(key, [...(groups.get(key) ?? []), `  [ ] ${q.tag}  ${q.name}`.padEnd(46) + `sheet ${p.index}${p.saw ? " (track saw)" : ""}`]);
    }
  }
  const out: string[] = [];
  for (const [cabinet, lines] of groups) out.push("", `${cabinet} (${lines.length} parts)`, ...lines);
  return out;
}

/** Once, before the first sheet: what to cut first when the plywood or the bit is new (the generator's test cuts). */
export const FIRST_SHEET = [
  "BEFORE THE FIRST SHEET",
  ...wrap("New lot of plywood: cut the joint ladder first and pick the dado that fits (Cabinet panel, 9 · Test cuts).", "      ", "  [ ] "),
  ...wrap("New or resharpened bit: cut the machine check first; its slot is the bit's real width (9 · Test cuts).", "      ", "  [ ] "),
];

/** The whole run sheet: a page per router sheet, then the parts by cabinet. */
export function runSheetsText(sheets: RunSheet[], all: Nesting, units: Units, title: string, ownerOf: (q: Placement) => string | null): string {
  const saws = all.pieces.filter((p) => p.saw);
  const head = [
    `${title}: run sheet for ${sheets.length} router ${sheets.length === 1 ? "sheet" : "sheets"}`,
    "",
    ...wrap("Each sheet's Carbide Create file has its toolpaths set up: open it, review, save, cut. The feeds are CNC setup's starting points, not tested on your machine: watch the first cuts and slow the feed on the controller if the router labours.", ""),
    ...(saws.length ? ["", ...wrap(`${saws.length === 1 ? `Sheet ${saws[0].index} is` : `Sheets ${saws.map((p) => p.index).join(", ")} are`} cut on the track saw: no file. See the PDF and the hand work list.`, "")] : []),
    "",
    ...FIRST_SHEET,
    "",
    ...sheets.map((r) => `  ${r.job.number}: ${r.c2d.name}`),
  ];
  const pages = sheets.map((r) => runSheetText(r, all, units).join("\n"));
  const end = [rule("="), "ASSEMBLY: every part by cabinet", rule("="), ...byCabinet(all, ownerOf), ""];
  return [head.join("\n"), ...pages, end.join("\n")].join("\n\f\n");
}

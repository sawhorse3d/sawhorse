// The install plan's pages: one per wall (a long wall in stretches, its table carried over when it
// does not fit), then the cabinets on no run. Every number is the model's, written in the
// document's units; every instruction is the planner's own text.
import { framed, BOTTOM, TOP, WIDTH } from "./pageframe";
import { elevation, GUTTER } from "./elevation";
import { MARGIN, text, wrap, GRAY, INK, type Page } from "./shapes";
import { layoutTable, type Col } from "./tables";
import type { Lengths } from "./units";
import { byLabel } from "./assembly";
import { finishOf } from "./finish";
import type { Fact } from "./facts";
import type { CabItem, InstallPlan, WallPlan } from "./walls";

/** A wall longer than this many metres at the least scale is drawn in stretches. */
const MIN_SCALE = 2.2 / 0.0254;
const MAX_ELEVATION = 400;
const MIN_ELEVATION = 230;

const SUB = "Install plan. Elevation as you face the wall, left to right; distances run from the wall's left end.";

/** The notes a cabinet's table row carries: what stands beside it, a blind end, its state. */
export function notesOf(c: CabItem, L: Lengths): string {
  const n: string[] = [];
  const fin = c.fact.sizes ? finishOf(c.fact.sizes, L).depth : "";
  if (fin) n.push(fin);
  n.push(`run ${c.run}`);
  for (const e of c.ends) n.push(e.kind === "panel" ? e.label : e.kind === "filler" ? `${e.label} ${L.len(e.width)} wide` : `${e.label}, opening ${L.len(e.width)}`);
  if (c.blind) n.push(`blind ${c.blind.side}, blind width ${L.len(c.blind.x1 - c.blind.x0)}`);
  if (c.fact.entry.hidden) n.push("hidden in the model");
  if (!c.known) n.push("no settings kept: drawn as its box");
  return n.join("; ");
}

/** The table's rows, in label order (run by run, left to right along each). */
export function wallRows(w: WallPlan, L: Lengths): string[][] {
  return [...w.cabinets]
    .sort((a, b) => byLabel(a.fact, b.fact))
    .map((c) => [c.fact.label ?? "-", c.fact.name, L.len(c.x1 - c.x0), L.len(c.x0), L.len(c.z0), L.len(c.z1), c.known ? L.len(c.depth) : "-", notesOf(c, L)]);
}

const wallCols = (L: Lengths): Col[] => {
  const n = [34, 112, 52, 56, 48, 48, 44].map((w, i) => ({ head: ["Label", "Name", `Width`, `Left edge`, `Bottom`, `Top`, `Depth`][i] + (i >= 2 ? ` (${L.short})` : ""), w, align: (i >= 2 ? "right" : "left") as "left" | "right" }));
  return [...n, { head: "Notes", w: WIDTH - n.reduce((s, c) => s + c.w, 0) }];
};

/** Stretches of a wall (metres from its left end), cut near equal at an edge where one is close. */
export function stretches(w: WallPlan, width: number): [number, number][] {
  const n = Math.max(1, Math.ceil((w.length * MIN_SCALE) / (width - GUTTER) - 1e-9));
  const cuts = [0];
  for (let k = 1; k < n; k++) {
    const want = (w.length * k) / n;
    const near = w.dims.reduce((b, d) => (Math.abs(d - want) < Math.abs(b - want) ? d : b), want);
    cuts.push(Math.abs(near - want) < w.length / (3 * n) ? near : want);
  }
  cuts.push(w.length);
  return cuts.slice(1).map((c, i) => [cuts[i], c]);
}

function wallPages(w: WallPlan, title: string, now: Date, L: Lengths): Page[] {
  const pages: Page[] = [];
  const parts = stretches(w, WIDTH);
  const rows0 = wallRows(w, L);
  // The elevation takes what the table does not need (at least MIN_ELEVATION); a table that still
  // does not fit goes on to the next page.
  const need = layoutTable(wallCols(L), rows0, 0, 0, 1e6).height + 24;
  const hMax = Math.min(MAX_ELEVATION, Math.max(MIN_ELEVATION, BOTTOM - TOP - need - 16));
  const box = { x: MARGIN, y: TOP, w: WIDTH, h: 0 };
  const sc = Math.min(...parts.map(([a, b]) => elevation(w, L, box, hMax, a, b).scale));
  const sub = (k: number) => `${SUB}${parts.length > 1 ? ` Stretch ${k + 1} of ${parts.length}: ${L.len(parts[k][0])} to ${L.len(parts[k][1])} from the left end.` : ""}`;
  parts.forEach(([a, b], k) => {
    const p = framed(title, `${w.title}${parts.length > 1 ? ` (${k + 1} of ${parts.length})` : ""}`, sub(k), now);
    const e = elevation(w, L, box, hMax, a, b, sc);
    p.shapes.push(...e.shapes);
    pages.push(p);
    if (k < parts.length - 1) return;
    let rows = rows0;
    let y = TOP + e.height + 18;
    let page = p;
    while (rows.length) {
      const t = layoutTable(wallCols(L), rows, MARGIN, y, BOTTOM - y, y === TOP);
      page.shapes.push(...t.shapes);
      rows = t.rest;
      if (!rows.length) break;
      page = framed(title, `${w.title} (continued)`, SUB, now);
      pages.push(page);
      y = TOP;
    }
  });
  return pages;
}

const looseCols = (L: Lengths): Col[] => [
  { head: "Label", w: 34 },
  { head: "Name", w: 120 },
  { head: `Width (${L.short})`, w: 58, align: "right" },
  { head: `Height (${L.short})`, w: 58, align: "right" },
  { head: `Depth (${L.short})`, w: 58, align: "right" },
  { head: `Stands at x, y, up (${L.short})`, w: 190 },
  { head: "Notes", w: WIDTH - 518 },
];

/** A cabinet on no run, as a table row: its sizes, where it stands in the model. */
export function looseRow(f: Fact, L: Lengths): string[] {
  const s = f.sizes;
  const b = f.entry.box;
  const o = f.entry.stand.origin;
  const dim = (k: number) => (b ? L.len(b.max[k] - b.min[k]) : "-");
  const notes = [f.entry.hidden ? "hidden in the model" : "", s ? "" : "no settings kept: its box is its size", f.entry.stand.upright ? "" : "tilted, scaled or mirrored: its place is not to be trusted"].filter(Boolean);
  return [f.label ?? "-", f.name, s ? L.len(s.width) : dim(0), s ? L.len(s.height) : dim(2), s ? L.len(s.depth) : dim(1), `${L.len(o[0])}, ${L.len(o[1])}, ${L.len(o[2])} up`, notes.join("; ")];
}

function textPage(title: string, heading: string, now: Date, say: string, facts: Fact[], L: Lengths): Page[] {
  const pages: Page[] = [];
  let page = framed(title, heading, "Install plan.", now);
  pages.push(page);
  let y = TOP + 6;
  for (const line of wrap(say, 10, WIDTH)) {
    page.shapes.push(text(MARGIN, y + 10, line, { size: 10, rgb: INK }));
    y += 14;
  }
  y += 10;
  let rows = facts.map((f) => looseRow(f, L));
  if (rows.length) page.shapes.push(text(MARGIN, y + 8, "Cabinets of the Cabinet generator in this document", { size: 8, bold: true, rgb: GRAY }));
  y += rows.length ? 14 : 0;
  while (rows.length) {
    const t = layoutTable(looseCols(L), rows, MARGIN, y, BOTTOM - y, y === TOP);
    page.shapes.push(...t.shapes);
    rows = t.rest;
    if (!rows.length) break;
    page = framed(title, `${heading} (continued)`, "Install plan.", now);
    pages.push(page);
    y = TOP;
  }
  return pages;
}

/** Every page of the install plan. */
export function installPages(plan: InstallPlan, title: string, now: Date, L: Lengths): Page[] {
  if (!plan.room) return textPage(title, "No room drawn", now, "No room is drawn in this document. The Room layout plugin draws the room this plan needs: its walls, its runs of cabinets, its doors and windows. Draw it, then make this plan again.", plan.loose, L);
  const out = plan.walls.flatMap((w) => wallPages(w, title, now, L));
  if (plan.loose.length) out.push(...textPage(title, "Not on a run", now, plan.walls.length ? "These cabinets are on no run of the room, so no wall's elevation holds them. Place each on a run with the Room layout plugin." : "No wall of the room holds a run with cabinets, so there is no elevation to draw. These cabinets are on no run: draw the walls and runs, then Place each cabinet on a run with the Room layout plugin.", plan.loose, L));
  else if (!plan.walls.length) out.push(...textPage(title, "Nothing to draw", now, "The room has no cabinets on a run, so there is no wall to draw.", [], L));
  return out;
}

// The run sheet for a sheet whose Carbide Create file is already set up: what to check, the
// toolpaths in the file's order with each bit change, where to stop, the map of the sheet, the
// parts to label, and every part by cabinet.
import { describe, expect, it } from "vitest";
import { defaultShop } from "../cam/store";
import type { Nesting, Placement, StockPiece } from "../kernel/types";
import { sheetC2d } from "./c2dJob";
import { THICKNESS_TOLERANCE } from "./cnc";
import { nestingDxf } from "./dxf";
import { jobSheets } from "./jobsheet";
import type { BlankFeatures } from "./machine";
import type { MeasuredNest } from "./measure";
import { runSheetsText, runSheetText, sheetMap, type RunSheet } from "./runsheet";
import { cncDxfOptions } from "./tool-layers";

/** A tick box line as the run sheet prints it: the count and the minutes at the right edge. */
function tick(text: string, count: string, step: { minutes: number }): string {
  const right = `${count}, ${step.minutes < 1 ? "<1" : Math.round(step.minutes)} min`;
  return `${text}${" ".repeat(Math.max(1, 80 - text.length - right.length))}${right}`;
}

const MM = 0.001;
const part = (tag: string, name: string, x: number, y: number, w: number, l: number): Placement => ({ row: 0, copy: 1, tag, name, item: { node: Number(tag) }, x, y, dx: l, dy: w, turned: false, grain: "length", size: [18 * MM, w, l] });
const piece = (placements: Placement[], extra: Partial<StockPiece> = {}): StockPiece => ({ index: 1, group: 0, seq: 1, count: 1, stock: "1220 x 1220 sheet, 18 mm", kind: "sheet", material: "Cabinet plywood", length: 1.22, width: 1.22, thickness: 18 * MM, grain: "length", trim: 0.012, kerf: 0.01, usable: [0.012, 0.012, 1.208, 1.208], placements, cuts: [], guillotine: false, parts_area: 0, stock_area: 0, waste_area: 0, efficiency: 0.5, ...extra });
const nesting = (pieces: StockPiece[], finish: boolean): Nesting => ({
  algorithm: "maxrects",
  settings: { algorithm: "maxrects", kerf: 0.01, trim: 0.012, ...(finish ? { finishSaw: true, scoreDepth: 0.0015 } : {}) } as Nesting["settings"],
  visible_only: false,
  library: { stocks: [], settings: {} } as unknown as Nesting["library"],
  pieces,
  unplaced: [],
  totals: { sheets: pieces.length, boards: 0, parts_in: 0, placed: 0, unplaced: 0, parts_area: 0, stock_area: 0, efficiency: 0, groups: [], by_nominal: [] },
  hash: "h",
});
const circle = (u: number, v: number, d: number): [number, number][] => Array.from({ length: 16 }, (_, k) => [u + (d / 2) * Math.cos((k * Math.PI) / 8), v + (d / 2) * Math.sin((k * Math.PI) / 8)]);
const SIDE: BlankFeatures = { profile: null, cutouts: [], pockets: [{ loop: [[0.1, 0.05], [0.1184, 0.05], [0.1184, 0.3], [0.1, 0.3]], depth: 6 * MM }], drills: [{ loop: circle(0.3, 0.1, 5 * MM), depth: 13 * MM, center: [0.3, 0.1], diameter: 5 * MM, through: false }], flip: { pockets: [], drills: [] }, skipped: false };
const owner = (q: Placement) => (q.tag === "3" ? "Wall 2" : "Base 1");

function made(finish: boolean) {
  const sheet = piece([part("1", "Left side", 0.02, 0.02, 0.4, 0.7), part("2", "Rail", 0.02, 0.45, 0.1, 0.6), part("3", "Shelf", 0.74, 0.02, 0.4, 0.4)]);
  const saw = piece([part("4", "Tall side", 0, 0, 0.5, 2.2)], { index: 2, saw: true, length: 2.44 });
  const all = nesting([sheet, saw], finish);
  const shop = { ...defaultShop(), profileTool: "seed-downcut" };
  const measured: MeasuredNest = { features: new Map([["1", SIDE]]), skipped: [], flipped: [] };
  const sheets = jobSheets(all, measured, shop, "half_mm", "Kitchen", owner, (q) => (q.tag === "3" ? "front: Band 1" : null));
  const n = { ...all, pieces: [sheet] };
  const dxf = nestingDxf(n, "lwpolyline", measured.features, { piece: 0, overcut: true, ...cncDxfOptions(sheets[0]) });
  const res = sheetC2d({ n, index: 0, sheet: sheets[0], dxf, shop, options: { hold: finish ? "skin" : "other", through: 0.5, chips: true } });
  if (!res.ok) throw new Error(res.why.join(" | "));
  const run: RunSheet = { piece: sheet, job: sheets[0], c2d: res.sheet };
  return { all, run };
}

describe("a sheet's page, finished on the saw", () => {
  const { all, run } = made(true);
  const lines = runSheetText(run, all, "half_mm");
  const text = lines.join("\n");

  it("opens with the sheet, its stock and its file", () => {
    expect(lines.slice(0, 5)).toEqual(["=".repeat(80), "1. SHEET 1 OF 1", "1220 x 1220 sheet, 18 mm · Cabinet plywood: 1220 × 1220 mm", `File: ${run.c2d.name}`, "=".repeat(80)]);
  });

  it("says what to check first: the thickness the file is set to, the zero, the simulation", () => {
    expect(text).toContain("  [ ] Measure the thickness at four spots; the file is set to 18 mm. A spot over");
    expect(text).toContain("  [ ] Zero X and Y at the sheet's lower-left corner, Z on the top of the sheet.");
    expect(text).toContain("  [ ] Open the file in Carbide Create, watch the simulation, and save it there");
    expect(text).not.toContain("show face DOWN");
  });

  it("lists the toolpaths under their bit, with the bit change, the dial and the feeds, then stops for the saw", () => {
    const at = lines.indexOf("CUTS: already set up in the file, in this order");
    const [endmill, downcut] = [run.c2d.steps[0], run.c2d.steps[1]];
    expect(lines.slice(at + 1, at + 12)).toEqual([
      `  LOAD BIT 3: 1/8 in end mill - router dial ${endmill.dial} (${endmill.rpm.toLocaleString("en-US")} RPM)`,
      `        feed ${Math.round(endmill.feed).toLocaleString("en-US")} mm/min, plunge ${Math.round(endmill.plunge)}, ${Number(endmill.passDepth.toFixed(2))} mm a pass`,
      tick("  [ ] 1. Holes 5 mm - pocket 13 mm deep", "1 hole", run.c2d.steps[0]),
      `  CHANGE TO BIT 2: 1/4 in down-cut - router dial ${downcut.dial} (${downcut.rpm.toLocaleString("en-US")} RPM)`,
      `        feed ${Math.round(downcut.feed).toLocaleString("en-US")} mm/min, plunge ${Math.round(downcut.plunge)}, ${Number(downcut.passDepth.toFixed(2))} mm a pass`,
      tick("  [ ] 2. Dados and grooves - pocket 6 mm deep", "1 cut", run.c2d.steps[1]),
      tick("  [ ] 3. Score the outlines - outside, 1.5 mm deep", "3 parts", run.c2d.steps[2]),
      "",
      "  STOP: the router is done. Finish on the saw.",
      "  Lay the track's edge on the part side of each score line.",
      '  "4. OFF - Outlines - outside, through 18.5 mm" is in the file switched off:',
    ]);
    expect(text).not.toContain("Check: PROFILE_THRU");
  });

  it("lists the parts to label from the front row, left to right, with size, cabinet and banding", () => {
    const at = lines.indexOf("PARTS (3): label each as it comes off, front row first, left to right");
    expect(lines.slice(at + 1, at + 5)).toEqual([
      "  [ ] 2  Rail  (Base 1)                                        100 × 600 × 18 mm",
      "  [ ] 1  Left side  (Base 1)                                   400 × 700 × 18 mm",
      "  [ ] 3  Shelf  (Wall 2)                                       400 × 400 × 18 mm",
      "        Edge band: front: Band 1",
    ]);
  });

  it("keeps every line but the file's name to 80 columns", () => {
    expect(lines.filter((l) => l.length > 80 && !l.startsWith("File: "))).toEqual([]);
  });
});

describe("the thickness line and the first-sheet reminders", () => {
  const { all, run } = made(true);
  const tolMm = `${Number((THICKNESS_TOLERANCE * 1000).toFixed(2))} mm`;
  const flat = (lines: string[]) => lines.map((l) => l.trim()).join(" ").replace(/\[ \] /g, "");

  it("measures at four spots, with the file's thickness and the tolerance from the constant, in mm and in inches", () => {
    for (const [units, thick, tol] of [["half_mm", "18 mm", `${tolMm}`], [{ r: "sixteenth", style: "decimal" }, "18 mm (0.709 in)", `${tolMm} (0.004 in)`]] as const) {
      const lines = runSheetText(run, all, units);
      const at = lines.findIndex((l) => l.startsWith("  [ ] Measure the thickness at four spots;"));
      const item = lines.slice(at, lines.findIndex((l, i) => i > at && l.startsWith("  [ ] ")));
      expect(flat(item)).toBe(`Measure the thickness at four spots; the file is set to ${thick}. A spot over ${tol} off: set the stock's thickness in Sawhorse and save the files again (the joints and through cuts are cut for it).`);
      // Three wrapped rows at most, in millimetres and with the inches added.
      expect(item.length).toBeLessThanOrEqual(3);
    }
    expect(tolMm).toBe("0.1 mm");
  });

  it("puts BEFORE THE FIRST SHEET once, before the list of sheets and the first page, whatever the number of sheets", () => {
    const first = [
      "BEFORE THE FIRST SHEET",
      "  [ ] New lot of plywood: cut the joint ladder first and pick the dado that fits",
      "      (Cabinet panel, 9 · Test cuts).",
      "  [ ] New or resharpened bit: cut the machine check first; its slot is the bit's",
      "      real width (9 · Test cuts).",
    ];
    for (const count of [1, 2]) {
      const sheets = Array.from({ length: count }, () => run);
      const text = runSheetsText(sheets, all, "half_mm", "Kitchen", owner);
      expect(text.split("BEFORE THE FIRST SHEET").length).toBe(2);
      const pages = text.split("\n\f\n");
      const head = pages[0].split("\n");
      const at = head.indexOf(first[0]);
      expect(head.slice(at, at + first.length)).toEqual(first);
      expect(at).toBeLessThan(head.findIndex((l) => l.startsWith("  1. Sheet 1 of 1: ")));
      expect(at).toBeGreaterThan(head.findIndex((l) => l.startsWith("Sheet 2 is cut on the track saw")));
      expect(pages.slice(1).join("\n")).not.toContain("BEFORE THE FIRST SHEET");
      expect(first.every((l) => l.length <= 80)).toBe(true);
    }
  });

  it("changes nothing else in the text: the intro, the list of sheets and every page after the thickness line are as before", () => {
    const text = runSheetsText([run, run], all, "half_mm", "Kitchen", owner);
    const [head, ...pages] = text.split("\n\f\n");
    const lines = head.split("\n");
    const at = lines.indexOf("BEFORE THE FIRST SHEET");
    expect(lines.slice(0, at)).toEqual([
      "Kitchen: run sheet for 2 router sheets", "",
      "Each sheet's Carbide Create file has its toolpaths set up: open it, review,",
      "save, cut. The feeds are CNC setup's starting points, not tested on your",
      "machine: watch the first cuts and slow the feed on the controller if the router",
      "labours.", "",
      "Sheet 2 is cut on the track saw: no file. See the PDF and the hand work list.", "",
    ]);
    expect(lines.slice(at + 5)).toEqual(["", `  1. Sheet 1 of 1: ${run.c2d.name}`, `  1. Sheet 1 of 1: ${run.c2d.name}`]);
    // Each page is the sheet's own text, and its checklist below the thickness line is as before.
    expect(pages[0].split("\n")).toEqual(runSheetText(run, all, "half_mm"));
    expect(pages[1].split("\n")).toEqual(runSheetText(run, all, "half_mm"));
    const page = pages[0].split("\n");
    const t = page.findIndex((l) => l.startsWith("  [ ] Measure the thickness"));
    const z = page.findIndex((l) => l.startsWith("  [ ] Zero X and Y"));
    expect(page.slice(0, t)).toEqual([...page.slice(0, 5), "", "BEFORE YOU CUT"]);
    expect(page.slice(z, z + 4)).toEqual([
      "  [ ] Zero X and Y at the sheet's lower-left corner, Z on the top of the sheet.",
      "  [ ] Open the file in Carbide Create, watch the simulation, and save it there",
      "      (that makes its G-code).",
      "  [ ] Screws and clamps only where the map below shows no part.",
    ]);
    expect(pages[2].split("\n").slice(0, 3)).toEqual(["=".repeat(80), "ASSEMBLY: every part by cabinet", "=".repeat(80)]);
  });
});

describe("the map of the sheet", () => {
  it("draws each part where it lies, far edge on top, with its tag, inside the sheet's dotted edge", () => {
    const p = piece([part("1", "A", 0, 0, 0.61, 0.61), part("22", "B", 0.61, 0.61, 0.61, 0.61)]);
    const map = sheetMap(p);
    expect(map.length).toBe(26);
    expect(map[0]).toBe("  +-----------------------+........................");
    expect(map[6]).toBe("  |           1           |                       .");
    expect(map[12]).toBe("  +-----------------------+-----------------------+");
    expect(map[18]).toBe("  .                       |          22           |");
    expect(map[24]).toBe("  ........................+-----------------------+");
    expect(map[25]).toBe("  0,0: the lower-left corner, toward you on the left");
  });
});

describe("the whole run sheet", () => {
  it("names the files, says the feeds are starting points and which sheets the saw cuts, and ends with every part by cabinet", () => {
    const { all, run } = made(true);
    const text = runSheetsText([run], all, "half_mm", "Kitchen", owner);
    const pages = text.split("\n\f\n");
    expect(pages.length).toBe(3);
    expect(pages[0].split("\n")[0]).toBe("Kitchen: run sheet for 1 router sheet");
    expect(pages[0]).toContain("The feeds are CNC setup's starting points, not tested on your");
    expect(pages[0]).toContain("Sheet 2 is cut on the track saw: no file.");
    expect(pages[0]).toContain(`  1. Sheet 1 of 1: ${run.c2d.name}`);
    expect(pages[2].split("\n")).toEqual([
      "=".repeat(80), "ASSEMBLY: every part by cabinet", "=".repeat(80), "",
      "Base 1 (3 parts)",
      "  [ ] 1  Left side                            sheet 1",
      "  [ ] 2  Rail                                 sheet 1",
      "  [ ] 4  Tall side                            sheet 2 (track saw)",
      "",
      "Wall 2 (1 parts)",
      "  [ ] 3  Shelf                                sheet 1",
      "",
    ]);
  });

  it("with the router cutting the outlines: no stop for the saw, the outline is the last tick box", () => {
    const { all, run } = made(false);
    const text = runSheetText(run, all, "half_mm").join("\n");
    expect(text).toContain(tick("  [ ] 3. Outlines - outside, through 18.5 mm", "3 parts", run.c2d.steps[2]));
    expect(text).not.toContain("STOP: the router is done");
    expect(text).toContain("Narrow parts, hold them down most: 2.");
  });
});

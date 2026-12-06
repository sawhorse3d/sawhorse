// The nine real files (tests/fixtures/c2d), each pinned to what a hand review of the toolpaths
// found. A line here changing means the checker, or the reading, changed: look before editing.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkC2d, problemLine } from "./check";

const dir = path.resolve(__dirname, "../../tests/fixtures/c2d");
const check = (f: string) => checkC2d(new Uint8Array(readFileSync(path.join(dir, `${f}.c2d`))));
const lines = (f: string) => check(f).problems.map(problemLine);
/** Every file was planned for a 1/4 in down-cut bit and has the up-cut #201 picked: that warning is
 * pinned by itself below, and left out of `warns`. */
const PLANNED = "Carbide Create has the up-cut #201 picked, but this cut was planned for a down-cut or compression bit. Pick the bit you planned, and check which one is in the router.";
const planned = (f: string) => check(f).warnings.map(problemLine).filter((w) => w.endsWith(PLANNED)).map((w) => w.slice(0, w.indexOf(":")));
const warns = (f: string) => check(f).warnings.map(problemLine).filter((w) => !w.endsWith(PLANNED));
const moved = (n: string) => `STOCK: outline moved ${n} mm: the parts no longer sit where Sawpeoko nested them on the sheet. Check they're on your real sheet.`;

const loose = "PROFILE_THRU: no part has tabs, so nothing in the file holds them when the last pass frees them. Add tabs, or hold the parts with tape, screws or vacuum.";
const skin = (d: string, fix: string) => `PROFILE_THRU: depth ${d} mm only reaches the bottom, so parts may not cut free and a thin skin tears the edge. Cut ${fix} mm deep.`;
const leave = (l: string) => `${l}: Stock to Leave is 0.5 mm, so the joint comes out 1 mm small. Set Stock to Leave to 0.`;
const tight = (l: string, n: string) => `${l}: cut won't be made for ${n}: the bit needs 7.35 mm and the shape is 6.55 mm wide. Set Stock to Leave to 0.`;
const drilled = (l: string, d: string) => `${l}: a Drilling toolpath makes a 3.175 mm hole, not ${d} mm. Use a Pocket toolpath.`;

const JOINT_SET = [
  skin("19.075", "19.575"),
  leave("POCKET_7.94MM"),
  tight("POCKET_7.94MM", "2 shapes"),
  leave("POCKET_6.35MM"),
  drilled("DRILL_D5MM_11.5MM", "5"),
  drilled("DRILL_D5MM_13MM", "5"),
];

describe("the nine Carbide Create files", () => {
  it("test-3-4-01: both hole layers drilled, pockets leave 0.5, the 6.553 grooves do not fit, the cutout stops at the sheet", () => {
    expect(lines("test-3-4-01")).toEqual(JOINT_SET);
  });
  it("shifted-batch01: the same (its cutout is 19.0754 deep on 19.0754 stock)", () => {
    expect(lines("shifted-batch01")).toEqual(JOINT_SET);
  });
  it("rotated: the same, and its contour is 13.005 deep on a 19.0754 sheet", () => {
    expect(lines("rotated")).toEqual([
      "PROFILE_THRU: depth 13.005 mm is less than the 19.075 mm sheet, so parts won't cut free. Cut 19.575 mm deep.",
      ...JOINT_SET.slice(1),
    ]);
  });
  it("half-inch and 1:2 inch rotated: pockets drilled, a 6 mm hole drilled with a 3.175 mm bit, 13 mm deep for 10, contour at the sheet", () => {
    const want = [
      skin("12.751", "13.251"),
      "POCKET_6.35MM: a Drilling toolpath plunges once, so the joint is not cut. Use a Pocket toolpath.",
      drilled("DRILL_D6MM_10MM", "6"),
      "DRILL_D6MM_10MM: depth is 13 mm, the name says 10 mm. Set depth to 10 mm.",
      "DRILL_D6MM_10MM: depth 13 mm goes through the 12.751 mm sheet. Set depth to 10 mm.",
    ];
    expect(lines("half-inch")).toEqual(want);
    expect(lines("half-inch-rotated")).toEqual(want);
  });
  it("hlaf-inve-v3: the hole toolpath is off, pockets leave 0.5 on 6.553 grooves, contour at the sheet", () => {
    expect(lines("hlaf-inve-v3")).toEqual([
      skin("12.751", "13.251"),
      leave("POCKET_6.35MM"),
      tight("POCKET_6.35MM", "3 shapes"),
      "DRILL_D6MM_10MM: cut won't be made, no enabled toolpath. Link an enabled toolpath to this layer.",
    ]);
  });
  it("2of3: the 35 mm hole is pocketed with leave 0.5 (it fits); the 6.35 mm bit its name does not name is a warning", () => {
    expect(lines("2of3")).toEqual([skin("19.075", "19.575"), leave("DRILL_D35MM_13MM")]);
    expect(warns("2of3")).toEqual(["DRILL_D35MM_13MM: bit is 6.35 mm, the name says 3.175 mm: corners come out rounder. Pick the named bit if that was not on purpose."]);
  });
  it("the STOCK outline moved off the sheet is a warning in the four moved layouts", () => {
    expect(warns("shifted-batch01")).toEqual([moved("177.8"), loose]);
    expect(warns("rotated")).toEqual([moved("25.4"), loose]);
    expect(warns("hlaf-inve-v3")).toEqual([moved("48")]);
    expect(warns("half-inch-rotated")).toEqual([moved("48")]);
  });
  it("no tabs: the four parts of the two cutouts (ignore_tabs) and of rotated's contour (shapes with no tabs) are held by nothing", () => {
    expect(warns("test-3-4-01")).toEqual([loose]);
    expect(warns("shifted-batch01")).toContain(loose);
    expect(warns("rotated")).toContain(loose);
    for (const f of ["2of3", "3of3-3-4", "half-inch", "half-inch-rotated", "hlaf-inve-v3", "quarter-inch"]) expect(warns(f), f).not.toContain(loose);
  });
  it("the up-cut #201 is picked where the layer was planned for the 1/4 in down-cut bit: a warning on each such layer of every file", () => {
    const all = ["PROFILE_THRU", "POCKET_7.94MM", "POCKET_6.35MM"];
    for (const f of ["test-3-4-01", "shifted-batch01", "rotated"]) expect(planned(f), f).toEqual(all);
    for (const f of ["half-inch", "half-inch-rotated", "hlaf-inve-v3"]) expect(planned(f), f).toEqual(["PROFILE_THRU", "POCKET_6.35MM"]);
    expect(planned("3of3-3-4")).toEqual(["PROFILE_THRU", "POCKET_7.94MM"]);
    // 2of3's hinge-cup layer was planned for the 1/8 in end mill, so only its outline is named.
    expect(planned("2of3")).toEqual(["PROFILE_THRU"]);
    expect(planned("quarter-inch")).toEqual(["PROFILE_THRU"]);
  });
  it("3of3-3-4: pocket leave 0.5 on 6.553 grooves, contour at the sheet", () => {
    expect(lines("3of3-3-4")).toEqual([skin("19.075", "19.575"), leave("POCKET_7.94MM"), tight("POCKET_7.94MM", "2 shapes")]);
  });
  it("quarter-inch: only the contour at the sheet's thickness", () => {
    expect(lines("quarter-inch")).toEqual([skin("6.401", "6.901")]);
  });
  it("none is ready, the rest are quiet, and the whole thing is quick", () => {
    const t = Date.now();
    for (const f of ["2of3", "3of3-3-4", "half-inch", "half-inch-rotated", "hlaf-inve-v3", "quarter-inch", "rotated", "shifted-batch01", "test-3-4-01"]) expect(check(f).ready, f).toBe(false);
    for (const f of ["3of3-3-4", "half-inch", "quarter-inch"]) expect(warns(f), f).toEqual([]);
    expect(Date.now() - t).toBeLessThan(5000);
  });
  it("a file that is not a Carbide Create file says so", () => {
    const r = checkC2d(new Uint8Array(readFileSync(path.join(dir, "synthetic.sqlite"))));
    expect(r.ready).toBe(false);
    expect(r.problems.map(problemLine)).toEqual(["Not a Carbide Create file. Pick the .c2d you saved in Carbide Create."]);
    expect(checkC2d(new TextEncoder().encode("x".repeat(2000))).problems[0].text).toBe("Not a Carbide Create file");
    expect(checkC2d(new Uint8Array(0)).ready).toBe(false);
  });
});

// The check settings on the real files (tests/fixtures/c2d). Tools read off each file's toolpath
// JSON with Python: test-3-4-01 cuts DRILL_D5MM_11.5MM and DRILL_D5MM_13MM with Carbide 3D #102
// (toolpaths 35, 36) and POCKET_7.94MM, POCKET_6.35MM and PROFILE_THRU with #201 (37, 38, 39);
// 2of3 cuts DRILL_D35MM_13MM and PROFILE_THRU with #201 (12, 13). Both numbers are in the list of
// up-cut bits, though the layer names say "down cut": those layers get the planned-bit warning
// whatever the setting (pinned in fixtures.test.ts), and `chips` adds the rest.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkC2d, problemLine } from "./check";
import { DEFAULT_OPTIONS, type CheckOptions } from "./options";

const dir = path.resolve(__dirname, "../../tests/fixtures/c2d");
const bitFree = (w: string[]) => w.filter((x) => !x.includes("planned for a down-cut"));
const check = (f: string, o: Partial<CheckOptions> = {}) => checkC2d(new Uint8Array(readFileSync(path.join(dir, `${f}.c2d`))), { ...DEFAULT_OPTIONS, ...o });
const up = (layer: string, n: string) => `${layer}: the #${n} is an up-cut bit, which lifts and chips this sheet's top face. Use a down-cut or compression bit.`;
const noTabs = "PROFILE_THRU: no part has tabs, so nothing in the file holds them when the last pass frees them.";
const moved = (n: string) => `STOCK: outline moved ${n} mm: the parts no longer sit where Sawhorse nested them on the sheet. Check they're on your real sheet.`;

describe("chips on the real files", () => {
  it("test-3-4-01: the planned-bit warning on the outline and both pockets, and chips adds the #102 on both hole layers", () => {
    const got = check("test-3-4-01", { chips: true }).warnings.map(problemLine);
    expect(got.filter((w) => w.includes("planned for a down-cut")).map((w) => w.slice(0, w.indexOf(":")))).toEqual(["PROFILE_THRU", "POCKET_7.94MM", "POCKET_6.35MM"]);
    expect(got.filter((w) => w.includes("is an up-cut bit"))).toEqual([up("DRILL_D5MM_11.5MM", "102"), up("DRILL_D5MM_13MM", "102")]);
  });
  it("2of3: the planned-bit warning on the outline, and chips adds the #201 on the 35 mm hole pocket", () => {
    const got = check("2of3", { chips: true }).warnings.map(problemLine);
    expect(got.filter((w) => w.includes("planned for a down-cut")).map((w) => w.slice(0, w.indexOf(":")))).toEqual(["PROFILE_THRU"]);
    expect(got.filter((w) => w.includes("is an up-cut bit"))).toEqual([up("DRILL_D35MM_13MM", "201")]);
  });
  it("it only adds warnings: the problems and the ready verdict are the same", () => {
    for (const f of ["test-3-4-01", "2of3", "half-inch"]) expect(check(f, { chips: true }).problems, f).toEqual(check(f).problems);
  });
});

describe("hold: tabs on the real files", () => {
  it("the three files that warn about tabs now block on them, in place, with the fix", () => {
    for (const f of ["test-3-4-01", "shifted-batch01", "rotated"]) {
      const before = check(f).problems.map(problemLine);
      const r = check(f, { hold: "tabs" });
      const line = `${noTabs} Add tabs to every part.`;
      expect(r.problems.map(problemLine), f).toEqual([before[0], line, ...before.slice(1)]);
      expect(r.warnings.map(problemLine).filter((w) => w.includes("no part has tabs")), f).toEqual([]);
    }
  });
  it("their other warnings stay", () => {
    expect(bitFree(check("test-3-4-01", { hold: "tabs" }).warnings.map(problemLine))).toEqual([]);
    expect(bitFree(check("shifted-batch01", { hold: "tabs" }).warnings.map(problemLine))).toEqual([moved("177.8")]);
    expect(bitFree(check("rotated", { hold: "tabs" }).warnings.map(problemLine))).toEqual([moved("25.4")]);
  });
  it("a file with tabs, or with nothing to say about them, is the same", () => {
    for (const f of ["2of3", "3of3-3-4", "half-inch", "half-inch-rotated", "hlaf-inve-v3", "quarter-inch"]) expect(check(f, { hold: "tabs" }), f).toEqual(check(f));
  });
});

describe("hold: skin on a real file", () => {
  it("test-3-4-01's cutout stops at the sheet: one problem says it goes through, not the depth one, and no tabs warning", () => {
    const r = check("test-3-4-01", { hold: "skin" });
    const lines = r.problems.map(problemLine);
    expect(lines[0]).toBe("PROFILE_THRU: cuts through the sheet, but you hold the parts with a skin. Give the Cutout toolpath a negative Breakthrough.");
    expect(lines.filter((l) => l.startsWith("PROFILE_THRU"))).toHaveLength(1);
    expect(bitFree(r.warnings.map(problemLine))).toEqual([]);
  });
});

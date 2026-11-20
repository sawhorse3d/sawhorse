// The settings in the automatic fixes: F2 goes through by the person's "cut through by", and is
// not made on an outline held by a skin.
import { describe, expect, it } from "vitest";
import { contourJson, cutoutJson, PROFILE, sourceOf } from "./fix-source";
import { planFixes } from "./fix";
import { DEFAULT_OPTIONS, type CheckOptions } from "./options";
import { rect } from "./synthetic";
import type { C2dShape } from "./model";

type Json = Record<string, unknown>;
const OPENING = "CUTOUT_THRU__PROFILE_WITH_1_4_IN_DOWN_CUT_D6P35MM";

function run(rows: [number, Json][], options: Partial<CheckOptions> = {}, extra: C2dShape[] = []) {
  const plan = planFixes(sourceOf(rows, extra), { ...DEFAULT_OPTIONS, ...options });
  return { texts: plan.fixes.map((f) => f.text), after: plan.apply() };
}

describe("F2 with a different 'cut through by'", () => {
  it("a cutout gets that break-through, written as the file writes it, and the text says where it ends", () => {
    const r = run([[3, cutoutJson("Cutout 1", [PROFILE])]], { through: 1.2 });
    expect(r.texts).toEqual(["Depth 19.075 mm → 20.275 mm, through the sheet"]);
    expect(r.after.get(3)!.break_through).toBe("1.200");
    expect(run([[3, cutoutJson("Cutout 1", [PROFILE], { break_through: 0 })]], { through: 0.3 }).after.get(3)!.break_through).toBe(0.3);
  });
  it("a cutout cut too shallow is brought to the thickness plus it", () => {
    const r = run([[3, cutoutJson("Cutout 1", [PROFILE], { cut_depth: 13, break_through: "0.000" })]], { through: 2 });
    expect(r.texts).toEqual(["Depth 13 mm → 21.075 mm, through the sheet"]);
    expect(r.after.get(3)).toMatchObject({ cut_depth: 19.075, break_through: "2.000" });
  });
  it("any other toolpath gets end_depth thickness plus it", () => {
    const r = run([[3, contourJson("Contour 1", [PROFILE], { end_depth: "13.005" })]], { through: 0.3 });
    expect(r.texts).toEqual(["Depth 13.005 mm → 19.375 mm, through the sheet"]);
    expect(r.after.get(3)!.end_depth).toBe("19.375");
    expect(run([[3, contourJson("Contour 1", [PROFILE], { end_depth: 19.075 })]], { through: 3 }).after.get(3)!.end_depth).toBe(22.075);
  });
  it("what it fixes is the same: a cut that already clears the bottom by 0.25 mm is left alone whatever it is set to", () => {
    expect(run([[3, cutoutJson("Cutout 1", [PROFILE], { break_through: "0.400" })]], { through: 3 }).texts).toEqual([]);
  });
});

describe("F2 with the parts held by a skin", () => {
  const skin = { hold: "skin" } as const;
  it("is not made on the outline, cutout or contour", () => {
    expect(run([[3, cutoutJson("Cutout 1", [PROFILE])]], skin).texts).toEqual([]);
    expect(run([[3, contourJson("Contour 1", [PROFILE], { end_depth: "13.005" })]], skin).texts).toEqual([]);
  });
  it("is made on an opening, which is not held by the skin", () => {
    const rows: [number, Json][] = [[2, contourJson("Contour 2", [OPENING], { ofset_dir: 0, end_depth: "19.075" })]];
    expect(run(rows, skin, [rect(OPENING, 100, 100, 150, 150, "o")]).texts).toEqual(["Depth 19.075 mm → 19.575 mm, through the sheet"]);
  });
  it("is made on the outline when the parts are held by tabs, or by tape, screws or vacuum", () => {
    for (const hold of ["tabs", "other", "unsaid"] as const) expect(run([[3, cutoutJson("Cutout 1", [PROFILE])]], { hold }).texts, hold).toEqual(["Depth 19.075 mm → 19.575 mm, through the sheet"]);
  });
});

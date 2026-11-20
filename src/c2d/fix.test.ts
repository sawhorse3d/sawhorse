// Each automatic fix on a small job: its exact text, exactly the JSON keys it changes, and next to
// it the case that must be left alone.
import { describe, expect, it } from "vitest";
import { contourJson, cutoutJson, drillJson, DRILL, pocketJson, POCKET, PROFILE, sourceOf } from "./fix-source";
import { planFixes } from "./fix";
import type { C2dShape } from "./model";
import { circle, rect } from "./synthetic";

type Json = Record<string, unknown>;
const OPENING = "CUTOUT_THRU__PROFILE_WITH_1_4_IN_DOWN_CUT_D6P35MM";
const HOLE10 = "DRILL_D5MM_10MM__POCKET_WITH_1_8_IN_END_MILL_D3P175MM";
const NARROW = "POCKET_3MM__POCKET_WITH_1_4_IN_DOWN_CUT_D6P35MM";

/** Plan a job whose toolpaths are `rows` (list number first) and say what changed in each row. */
function run(rows: [number, Json][], extra = [] as C2dShape[]) {
  const src = sourceOf(rows, extra);
  const plan = planFixes(src);
  const after = plan.apply();
  const changed = (id: number) => {
    const a = after.get(id) ?? {};
    const b = rows.find((r) => r[0] === id)![1];
    return Object.keys({ ...a, ...b }).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).sort();
  };
  return { plan, after, texts: plan.fixes.map((f) => f.text), changed, src };
}
const pocket = (o: Json = {}) => pocketJson("Pocket Toolpath 1", [POCKET], o);

describe("F1 Stock to Leave", () => {
  it("a pocket that leaves 0.5 mm leaves none", () => {
    const r = run([[2, pocket({ stock_to_leave: 0.5 })]]);
    expect(r.plan.fixes).toEqual([{ rowid: 2, layer: "POCKET_6.35MM", text: "Stock to Leave 0.5 mm → 0" }]);
    expect(r.changed(2)).toEqual(["stock_to_leave"]);
    expect(r.after.get(2)!.stock_to_leave).toBe(0);
  });
  it("a pocket that leaves nothing, and a cutout (it has its own stock to leave), are left alone", () => {
    expect(run([[2, pocket()], [3, cutoutJson("Cutout 1", [PROFILE], { stock_to_leave: 0.5, cut_depth: 19.075, break_through: "0.500" })]]).texts).toEqual([]);
  });
});

describe("F2 through depth", () => {
  it("a cutout that stops at the sheet gets a 0.5 mm break-through and keeps its cut depth", () => {
    const r = run([[3, cutoutJson("Cutout 1", [PROFILE])]]);
    expect(r.texts).toEqual(["Depth 19.075 mm → 19.575 mm, through the sheet"]);
    expect(r.changed(3)).toEqual(["break_through"]);
    expect(r.after.get(3)!.break_through).toBe("0.500");
  });
  it("a cutout cut too shallow is brought to the thickness", () => {
    const r = run([[3, cutoutJson("Cutout 1", [PROFILE], { cut_depth: 13, break_through: "0.000" })]]);
    expect(r.texts).toEqual(["Depth 13 mm → 19.575 mm, through the sheet"]);
    expect(r.changed(3)).toEqual(["break_through", "cut_depth"]);
    expect(r.after.get(3)!.cut_depth).toBe(19.075);
  });
  it("any other toolpath gets end_depth thickness + 0.5, written as the file writes it", () => {
    const r = run([[3, contourJson("Contour 1", [PROFILE], { end_depth: "13.005" })]]);
    expect(r.texts).toEqual(["Depth 13.005 mm → 19.575 mm, through the sheet"]);
    expect(r.changed(3)).toEqual(["end_depth"]);
    expect(r.after.get(3)!.end_depth).toBe("19.575");
    expect(run([[3, contourJson("Contour 1", [PROFILE], { end_depth: 19.075 })]]).after.get(3)!.end_depth).toBe(19.575);
  });
  it("a deliberate skin is left alone", () => {
    expect(run([[3, cutoutJson("Cutout 1", [PROFILE], { break_through: "-0.500" })]]).texts).toEqual([]);
  });
  it("the first of two passes is left alone, and a finishing pass that stops short is the one fixed", () => {
    const first = contourJson("Contour 1", [PROFILE], { end_depth: "10.000" });
    expect(run([[3, first], [4, contourJson("Contour 2", [PROFILE], { start_depth: "10.000", end_depth: "19.575" })]]).texts).toEqual([]);
    const r = run([[3, first], [4, contourJson("Contour 2", [PROFILE], { start_depth: "10.000", end_depth: "19.075" })]]);
    expect(r.plan.fixes.map((f) => [f.rowid, f.text])).toEqual([[4, "Depth 19.075 mm → 19.575 mm, through the sheet"]]);
  });
});

describe("F3 named depth", () => {
  it("a pocket whose name says 6.35 mm and is cut 9 mm", () => {
    const r = run([[2, pocket({ end_depth: "9.000" })]]);
    expect(r.texts).toEqual(["Depth 9 mm → 6.35 mm"]);
    expect(r.changed(2)).toEqual(["end_depth"]);
    expect(r.after.get(2)!.end_depth).toBe("6.350");
  });
  it("the first of two passes to the named depth is left alone", () => {
    expect(run([[2, pocket({ end_depth: "3.000" })], [3, pocket({ start_depth: "3.000", end_depth: "6.350" })]]).texts).toEqual([]);
  });
  it("a depth within 0.02 mm of the name is left alone", () => {
    expect(run([[2, pocket({ end_depth: "6.360" })]]).texts).toEqual([]);
  });
});

describe("F4 Drilling to Pocket", () => {
  const drill = (o: Json = {}) => drillJson("Drilling Toolpath 2", [DRILL], { end_depth: "13.000", ...o });
  it("a 5 mm hole drilled with a 3.175 mm bit becomes a Pocket toolpath with the keys Carbide writes", () => {
    const r = run([[1, drill()]]);
    expect(r.texts).toEqual(["Drilling → Pocket toolpath, same 3.175 mm bit, stepover half the bit, no Stock to Leave"]);
    const p = r.after.get(1)!;
    expect(Object.keys(p)).toEqual(["angle", "climb", "elements", "enable_ramping", "enable_rest", "enabled", "end_depth", "name", "ramp_angle", "rest_diameter", "speeds", "start_depth", "stepdown", "stepover", "stock_to_leave", "tolerance", "tool", "toolpath_group", "toolpath_layers", "type", "use_parallel", "uuid", "version"]);
    expect(p).toMatchObject({ type: "pocket_toolpath", name: "Pocket (holes) Toolpath 2", rest_diameter: 3.175, stepover: 1.5875, stock_to_leave: 0, tolerance: 0.01, end_depth: "13.000", uuid: "{u-Drilling Toolpath 2}" });
  });
  it("a joint drilled becomes a Pocket toolpath named Pocket", () => {
    const r = run([[1, drillJson("Drilling Toolpath 3", [POCKET], { end_depth: "6.350" })]]);
    expect(r.after.get(1)!.name).toBe("Pocket Toolpath 3");
    expect(r.texts).toEqual(["Drilling → Pocket toolpath, same 3.175 mm bit, stepover half the bit, no Stock to Leave"]);
  });
  it("composes with the depth: the hole named 10 mm, drilled 13 mm", () => {
    const r = run([[1, drillJson("Drilling Toolpath 2", [HOLE10], { end_depth: "13.000" })]], [circle(HOLE10, 300, 300, 2.5)]);
    expect(r.texts).toEqual(["Depth 13 mm → 10 mm", "Drilling → Pocket toolpath, same 3.175 mm bit, stepover half the bit, no Stock to Leave"]);
    expect(r.after.get(1)).toMatchObject({ type: "pocket_toolpath", end_depth: "10.000" });
  });
  it("a hole the size of the bit is drilled, not converted", () => {
    const small = "DRILL_D3MM_13MM__POCKET_WITH_1_8_IN_END_MILL_D3P175MM";
    expect(run([[1, drillJson("Drilling Toolpath 2", [small], { end_depth: "13.000" })]], [circle(small, 300, 300, 1.5)]).texts).toEqual([]);
  });
  it("a bit that does not fit the shape is not converted", () => {
    expect(run([[1, drillJson("Drilling Toolpath 2", [NARROW], { end_depth: "3.000", tool: { ...(drill().tool as Json), diameter: 6.35 } })]], [rect(NARROW, 100, 100, 500, 105, "n")]).texts).toEqual([]);
  });
});

describe("F5 Start Depth", () => {
  it("a start 3 mm down with nothing above it goes to 0", () => {
    const r = run([[2, pocket({ start_depth: "3.000" })]]);
    expect(r.texts).toEqual(["Start Depth 3 mm → 0"]);
    expect(r.changed(2)).toEqual(["start_depth"]);
    expect(r.after.get(2)!.start_depth).toBe("0.000");
  });
  it("a start that a roughing pass above reaches is left alone", () => {
    expect(run([[1, pocket({ end_depth: "3.000" })], [2, pocket({ start_depth: "3.000" })]]).texts).toEqual([]);
  });
});

describe("F6 cut side", () => {
  it("an outline contour that is not Outside / Right is set to it", () => {
    const r = run([[3, contourJson("Contour 1", [PROFILE], { ofset_dir: 0, end_depth: "19.575" })]]);
    expect(r.texts).toEqual(["Offset Direction → Outside / Right"]);
    expect(r.changed(3)).toEqual(["ofset_dir"]);
    expect(r.after.get(3)!.ofset_dir).toBe(1);
  });
  it("a flipped outline cutout is turned back", () => {
    const r = run([[3, cutoutJson("Cutout 1", [PROFILE], { flip_inside_outside: true, break_through: "0.500" })]]);
    expect(r.texts).toEqual(["Inside/Outside flip → off"]);
    expect(r.changed(3)).toEqual(["flip_inside_outside"]);
  });
  it("an opening's contour is left alone: the inside value is not known", () => {
    const rows: [number, Json][] = [[2, contourJson("Contour 2", [OPENING], { ofset_dir: 1, end_depth: "19.575" })]];
    expect(run(rows, [rect(OPENING, 100, 100, 150, 150, "o")]).texts).toEqual([]);
  });
});

describe("F7 stepover", () => {
  it("a stepover as wide as the bit, or 0, becomes half the bit", () => {
    expect(run([[2, pocket({ stepover: 6.35 })]]).texts).toEqual(["Stepover 6.35 mm → 3.175 mm"]);
    const r = run([[2, pocket({ stepover: 0 })]]);
    expect(r.texts).toEqual(["Stepover 0 mm → 3.175 mm"]);
    expect(r.changed(2)).toEqual(["stepover"]);
    expect(r.after.get(2)!.stepover).toBe(3.175);
  });
});

describe("the plan", () => {
  const rows = (): [number, Json][] => [[2, pocket({ stock_to_leave: 0.5, start_depth: "3.000", stepover: 0 })]];
  it("apply(subset) makes only the chosen fixes, and apply() all of them", () => {
    const plan = planFixes(sourceOf(rows()));
    expect(plan.fixes.map((f) => f.text)).toEqual(["Stock to Leave 0.5 mm → 0", "Start Depth 3 mm → 0", "Stepover 0 mm → 3.175 mm"]);
    const one = plan.apply([plan.fixes[1]]).get(2)!;
    expect([one.stock_to_leave, one.start_depth, one.stepover]).toEqual([0.5, "0.000", 0]);
    const all = plan.apply().get(2)!;
    expect([all.stock_to_leave, all.start_depth, all.stepover]).toEqual([0, "0.000", 3.175]);
    expect(plan.apply([]).size).toBe(0);
  });
  it("never changes the source, and each apply is its own copy", () => {
    const src = sourceOf(rows());
    const before = JSON.stringify(src.items);
    const plan = planFixes(src);
    const a = plan.apply().get(2)!;
    (a.speeds as Json).rpm = 1;
    expect(plan.apply().get(2)!.speeds).toEqual({ feedrate: 1905, plungerate: 381, rpm: 18000 });
    expect(JSON.stringify(src.items)).toBe(before);
  });
  it("a disabled toolpath, and a toolpath that cuts a layer it should not, are not touched", () => {
    expect(run([[2, pocket({ stock_to_leave: 0.5, enabled: false })]]).texts).toEqual([]);
    expect(run([[2, pocket({ stock_to_leave: 0.5, toolpath_layers: [`{${POCKET}}`, `{${PROFILE}}`] })]]).texts).toEqual([]);
  });
});

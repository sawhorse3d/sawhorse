import { describe, expect, it } from "vitest";
import { checkModel } from "./check";
import { problemLine } from "./problem";
import { circle, cleanJob, DRILL, POCKET, polygon, rect, toolpath } from "./synthetic";
import type { C2dModel } from "./model";

/** The problem lines of a job after `change`. */
function lines(change: (m: C2dModel) => void): string[] {
  const m = cleanJob();
  change(m);
  return checkModel(m).problems.map(problemLine);
}
const tp = (m: C2dModel, id: number) => m.toolpaths.find((t) => t.id === id)!;

describe("C2D checker: a job that is right", () => {
  it("is ready to cut with nothing to say", () => {
    expect(checkModel(cleanJob())).toEqual({
      ready: true,
      problems: [],
      warnings: [],
      cuts: [
        { layer: "PROFILE_THRU", what: "Part outlines, cut through", shapes: 2, toolpath: "Cutout", bit: 6.35, depth: 19.575, state: "ok" },
        { layer: "POCKET_6.35MM", what: "Dados and grooves, 6.35 mm deep", shapes: 1, toolpath: "Pocket", bit: 6.35, depth: 6.35, state: "ok" },
        { layer: "DRILL_D5MM_13MM", what: "5 mm holes, 13 mm deep", shapes: 1, toolpath: "Pocket", bit: 3.175, depth: 13, state: "ok" },
      ],
    });
  });
});

describe("C2D checker: toolpaths", () => {
  it("1: a layer with shapes and no enabled toolpath (a disabled one counts as none)", () => {
    expect(lines((m) => (tp(m, 2).enabled = false))).toEqual(["POCKET_6.35MM: cut won't be made, no enabled toolpath. Link an enabled toolpath to this layer."]);
    expect(lines((m) => (m.toolpaths = m.toolpaths.filter((t) => t.id !== 1)))[0]).toContain("DRILL_D5MM_13MM: cut won't be made");
  });
  it("1: a toolpath linked to single shapes covers only those; the rest are said to be left out", () => {
    const got = lines((m) => {
      m.shapes.push(rect(POCKET, 100, 400, 500, 419.253, "extra"));
      tp(m, 2).layers = [];
      tp(m, 2).shapes = [m.shapes[3].id];
    });
    expect(got).toEqual(["POCKET_6.35MM: cut won't be made for 1 of 2 shapes, no enabled toolpath. Link an enabled toolpath to this layer."]);
    expect(lines((m) => {
      m.shapes.push(rect(POCKET, 100, 400, 500, 419.253, "extra"));
      tp(m, 2).layers = [];
      tp(m, 2).shapes = [m.shapes[3].id, "extra"];
    })).toEqual([]);
  });
  it("2: a Drilling toolpath on a hole wider than its bit", () => {
    expect(lines((m) => (tp(m, 1).type = "drilling_toolpath"))).toEqual(["DRILL_D5MM_13MM: a Drilling toolpath makes a 3.175 mm hole, not 5 mm. Use a Pocket toolpath."]);
    // A bit the size of the hole (within 0.05 mm) drills it.
    expect(lines((m) => Object.assign(tp(m, 1), { type: "drilling_toolpath", toolDiameter: 4.97 }))).toEqual([expect.stringContaining("bit is 4.97 mm, the name says 3.175")]);
  });
  it("3: a Drilling toolpath on a pocket", () => {
    expect(lines((m) => (tp(m, 2).type = "drilling_toolpath"))).toEqual(["POCKET_6.35MM: a Drilling toolpath plunges once, so the joint is not cut. Use a Pocket toolpath."]);
  });
  it("3: a Contour on a pocket and a Pocket on the outline are the wrong kind", () => {
    expect(lines((m) => (tp(m, 2).type = "contour"))[0]).toContain("Contour toolpath cuts a line");
    expect(lines((m) => Object.assign(tp(m, 3), { type: "pocket_toolpath" }))).toEqual(["PROFILE_THRU: Pocket toolpath does not cut along the outline. Use a Cutout toolpath."]);
    expect(lines((m) => (tp(m, 3).type = "engrave"))[0]).toContain("unknown toolpath type (engrave)");
  });
  it("4: Stock to Leave on a pocket", () => {
    expect(lines((m) => (tp(m, 2).stockToLeave = 0.5))).toEqual(["POCKET_6.35MM: Stock to Leave is 0.5 mm, so the joint comes out 1 mm small. Set Stock to Leave to 0."]);
    expect(lines((m) => (tp(m, 1).stockToLeave = 0.381))[0]).toContain("DRILL_D5MM_13MM: Stock to Leave is 0.381 mm");
  });
  it("7: a different bit on the outline or a drilled hole is a block", () => {
    expect(lines((m) => (tp(m, 3).toolDiameter = 3.175))).toEqual(["PROFILE_THRU: toolpath bit is 3.175 mm, the name says 6.35 mm. Pick the 6.35 mm bit."]);
    expect(lines((m) => Object.assign(tp(m, 1), { type: "drilling_toolpath", toolDiameter: 4.97 }))).toEqual([expect.stringContaining("bit is 4.97 mm, the name says 3.175")]);
    expect(lines((m) => (tp(m, 3).toolDiameter = 6.36))).toEqual([]);
  });
  it("7: a different bit on a pocket or hole that it fits is only a warning", () => {
    const m = cleanJob();
    tp(m, 2).toolDiameter = 3.175;
    tp(m, 1).toolDiameter = 2;
    const r = checkModel(m);
    expect(r.ready).toBe(true);
    expect(r.warnings.map(problemLine)).toEqual([
      "POCKET_6.35MM: bit is 3.175 mm, the name says 6.35 mm: the cut takes longer. Pick the named bit if that was not on purpose.",
      "DRILL_D5MM_13MM: bit is 2 mm, the name says 3.175 mm: the cut takes longer. Pick the named bit if that was not on purpose.",
    ]);
    const wide = cleanJob();
    tp(wide, 2).toolDiameter = 12;
    expect(checkModel(wide).warnings.map(problemLine)).toEqual(["POCKET_6.35MM: bit is 12 mm, the name says 6.35 mm: corners come out rounder. Pick the named bit if that was not on purpose."]);
  });
  it("7: a bit larger than the shape is still a block, by the fit rule, with no warning", () => {
    const m = cleanJob();
    tp(m, 1).toolDiameter = 6.35;
    const r = checkModel(m);
    expect(r.warnings).toEqual([]);
    expect(r.problems.map(problemLine)).toEqual(["DRILL_D5MM_13MM: cut won't be made for 1 shape: the bit needs 6.35 mm and the shape is 5 mm wide. Use a bit under 5 mm."]);
  });
  it("a toolpath on STOCK or LABELS would cut them", () => {
    expect(lines((m) => tp(m, 2).layers.push("{STOCK}"))).toEqual(["STOCK: has a toolpath, so the sheet outline or labels get cut. Unlink the toolpath from this layer."]);
  });
  it("a layer Sawhorse did not name cannot be checked", () => {
    expect(lines((m) => m.shapes.push(rect("SHEET-01", 0, 0, 10, 10)))).toEqual(["SHEET-01: 1 shape on a layer Sawhorse did not name, so it cannot be checked. Rename the layer as in the DXF, or delete the shapes."]);
  });
  it("things the reader could not understand are problems", () => {
    expect(lines((m) => m.unreadable.push("item 9 (toolpath) cannot be read"))).toEqual(["item 9 (toolpath) cannot be read. Save the file again in Carbide Create."]);
  });
});

describe("C2D checker: depths", () => {
  it("6: pocket and drill depth must be the one in the layer name", () => {
    expect(lines((m) => (tp(m, 2).depth = 7.94))).toEqual(["POCKET_6.35MM: depth is 7.94 mm, the name says 6.35 mm. Set depth to 6.35 mm."]);
    expect(lines((m) => (tp(m, 2).depth = 6.36))).toEqual([]);
  });
  it("6: a non-through depth must be less than the thickness", () => {
    const got = lines((m) => (tp(m, 1).depth = 20));
    expect(got).toEqual(["DRILL_D5MM_13MM: depth is 20 mm, the name says 13 mm. Set depth to 13 mm.", "DRILL_D5MM_13MM: depth 20 mm goes through the 19.075 mm sheet. Set depth to 13 mm."]);
    expect(lines((m) => (m.thickness = 12.7))).toEqual(expect.arrayContaining(["DRILL_D5MM_13MM: the name's 13 mm is not less than the 12.7 mm sheet. Check the sheet thickness."]));
  });
  it("6: a through cut must pass the bottom by 0.25 mm", () => {
    const fix = "Cut 19.575 mm deep.";
    expect(lines((m) => (tp(m, 3).depth = 19.075))).toEqual([`PROFILE_THRU: depth 19.075 mm only reaches the bottom, so parts may not cut free and a thin skin tears the edge. ${fix}`]);
    expect(lines((m) => (tp(m, 3).depth = 19.3))[0]).toContain("may not cut free");
    expect(lines((m) => (tp(m, 3).depth = 19.325))).toEqual([]);
    expect(lines((m) => (tp(m, 3).depth = 13))).toEqual([`PROFILE_THRU: depth 13 mm is less than the 19.075 mm sheet, so parts won't cut free. ${fix}`]);
  });
  it("6: a cutout's depth is its cut depth plus its breakthrough (the reader adds them)", () => {
    expect(lines((m) => (tp(m, 3).depth = 19.075 + 0.5))).toEqual([]);
  });
  it("6: through pockets and through holes follow the same rule", () => {
    const m = cleanJob();
    m.layers.push({ key: "{NOTCH_THRU}", name: "NOTCH_THRU" }, { key: "{DRILL_D5MM_THRU}", name: "DRILL_D5MM_THRU" });
    m.shapes.push(rect("NOTCH_THRU", 10, 10, 30, 30, "n"), circle("DRILL_D5MM_THRU", 700, 700, 2.5));
    m.toolpaths.splice(2, 0, toolpath(4, ["NOTCH_THRU"], { depth: 19.075 }), toolpath(5, ["DRILL_D5MM_THRU"], { depth: 19.6, toolDiameter: 3.175 }));
    expect(checkModel(m).problems.map(problemLine)).toEqual([expect.stringContaining("NOTCH_THRU: depth 19.075 mm only reaches the bottom")]);
  });
  it("6: a toolpath with no depth is a problem", () => {
    expect(lines((m) => (tp(m, 2).depth = null))).toEqual(["POCKET_6.35MM: the toolpath has no depth. Set its depth."]);
  });
  it("10: a thickness that is missing or not above zero stops everything", () => {
    for (const t of [null, 0, -3]) expect(lines((m) => (m.thickness = t))).toEqual(["sheet thickness is not set. Set the thickness in Job Setup."]);
  });
  it("8: PROFILE_THRU not last is a warning, not a block", () => {
    const m = cleanJob();
    m.toolpaths = [m.toolpaths[2], m.toolpaths[0], m.toolpaths[1]].map((t, i) => ({ ...t, id: i + 1 }));
    const r = checkModel(m);
    expect(r.ready).toBe(true);
    expect(r.warnings.map(problemLine)).toEqual(["PROFILE_THRU: is not the last toolpath, so parts can move before the rest is cut. Drag it to the end of the list."]);
  });
  it("8: a disabled toolpath after the profile does not count", () => {
    const m = cleanJob();
    m.toolpaths.push(toolpath(9, [POCKET], { enabled: false }));
    expect(checkModel(m).warnings).toEqual([]);
  });
});

describe("C2D checker: shapes", () => {
  it("9: any cut shape outside the sheet", () => {
    expect(lines((m) => m.shapes.push(rect(POCKET, 1200, 300, 1230, 320, "out")))).toEqual(["POCKET_6.35MM: 1 shape off the sheet by up to 10.8 mm. Move them onto the sheet."]);
    expect(lines((m) => (m.shapes[3].position = [0, -300.1]))).toEqual(["POCKET_6.35MM: 1 shape off the sheet by up to 0.1 mm. Move them onto the sheet."]);
  });
  it("9: an outside cut on PROFILE_THRU counts with the bit's width added", () => {
    // 12.7 mm in from the edge: the 6.35 mm bit's width fits; 5 mm in it does not.
    expect(lines((m) => (m.shapes[1].position = [-12.7 + 6.35, 0]))).toEqual([]);
    expect(lines((m) => (m.shapes[1].position = [-12.7 + 5, 0]))).toEqual(["PROFILE_THRU: 1 shape off the sheet by up to 1.35 mm once the bit's width is counted. Move them onto the sheet."]);
    expect(lines((m) => (m.shapes[1].position = [0, 1219.2 - 900 - 6.35]))).toEqual([]);
    expect(lines((m) => (m.shapes[1].position = [0, 1219.2 - 900 - 6]))).toEqual(["PROFILE_THRU: 1 shape off the sheet by up to 0.35 mm once the bit's width is counted. Move them onto the sheet."]);
  });
  it("9: the bit's width is not added to cuts that stay inside (pockets, holes)", () => {
    expect(lines((m) => (m.shapes[3].position = [-100, 0]))).toEqual([]);
  });
  it("9: the STOCK outline off the sheet is a warning, not a block", () => {
    const m = cleanJob();
    m.shapes[0].position = [177.8, 0];
    const r = checkModel(m);
    expect(r.ready).toBe(true);
    expect(r.warnings.map(problemLine)).toEqual(["STOCK: outline moved 177.8 mm: the parts no longer sit where Sawhorse nested them on the sheet. Check they're on your real sheet."]);
    m.shapes[0].position = [0.4, -0.3];
    expect(checkModel(m).warnings).toEqual([]);
  });
  it("9: a missing sheet size is a problem", () => {
    expect(lines((m) => (m.width = null))).toEqual(["sheet size is not set. Set the width and height in Job Setup."]);
  });
  it("5: a groove too narrow for the bit and its Stock to Leave makes no path", () => {
    const got = lines((m) => {
      m.shapes[3] = rect(POCKET, 100, 300, 500, 306.553);
      tp(m, 2).stockToLeave = 0.5;
    });
    expect(got).toEqual([
      "POCKET_6.35MM: Stock to Leave is 0.5 mm, so the joint comes out 1 mm small. Set Stock to Leave to 0.",
      "POCKET_6.35MM: cut won't be made for 1 shape: the bit needs 7.35 mm and the shape is 6.55 mm wide. Set Stock to Leave to 0.",
    ]);
  });
  it("5: with no leave, a bit wider than the groove needs a smaller bit", () => {
    expect(lines((m) => (m.shapes[3] = rect(POCKET, 100, 300, 500, 305)))).toEqual(["POCKET_6.35MM: cut won't be made for 1 shape: the bit needs 6.35 mm and the shape is 5 mm wide. Use a bit under 5 mm."]);
  });
  it("5: a hole smaller than the bit", () => {
    expect(lines((m) => (m.shapes[4] = circle(DRILL, 300, 600, 1.5)))).toEqual(["DRILL_D5MM_13MM: cut won't be made for 1 shape: the bit needs 3.175 mm and the shape is 3 mm wide. Use a bit under 3 mm."]);
  });
  it("5: an L-shape fits when its wide part does, and not when none of it does", () => {
    const L = (w: number) => polygon(POCKET, [[0, 0], [100, 0], [100, w], [w, w], [w, 100], [0, 100]], "L");
    expect(lines((m) => (m.shapes[3] = L(30)))).toEqual([]);
    expect(lines((m) => (m.shapes[3] = L(5)))[0]).toContain("cut won't be made for 1 shape");
  });
  it("5: pockets cut as a hole in a shape (even-odd rings)", () => {
    const m = cleanJob();
    const outer = rect(POCKET, 0, 0, 40, 40, "o");
    const inner = rect(POCKET, 5, 5, 35, 35, "i");
    m.shapes[3] = { ...outer, points: [...outer.points, ...inner.points], cp1: [], cp2: [], pointType: [...outer.pointType, ...inner.pointType] };
    expect(checkModel(m).problems.map(problemLine)).toEqual([expect.stringContaining("cut won't be made for 1 shape")]);
  });
  it("5: an open shape on a pocket layer is not pocketed", () => {
    expect(lines((m) => Object.assign(m.shapes[3], { points: m.shapes[3].points.slice(0, 4), pointType: [0, 1, 1, 1] }))).toEqual(["POCKET_6.35MM: 1 shape not closed, so no pocket is made. Close the shape."]);
  });
  it("5: a search that cannot decide is a problem, never a pass", () => {
    const got = lines((m) => {
      m.shapes[3] = rect(POCKET, 100, 300, 1100, 306.553);
      tp(m, 2).toolDiameter = 6.553 + 0.03;
    });
    expect(got).toEqual(["POCKET_6.35MM: can't confirm the bit fits 1 shape. Check this pocket's path in Carbide Create."]);
  });
  it("a shape with a point type nobody knows cannot be read", () => {
    expect(lines((m) => (m.shapes[3].pointType[1] = 7))).toEqual(["POCKET_6.35MM: 1 shape cannot be read. Redraw or re-import the layer."]);
  });
  it("an arm narrower than the bit on a shape the bit fits is left uncut, and said so", () => {
    // Carbide Create cuts the 4 mm arm only as far as the 6.35 mm bit's centre can go.
    const arm = polygon(POCKET, [[100, 100], [140, 100], [140, 140], [100, 140], [100, 122], [40, 122], [40, 118], [100, 118]], "arm");
    expect(lines((m) => (m.shapes[3] = arm))).toEqual(["POCKET_6.35MM: the bit can't reach part of 1 shape: up to 59.36 mm is left uncut where the shape is 4 mm wide. Use a smaller bit or redraw the shape."]);
  });
  it("an unreached arm on a pocket with another bit gets that problem and no bit-mismatch warning", () => {
    const m = cleanJob();
    m.shapes[3] = polygon(POCKET, [[100, 100], [140, 100], [140, 140], [100, 140], [100, 122], [40, 122], [40, 118], [100, 118]], "arm");
    tp(m, 2).toolDiameter = 12;
    const r = checkModel(m);
    expect(r.problems.map(problemLine)).toEqual([expect.stringContaining("POCKET_6.35MM: the bit can't reach part of 1 shape")]);
    expect(r.warnings).toEqual([]);
  });
});

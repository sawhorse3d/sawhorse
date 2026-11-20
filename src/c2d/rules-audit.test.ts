import { describe, expect, it } from "vitest";
import { checkModel } from "./check";
import { problemLine } from "./problem";
import { circle, cleanJob, DRILL, POCKET, PROFILE, rect, toolpath } from "./synthetic";
import type { C2dModel } from "./model";

const lines = (change: (m: C2dModel) => void): string[] => {
  const m = cleanJob();
  change(m);
  return checkModel(m).problems.map(problemLine);
};
const tp = (m: C2dModel, id: number) => m.toolpaths.find((t) => t.id === id)!;
const T = 19.075;

describe("C2D audit: a through cut far too deep", () => {
  const deep = (d: number) => lines((m) => (tp(m, 3).depth = d));
  it("is a problem past thickness + through + 2", () => {
    expect(deep(T + 3)).toEqual(["PROFILE_THRU: depth 22.075 mm goes 3 mm past the bottom of the 19.075 mm sheet, into the table. Cut 19.575 mm deep."]);
  });
  it("is fine at thickness + 0.5 and at exactly thickness + through + 2", () => {
    expect(deep(T + 0.5)).toEqual([]);
    expect(deep(T + 0.5 + 2)).toEqual([]);
  });
  it("covers every through layer, and follows the person's overcut", () => {
    const got = lines((m) => {
      m.layers.push({ key: "{DRILL_D5MM_THRU}", name: "DRILL_D5MM_THRU" });
      m.shapes.push(circle("DRILL_D5MM_THRU", 700, 700, 2.5));
      m.toolpaths.push(toolpath(4, ["DRILL_D5MM_THRU"], { depth: 30, toolDiameter: 3.175 }));
    });
    expect(got).toContain("DRILL_D5MM_THRU: depth 30 mm goes 10.925 mm past the bottom of the 19.075 mm sheet, into the table. Cut 19.575 mm deep.");
    const m = cleanJob();
    tp(m, 3).depth = T + 3.2;
    expect(checkModel(m, { hold: "unsaid", through: 1.5, chips: false }).problems).toEqual([]);
  });
});

describe("C2D audit: an open shape on an outline layer", () => {
  const open = (m: C2dModel) => {
    const s = m.shapes.find((x) => x.id === "p2")!;
    s.points = s.points.slice(0, 3);
    s.pointType = [0, 1, 1];
  };
  it("says the cut does not go all the way round", () => {
    expect(lines(open)).toEqual(["PROFILE_THRU: 1 shape not closed, so the cut does not go all the way round. Close the shape."]);
  });
  it("is fine closed", () => expect(lines(() => {})).toEqual([]));
  it("is left to the fit rules on a pocket layer (said once)", () => {
    const got = lines((m) => {
      const s = m.shapes.find((x) => x.layerName === POCKET)!;
      s.points = s.points.slice(0, 3);
      s.pointType = [0, 1, 1];
    });
    expect(got).toEqual(["POCKET_6.35MM: 1 shape not closed, so no pocket is made. Close the shape."]);
  });
});

describe("C2D audit: doubled and nested shapes", () => {
  it("a doubled pocket is cut by neither copy", () => {
    expect(lines((m) => m.shapes.push(rect(POCKET, 100, 300, 500, 319.253, "copy")))).toEqual(["POCKET_6.35MM: 1 shape drawn twice, one on top of the other, so Carbide Create cuts neither. Delete the copy."]);
  });
  it("a doubled outline is cut twice; each extra copy counts once", () => {
    const got = lines((m) => m.shapes.push({ ...rect(PROFILE, 12.7, 12.7, 600, 900, "c1"), tabs: 4 }, { ...rect(PROFILE, 12.72, 12.7, 600, 900.04, "c2"), tabs: 4 }));
    expect(got).toEqual(["PROFILE_THRU: 2 shapes drawn twice, one on top of the other, so the outline is cut twice. Delete the copy."]);
  });
  it("two different shapes side by side are fine", () => {
    expect(lines((m) => m.shapes.push(rect(POCKET, 100, 400, 500, 419.253, "next")))).toEqual([]);
  });
  it("a shape inside another on a pocket layer leaves an island", () => {
    const got = lines((m) => m.shapes.push(rect(POCKET, 200, 305, 300, 314, "island")));
    expect(got).toContain("POCKET_6.35MM: 1 shape inside another on this layer, so Carbide Create leaves an island there. Move it to its own layer or delete it.");
  });
  it("a hole on its own layer inside a pocket's area is fine", () => {
    expect(lines((m) => m.shapes.push(circle(DRILL, 300, 310, 2.5)))).toEqual([]);
  });
  it("a shape inside another on an outline layer is not an island", () => {
    expect(lines((m) => m.shapes.push({ ...rect(PROFILE, 100, 100, 200, 200, "in"), tabs: 4 })).join("\n")).not.toContain("island");
  });
});

describe("C2D audit: Stock to Leave on an outline", () => {
  it("cuts off the line all round", () => {
    expect(lines((m) => (tp(m, 3).stockToLeave = 0.5))).toEqual(["PROFILE_THRU: Stock to Leave is 0.5 mm, so the cut is 0.5 mm off the line all round. Set Stock to Leave to 0."]);
  });
  it("is fine at 0", () => expect(lines((m) => (tp(m, 3).stockToLeave = 0))).toEqual([]));
});

describe("C2D audit: a Drilling bit bigger than the hole", () => {
  const drill = (d: number) => lines((m) => Object.assign(tp(m, 1), { type: "drilling_toolpath", toolDiameter: d }));
  it("makes a bigger hole than the name says", () => {
    expect(drill(6)).toContain("DRILL_D5MM_13MM: a Drilling toolpath makes a 6 mm hole, not 5 mm. Use a 5 mm bit, or a smaller bit with a Pocket toolpath.");
  });
  it("is fine at the hole's size (the layer name's own bit is judged by another rule)", () => {
    // The name says a 3.175 mm bit, so a 5 mm bit is still told off, but not for the hole.
    expect(drill(5).join("\n")).not.toContain("makes a");
    expect(drill(5.04).join("\n")).not.toContain("makes a");
  });
});

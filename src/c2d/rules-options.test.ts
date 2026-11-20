// What each check setting changes, through checkModel on cleanJob() with one thing changed, and
// what it leaves alone.
import { describe, expect, it } from "vitest";
import { checkModel } from "./check";
import { DEFAULT_OPTIONS, type CheckOptions } from "./options";
import { problemLine } from "./problem";
import { UP_CUT_BITS } from "./rules-bit";
import { cleanJob, PROFILE, rect, toolpath } from "./synthetic";
import type { C2dModel, C2dToolpath } from "./model";

function run(change: (m: C2dModel) => void, options: Partial<CheckOptions> = {}) {
  const m = cleanJob();
  change(m);
  const r = checkModel(m, { ...DEFAULT_OPTIONS, ...options });
  return { problems: r.problems.map(problemLine), warnings: r.warnings.map(problemLine), ready: r.ready };
}
const set = (id: number, o: Partial<C2dToolpath>) => (m: C2dModel) => Object.assign(m.toolpaths.find((t) => t.id === id)!, o);
const noTabs = (m: C2dModel) => m.shapes.slice(1, 3).forEach((s) => (s.tabs = 0));
const quiet = { problems: [], warnings: [], ready: true };

const none = "no part has tabs, so nothing in the file holds them when the last pass frees them";
const onlySome = "1 of 2 parts have no tabs, so nothing in the file holds them when the last pass frees them";
const unsaidFix = "Add tabs, or hold the parts with tape, screws or vacuum";
const skinWarning = "PROFILE_THRU: leaves a 3 mm skin under the parts, so they stay in the sheet until you cut it. Check the skin on an offcut first.";
const skinned = set(3, { breakThrough: -3, depth: 16.075, ignoreTabs: true });
const heldBySkin = "PROFILE_THRU: cuts through the sheet, but you hold the parts with a skin. Give the Cutout toolpath a negative Breakthrough.";

describe("the defaults change nothing", () => {
  it("not said: no tabs is a warning, a skin is a warning", () => {
    expect(run(noTabs)).toEqual({ problems: [], warnings: [`PROFILE_THRU: ${none}. ${unsaidFix}.`], ready: true });
    expect(run(skinned).warnings).toEqual([skinWarning]);
  });
});

describe("hold: tabs", () => {
  const o = { hold: "tabs" } as const;
  it("parts with no tabs are a problem with its own fix, and not a warning", () => {
    expect(run(noTabs, o)).toEqual({ problems: [`PROFILE_THRU: ${none}. Add tabs to every part.`], warnings: [], ready: false });
    expect(run((m) => (m.shapes[1].tabs = 0), o).problems).toEqual([`PROFILE_THRU: ${onlySome}. Add tabs to every part.`]);
  });
  it("tabs the toolpath keeps are quiet; tabs the toolpath ignores are a problem", () => {
    expect(run(() => {}, o)).toEqual(quiet);
    expect(run(set(3, { ignoreTabs: true }), o).problems).toEqual([`PROFILE_THRU: ${none}. Add tabs to every part.`]);
  });
  it("a deliberate skin stays a warning", () => {
    expect(run(skinned, o)).toEqual({ problems: [], warnings: [skinWarning], ready: true });
  });
});

describe("hold: other (tape, screws, vacuum)", () => {
  const o = { hold: "other" } as const;
  it("no tabs is quiet, and nothing else changes", () => {
    expect(run(noTabs, o)).toEqual(quiet);
    expect(run(set(3, { ignoreTabs: true }), o)).toEqual(quiet);
    expect(run(set(3, { depth: 19.075, breakThrough: 0 }), o).problems).toEqual(["PROFILE_THRU: depth 19.075 mm only reaches the bottom, so parts may not cut free and a thin skin tears the edge. Cut 19.575 mm deep."]);
  });
  it("a skin stays a warning", () => {
    expect(run(skinned, o).warnings).toEqual([skinWarning]);
  });
});

describe("hold: skin", () => {
  const o = { hold: "skin" } as const;
  it("an outline that goes through is one problem, whether it clears the bottom, only reaches it, or stops short", () => {
    expect(run(() => {}, o)).toEqual({ problems: [heldBySkin], warnings: [], ready: false });
    expect(run(set(3, { depth: 19.075, breakThrough: 0 }), o).problems).toEqual([heldBySkin]);
    expect(run(set(3, { depth: 16.075, breakThrough: 0 }), o).problems).toEqual([heldBySkin]);
    expect(run(set(3, { type: "contour", offsetDir: 1, depth: 19.575 }), o).problems).toEqual([heldBySkin]);
  });
  it("a cut that leaves a skin is silent, with or without tabs", () => {
    expect(run(skinned, o)).toEqual(quiet);
    expect(run((m) => {
      skinned(m);
      noTabs(m);
    }, o)).toEqual(quiet);
  });
  it("the no-tabs warning is silent", () => {
    expect(run((m) => {
      skinned(m);
      noTabs(m);
    }, o).warnings).toEqual([]);
    expect(run(noTabs, o).warnings).toEqual([]);
  });
  it("the first of two passes is not judged; the finishing pass is, once", () => {
    const twoPass = (m: C2dModel) => {
      Object.assign(m.toolpaths.find((t) => t.id === 3)!, { startDepth: 13 });
      m.toolpaths.splice(2, 0, toolpath(4, [PROFILE], { type: "cutout", depth: 13, ignoreTabs: false, tabHeight: 3 }));
    };
    expect(run(twoPass, o).problems).toEqual([heldBySkin]);
  });
  it("an opening is not an outline: its through depth is still judged as before", () => {
    const opening = (m: C2dModel) => {
      m.layers.push({ key: "{CUTOUT_THRU}", name: "CUTOUT_THRU" });
      m.shapes.push(rect("CUTOUT_THRU", 100, 100, 150, 150, "o1"));
      m.toolpaths.splice(2, 0, toolpath(4, ["CUTOUT_THRU"], { type: "contour", offsetDir: 0, depth: 19.075 }));
      Object.assign(m.toolpaths.find((t) => t.id === 3)!, { breakThrough: -3, depth: 16.075 });
    };
    expect(run(opening, o).problems).toEqual(["CUTOUT_THRU: depth 19.075 mm only reaches the bottom, so parts may not cut free and a thin skin tears the edge. Cut 19.575 mm deep."]);
  });
  it("a score line that stops part way is not judged either", () => {
    expect(run((m) => {
      skinned(m);
      m.layers.push({ key: "{SCORE_1.59MM}", name: "SCORE_1.59MM" });
      m.shapes.push(rect("SCORE_1.59MM", 12.7, 12.7, 600, 900, "s1"));
      m.toolpaths.splice(2, 0, toolpath(4, ["SCORE_1.59MM"], { type: "contour", depth: 1.59, offsetDir: 1 }));
    }, o)).toEqual(quiet);
  });
});

describe("through", () => {
  const shallow = set(3, { depth: 19.075, breakThrough: 0 });
  it("the fix on a depth problem uses it instead of 0.5", () => {
    expect(run(shallow, { through: 1 }).problems).toEqual(["PROFILE_THRU: depth 19.075 mm only reaches the bottom, so parts may not cut free and a thin skin tears the edge. Cut 20.075 mm deep."]);
    expect(run(set(3, { depth: 13, breakThrough: 0 }), { through: 0.3 }).problems).toEqual(["PROFILE_THRU: depth 13 mm is less than the 19.075 mm sheet, so parts won't cut free. Cut 19.375 mm deep."]);
    expect(run(shallow).problems[0]).toMatch(/Cut 19\.575 mm deep\.$/);
  });
  it("the block threshold is still thickness + 0.25, whatever it is set to", () => {
    expect(run(set(3, { depth: 19.4, breakThrough: 0.325 }), { through: 3 })).toEqual(quiet);
    expect(run(set(3, { depth: 19.3, breakThrough: 0.225 }), { through: 3 }).problems).toEqual([expect.stringMatching(/only reaches the bottom.*Cut 22\.075 mm deep\.$/)]);
  });
});

describe("chips: up-cut bits", () => {
  const warn = (layer: string, n: string) => `${layer}: the #${n} is an up-cut bit, which lifts and chips this sheet's top face. Use a down-cut or compression bit.`;
  const o = { chips: true };
  it("off by default, so a 201 says nothing", () => {
    expect(run(() => {})).toEqual(quiet);
  });
  it("on: a warning on each layer cut with a known up-cut bit, never a block", () => {
    expect(run(() => {}, o)).toEqual({ problems: [], warnings: [warn("PROFILE_THRU", "201"), warn("POCKET_6.35MM", "201"), warn("DRILL_D5MM_13MM", "201")], ready: true });
  });
  it("every bit in the list is judged, by number or by model", () => {
    expect([...UP_CUT_BITS]).toEqual(["102", "112", "122", "201", "274Z", "278Z", "282Z"]);
    for (const n of UP_CUT_BITS) expect(run(set(2, { toolNumber: n }), o).warnings, n).toContain(warn("POCKET_6.35MM", n));
  });
  it("a bit not in the list, another maker's bit, and an unnamed maker are not judged", () => {
    for (const change of [{ toolNumber: "203" }, { toolNumber: "251" }, { toolNumber: "" }, { toolVendor: "Amana" }, { toolVendor: "" }, { toolVendor: "carbide 3d" }])
      expect(run(set(2, change), o).warnings, JSON.stringify(change)).toEqual([warn("PROFILE_THRU", "201"), warn("DRILL_D5MM_13MM", "201")]);
  });
  it("two toolpaths with the same bit on a layer are one line; a different bit on it is another", () => {
    const two = (n: string) => (m: C2dModel) => m.toolpaths.splice(2, 0, toolpath(4, [PROFILE], { type: "cutout", depth: 19.575, breakThrough: 0.5, tabHeight: 3, toolNumber: n }));
    expect(run(two("201"), o).warnings.filter((w) => w.startsWith("PROFILE_THRU"))).toEqual([warn("PROFILE_THRU", "201")]);
    expect(run(two("102"), o).warnings.filter((w) => w.startsWith("PROFILE_THRU"))).toEqual([warn("PROFILE_THRU", "201"), warn("PROFILE_THRU", "102")]);
  });
  it("a disabled toolpath cuts nothing, so says nothing", () => {
    expect(run(set(2, { enabled: false }), o).warnings).not.toContain(warn("POCKET_6.35MM", "201"));
  });
});

describe("the three together", () => {
  it("each does its own work", () => {
    const r = run(set(3, { depth: 19.075, breakThrough: 0 }), { hold: "tabs", through: 2, chips: true });
    expect(r.problems).toEqual(["PROFILE_THRU: depth 19.075 mm only reaches the bottom, so parts may not cut free and a thin skin tears the edge. Cut 21.075 mm deep."]);
    expect(r.warnings.length).toBe(3);
  });
});

// The setup rules, each through checkModel on cleanJob() with the one thing changed.
import { describe, expect, it } from "vitest";
import { checkModel } from "./check";
import { problemLine } from "./problem";
import { cleanJob, DRILL, POCKET, PROFILE, rect, toolpath } from "./synthetic";
import type { C2dModel, C2dToolpath } from "./model";

/** What the checker says after `change`: problem lines, warning lines, and whether it is ready. */
function run(change: (m: C2dModel) => void) {
  const m = cleanJob();
  change(m);
  const r = checkModel(m);
  return { problems: r.problems.map(problemLine), warnings: r.warnings.map(problemLine), ready: r.ready };
}
const tp = (m: C2dModel, id: number) => m.toolpaths.find((t) => t.id === id)!;
const set = (id: number, o: Partial<C2dToolpath>) => (m: C2dModel) => Object.assign(tp(m, id), o);
const quiet = { problems: [], warnings: [], ready: true };

/** A CUTOUT_THRU layer with one opening and a toolpath on it (id 4, ahead of the profile). */
function opening(m: C2dModel, o: Partial<C2dToolpath>) {
  m.layers.push({ key: "{CUTOUT_THRU}", name: "CUTOUT_THRU" });
  m.shapes.push(rect("CUTOUT_THRU", 100, 100, 150, 150, "o1"));
  m.toolpaths.splice(2, 0, toolpath(4, ["CUTOUT_THRU"], { depth: 19.575, ...o }));
}

describe("S1 start depth", () => {
  const down = "POCKET_6.35MM: starts 3 mm down, so the top 3 mm is never cut and the bit plunges into solid stock. Set Start Depth to 0.";
  it("a start below the top with nothing above it is a block", () => {
    expect(run(set(2, { startDepth: 3 })).problems).toEqual([down]);
    expect(run(set(2, { startDepth: 0.0005 }))).toEqual(quiet);
  });
  it("a start at or below the depth means nothing is cut", () => {
    expect(run(set(2, { startDepth: 7 })).problems).toEqual(["POCKET_6.35MM: starts 7 mm down, at or below its 6.35 mm depth, so nothing is cut. Set Start Depth to 0."]);
    expect(run(set(2, { startDepth: 6.35 })).problems).toEqual(["POCKET_6.35MM: starts 6.35 mm down, at or below its 6.35 mm depth, so nothing is cut. Set Start Depth to 0."]);
  });
  it("silent when another enabled toolpath cuts all the same shapes from the top, down to where this one starts", () => {
    const rough = (o: Partial<C2dToolpath>) => (m: C2dModel) => {
      tp(m, 2).startDepth = 3;
      m.toolpaths.splice(1, 0, toolpath(4, [POCKET], o));
    };
    expect(run(rough({ depth: 6.35 }))).toEqual(quiet);
    // A rough pass that stops where this one starts (within 0.02 mm) counts, and is not a wrong
    // depth itself: the two together reach the depth in the layer's name.
    expect(run(rough({ depth: 2.99 }))).toEqual(quiet);
    // A gap between the two is both a wrong depth and an uncut band.
    const short = (d: string) => `POCKET_6.35MM: depth is ${d} mm, the name says 6.35 mm. Set depth to 6.35 mm.`;
    expect(run(rough({ depth: 2.9 })).problems).toEqual([short("2.9"), down]);
  });
  it("a through cut in two passes: the first, shallower one is not 'less than the sheet'", () => {
    const twoPass = (finishStart: number) => (m: C2dModel) => {
      Object.assign(tp(m, 3), { startDepth: finishStart });
      m.toolpaths.splice(2, 0, toolpath(4, [PROFILE], { type: "cutout", depth: 13, ignoreTabs: false, tabHeight: 3 }));
    };
    expect(run(twoPass(13))).toEqual(quiet);
    // The second pass starting lower than the first one stops leaves a band, and the first is short.
    expect(run(twoPass(14)).problems).toEqual([
      "PROFILE_THRU: depth 13 mm is less than the 19.075 mm sheet, so parts won't cut free. Cut 19.575 mm deep.",
      "PROFILE_THRU: starts 14 mm down, so the top 14 mm is never cut and the bit plunges into solid stock. Set Start Depth to 0.",
    ]);
  });
  it("a roughing pass that is disabled, starts down itself, or misses a shape does not count", () => {
    const rough = (o: Partial<C2dToolpath>, partial = false) => (m: C2dModel) => {
      tp(m, 2).startDepth = 3;
      m.shapes.push(rect(POCKET, 100, 400, 500, 419.253, "extra"));
      m.toolpaths.splice(1, 0, toolpath(4, partial ? [] : [POCKET], { depth: 6.35, shapes: partial ? [m.shapes[3].id] : [], ...o }));
    };
    expect(run(rough({ enabled: false })).problems).toEqual([down]);
    expect(run(rough({ startDepth: 1 })).problems).toEqual(expect.arrayContaining([down]));
    expect(run(rough({}, true)).problems).toEqual([down]);
  });
  it("a roughing pass on another layer does not count", () => {
    expect(run((m) => {
      tp(m, 2).startDepth = 3;
      m.toolpaths.splice(1, 0, toolpath(4, [DRILL], { depth: 6.35 }));
    }).problems).toContain(down);
  });
  it("a start depth that cannot be read is not judged here", () => {
    expect(run(set(2, { startDepth: null }))).toEqual(quiet);
  });
});

describe("S2 cut side", () => {
  it("a profile contour must be Outside / Right (1)", () => {
    const contour = (dir: number | null) => set(3, { type: "contour", offsetDir: dir });
    expect(run(contour(1))).toEqual(quiet);
    for (const dir of [0, 2, null])
      expect(run(contour(dir)).problems).toEqual(["PROFILE_THRU: Offset Direction is not Outside / Right, so every part comes out the wrong size. Set Offset Direction to Outside / Right."]);
  });
  it("a score line (Finish on the saw) is an outside cut too", () => {
    const score = (dir: number) => (m: C2dModel) => {
      m.layers.push({ key: "{SCORE_1.59MM}", name: "SCORE_1.59MM" });
      m.shapes.push(rect("SCORE_1.59MM", 12.7, 12.7, 600, 900, "s1"));
      m.toolpaths.splice(2, 0, toolpath(4, ["SCORE_1.59MM"], { type: "contour", depth: 1.59, offsetDir: dir }));
    };
    expect(run(score(1))).toEqual(quiet);
    expect(run(score(0)).problems).toEqual(["SCORE_1.59MM: Offset Direction is not Outside / Right, so the score lands on the part, not beside it. Set Offset Direction to Outside / Right."]);
  });
  it("the FLIP_ profile layer is a profile layer too", () => {
    const flip = (m: C2dModel) => {
      m.layers[2].name = `FLIP_${PROFILE}`;
      m.shapes.slice(1, 3).forEach((s) => (s.layerName = `FLIP_${PROFILE}`));
      Object.assign(tp(m, 3), { type: "contour", offsetDir: 0 });
    };
    expect(run(flip).problems).toEqual(["FLIP_PROFILE_THRU: Offset Direction is not Outside / Right, so every part comes out the wrong size. Set Offset Direction to Outside / Right."]);
  });
  it("an opening contour must not cut outside (1)", () => {
    const wrong = ["CUTOUT_THRU: cuts outside the opening's line, so the opening comes out a bit's width too big all round. Set Offset Direction to Inside / Left."];
    expect(run((m) => opening(m, { type: "contour", offsetDir: 1 })).problems).toEqual(wrong);
    expect(run((m) => opening(m, { type: "contour", offsetDir: 0 }))).toEqual(quiet);
    expect(run((m) => opening(m, { type: "contour", offsetDir: null }))).toEqual(quiet);
  });
  it("a flipped cutout on the profile cuts inside the line", () => {
    expect(run(set(3, { flipped: true })).problems).toEqual(["PROFILE_THRU: Inside/Outside is flipped, so parts are cut inside their line and come out small. Turn off the flip in the Cutout toolpath."]);
    expect(run(set(3, { flipped: false }))).toEqual(quiet);
  });
  it("a cutout on an opening that does not also cut a profile layer is a warning", () => {
    const r = run((m) => opening(m, { type: "cutout", breakThrough: 0.5 }));
    expect(r.ready).toBe(true);
    expect(r.warnings).toEqual(["CUTOUT_THRU: a Cutout toolpath picks the side by itself. Check the simulation cuts inside each opening."]);
    // The same toolpath that also cuts the profile layer is the one the user set up for both.
    expect(run((m) => {
      opening(m, { type: "cutout", breakThrough: 0.5 });
      tp(m, 4).layers.push("{" + PROFILE + "}");
      m.toolpaths = m.toolpaths.filter((t) => t.id !== 3);
    }).warnings).toEqual([]);
  });
});

describe("S3 hold-down", () => {
  const some = (n: number, all: number) => `PROFILE_THRU: ${n} of ${all} parts have no tabs, so nothing in the file holds them when the last pass frees them. Add tabs, or hold the parts with tape, screws or vacuum.`;
  const none = "PROFILE_THRU: no part has tabs, so nothing in the file holds them when the last pass frees them. Add tabs, or hold the parts with tape, screws or vacuum.";
  it("parts with tabs, and a toolpath that keeps them, are silent", () => {
    expect(run(() => {})).toEqual(quiet);
    expect(run(set(3, { tabHeight: null }))).toEqual(quiet);
  });
  it("a part with no tabs is a warning, not a block", () => {
    const r = run((m) => (m.shapes[1].tabs = 0));
    expect(r).toEqual({ problems: [], warnings: [some(1, 2)], ready: true });
    expect(run((m) => m.shapes.slice(1, 3).forEach((s) => (s.tabs = 0))).warnings).toEqual([none]);
  });
  it("a toolpath that ignores tabs, or has a tab height of 0, holds nothing", () => {
    expect(run(set(3, { ignoreTabs: true })).warnings).toEqual([none]);
    expect(run(set(3, { tabHeight: 0 })).warnings).toEqual([none]);
  });
  it("a part is held when any of its toolpaths keeps the tabs", () => {
    const two = (m: C2dModel) => {
      Object.assign(tp(m, 3), { ignoreTabs: true });
      m.toolpaths.splice(2, 0, toolpath(4, [PROFILE], { type: "cutout", depth: 19.575, breakThrough: 0.5, tabHeight: 3 }));
    };
    expect(run(two).warnings).toEqual([]);
  });
  it("a contour with tabs is held the same way", () => {
    expect(run(set(3, { type: "contour", offsetDir: 1, tabHeight: 3 }))).toEqual(quiet);
    expect(run(set(3, { type: "contour", offsetDir: 1, ignoreTabs: true })).warnings).toEqual([none]);
  });
  it("only the profile through cut is judged: an opening's parts, pockets and holes are not", () => {
    expect(run((m) => opening(m, { type: "contour", offsetDir: 0 })).warnings).toEqual([]);
  });
  it("an onion skin is a warning with the skin's thickness, not a block, and needs no tabs", () => {
    const skin = set(3, { breakThrough: -3, depth: 16.075, ignoreTabs: true });
    expect(run(skin)).toEqual({
      problems: [],
      warnings: ["PROFILE_THRU: leaves a 3 mm skin under the parts, so they stay in the sheet until you cut it. Check the skin on an offcut first."],
      ready: true,
    });
  });
  it("more than 3 mm left is not a skin: it is a cut that stops short, and a block", () => {
    expect(run(set(3, { breakThrough: -8, depth: 11.075, ignoreTabs: true })).problems).toEqual([
      "PROFILE_THRU: depth 11.075 mm is less than the 19.075 mm sheet, so parts won't cut free. Cut 19.575 mm deep.",
    ]);
  });
  it("only a deliberate skin: a contour too shallow, or a cutout with no negative break-through, is still a block", () => {
    const shallow = "PROFILE_THRU: depth 16.075 mm is less than the 19.075 mm sheet, so parts won't cut free. Cut 19.575 mm deep.";
    expect(run(set(3, { type: "contour", offsetDir: 1, depth: 16.075 })).problems).toEqual([shallow]);
    expect(run(set(3, { depth: 16.075, breakThrough: 0 })).problems).toEqual([shallow]);
    expect(run(set(3, { depth: 16.075, breakThrough: -0.0005 })).problems).toEqual([shallow]);
    expect(run(set(3, { depth: 16.075, breakThrough: null })).problems).toEqual([shallow]);
  });
});

describe("S4 passes", () => {
  const speeds = "Set it in the toolpath's speeds.";
  it("a depth per pass of 0 or less is a block", () => {
    for (const p of [0, -1]) expect(run(set(2, { passDepth: p })).problems).toEqual(["POCKET_6.35MM: depth per pass is 0. Set a depth per pass."]);
    expect(run(set(3, { passDepth: 0 })).problems).toEqual(["PROFILE_THRU: depth per pass is 0. Set a depth per pass."]);
  });
  it("a pass deeper than the bit is wide is a warning", () => {
    const r = run(set(2, { passDepth: 6.4 }));
    expect(r).toEqual({ problems: [], warnings: ["POCKET_6.35MM: takes 6.4 mm per pass with a 6.35 mm bit, which can snap the bit or stall the router. Set depth per pass to 3.175 mm or less."], ready: true });
    expect(run(set(2, { passDepth: 6.35 }))).toEqual(quiet);
    expect(run(set(2, { passDepth: 6.3505 }))).toEqual(quiet);
    expect(run(set(2, { passDepth: null }))).toEqual(quiet);
  });
  it("a pocket's stepover must be less than the bit", () => {
    expect(run(set(2, { stepover: 6.35 })).problems).toEqual(["POCKET_6.35MM: stepover 6.35 mm is not less than the 6.35 mm bit, so strips are left on the pocket's floor. Set stepover to 3.175 mm or less."]);
    expect(run(set(2, { stepover: 8 })).problems).toEqual([expect.stringContaining("stepover 8 mm is not less than the 6.35 mm bit")]);
    expect(run(set(2, { stepover: 6.3 }))).toEqual(quiet);
    expect(run(set(2, { stepover: 3.175 }))).toEqual(quiet);
    expect(run(set(2, { stepover: null }))).toEqual(quiet);
  });
  it("a stepover of 0 is a block; a stepover on a cutout is not judged", () => {
    expect(run(set(2, { stepover: 0 })).problems).toEqual(["POCKET_6.35MM: stepover is 0. Set a stepover."]);
    expect(run(set(3, { stepover: 99 }))).toEqual(quiet);
  });
  it("a feed rate, plunge rate or spindle speed of 0 is a block; one that is not there is not judged", () => {
    expect(run(set(2, { feed: 0 })).problems).toEqual([`POCKET_6.35MM: feed rate is 0. ${speeds}`]);
    expect(run(set(2, { plunge: 0 })).problems).toEqual([`POCKET_6.35MM: plunge rate is 0. ${speeds}`]);
    expect(run(set(3, { rpm: -1 })).problems).toEqual([`PROFILE_THRU: spindle speed is 0. ${speeds}`]);
    expect(run(set(2, { feed: null, plunge: null, rpm: null }))).toEqual(quiet);
  });
  it("one line per layer and text: a toolpath on two shapes says it once", () => {
    expect(run((m) => {
      m.shapes.push(rect(POCKET, 100, 400, 500, 419.253, "extra"));
      tp(m, 2).passDepth = 0;
    }).problems).toEqual(["POCKET_6.35MM: depth per pass is 0. Set a depth per pass."]);
  });
});

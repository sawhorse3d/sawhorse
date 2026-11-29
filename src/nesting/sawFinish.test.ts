// Finish on the saw without the kernel: a small metric router sheet with a part that has a
// toe-kick notch and one that is plain, through the DXF writer, the checker, the job sheet, the
// booklet and the settings line. The real cabinets go through the kernel in sawFinish.wasm.test.ts.
import { describe, expect, it } from "vitest";
import { layerJob } from "../cam/layers";
import { defaultShop } from "../cam/store";
import { readPdf } from "../cutlist/pdf";
import type { Nesting, Placement, StockPiece } from "../kernel/types";
import { nestingPdf } from "./booklet";
import { dxfLayers, nestingDxf, pocketOvercut } from "./dxf";
import { checkSheetDxf, parseDxfEntities } from "./dxfVerify";
import { cutSequence, pieceNumber, settingsText } from "./format";
import { pieceSvg } from "./svg";
import { jobSheet, jobSheetText, orderSummary, stepBefore, stepText } from "./jobsheet";
import type { BlankFeatures } from "./machine";
import type { MeasuredNest } from "./measure";
import { notchLoops, SAW_CUTS_HEADING, SAW_ORDER_NOTE, scoreDepthOf, scoreTooDeep } from "./sawFinish";
import { labelJobSheet, toolLayerNames } from "./tool-layers";
import { leadProblems, marginProblem, sheetGate } from "./sheetGate";

const MM = 0.001;
type P2 = [number, number];
const BIT = { diameter: 0.25 * 0.0254, name: "1/4 in" };

function part(tag: string, name: string, x: number, y: number, dy: number, dx: number): Placement {
  return { row: 0, copy: 1, tag, name, item: { node: 1 }, x, y, dx, dy, turned: false, grain: "length", size: [12 * MM, dy, dx] };
}
const feat = (f: Partial<BlankFeatures>): BlankFeatures => ({ profile: null, cutouts: [], pockets: [], drills: [], flip: { pockets: [], drills: [] }, skipped: false, ...f });

/** A side 500 x 300 mm with a 100 x 50 mm toe kick at its low corner, and a plain 200 x 150 mm
 * shelf with a 6 mm dado across it. */
function sheet(finish: boolean, extra: Partial<Nesting["settings"]> = {}) {
  const side = part("1", "Left side", 0.02, 0.02, 0.3, 0.5);
  const shelf = part("2", "Shelf", 0.53, 0.02, 0.15, 0.2);
  const piece: StockPiece = {
    index: 1, group: 0, seq: 1, count: 1, stock: "1220 x 1220 sheet, 12 mm", kind: "sheet", material: "Cabinet plywood",
    length: 1.22, width: 1.22, thickness: 12 * MM, grain: "length", trim: 0.012, kerf: 0.01, usable: [0.012, 0.012, 1.208, 1.208],
    placements: [side, shelf], cuts: [{ n: 1, dir: "rip", at: 0.33, from: 0, to: 1.22, size: 0.33, trim: false }], guillotine: true,
    parts_area: 0, stock_area: 0, waste_area: 0, efficiency: 0.5,
  };
  const settings = { algorithm: "guillotine", kerf: 0.01, trim: 0.012, ...(finish ? { finishSaw: true, scoreDepth: 0.0015 } : {}), ...extra } as Nesting["settings"];
  const n: Nesting = {
    algorithm: "guillotine", settings, visible_only: false, library: { stocks: [], settings } as unknown as Nesting["library"], pieces: [piece], unplaced: [],
    totals: { sheets: 1, boards: 0, parts_in: 2, placed: 2, unplaced: 0, parts_area: 0, stock_area: 0, efficiency: 0, groups: [], by_nominal: [] }, hash: "h",
  };
  const features = new Map<string, BlankFeatures>([
    ["1", feat({ profile: [[0, 0.05], [0.1, 0.05], [0.1, 0], [0.5, 0], [0.5, 0.3], [0, 0.3]] as P2[] })],
    ["2", feat({ pockets: [{ loop: [[0, 0.05], [0.2, 0.05], [0.2, 0.0562], [0, 0.0562]] as P2[], depth: 6 * MM }] })],
  ]);
  const measured: MeasuredNest = { features, skipped: [], flipped: [] };
  return { n, measured, features };
}

const loops = (text: string, layer: string) => parseDxfEntities(text).filter((e) => e.layer === layer).map((e) => e.points);
const box = (pts: P2[]) => [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))].map((x) => Math.round(x * 1e4) / 1e4);

describe("the notch as rectangles", () => {
  it("a toe-kick notch is one rectangle; a plain part has none; a slanted edge cannot be finished", () => {
    expect(notchLoops(feat({ profile: [[0, 0.05], [0.1, 0.05], [0.1, 0], [0.5, 0], [0.5, 0.3], [0, 0.3]] }), 0.5, 0.3)).toEqual([[[0, 0], [0.1, 0], [0.1, 0.05], [0, 0.05]]]);
    expect(notchLoops(feat({}), 0.5, 0.3)).toEqual([]);
    expect(notchLoops(undefined, 0.5, 0.3)).toEqual([]);
    expect(notchLoops(feat({ profile: [[0, 0], [0.5, 0], [0.45, 0.3], [0, 0.3]] }), 0.5, 0.3)).toBeNull();
  });

  it("the score's depth: the setting, else 1/16 in or 1.5 mm; never more than half the sheet", () => {
    expect(scoreDepthOf({})).toBeCloseTo(0.0254 / 16, 12);
    expect(scoreDepthOf({}, true)).toBe(0.0015);
    expect(scoreDepthOf({ scoreDepth: 0.002 }, true)).toBe(0.002);
    const { n } = sheet(true);
    expect(scoreTooDeep(n, n.pieces[0])).toBe(false);
    expect(scoreTooDeep({ ...n, settings: { ...n.settings, scoreDepth: 0.0061 } }, n.pieces[0])).toBe(true);
    expect(scoreTooDeep(sheet(false, { scoreDepth: 0.0061 }).n, n.pieces[0])).toBe(false);
  });
});

describe("the sheet's DXF", () => {
  it("has NOTCH_THRU past the part's edges, SCORE equal to the blanks and the real outline last", () => {
    const { n, features } = sheet(true);
    const text = nestingDxf(n, "lwpolyline", features, { piece: 0, overcut: true });
    expect(dxfLayers(n, "lwpolyline", features, { piece: 0 })).toEqual(["STOCK", "LABELS", "PROFILE_THRU", "NOTCH_THRU", "SCORE_1.5MM", "POCKET_6MM"]);
    expect(pocketOvercut(n.pieces[0])).toBeCloseTo(0.00475, 9);
    // The side is at (20, 20) mm; the file is y up, so its blank runs from y 900 to 1200 and its
    // notch (v 0 to 50 mm, u 0 to 100 mm) is at the top left, drawn 4.75 mm past the two edges it
    // touches and as measured on the others.
    const e = 4.75;
    const notch = loops(text, "NOTCH_THRU");
    expect(notch).toHaveLength(1);
    expect(box(notch[0])).toEqual([20 - e, 1150, 120, 1200 + e]);
    // Scores: each part's blank, exactly.
    const scores = loops(text, "SCORE_1.5MM");
    expect(scores.map(box)).toEqual([[20, 900, 520, 1200], [530, 1050, 730, 1200]]);
    expect(scores.every((s) => s.length === 4)).toBe(true);
    // PROFILE_THRU is the notched outline for the side and the rectangle for the shelf, and it is
    // the last of the through cuts in the file's layer order.
    const prof = loops(text, "PROFILE_THRU");
    expect(prof[0]).toHaveLength(6);
    expect(box(prof[1])).toEqual([530, 1050, 730, 1200]);
  });

  it("R12 names the layer with a P, and tool labels follow the layer", () => {
    const { n, features } = sheet(true);
    expect(dxfLayers(n, "r12", features, { piece: 0 })).toContain("SCORE_1P5MM");
    const text = nestingDxf(n, "r12", features, { piece: 0, overcut: true });
    expect(text).toContain("\nSCORE_1P5MM\n");
    const labelled = nestingDxf(n, "lwpolyline", features, { piece: 0, overcut: true, layerNames: new Map([["SCORE_1.5MM", "SCORE_1.5MM__PROFILE_WITH_X_D6P35MM"]]) });
    expect(labelled).toContain("SCORE_1.5MM__PROFILE_WITH_X_D6P35MM");
  });

  it("off, there is no NOTCH_THRU and no score; a whole-nesting file has neither either", () => {
    const { n, features } = sheet(false);
    const text = nestingDxf(n, "lwpolyline", features, { piece: 0, overcut: true });
    expect(text).not.toMatch(/NOTCH_THRU|SCORE_/);
    const all = nestingDxf(sheet(true).n, "lwpolyline", features, { overcut: true });
    expect(all).not.toMatch(/NOTCH_THRU|SCORE_/);
  });

  it("a part whose outline has a slanted edge is not scored, and has no notch pocket", () => {
    const { n, features } = sheet(true);
    features.set("1", feat({ profile: [[0, 0], [0.5, 0], [0.45, 0.3], [0, 0.3]] }));
    const text = nestingDxf(n, "lwpolyline", features, { piece: 0, overcut: true });
    expect(loops(text, "SCORE_1.5MM").map(box)).toEqual([[530, 1050, 730, 1200]]);
    expect(loops(text, "NOTCH_THRU")).toEqual([]);
    expect(jobSheet({ n, index: 0, measured: { features, skipped: [], flipped: [] }, shop: defaultShop(), units: "half_mm", file: "f.dxf", ownerOf: () => null }).notes.join(" ")).toContain("Not scored, the saw cannot finish 1 Left side");
  });
});

describe("the checker and the last check", () => {
  const gate = (n: Nesting, text: string) => sheetGate(n, [{ index: 0, text }], BIT);

  it("the writer's file passes both, notch pocket and score included", () => {
    const { n, features } = sheet(true);
    const text = nestingDxf(n, "lwpolyline", features, { piece: 0, overcut: true });
    const opts = { sheet: { length: 1220, width: 1220 }, profileBit: 6.35, overcut: pocketOvercut(n.pieces[0]) * 1000 };
    expect(checkSheetDxf(text, opts)).toEqual([]);
    expect(checkSheetDxf(nestingDxf(n, "r12", features, { piece: 0, overcut: true }), opts)).toEqual([]);
    expect(gate(n, text)).toEqual([]);
  });

  it("a score deeper than half the sheet stops the save", () => {
    const { n, features } = sheet(true, { scoreDepth: 0.0061 });
    expect(gate(n, nestingDxf(n, "lwpolyline", features, { piece: 0, overcut: true }))).toEqual([{ kind: "sheetcheck", tag: "", name: pieceNumber(n.pieces[0]), text: "the score is deeper than half the sheet." }]);
  });
});

describe("the job sheet", () => {
  const shop = () => {
    const s = defaultShop();
    s.profileTool = "seed-compression";
    return s;
  };
  const build = (finish: boolean) => {
    const { n, measured } = sheet(finish);
    return jobSheet({ n, index: 0, measured, shop: shop(), units: "half_mm", file: "k.dxf", ownerOf: () => null });
  };

  it("its layers are the DXF's, with the toolpath and the bit of each new one", () => {
    const { n, measured, features } = sheet(true);
    const js = build(true);
    expect(js.layers.map((l) => l.name)).toEqual(dxfLayers(n, "lwpolyline", features, { piece: 0, small: new Set(js.small) }));
    const get = (name: string) => js.layers.find((l) => l.name === name)!;
    expect(get("NOTCH_THRU").toolpath).toBe("Pocket, through");
    expect(get("NOTCH_THRU").kind).toBe("pocket");
    expect(get("NOTCH_THRU").tool?.id).toBe("seed-downcut");
    expect(get("NOTCH_THRU").depth).toMatch(/^Through/);
    expect(get("SCORE_1.5MM").toolpath).toBe("Outside profile, 1.5 mm deep");
    expect(get("SCORE_1.5MM").kind).toBe("profile");
    // The score takes the down-cut pocket bit, not the compression profile bit.
    expect(get("SCORE_1.5MM").tool?.id).toBe("seed-downcut");
    expect(get("SCORE_1.5MM").shapes).toBe(2);
    expect(get("PROFILE_THRU").toolpath).toBe("Outside profile, through the sheet. Optional: or stop here and finish on the saw.");
    expect(measured.skipped).toEqual([]);
  });

  it("the cut order: drills and pockets, NOTCH_THRU, score, then the optional profile", () => {
    const js = build(true);
    expect(js.order.map((s) => s.phase)).toEqual(["drills and pockets", "notches, through", "score", "profiles, optional"]);
    // The 6 mm dado is narrower than the 1/4 in dado bit: the small bit's layer.
    expect(js.order.map((s) => s.layers)).toEqual([["POCKET_6MM_SMALL"], ["NOTCH_THRU"], ["SCORE_1.5MM"], ["PROFILE_THRU"]]);
    expect(js.order.map((s) => stepBefore(s).includes("Optional: or stop here and finish on the saw."))).toEqual([false, false, false, true]);
    expect(stepText(js.order[3], 3, true)).toMatch(/\(profiles, optional\)$/);
    expect(js.finish).toEqual(SAW_ORDER_NOTE);
    expect(orderSummary(js)).toMatch(/bits/);
  });

  it("the text says it in two short lines under the order", () => {
    const text = jobSheetText(build(true), "K");
    expect(text).toContain("Stop after the score to finish on the saw.\nLay the track's edge on the part side of each score line.");
    expect(text.indexOf("Stop after the score")).toBeGreaterThan(text.indexOf("PROFILE_THRU (profiles, optional)"));
    expect(text.indexOf("Stop after the score")).toBeLessThan(text.indexOf("PARTS ("));
    expect(text).toContain("-- Optional: or stop here and finish on the saw. --");
  });

  it("the score is cut with the down-cut bit, not the compression bit's up-cut tip; off, none of this is there", () => {
    const js = build(true);
    const score = js.layers.find((l) => l.name === "SCORE_1.5MM")!;
    expect(score.tool?.type).toBe("downcut");
    expect(score.toolWhy).toMatch(/up-cut tip would lift the laminate/);
    expect(score.fitNotes.join(" ")).not.toMatch(/up-cut tip is deeper than this score/);
    // With no down-cut pocket bit, the compression bit stays and is warned about.
    const s = shop();
    s.jobs.tools.pocket = "seed-endmill";
    const { n, measured } = sheet(true);
    const kept = jobSheet({ n, index: 0, measured, shop: s, units: "half_mm", file: "k.dxf", ownerOf: () => null }).layers.find((l) => l.name === "SCORE_1.5MM")!;
    expect(kept.tool?.id).toBe("seed-compression");
    expect(kept.fitNotes.join(" ")).toMatch(/up-cut tip is deeper than this score/);
    const off = build(false);
    expect(off.finish).toBeUndefined();
    expect(off.order.map((s) => s.phase)).toEqual(["drills and pockets", "profiles"]);
    expect(jobSheetText(off, "K")).not.toMatch(/finish on the saw|SCORE|NOTCH/);
    expect(off.layers.find((l) => l.name === "PROFILE_THRU")!.toolpath).toBe("Outside profile, through the sheet");
  });

  it("tool-labelled layers keep the kind: the notch is a pocket, the score a profile", () => {
    const labelled = labelJobSheet(build(true), shop());
    const names = toolLayerNames(labelled);
    expect(names.get("NOTCH_THRU")).toMatch(/^NOTCH_THRU__POCKET_WITH_/);
    expect(names.get("SCORE_1.5MM")).toMatch(/^SCORE_1\.5MM__PROFILE_WITH_/);
    // The checker and the layer reader see through the label.
    expect(layerJob(names.get("SCORE_1.5MM")!)?.op).toBe("profile");
    expect(layerJob(names.get("SCORE_1.5MM")!)?.depth).toBeCloseTo(0.0015, 9);
    expect(layerJob(names.get("NOTCH_THRU")!)).toMatchObject({ op: "pocket", depth: null });
  });
});

describe("the booklet and the settings line", () => {
  it("the router sheet's page says Saw cuts (after the score) and gives no fence size; off, it is the table saw's", () => {
    const text = (finish: boolean) => readPdf(nestingPdf(sheet(finish).n, "K", "half_mm")).text.flat().join("\n");
    expect(text(true)).toContain(`${SAW_CUTS_HEADING} (1)`);
    expect(text(true)).not.toContain("Cut sequence");
    expect(text(true)).toContain("Cut 1: along the score, rip, stop at the panel's end");
    expect(text(true)).toContain("Lay the track's edge on the part side of each score line.");
    expect(text(true).replace(/\n/g, " ")).toContain("A gap between two parts takes two cuts, one per part.");
    expect(text(true)).toContain("Never carry a line past its panel.");
    expect(text(true)).not.toMatch(/Rip to|Crosscut to/);
    expect(text(false)).toContain("Cut sequence (1)");
    expect(text(false)).toContain("1. Rip to 330 mm");
    expect(text(false)).not.toContain("Saw cuts");
  });

  it("the SVG and the Nesting section's list say the same: no sizes in this mode, sizes as ever off", () => {
    const { n } = sheet(true);
    const svg = pieceSvg(n, n.pieces[0], { title: "K", rounding: "half_mm" });
    expect(svg).toContain(SAW_CUTS_HEADING);
    expect(svg).toContain("Cut 1: along the score, rip, stop at the panel");
    expect(svg).not.toMatch(/Rip to/);
    const off = pieceSvg(sheet(false).n, sheet(false).n.pieces[0], { title: "K", rounding: "half_mm" });
    expect(off).toContain("1. Rip to 330 mm");
    expect(cutSequence(n, n.pieces[0], "half_mm")).toEqual(["Cut 1: along the score, rip, stop at the panel's end"]);
    expect(cutSequence(sheet(false).n, n.pieces[0], "half_mm")[0]).toMatch(/^1\. Rip to 330 mm/);
  });

  it("the settings line names the table saw layout and the score", () => {
    expect(settingsText(sheet(true).n, "half_mm")).toBe("Kerf 10 mm · trim 12 mm per edge · table saw · finish on the saw, score 1.5 mm deep");
    expect(settingsText(sheet(true).n, "sixteenth")).toMatch(/ · table saw · finish on the saw, score 1\/16 in deep$/);
    expect(settingsText(sheet(false).n, "half_mm")).not.toMatch(/finish/);
  });
});

describe("room to run the notch past the edge, and a stepped notch", () => {
  it("the last check stops a sheet with no margin (Trim 0) or touching parts, in words the Re-nest button answers", () => {
    const { n, features } = sheet(true);
    const none = { ...n, pieces: [{ ...n.pieces[0], trim: 0 }] };
    const text = nestingDxf(none, "lwpolyline", features, { piece: 0, overcut: true });
    expect(sheetGate(none, [{ index: 0, text }], BIT)).toEqual([{ kind: "spacing", tag: "", name: "Every sheet", text: "Finish on the saw needs a sheet margin." }]);
    expect(leadProblems(none, "half_mm", BIT)).toEqual([{ kind: "spacing", tag: "", name: "Every sheet", text: "Finish on the saw needs a sheet margin." }]);
    expect(marginProblem(sheet(false).n)).toBeNull();
    expect(marginProblem(n)).toBeNull();
  });

  it("a notch made of rectangles that touch is drawn as one closed polygon, and the file passes", () => {
    const { n, features } = sheet(true);
    // An L at the low corner: 100 x 50 mm and 40 x 120 mm along the edge.
    features.set("1", feat({ profile: [[0, 0.17], [0.04, 0.17], [0.04, 0.05], [0.1, 0.05], [0.1, 0], [0.5, 0], [0.5, 0.3], [0, 0.3]] as P2[] }));
    const loop = notchLoops(features.get("1"), 0.5, 0.3)!;
    expect(loop).toHaveLength(1);
    expect(loop[0]).toHaveLength(6);
    const text = nestingDxf(n, "lwpolyline", features, { piece: 0, overcut: true });
    expect(loops(text, "NOTCH_THRU")).toHaveLength(1);
    expect(loops(text, "NOTCH_THRU")[0]).toHaveLength(6);
    const opts = { sheet: { length: 1220, width: 1220 }, profileBit: 6.35, overcut: 4.75 };
    expect(checkSheetDxf(text, opts)).toEqual([]);
    // Two separate notches stay two.
    features.set("1", feat({ profile: [[0, 0.05], [0.1, 0.05], [0.1, 0], [0.4, 0], [0.4, 0.05], [0.5, 0.05], [0.5, 0.3], [0, 0.3]] as P2[] }));
    expect(notchLoops(features.get("1"), 0.5, 0.3)).toHaveLength(2);
  });
});

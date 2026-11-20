import { describe, expect, it } from "vitest";
import { checkModel } from "./check";
import { plainLayer } from "./summary";
import { cleanJob, DRILL, POCKET, PROFILE } from "./synthetic";

describe("plainLayer", () => {
  it("says each kind of layer in plain words", () => {
    expect(plainLayer("PROFILE_THRU")).toBe("Part outlines, cut through");
    expect(plainLayer("CUTOUT_THRU")).toBe("Openings, cut through");
    expect(plainLayer("NOTCH_THRU")).toBe("Notches, cut through");
    expect(plainLayer("SCORE_3MM")).toBe("Score lines, 3 mm deep");
    expect(plainLayer("POCKET_7.94MM")).toBe("Dados and grooves, 7.94 mm deep");
    expect(plainLayer("DRILL_D5MM_13MM")).toBe("5 mm holes, 13 mm deep");
    expect(plainLayer("DRILL_D5MM_THRU")).toBe("5 mm holes, through");
  });
  it("adds the other face to a FLIP_ layer", () => {
    expect(plainLayer("FLIP_POCKET_8MM")).toBe("Dados and grooves, 8 mm deep (other face)");
    expect(plainLayer("FLIP_PROFILE_THRU")).toBe("Part outlines, cut through (other face)");
    expect(plainLayer("FLIP_DRILL_D5MM_13MM")).toBe("5 mm holes, 13 mm deep (other face)");
  });
  it("names the sheet and the labels, and leaves any other name alone", () => {
    expect(plainLayer("STOCK")).toBe("Sheet outline");
    expect(plainLayer("LABELS")).toBe("Labels");
    expect(plainLayer("SHEET-01")).toBe("SHEET-01");
    expect(plainLayer("DEFAULT")).toBe("DEFAULT");
  });
  it("ignores the tool suffix", () => {
    expect(plainLayer(POCKET)).toBe("Dados and grooves, 6.35 mm deep");
    expect(plainLayer(DRILL)).toBe("5 mm holes, 13 mm deep");
    expect(plainLayer(PROFILE)).toBe("Part outlines, cut through");
  });
});

describe("what the file cuts", () => {
  it("a clean job: one ok row per toolpath, in the file's layer order", () => {
    expect(checkModel(cleanJob()).cuts).toEqual([
      { layer: "PROFILE_THRU", what: "Part outlines, cut through", shapes: 2, toolpath: "Cutout", bit: 6.35, depth: 19.575, state: "ok" },
      { layer: "POCKET_6.35MM", what: "Dados and grooves, 6.35 mm deep", shapes: 1, toolpath: "Pocket", bit: 6.35, depth: 6.35, state: "ok" },
      { layer: "DRILL_D5MM_13MM", what: "5 mm holes, 13 mm deep", shapes: 1, toolpath: "Pocket", bit: 3.175, depth: 13, state: "ok" },
    ]);
  });
  it("a layer with no enabled toolpath gets a row with no toolpath, and is a problem", () => {
    const m = cleanJob();
    m.toolpaths.find((t) => t.id === 2)!.enabled = false;
    const rows = checkModel(m).cuts;
    expect(rows.map((r) => r.layer)).toEqual(["PROFILE_THRU", "POCKET_6.35MM", "DRILL_D5MM_13MM"]);
    expect(rows[1]).toEqual({ layer: "POCKET_6.35MM", what: "Dados and grooves, 6.35 mm deep", shapes: 1, toolpath: null, bit: null, depth: null, state: "problem" });
    expect(rows[0].state).toBe("ok");
  });
  it("a problem on a layer marks its row, and a warning marks it only when there is no problem", () => {
    const m = cleanJob();
    m.toolpaths.find((t) => t.id === 2)!.stockToLeave = 0.5;
    m.toolpaths.find((t) => t.id === 1)!.toolDiameter = 2;
    const r = checkModel(m);
    expect(r.warnings.map((w) => w.layer)).toEqual(["DRILL_D5MM_13MM"]);
    expect(r.cuts.map((c) => c.state)).toEqual(["ok", "problem", "warning"]);
  });
  it("a toolpath on only some shapes of a layer gives both rows", () => {
    const m = cleanJob();
    const t = m.toolpaths.find((x) => x.id === 3)!;
    t.layers = [];
    t.shapes = ["p1"];
    expect(checkModel(m).cuts.filter((c) => c.layer === "PROFILE_THRU").map((c) => [c.toolpath, c.shapes])).toEqual([["Cutout", 1], [null, 1]]);
  });
});

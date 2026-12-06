import { describe, expect, it } from "vitest";
import { smallNesting } from "./fixture";
import { marginShort, renestKerf, renestPatch, spacingLine } from "./spacingFix";

const IN = 0.0254;

describe("Re-nest for my bit: the Kerf", () => {
  it("rounds up to the next 1/64 in in an inch document", () => {
    expect(renestKerf(IN / 4, false)).toBeCloseTo((5 * IN) / 16, 12);
    expect(renestKerf((3 * IN) / 8, false)).toBeCloseTo((7 * IN) / 16, 12);
    expect(renestKerf(IN / 2, false)).toBeCloseTo((9 * IN) / 16, 12);
    // A 6 mm bit needs 7.5875 mm, 19.1 steps of 1/64 in: 20 steps, 5/16 in.
    expect(renestKerf(0.006, false)).toBeCloseTo((20 * IN) / 64, 12);
  });

  it("rounds up to the next 0.5 mm in a metric document", () => {
    expect(renestKerf(0.006, true)).toBeCloseTo(0.008, 12);
    expect(renestKerf(IN / 4, true)).toBeCloseTo(0.008, 12);
    expect(renestKerf(0.0035, true)).toBeCloseTo(0.0055, 12);
  });

  it("never goes under what the bit needs", () => {
    for (const d of [0.003, 0.00318, 0.00476, 0.00635, 0.00794, 0.0095, 0.012, 0.01905]) for (const m of [true, false]) expect(renestKerf(d, m)).toBeGreaterThanOrEqual(d + IN / 16 - 1e-12);
  });
});

describe("Re-nest for my bit: the settings", () => {
  it("Trim is at least 1/2 in or 13 mm, and never less than it was", () => {
    expect(renestPatch(IN / 4, false, 0)).toEqual({ kerf: renestKerf(IN / 4, false), trim: IN / 2 });
    // 13 mm, not 12: 12 mm is 0.472 in, under the owner's 1/2 in (12.7 mm) rule.
    expect(renestPatch(IN / 4, true, 0).trim).toBe(0.013);
    expect(renestPatch(IN / 4, true, 0.02).trim).toBe(0.02);
    expect(renestPatch(IN / 4, false, IN).trim).toBe(IN);
  });
});

describe("the line above the diagrams", () => {
  const bit = { diameter: IN / 4, name: "1/4 in" };
  it("says how far apart, what the bit needs, and offers the re-nest", () => {
    const n = smallNesting();
    n.settings = { ...n.settings, kerf: IN / 8 };
    expect(spacingLine(n, bit, "sixteenth")).toEqual({ text: "Parts are 1/8 in apart; your 1/4 in bit needs 5/16 in.", action: "renest" });
  });
  it("asks for a bit when none is chosen", () => {
    expect(spacingLine(smallNesting(), null, "sixteenth")).toEqual({ text: "Choose the bit that cuts the outlines.", action: "cnc" });
  });
  it("says nothing when the gap and the margin are enough, or no sheet has two parts", () => {
    const n = smallNesting();
    n.settings = { ...n.settings, kerf: (5 * IN) / 16 };
    for (const p of n.pieces) p.trim = IN / 2;
    expect(spacingLine(n, bit, "sixteenth")).toBeNull();
    n.settings = { ...n.settings, kerf: IN / 8 };
    for (const p of n.pieces) p.placements = p.placements.slice(0, 1);
    expect(spacingLine(n, bit, "sixteenth")).toBeNull();
    expect(spacingLine(n, null, "sixteenth")).toBeNull();
  });
  it("a margin under 1/2 in (13 mm): a sheet out of square would lose the parts at its edge, and the re-nest raises it", () => {
    const n = smallNesting();
    n.settings = { ...n.settings, kerf: (5 * IN) / 16 };
    expect(spacingLine(n, bit, "sixteenth")).toEqual({ text: "No margin at the sheet's edge; a sheet out of square needs 1/2 in.", action: "renest" });
    for (const p of n.pieces) p.trim = IN / 4;
    expect(marginShort(n, false)).toEqual({ trim: IN / 4, need: IN / 2 });
    expect(spacingLine(n, bit, "sixteenth")!.text).toBe("1/4 in at the sheet's edge; a sheet out of square needs 1/2 in.");
    // The gap is said first: one fix does both.
    n.settings = { ...n.settings, kerf: IN / 8 };
    expect(spacingLine(n, bit, "sixteenth")!.text).toMatch(/^Parts are/);
    // 13 mm in a metric document, 1/2 in in an inch one; one sheet short is enough.
    for (const p of n.pieces) p.trim = 0.012;
    expect(marginShort(n, true)).toEqual({ trim: 0.012, need: 0.013 });
    expect(marginShort(n, false)).not.toBeNull();
    for (const p of n.pieces) p.trim = 0.013;
    expect(marginShort(n, true)).toBeNull();
    for (const p of n.pieces) p.trim = IN / 2;
    expect(marginShort(n, false)).toBeNull();
    n.pieces[0].trim = IN / 2 - 0.001;
    expect(marginShort(n, false)).not.toBeNull();
    expect(renestPatch(IN / 4, false, n.pieces[0].trim).trim).toBe(IN / 2);
  });
  it("ignores the track saw's sheets", () => {
    const n = smallNesting();
    n.settings = { ...n.settings, kerf: IN / 8 };
    for (const p of n.pieces) p.saw = true;
    expect(spacingLine(n, bit, "sixteenth")).toBeNull();
    expect(marginShort(n, false)).toBeNull();
  });
});

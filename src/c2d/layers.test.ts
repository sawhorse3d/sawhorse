import { describe, expect, it } from "vitest";
import { describeLayer } from "./layers";

describe("describeLayer", () => {
  it("reads Sawhorse's names, with and without the tool suffix", () => {
    expect(describeLayer("POCKET_6.35MM__POCKET_WITH_1_4_IN_DOWN_CUT_D6P35MM")).toEqual({ kind: "pocket", short: "POCKET_6.35MM", depth: 6.35, through: false, hole: null, bit: 6.35 });
    expect(describeLayer("DRILL_D5MM_11.5MM")).toEqual({ kind: "hole", short: "DRILL_D5MM_11.5MM", depth: 11.5, through: false, hole: 5, bit: null });
    expect(describeLayer("DRILL_D4.76MM_THRU")).toMatchObject({ kind: "hole", through: true, hole: 4.76, depth: null });
    expect(describeLayer("PROFILE_THRU__PROFILE_WITH_1_4_IN_DOWN_CUT_D6P35MM")).toMatchObject({ kind: "profile", through: true, bit: 6.35 });
    expect(describeLayer("CUTOUT_THRU")).toMatchObject({ kind: "profile", through: true });
    expect(describeLayer("NOTCH_THRU")).toMatchObject({ kind: "pocket", through: true, depth: null });
    expect(describeLayer("SCORE_1.5MM")).toMatchObject({ kind: "profile", through: false, depth: 1.5 });
    expect(describeLayer("FLIP_POCKET_8MM")).toMatchObject({ kind: "pocket", depth: 8 });
  });
  it("takes the point of a diameter written with P, and an unconfirmed bit", () => {
    expect(describeLayer("DRILL_D35MM_13MM__POCKET_WITH_1_8_IN_END_MILL_D3P175MM_OWNERSHIP_UNCONFIRMED").bit).toBe(3.175);
    expect(describeLayer("DRILL_D4P76MM_THRU").hole).toBe(4.76);
    expect(describeLayer("POCKET_6.35MM__POCKET_TOOL_UNSET").bit).toBeNull();
  });
  it("STOCK, LABELS and DEFAULT need no toolpath; any other name is unknown", () => {
    for (const n of ["STOCK", "LABELS", "DEFAULT"]) expect(describeLayer(n).kind).toBe("none");
    for (const n of ["SHEET-01", "POCKET_MM", "pocket_6mm"]) expect(describeLayer(n).kind).toBe("unknown");
  });
});

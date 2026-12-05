// The space left at a row's end stops at a room appliance on the run (a placeholder box the Room layout
// draws; never cut). With none the answer is what it was: runGaps and fillOffers take no blockers by default.
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { fillOffers } from "../../plugins/cabinet-generator/filloffers.js";
import { runGaps, solidBlocker, type RunBox } from "../../plugins/cabinet-generator/runfill.js";
import { IDENTITY, placeNext, type Frame } from "../../plugins/cabinet-generator/row.js";
import { trimEnds, type Checked } from "../../plugins/cabinet-generator/trim.js";

const IN = 0.0254;
const base = (over: Partial<Sizes> = {}): Sizes => ({ ...applyPreset(defaults(false), "base", false), ...over });
const cab = (s: Sizes, id: number, world: Frame = IDENTITY): Checked => ({ id, name: s.name, width: s.width, depth: s.depth, height: s.height, world, ends: trimEnds(s), sizes: s, metric: false });
/** Two 24 in base cabinets from the origin, along x. */
function row(): Checked[] {
  const a = cab(base({ name: "Base 1", width: 24 * IN }), 1);
  const b = cab(base({ name: "Base 2", width: 24 * IN }), 2, placeNext(a, { ...base({ name: "Base 2", width: 24 * IN }), ends: trimEnds(base({ width: 24 * IN })) }, "right"));
  return [a, b];
}
const run: RunBox = { name: "Run A", x0: 0, x1: 96 * IN, y0: 0, y1: 24 * IN, z0: 0, z1: 2 * 0.001 };
const fmt = (m: number) => `${Math.round((m / IN) * 1000) / 1000} in`;

describe("the space at a row's end with an appliance on the run", () => {
  it("is the same with no appliance", () => {
    const r = row();
    expect(runGaps(r, run, []).right.gap / IN).toBeCloseTo(48, 6);
    expect(runGaps(r, run, [], []).right.gap / IN).toBeCloseTo(48, 6);
  });

  it("stops at a range's box, and says so", () => {
    const r = row();
    // A 30 in range from 60 in to 90 in along the run, a box in the row's axes (model axes: the row is at the origin).
    const range = solidBlocker(r[0].world, { min: [60 * IN, 0, 0], max: [90 * IN, 20 * IN, 34.5 * IN] }, "Range");
    const g = runGaps(r, run, [], [range]);
    expect(g.right.gap / IN).toBeCloseTo(12, 6);
    expect(g.right.stop).toBe("Range");
    const ends = fillOffers({ row: r, run, others: [], metric: false, fmt, blockers: [range] });
    expect(ends.find((e) => e.side === "right")?.line).toContain("before Range");
  });
});

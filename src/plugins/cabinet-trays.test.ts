import { describe, expect, it } from "vitest";
import { trayPlan } from "../../plugins/cabinet-generator/trays.js";

const MM = 0.001;
const runner = { nl: 457, part: "r", minDepth: 480, screws: [37, 261, 453] };
const run = (door: boolean, o: Partial<Parameters<typeof trayPlan>[0]> = {}) =>
  trayPlan({ zones: [{ z0: 0.1, z1: 1.1, inside: "trays", count: 4, door }], high: 0.1, t: 18 * MM, innerW: 0.564, side: 12 * MM, insideDeduct: 42, minInside: 170, screwHeight: 37, bottomClearance: 14, heightDeduct: 21, runner: () => runner, say: String, ...o });

describe("pull-out trays", () => {
  it("behind a door: strips beside the runners, past the last screw, and the trays clear the hinges", () => {
    const { trays, strips } = run(true);
    expect(trays.map((t) => +(t.opening - 0.1).toFixed(6))).toEqual([0, 0.25, 0.5, 0.75]);
    expect(trays[0].inside).toBeCloseTo(0.564 - 0.036 - 0.042, 9);
    expect(trays[0].x - 18 * MM).toBeGreaterThan(21.5 * MM);
    expect(strips).toHaveLength(4);
    expect(strips[0].long).toBeGreaterThanOrEqual((7 + 453 + 2.5 + 3) * MM);
  });
  it("in the open: on the sides, flush with the front", () => {
    const { trays, strips } = run(false);
    expect(strips).toEqual([]);
    expect([trays[0].y, trays[0].strip]).toEqual([0, 0]);
    expect(trays[0].inside).toBeCloseTo(0.522, 9);
  });
  it("refuses trays that would hit the hinges, or that do not fit", () => {
    expect(() => run(true, { t: 12 * MM, side: 16 * MM })).toThrow(/hit the open hinges/);
    expect(() => run(true, { high: 0.24 })).toThrow(/use fewer/);
    expect(() => run(true, { innerW: 0.2 })).toThrow(/wider/);
  });
});

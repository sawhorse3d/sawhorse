// A cabinet over a refrigerator: the space between the cabinets either side of it, its height up to the upper top and its
// frame on the wall. Worked by hand in inches (a 36 in fridge 70 in high, two 25 in pantries with 1/2 in gaps each side,
// a 96 in ceiling with a 3 in gap: the upper top is 93 in), then checked again in the test's own arithmetic.
import { describe, expect, it } from "vitest";
import { frameOver, FRIDGE_ABOVE, FRIDGE_SIDE, overFridgeSpace, type Beside } from "../../plugins/cabinet-generator/overfridge.js";
import { apply, applyVector } from "../../plugins/cabinet-generator/row.js";

const IN = 0.0254;

// The room's refrigerator: its face along the wall from 0 to 36 in; its top at 70 in.
const FRIDGE = { left: 0, right: 36 * IN, top: 70 * IN };
const UPPER_TOP = (96 - 3) * IN;
// Two pantries, each 25 in wide, the nearest face 1/2 in from the fridge's sides; their backs on the wall at 0, up to 84 in.
const PANTRY_L: Beside = { name: "Pantry 1", from: -25.5 * IN, to: -0.5 * IN, back: 0, z0: 0, z1: 84 * IN };
const PANTRY_R: Beside = { name: "Pantry 2", from: 36.5 * IN, to: 61.5 * IN, back: 0, z0: 0, z1: 84 * IN };

describe("a cabinet over a refrigerator: the space", () => {
  it("fills the gap between two pantries: 37 in wide, 22 in high from 71 in", () => {
    const r = overFridgeSpace({ ...FRIDGE, upperTop: UPPER_TOP, beside: [PANTRY_L, PANTRY_R] });
    if ("error" in r) throw new Error(r.error);
    // Hand: width 36 + 1/2 + 1/2 = 37 in; bottom 70 + 1 = 71 in; height 93 - 71 = 22 in; the left face at -1/2 in.
    expect(r.width).toBeCloseTo(37 * IN, 12);
    expect(r.height).toBeCloseTo(22 * IN, 12);
    expect(r.z0).toBeCloseTo(71 * IN, 12);
    expect(r.x0).toBeCloseTo(-0.5 * IN, 12);
    expect(r.x1).toBeCloseTo(36.5 * IN, 12);
    expect(r.left?.name).toBe("Pantry 1");
    expect(r.right?.name).toBe("Pantry 2");
    // Its own arithmetic from the same inputs, not the module's constants.
    const width = (36 + 0.5 + 0.5) * IN;
    const z = (70 + 1) * IN;
    expect(r.width).toBeCloseTo(width, 12);
    expect(r.z0).toBeCloseTo(z, 12);
    expect(r.height).toBeCloseTo((96 - 3 - 70 - 1) * IN, 12);
  });

  it("uses the room's refrigerator clearances (1/2 in a side, 1 in above) as the starting values", () => {
    expect(FRIDGE_SIDE).toBeCloseTo(0.5 * IN, 12);
    expect(FRIDGE_ABOVE).toBeCloseTo(1 * IN, 12);
  });

  it("with no cabinet beside it, the fridge's box plus a side clearance is the edge", () => {
    const r = overFridgeSpace({ ...FRIDGE, upperTop: UPPER_TOP, beside: [] });
    if ("error" in r) throw new Error(r.error);
    expect(r.left).toBeNull();
    expect(r.right).toBeNull();
    expect(r.width).toBeCloseTo(37 * IN, 12);
    expect(r.x0).toBeCloseTo(-0.5 * IN, 12);
  });

  it("ignores a cabinet that does not reach up to the new one (a base beside the fridge)", () => {
    const base: Beside = { name: "Base 1", from: -25.5 * IN, to: -0.5 * IN, back: 0, z0: 0, z1: 34.5 * IN };
    const r = overFridgeSpace({ ...FRIDGE, upperTop: UPPER_TOP, beside: [base] });
    if ("error" in r) throw new Error(r.error);
    expect(r.left).toBeNull();
    expect(r.width).toBeCloseTo(37 * IN, 12);
  });

  it("a cabinet farther than the side clearance is not beside it: the edge is the clearance, labelled", () => {
    const far: Beside = { ...PANTRY_L, to: -3 * IN, from: -28 * IN };
    const r = overFridgeSpace({ ...FRIDGE, upperTop: UPPER_TOP, beside: [far, PANTRY_R] });
    if ("error" in r) throw new Error(r.error);
    expect(r.left).toBeNull();
    expect(r.x0).toBeCloseTo(-0.5 * IN, 12);
    expect(r.right?.name).toBe("Pantry 2");
  });

  it("refuses with one line when there is no room above the fridge", () => {
    const r = overFridgeSpace({ left: 0, right: 36 * IN, top: 92 * IN, upperTop: UPPER_TOP, beside: [] });
    expect("error" in r && r.error).toMatch(/^There is no room above the refrigerator: its top with its clearance is 93 in, the upper top 93 in/);
  });
});

describe("a cabinet over a refrigerator: its frame", () => {
  it("stands with its back on the wall, its left side at x0 and its bottom at z0", () => {
    // Facing the room from the wall at y = 0 (the room at -y): front (0, -1, 0), the wall at y = 0.
    const f = frameOver([0, -1, 0], -0.5 * IN, 0, 24 * IN, 71 * IN);
    expect(f.linear).toEqual([
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ]);
    // The back (local y = depth) is on the wall at y = 0; the front 24 in out.
    const back = apply(f, [0, 24 * IN, 0]);
    expect(back[0]).toBeCloseTo(-0.5 * IN, 12);
    expect(back[1]).toBeCloseTo(0, 12);
    expect(back[2]).toBeCloseTo(71 * IN, 12);
    const front = apply(f, [0, 0, 0]);
    expect(front[1]).toBeCloseTo(-24 * IN, 12);
  });

  it("is a right-handed frame for a wall that faces the other way", () => {
    const f = frameOver([1, 0, 0], 0, 0, 24 * IN, 0);
    const x = applyVector(f, [1, 0, 0]);
    const y = applyVector(f, [0, 1, 0]);
    const z = applyVector(f, [0, 0, 1]);
    // x cross y = z
    const cross = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    cross.forEach((v, i) => expect(v).toBeCloseTo(z[i], 12));
    // Its front faces the room: local -y goes to +x.
    expect(applyVector(f, [0, -1, 0])[0]).toBeCloseTo(1, 12);
  });
});

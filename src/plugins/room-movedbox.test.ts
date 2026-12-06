// A box in the model that goes with its cabinet (a farmhouse sink's hull) when the room works out where the cabinet will
// stand before it is moved (plugins/room-layout/room.js movedBox). Worked by hand.
import { describe, expect, it } from "vitest";
import { IDENTITY, movedBox, type Frame } from "../../plugins/room-layout/room.js";

type V3 = [number, number, number];
const at = (t: V3): Frame => ({ linear: IDENTITY.linear, translation: t });
/** A quarter turn about z (x to y), then at `t`. */
const turned = (t: V3): Frame => ({ linear: [[0, -1, 0], [1, 0, 0], [0, 0, 1]], translation: t });
const box = { min: [1, 2, 3] as V3, max: [2, 4, 5] as V3 };
const near = (got: { min: V3; max: V3 }, min: V3, max: V3) => {
  got.min.forEach((v, k) => expect(v).toBeCloseTo(min[k], 9));
  got.max.forEach((v, k) => expect(v).toBeCloseTo(max[k], 9));
};

describe("a box that goes with its cabinet", () => {
  it("a cabinet that does not move keeps its box", () => {
    near(movedBox(box, at([5, 6, 7]), at([5, 6, 7])), [1, 2, 3], [2, 4, 5]);
  });
  it("a slide moves the box by the same amount", () => {
    near(movedBox(box, at([0, 0, 0]), at([10, -1, 0.5])), [11, 1, 3.5], [12, 3, 5.5]);
    // From a place that is not the origin: only the difference counts.
    near(movedBox(box, at([1, 1, 1]), at([4, 1, 1])), [4, 2, 3], [5, 4, 5]);
  });
  it("a quarter turn about the cabinet's own origin turns the box with it: (x, y) goes to (-y, x)", () => {
    // Corners x 1..2, y 2..4 go to x -4..-2, y 1..2.
    near(movedBox(box, at([0, 0, 0]), turned([0, 0, 0])), [-4, 1, 3], [-2, 2, 5]);
  });
  it("a turn and a slide together, from a cabinet standing away from the origin", () => {
    // The cabinet at (10, 0, 0): the box is 1..2, 2..4 from the model's origin, so -9..-8, 2..4 from the cabinet's.
    // Turned a quarter: -4..-2, -9..-8. Then at (20, 30, 0): 16..18, 21..22.
    near(movedBox(box, at([10, 0, 0]), turned([20, 30, 0])), [16, 21, 3], [18, 22, 5]);
  });
});

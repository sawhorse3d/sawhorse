import { describe, expect, it } from "vitest";
import { bitFits, clearance, fitBit } from "./fit";
import { flatten, type Ring } from "./geometry";
import { circle, polygon, rect } from "./synthetic";

const rings = (s: ReturnType<typeof rect>): Ring[] => flatten(s)!;
const poly = (pts: [number, number][]) => rings(polygon("L", pts));

describe("clearance", () => {
  it("is the distance to the nearest edge, negative outside", () => {
    const r = rings(rect("L", 0, 0, 10, 4));
    expect(clearance(r, [5, 2])).toBeCloseTo(2);
    expect(clearance(r, [1, 2])).toBeCloseTo(1);
    expect(clearance(r, [-3, 2])).toBeCloseTo(-3);
  });
});

describe("bitFits (the bit's centre can be `reach` from every edge)", () => {
  it("a rectangle: it fits when half its short side is at least the reach", () => {
    const r = rings(rect("L", 0, 0, 854.278, 6.553));
    expect(bitFits(r, 3.175)).toBe(true);
    expect(bitFits(r, 3.675)).toBe(false);
  });
  it("is the same for a rectangle on its side or turned", () => {
    expect(bitFits(poly([[0, 0], [6.553, 0], [6.553, 854], [0, 854]]), 3.675)).toBe(false);
    const a = Math.PI / 6;
    const t = (x: number, y: number): [number, number] => [100 + x * Math.cos(a) - y * Math.sin(a), 100 + x * Math.sin(a) + y * Math.cos(a)];
    const turned = poly([t(0, 0), t(500, 0), t(500, 6.553), t(0, 6.553)]);
    expect(bitFits(turned, 3.175)).toBe(true);
    expect(bitFits(turned, 3.675)).toBe(false);
  });
  it("a 19.253 mm dado takes the 6.35 mm bit with 0.5 mm to leave", () => {
    expect(bitFits(rings(rect("L", 0, 0, 552, 19.253)), 3.175 + 0.5)).toBe(true);
  });
  it("a circle fits a bit up to its own radius", () => {
    const c = flatten(circle("L", 50, 50, 17.5))!;
    expect(bitFits(c, 3.175 + 0.5)).toBe(true);
    expect(bitFits(c, 17.4)).toBe(true);
    expect(bitFits(c, 17.7)).toBe(false);
    expect(bitFits(flatten(circle("L", 0, 0, 1.5))!, 3.175)).toBe(false);
  });
  it("an L-shape: the corner is wider than the arms, and the biggest circle is the answer", () => {
    // Arms 5 wide meeting at a corner: the largest circle has r = 5 * sqrt(2) / (1 + sqrt(2)), about 2.93.
    const L = poly([[0, 0], [100, 0], [100, 5], [5, 5], [5, 100], [0, 100]]);
    expect(bitFits(L, 2.9)).toBe(true);
    expect(bitFits(L, 2.97)).toBe(false);
  });
  it("a notched shape (a pocket with a bite out of it) is judged by its widest part", () => {
    const U = poly([[0, 0], [60, 0], [60, 40], [40, 40], [40, 10], [20, 10], [20, 40], [0, 40]]);
    expect(bitFits(U, 9.9)).toBe(true);
    expect(bitFits(U, 10.5)).toBe(false);
  });
  it("a hole ring in a shape is kept out of", () => {
    const outer = poly([[0, 0], [40, 0], [40, 40], [0, 40]])[0];
    const hole = poly([[5, 5], [35, 5], [35, 35], [5, 35]])[0];
    // The band round the hole is 5 wide, and widest (2.93) at the corners, as in the L-shape.
    expect(bitFits([outer, hole], 2.8)).toBe(true);
    expect(bitFits([outer, hole], 3)).toBe(false);
    expect(bitFits([outer], 19)).toBe(true);
  });
  it("a bit 0.01 mm too wide is let through; one 0.1 mm too wide is not", () => {
    const r = rings(rect("L", 0, 0, 400, 6.5));
    expect(bitFits(r, 3.255)).toBe(true);
    expect(bitFits(r, 3.35)).toBe(false);
  });
  it("a long groove a hair too narrow still answers (and in good time)", () => {
    const r = rings(rect("L", 0, 0, 1000, 6.553));
    const t = Date.now();
    expect(fitBit(r, 3.2765 + 0.2)).toBe("no");
    expect(Date.now() - t).toBeLessThan(2000);
  });
  it("fails closed: when the search cannot decide it says unsure, never fits", () => {
    const r = rings(rect("L", 0, 0, 1000, 6.553));
    expect(fitBit(r, 3.2765 + 0.015)).toBe("unsure");
    expect(bitFits(r, 3.2765 + 0.015)).toBe(false);
    expect(fitBit(r, 3.2765)).toBe("fits");
  });
  it("a shape with no area has no room", () => {
    expect(bitFits(poly([[0, 0], [10, 0], [20, 0]]), 1)).toBe(false);
  });
});

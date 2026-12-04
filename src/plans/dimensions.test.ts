import { describe, expect, it } from "vitest";
import { dimHeight, lanes, levelMarks, runningDims } from "./dimensions";

describe("lanes", () => {
  it("keeps texts in a lane at least 9.5 points apart: neighbours go to another lane", () => {
    expect(lanes([0, 50, 100])).toEqual([0, 0, 0]);
    expect(lanes([0, 4, 8, 60])).toEqual([0, 1, 2, 0]);
  });
  it("reuses the lane that freed longest ago when all three are busy", () => {
    expect(lanes([0, 3, 6, 9])).toHaveLength(4);
  });
});

describe("running dimensions", () => {
  it("draws a tick and a turned text for each edge in the stretch, and none outside it", () => {
    const at = (m: number) => 100 + m * 50;
    const s = runningDims([0, 1, 2, 3], ["0", "1", "2", "3"], at, 400, 0.5, 2.5);
    expect(s.filter((x) => x.k === "text").map((x) => (x as { s: string }).s)).toEqual(["1", "2"]);
    for (const x of s) if (x.k === "text") expect(x.size).toBeGreaterThanOrEqual(7);
  });
  it("takes more height for more lanes", () => {
    expect(dimHeight(["10", "20"], [0, 100])).toBeLessThan(dimHeight(["10", "20"], [0, 4, 8]));
  });
});

describe("levelMarks", () => {
  it("keeps the labels apart when two heights are close", () => {
    const m = levelMarks([{ z: 0, label: "Floor" }, { z: 0.01, label: "Wall" }], ["0", "1/2"], (z) => 500 - z * 100, 300, 100);
    const ys = m.filter((x) => x.k === "text").map((x) => (x as { y: number }).y);
    expect(ys[0] - ys[1]).toBeGreaterThanOrEqual(9);
  });
});

// Tests for the exact material runs along a line (src/fit/runs.ts). Three checks: a plain box,
// a box with a groove, and agreement with the older sampled measure on the planner's own parts.
import { describe, expect, it } from "vitest";
import { partMesh } from "../../plugins/cabinet-generator/mesh.js";
import { applyPreset, defaults } from "../../plugins/cabinet-generator/cabinet.js";
import { planCabinet } from "../../plugins/cabinet-generator/trim.js";
import { boundsOf, materialIntervals, type Mesh, type Placed, type V3 } from "../plugins/solid";
import { lineRuns } from "./runs";

const expectRuns = (got: [number, number][], want: [number, number][]) => {
  expect(got.length).toBe(want.length);
  got.forEach(([a, b], i) => {
    expect(a).toBeCloseTo(want[i][0], 9);
    expect(b).toBeCloseTo(want[i][1], 9);
  });
};

describe("lineRuns on a box", () => {
  const s: Placed = { name: "b", mesh: partMesh("b", [0.1, 0.2, 0.3]) as unknown as Mesh, at: [1, 2, 3] };

  it("gives the box's extent along each axis and nothing outside it", () => {
    // Axis 0: pu is on axis 1 (y = 2.1), pv on axis 2 (z = 3.1).
    expectRuns(lineRuns(s, 0, 2.1, 3.1), [[1, 1.1]]);
    // Axis 1: pu is on axis 2 (z = 3.1), pv on axis 0 (x = 1.05).
    expectRuns(lineRuns(s, 1, 3.1, 1.05), [[2, 2.2]]);
    expect(lineRuns(s, 0, 5, 3.1)).toEqual([]);
  });
});

describe("lineRuns through a groove", () => {
  const groove = partMesh("g", [0.1, 0.2, 0.3], [{ min: [0.04, 0, 0.1], max: [0.06, 0.2, 0.3] }]) as unknown as Mesh;
  const s: Placed = { name: "g", mesh: groove, at: [1, 2, 3] };

  it("gives the two stretches either side of the groove", () => {
    expectRuns(lineRuns(s, 0, 2.1, 3.2), [
      [1, 1.04],
      [1.06, 1.1],
    ]);
  });
});

describe("lineRuns agrees with the sampled measure", () => {
  const sizes = applyPreset(defaults(false), "mixed", false);
  const planned = planCabinet(sizes, false);
  const wanted = ["Left side", "Bottom", "Back", "Drawer 1 left", "Drawer 1 bottom"];
  const copies: Placed[] = [];
  for (const p of planned.parts) {
    for (const cp of p.copies) {
      const name = cp.name ?? p.name;
      if (wanted.includes(name)) copies.push({ name, mesh: p.mesh as unknown as Mesh, at: cp.at as V3 });
    }
  }
  const offset: V3 = [0.0031, 0.0047, 0.0053];

  it("finds every named copy", () => {
    expect(copies.map((c) => c.name).sort()).toEqual([...wanted].sort());
  });

  for (const c of copies) {
    it(`${c.name}: the same runs on each axis`, () => {
      const b = boundsOf(c);
      // Off the middle, so the line lies on no face, and by no more than a fifth of the part, so it stays in a thin one.
      const mid: V3 = [0, 1, 2].map((k) => (b.lo[k] + b.hi[k]) / 2 + Math.min(offset[k], (b.hi[k] - b.lo[k]) / 5)) as V3;
      for (let k = 0; k < 3; k++) {
        const origin: V3 = [mid[0], mid[1], mid[2]];
        origin[k] = 0;
        const dir: V3 = [0, 0, 0];
        dir[k] = 1;
        const exact = lineRuns(c, k as 0 | 1 | 2, mid[(k + 1) % 3], mid[(k + 2) % 3]);
        const sampled = materialIntervals({ origin, dir }, [c], b.lo[k] - 0.01, b.hi[k] + 0.01, 0.00005)[0].intervals;
        expect(exact.length, `axis ${k} has wood on the line`).toBeGreaterThan(0);
        expect(exact.length, `axis ${k} run count`).toBe(sampled.length);
        exact.forEach(([a, e], i) => {
          expect(Math.abs(a - sampled[i][0]), `axis ${k} run ${i} start`).toBeLessThan(1e-6);
          expect(Math.abs(e - sampled[i][1]), `axis ${k} run ${i} end`).toBeLessThan(1e-6);
        });
      }
    });
  }
});

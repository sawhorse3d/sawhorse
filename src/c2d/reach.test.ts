import { describe, expect, it } from "vitest";
import { clearance } from "./fit";
import { flatten, bounds, type Pt, type Ring } from "./geometry";
import { unreached, type Unreached } from "./reach";
import { circle, polygon, rect } from "./synthetic";

const R = 3.175;
const ring = (pts: Pt[]): Ring[] => flatten(polygon("L", pts))!;
const box = (x0: number, y0: number, x1: number, y1: number): Ring[] => flatten(rect("L", x0, y0, x1, y1))!;
const found = (rings: Ring[], reach = R): Unreached => {
  const got = unreached(rings, reach);
  expect(got).not.toBeNull();
  expect(got).not.toBe("unsure");
  return got as Unreached;
};

const ARM: Pt[] = [[100, 100], [140, 100], [140, 140], [100, 140], [100, 122], [40, 122], [40, 118], [100, 118]];
const L_SHAPE: Pt[] = [[0, 0], [30, 0], [30, 10], [10, 10], [10, 30], [0, 30]];
const T_SHAPE: Pt[] = [[0, 20], [13, 20], [13, 0], [17, 0], [17, 20], [30, 20], [30, 30], [0, 30]];
const COMB: Pt[] = [[0, 0], [30, 0], [30, 10], [28, 10], [28, 25], [23, 25], [23, 10], [7, 10], [7, 25], [2, 25], [2, 10], [0, 10]];

describe("unreached: shapes the bit reaches", () => {
  it("1: rectangles at, above and long beyond the bit", () => {
    expect(unreached(box(0, 0, 100, 20), R)).toBeNull();
    expect(unreached(box(0, 0, 100, 6.35), R)).toBeNull();
    const t = Date.now();
    expect(unreached(box(0, 0, 1200, 8), 3.165)).toBeNull();
    expect(Date.now() - t).toBeLessThan(250);
  });
  it("4: a circle the bit just fits in, and a large one", () => {
    expect(unreached(flatten(circle("L", 0, 0, 2.5))!, 1.5875)).toBeNull();
    expect(unreached(flatten(circle("L", 50, 50, 17.5))!, R)).toBeNull();
  });
  it("5: a rounded rectangle", () => {
    const pts: Pt[] = [];
    const [w, h, c] = [60, 30, 2];
    const corners: [number, number, number][] = [[w - c, c, -90], [w - c, h - c, 0], [c, h - c, 90], [c, c, 180]];
    for (const [cx, cy, from] of corners)
      for (let i = 0; i <= 16; i++) {
        const a = ((from + (90 * i) / 16) * Math.PI) / 180;
        pts.push([cx + c * Math.cos(a), cy + c * Math.sin(a)]);
      }
    expect(unreached(ring(pts), R)).toBeNull();
  });
  it("8: an L-shape whose arms are wide enough", () => {
    expect(unreached(ring(L_SHAPE), R)).toBeNull();
  });
});

describe("unreached: shapes with a part the bit cannot get to", () => {
  const rcen = R - 0.01;
  it("2: an arm 4 mm wide on a block", () => {
    const got = found(ring(ARM));
    expect(got.left).toBeCloseTo(60 + Math.sqrt(rcen * rcen - 4) - rcen, 0);
    expect(Math.abs(got.left - 59.3)).toBeLessThan(0.4);
    expect(got.width).toBeCloseTo(4, 1);
  });
  it("3: a dumbbell with a 5 mm neck", () => {
    const pts: Pt[] = [[0, 0], [40, 0], [40, 17.5], [70, 17.5], [70, 0], [110, 0], [110, 40], [70, 40], [70, 22.5], [40, 22.5], [40, 40], [0, 40]];
    const got = found(ring(pts));
    expect(Math.abs(got.left - (15 - (rcen - Math.sqrt(rcen * rcen - 6.25))))).toBeLessThan(0.4);
    expect(got.width).toBeCloseTo(5, 1);
  });
  it("6: a triangle with a 30 degree corner", () => {
    const got = found(ring([[0, 0], [80, 0], [80, 80 * Math.tan(Math.PI / 6)]]));
    expect(Math.abs(got.left - rcen * (1 / Math.sin(Math.PI / 12) - 1))).toBeLessThan(0.5);
  });
  it("7: a 3 mm channel under an island (even-odd rings)", () => {
    const got = found([...box(0, 0, 100, 60), ...box(20, 3, 80, 40)]);
    expect(got.width).toBeCloseTo(3, 1);
  });
});

/** Brute force, sharing nothing with the method: every grid point `step` apart that is `r` clear
 * is a centre, and the answer is the greatest distance from an outline point to the nearest one. */
function oracleLeft(rings: Ring[], r: number, step = 0.05): number {
  const b = bounds(rings);
  const centres: Pt[] = [];
  for (let x = b.minX; x <= b.maxX; x += step) for (let y = b.minY; y <= b.maxY; y += step) if (clearance(rings, [x, y]) >= r) centres.push([x, y]);
  let worst = 0;
  for (const ringOf of rings)
    for (let i = 0; i < ringOf.pts.length; i++) {
      const a = ringOf.pts[i];
      const e = ringOf.pts[(i + 1) % ringOf.pts.length];
      const n = Math.ceil(Math.hypot(e[0] - a[0], e[1] - a[1]) / 0.25);
      for (let k = 0; k <= n; k++) {
        const q: Pt = [a[0] + ((e[0] - a[0]) * k) / n, a[1] + ((e[1] - a[1]) * k) / n];
        let near = Infinity;
        for (const c of centres) near = Math.min(near, Math.hypot(q[0] - c[0], q[1] - c[1]));
        worst = Math.max(worst, near - r);
      }
    }
  return worst;
}

describe("unreached: against a brute-force oracle", () => {
  it("8: the T-shape and the comb leave what a grid of centres says they leave", () => {
    for (const pts of [T_SHAPE, COMB]) {
      const rings = ring(pts);
      expect(Math.abs(found(rings).left - oracleLeft(rings, R - 0.01))).toBeLessThan(0.3);
    }
  });
  it("8: the oracle sees the L-shape's corner leaves under the threshold", () => {
    expect(oracleLeft(ring(L_SHAPE), R - 0.01)).toBeLessThan(0.414 * R + 0.3);
  });
});

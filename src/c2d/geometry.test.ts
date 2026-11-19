import { describe, expect, it } from "vitest";
import { bounds, flatten } from "./geometry";
import { circle, polygon, rect } from "./synthetic";

describe("flatten", () => {
  it("a polygon of lines is its corners, closed, the repeated start dropped", () => {
    const [ring] = flatten(rect("L", 1, 2, 5, 8))!;
    expect(ring.closed).toBe(true);
    expect(ring.pts).toEqual([[1, 2], [5, 2], [5, 8], [1, 8]]);
  });

  it("a circle of four beziers is a round polygon the size of the circle", () => {
    const [ring] = flatten(circle("L", 10, 20, 2.5))!;
    expect(ring.closed).toBe(true);
    expect(ring.pts.length).toBe(128);
    const b = bounds([ring]);
    expect([b.minX, b.maxX, b.minY, b.maxY].map((v) => Number(v.toFixed(4)))).toEqual([7.5, 12.5, 17.5, 22.5]);
    for (const [x, y] of ring.pts) expect(Math.hypot(x - 10, y - 20)).toBeGreaterThan(2.49);
  });

  it("a bezier whose handles lie on its chord is one straight segment (a rotated rectangle)", () => {
    const s = rect("L", 0, 0, 10, 4);
    const pts = s.points;
    s.pointType = [0, 3, 3, 3, 3, 4];
    s.cp1 = pts.map((p, i) => (i ? [pts[i - 1][0] + (p[0] - pts[i - 1][0]) / 3, pts[i - 1][1] + (p[1] - pts[i - 1][1]) / 3] : p));
    s.cp2 = pts.map((p, i) => (i ? [pts[i - 1][0] + ((p[0] - pts[i - 1][0]) * 2) / 3, pts[i - 1][1] + ((p[1] - pts[i - 1][1]) * 2) / 3] : p));
    const [ring] = flatten(s)!;
    expect(ring.pts).toEqual([[0, 0], [10, 0], [10, 4], [0, 4]]);
  });

  it("adds the shape's move to every point, handles included", () => {
    const s = circle("L", 0, 0, 1);
    s.position = [100, -50];
    const b = bounds(flatten(s)!);
    expect([b.minX, b.maxX, b.minY, b.maxY].map((v) => Math.round(v))).toEqual([99, 101, -51, -49]);
  });

  it("a second move starts a second ring; a path with no closing point is open", () => {
    const s = polygon("L", [[0, 0], [10, 0], [10, 10]]);
    s.points = [[0, 0], [10, 0], [10, 10], [20, 20], [30, 20], [30, 30]];
    s.pointType = [0, 1, 1, 0, 1, 4];
    const rings = flatten(s)!;
    expect(rings.map((r) => r.closed)).toEqual([false, true]);
    expect(rings[1].pts).toEqual([[20, 20], [30, 20], [30, 30]]);
  });

  it("a point type it does not know, a handle missing, or a path that never starts is null", () => {
    const a = rect("L", 0, 0, 1, 1);
    a.pointType[2] = 2;
    expect(flatten(a)).toBeNull();
    const b = rect("L", 0, 0, 1, 1);
    b.pointType[1] = 3;
    expect(flatten(b)).toBeNull();
    const c = rect("L", 0, 0, 1, 1);
    c.pointType[0] = 1;
    expect(flatten(c)).toBeNull();
    expect(flatten({ ...rect("L", 0, 0, 1, 1), points: [], pointType: [] })).toBeNull();
  });
});

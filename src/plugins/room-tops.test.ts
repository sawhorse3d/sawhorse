import { describe, expect, it } from "vitest";
import { emptyRoom, frameOnRun, tops, type Cab, type Room, type Run } from "../../plugins/room-layout/room.js";
import { sayArea, SQ_FT, topAreas, topsStale, unionArea } from "../../plugins/room-layout/countertops.js";

const IN = 0.0254;
const D = 23 / 32;
const P = (x: number, y: number): [number, number] => [x * IN, y * IN];
const sqin = (m2: number) => m2 / (IN * IN);
const base = (id: string, wall: number | string, from: number, to: number, depth = 24): Run => ({ id, wall, from: from * IN, to: to * IN, kind: "base", depth: depth * IN, height: 34.5 * IN, bottom: 0 });
const box = (w: number, d: number, h = 34.5) => ({ min: [0, -D * IN, 0] as [number, number, number], max: [w * IN, d * IN, h * IN] as [number, number, number] });
const cab = (rm: Room, r: Run, id: number, b: ReturnType<typeof box>, t: number): Cab => ({ id, name: `Base ${id}`, ...b, world: frameOnRun(rm, r, b, t * IN, 0, 0) });
const bounds = (poly: [number, number][]) => ({ x: [Math.min(...poly.map((p) => p[0])) / IN, Math.max(...poly.map((p) => p[0])) / IN], y: [Math.min(...poly.map((p) => p[1])) / IN, Math.max(...poly.map((p) => p[1])) / IN] });

/** An L-shaped kitchen, counter-clockwise: 144 along the bottom (wall 1), 48 up (2), 60 left at y 48 (3), 84 up (4), 84 left (5), 132 down the left side (6). */
function lKitchen(): Room {
  const r = emptyRoom(false);
  r.walls.pts = [P(0, 0), P(144, 0), P(144, 48), P(84, 48), P(84, 132), P(0, 132)];
  r.walls.closed = true;
  // A: all of wall 1. B: wall 6 from the corner's 24 in on (its y 132 down to 24). C: wall 3 (the leg's top, at y 48), 60 long.
  r.runs = [base("A", 0, 0, 144), base("B", 5, 0, 108), base("C", 2, 0, 60)];
  return r;
}

describe("the union of tops", () => {
  const rect = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  it("is the sum for tops apart, and each once where they overlap", () => {
    expect(unionArea([rect(0, 0, 2, 3), rect(5, 0, 6, 1)])).toBeCloseTo(7, 12);
    // 4 x 3 and 3 x 4 sharing a 2 x 2 corner: 12 + 12 - 4 = 20.
    expect(unionArea([rect(0, 0, 4, 3), rect(2, 1, 5, 5)])).toBeCloseTo(20, 12);
    expect(unionArea([rect(0, 0, 4, 3), rect(0, 0, 4, 3)])).toBeCloseTo(12, 12);
    expect(unionArea([rect(0, 0, 4, 3), rect(1, 1, 2, 2)])).toBeCloseTo(12, 12);
  });
  it("is right for a turned square (a 45 degree diamond, 2 across, over a 2 x 2 square: 4 + 2 - overlap)", () => {
    // Diamond with vertices (1,-1),(2,0),(1,1),(0,0) has area 2; the square [0,2]x[0,2] covers the half with y >= 0: area 1 shared.
    const diamond: [number, number][] = [[1, -1], [2, 0], [1, 1], [0, 0]];
    expect(unionArea([rect(0, 0, 2, 2), diamond])).toBeCloseTo(4 + 2 - 1, 12);
  });
  it("is nothing for nothing", () => expect(unionArea([])).toBe(0));
});

describe("an L-shaped kitchen's tops", () => {
  // Overhang 1 in: A is x 0..144, y 0..25 (3600 sq in); B is x 0..25, y 24..132 (108 x 25 = 2700); C is x 84..144, y 23..48 (60 x 25 = 1500).
  // A and B share x 0..25, y 24..25: 25 sq in. A and C share x 84..144, y 23..25: 60 x 2 = 120. B and C are 59 in apart.
  // Sum 7800 sq in; the union 7800 - 25 - 120 = 7655 sq in = 53.16 sq ft.
  const list = tops(lKitchen());
  const a = topAreas(list);
  it("each top is its run's depth and the overhang by its length", () => {
    expect(a.lines.map((l) => [l.name, Math.round(sqin(l.area) * 1e6) / 1e6])).toEqual([["Top A", 3600], ["Top B", 2700], ["Top C", 1500]]);
    expect(sqin(a.sum)).toBeCloseTo(7800, 6);
  });
  it("the total counts each corner once", () => {
    expect(sqin(a.total)).toBeCloseTo(7655, 6);
    expect(a.total / SQ_FT).toBeCloseTo(7655 / 144, 6);
    expect(sayArea(a.total, false)).toBe("53.2 sq ft");
    expect(sayArea(a.total, true)).toBe(`${(Math.round(7655 * IN * IN * 100) / 100).toFixed(2)} m²`);
  });
  it("is zero with the countertops off", () => {
    const r = { ...lKitchen(), top: { ...lKitchen().top, on: false } };
    expect(topAreas(tops(r)).total).toBe(0);
  });
});

describe("tops follow the cabinets", () => {
  const room = () => {
    const r = emptyRoom(false);
    r.walls.pts = [P(0, 0), P(144, 0), P(144, 120), P(0, 120)];
    r.walls.closed = true;
    r.runs = [base("A", 0, 0, 72)];
    return r;
  };
  it("cabinets that fill the run give the run's own top, to the point", () => {
    const rm = room();
    const cabs = [cab(rm, rm.runs[0], 1, box(24, 23.25), 0), cab(rm, rm.runs[0], 2, box(24, 23.25), 24), cab(rm, rm.runs[0], 3, box(24, 23.25), 48)];
    expect(tops(rm, cabs)).toEqual(tops(rm, []));
  });
  it("one cabinet at the run's left end (facing the wall: its far end, x 72): the top covers it only, x 48 to 72", () => {
    const rm = room();
    const t = tops(rm, [cab(rm, rm.runs[0], 1, box(24, 23.25), 0)]);
    expect(t).toHaveLength(1);
    const b = bounds(t[0].poly);
    expect(b.x[0]).toBeCloseTo(48, 9);
    expect(b.x[1]).toBeCloseTo(72, 9);
    expect(b.y[0]).toBeCloseTo(0, 9);
    expect(b.y[1]).toBeCloseTo(25, 9);
  });
  it("shallower cabinets give a shallower top: 11.25 in and a door, and the overhang", () => {
    const rm = room();
    const t = tops(rm, [cab(rm, rm.runs[0], 1, box(24, 11.25), 0)]);
    expect(bounds(t[0].poly).y[1]).toBeCloseTo(11.25 + D + 1, 9);
  });
  it("a taller cabinet raises the top: on 36 in, a top 1 1/2 in thick reaches 37 1/2", () => {
    const rm = room();
    const t = tops(rm, [cab(rm, rm.runs[0], 1, box(24, 23.25, 34.5), 0), cab(rm, rm.runs[0], 2, box(24, 23.25, 36), 24)]);
    expect(t[0].z0 / IN).toBeCloseTo(36, 9);
    expect(t[0].z1 / IN).toBeCloseTo(37.5, 9);
  });
  it("on a half wall, a run with cabinets follows them and one without keeps its drawn length", () => {
    const rm = room();
    rm.halves = [{ id: 1, a: P(72, 0), b: P(72, 80), thickness: 0, height: 34.5 * IN }];
    rm.runs = [base("A", "h1b", 0, 75), base("B", "h1a", 0, 60, 12)];
    const t = tops(rm, [cab(rm, rm.runs[0], 1, box(24, 23.25), 0)]);
    const b = bounds(t[0].poly);
    // Face b of a line along +y: its s runs from the wall (y = 0): the top is from 0 to the longest of A's cabinets (24) and B's drawn run (60).
    expect(b.y[0]).toBeCloseTo(0, 9);
    expect(b.y[1]).toBeCloseTo(60, 9);
    // A's cabinet reaches 24 into face b's side (x 72 to 96), plus the overhang; B's drawn 12 into face a's (x 60 to 72), plus the overhang.
    expect(b.x[1]).toBeCloseTo(72 + 24 + 1, 9);
    expect(b.x[0]).toBeCloseTo(72 - 13, 9);
  });
});

describe("tops built in the model", () => {
  const want = tops(lKitchen());
  const solid = (t: (typeof want)[number]) => ({ name: t.name, min: [Math.min(...t.poly.map((p) => p[0])), Math.min(...t.poly.map((p) => p[1])), t.z0], max: [Math.max(...t.poly.map((p) => p[0])), Math.max(...t.poly.map((p) => p[1])), t.z1] });
  it("are not stale when they match", () => expect(topsStale(want, want.map(solid))).toBe(false));
  it("are stale when one is missing, extra or more than a millimetre off", () => {
    expect(topsStale(want, want.slice(1).map(solid))).toBe(true);
    const moved = want.map(solid);
    moved[0].max[0] += 0.002;
    expect(topsStale(want, moved)).toBe(true);
    const near = want.map(solid);
    near[0].max[0] += 0.0005;
    expect(topsStale(want, near)).toBe(false);
  });
});

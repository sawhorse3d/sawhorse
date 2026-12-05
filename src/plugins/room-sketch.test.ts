import { describe, expect, it } from "vitest";
import { emptyRoom, halfLines, halfPieces, MARK, onStep, prism, readRoom, runMark, tops, wallPieces, type Room, type Run } from "../../plugins/room-layout/room.js";
import { roomItems } from "../../plugins/room-layout/items.js";
import { dashes, LINE, sketchMarks } from "../../plugins/room-layout/sketch.js";

// The sketch: walls that are not raised yet are flat marks on the floor, a wall solid, a half wall dotted, an
// invisible wall dashed. A room saved before the sketch existed has no flag and builds what it always built.

const IN = 0.0254;
/** A 144 x 120 in room (wall 1 along the bottom), a half wall and an invisible wall in it, a base run and a door. */
function kitchen(): Room {
  const r = emptyRoom(false);
  r.walls.pts = [[0, 0], [144 * IN, 0], [144 * IN, 120 * IN], [0, 120 * IN]];
  r.walls.closed = true;
  r.halves = [
    { id: 1, a: [72 * IN, 0], b: [72 * IN, 60 * IN], thickness: 4.5 * IN, height: 34.5 * IN },
    { id: 2, a: [100 * IN, 0], b: [100 * IN, 60 * IN], thickness: 0, height: 34.5 * IN },
  ];
  const run: Run = { id: "A", wall: 0, from: 0, to: 60 * IN, kind: "base", depth: 24 * IN, height: 34.5 * IN, bottom: 0 };
  r.runs = [run];
  r.openings = [{ id: 1, wall: 1, from: 30 * IN, to: 66 * IN, kind: "door", sill: 0, head: 80 * IN }];
  return r;
}
const area = (p: [number, number][]) => Math.abs(p.reduce((s, q, i) => s + q[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * q[1], 0)) / 2;

describe("dashes", () => {
  it("lays marks from the start, the last cut at the end", () => {
    expect(dashes(10, 2, 1)).toEqual([[0, 2], [3, 5], [6, 8], [9, 10]]);
    expect(dashes(2, 2, 1)).toEqual([[0, 2]]);
  });
  it("never makes more than 400 marks: a long line gets longer ones", () => {
    const d = dashes(1000, 0.1, 0.1);
    expect(d.length).toBeLessThanOrEqual(401);
    expect(d[d.length - 1][1]).toBeGreaterThan(990);
    expect(d[d.length - 1][1]).toBeLessThanOrEqual(1000);
  });
});

describe("a sketch's marks", () => {
  const marks = sketchMarks(kitchen());
  const of = (style: string) => marks.filter((m) => m.style === style);
  it("are flat: MARK high from the floor", () => {
    for (const m of marks) expect([m.z0, m.z1]).toEqual([0, MARK]);
  });
  it("draw a wall as a solid line, broken across its door", () => {
    // Wall 1 whole; wall 2 (x = 144 in, 120 long) in two pieces round the door 30 to 66 in along it; walls 3 and 4 whole.
    const byWall = (n: number) => of("wall").filter((m) => m.name === `Sketch wall ${n}`);
    expect(byWall(1)).toHaveLength(1);
    expect(byWall(2)).toHaveLength(2);
    expect(byWall(3)).toHaveLength(1);
    // Wall 1's strip: 144 in long (to the mitre at its far end), a line (1 in) wide, on the inside face outward.
    const w1 = byWall(1)[0].poly;
    // Its area is the wall's length times a line, within the corner's mitre at the far end (half a square).
    expect(Math.abs(area(w1 as [number, number][]) - 144 * IN * LINE)).toBeLessThanOrEqual(LINE * LINE);
    expect(Math.min(...w1.map((p) => p[1]))).toBeCloseTo(-LINE, 9);
    expect(Math.max(...w1.map((p) => p[1]))).toBeCloseTo(0, 9);
    // Wall 2 leaves the door's 36 in clear: its two pieces are 30 and 54 in long on the inside face.
    const lens = byWall(2).map((m) => Math.hypot(m.poly[1][0] - m.poly[0][0], m.poly[1][1] - m.poly[0][1])).sort((a, b) => a - b);
    expect(lens[0]).toBeCloseTo(30 * IN, 9);
    expect(lens[1]).toBeCloseTo(54 * IN, 9);
  });
  it("draw a half wall dotted and an invisible wall dashed, on their centre lines", () => {
    // 60 in long: dots one line wide every two, dashes four lines long every six.
    const dots = of("half");
    const dash = of("invisible");
    expect(dots.length).toBe(Math.ceil(60 * IN / (2 * LINE) - 1e-9));
    expect(dash.length).toBe(Math.ceil(60 * IN / (6 * LINE) - 1e-9));
    for (const m of dots) expect(m.name).toBe("Sketch half wall H1");
    for (const m of dash) expect(m.name).toBe("Invisible wall H2");
    // Centred on x = 72 in and 100 in.
    const xs = (list: typeof dots) => [Math.min(...list.flatMap((m) => m.poly.map((p) => p[0]))), Math.max(...list.flatMap((m) => m.poly.map((p) => p[0])))];
    expect(xs(dots)[0]).toBeCloseTo(72 * IN - LINE / 2, 9);
    expect(xs(dots)[1]).toBeCloseTo(72 * IN + LINE / 2, 9);
    expect(xs(dash)[0]).toBeCloseTo(100 * IN - LINE / 2, 9);
    // The first dash is 4 lines long, then a gap of 2.
    const first = dash[0].poly.map((p) => p[1]);
    expect(Math.max(...first) - Math.min(...first)).toBeCloseTo(4 * LINE, 9);
    expect(Math.min(...dash[1].poly.map((p) => p[1]))).toBeCloseTo(6 * LINE, 9);
  });
});

describe("a room saved before the sketch", () => {
  it("is read as raised: no flag comes back, and the rest is what was stored", () => {
    const old = JSON.parse(JSON.stringify(kitchen()));
    expect("sketch" in old).toBe(false);
    const back = readRoom(old)!;
    expect("sketch" in back).toBe(false);
    expect(back).toEqual(kitchen());
  });
  it("builds exactly what it did: walls, half walls, the mark of an invisible wall, tops and runs", () => {
    const rm = readRoom(JSON.parse(JSON.stringify(kitchen())))!;
    const was = [
      ...wallPieces(rm).map((p) => ({ name: `Wall ${p.wall + 1}`, tag: "walls", mat: "wall", ...prism(p.poly, p.z0, p.z1) })),
      ...halfPieces(rm).map((p) => ({ name: `Half wall H${p.half}`, tag: "walls", mat: "wall", ...prism(p.poly, p.z0, p.z1) })),
      ...halfLines(rm).map((l) => ({ name: `Invisible wall H${l.half}`, tag: "walls", mat: "wall_run", ...prism(l.poly, l.z0, l.z1) })),
      ...tops(rm, []).map((t) => ({ name: t.name, tag: "tops", mat: "top", ...prism(t.poly, t.z0, t.z1) })),
      ...rm.runs.map((r) => {
        const m = runMark(rm, r);
        return { name: `Run ${r.id}`, tag: "runs", mat: "base", ...prism(m.poly, m.z0, m.z1) };
      }),
    ];
    expect(roomItems(rm)).toEqual(was);
    expect(was.some((i) => i.name === "Wall 1")).toBe(true);
  });
  it("a sketch builds marks for its walls and nothing solid: no wall is taller than a mark; runs and tops stay", () => {
    const rm: Room = { ...kitchen(), sketch: true };
    const items = roomItems(rm);
    expect(items.filter((i) => i.tag === "walls").every((i) => Math.max(...i.positions.map((p) => p[2])) === MARK)).toBe(true);
    expect(items.some((i) => /^Wall \d/.test(i.name) || i.name.startsWith("Half wall"))).toBe(false);
    expect(items.filter((i) => i.tag === "runs")).toHaveLength(1);
    expect(items.filter((i) => i.tag === "tops")).toHaveLength(1);
    expect(readRoom(JSON.parse(JSON.stringify(rm)))?.sketch).toBe(true);
  });
});

describe("where a drawn wall's corner goes", () => {
  it("is whole steps from the last corner, level with it when it looks level", () => {
    const from: [number, number] = [0.1003, 0.2];
    const p = onStep([from[0] + 95.8 * IN, from[1] + 0.1 * IN], from, 0.5 * IN);
    expect((p[0] - from[0]) / IN).toBeCloseTo(96, 9);
    expect(p[1]).toBe(from[1]);
    expect(onStep([0.0131, -0.0001], null, 0.5 * IN)[0]).toBeCloseTo(0.0127, 9);
    expect(onStep([1.2345, 2], from, 0)).toEqual([1.2345, 2]);
  });
});

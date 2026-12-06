import { describe, expect, it } from "vitest";
import { LOW_TAG, lowItems, lowWall } from "../../plugins/room-layout/lowwall.js";
import { emptyRoom, halfPieces, MARK, wallPieces, type Opening, type Room } from "../../plugins/room-layout/room.js";

// The walls' low stand-ins: the full walls' pieces cut off at LOW_WALL, from the room alone.

const IN = 0.0254;
const LOW = lowWall(false);
const room = (openings: Opening[] = [], halves: Room["halves"] = []): Room => {
  const r = emptyRoom(false);
  r.walls.pts = [[0, 0], [42 * IN, 0], [42 * IN, 30 * IN], [0, 30 * IN]];
  r.walls.closed = true;
  r.openings = openings;
  r.halves = halves;
  return r;
};
const open = (o: Partial<Opening>): Opening => ({ id: 1, wall: 0, from: 6 * IN, to: 36 * IN, kind: "door", sill: 0, head: 80 * IN, ...o });
const bounds = (p: { positions: number[][] }) => ({ x0: Math.min(...p.positions.map((v) => v[0])), x1: Math.max(...p.positions.map((v) => v[0])), z0: Math.min(...p.positions.map((v) => v[2])), z1: Math.max(...p.positions.map((v) => v[2])) });
const wall1 = (r: Room) => lowItems(r, LOW).filter((i) => i.name === "Wall 1 (low)").map(bounds).sort((a, b) => a.x0 - b.x0);

describe("the low height", () => {
  it("is 6 in, 150 mm in a metric document", () => {
    expect(LOW).toBeCloseTo(0.1524, 12);
    expect(lowWall(true)).toBe(0.15);
  });
  it("the stand-ins have a tag of their own, never the full walls' tag", () => {
    expect(LOW_TAG).toBe("Room walls (low)");
    expect(LOW_TAG).not.toBe("Room walls");
    for (const i of lowItems(room(), LOW)) expect(i.tag).toBe("low");
  });
});

describe("a plain wall", () => {
  it("one stand-in for each wall, as long and as thick as the wall, 0 to LOW_WALL high", () => {
    const r = room();
    const items = lowItems(r, LOW);
    expect(items.map((i) => i.name)).toEqual(["Wall 1 (low)", "Wall 2 (low)", "Wall 3 (low)", "Wall 4 (low)"]);
    const full = wallPieces(r);
    expect(full).toHaveLength(4);
    items.forEach((i, k) => {
      const b = bounds(i);
      expect(b.z0).toBe(0);
      expect(b.z1).toBeCloseTo(LOW, 12);
      // The same footprint as the full wall's piece: the floor outline is the wall's own.
      const foot = full[k].poly;
      expect(b.x0).toBeCloseTo(Math.min(...foot.map((p) => p[0])), 12);
      expect(b.x1).toBeCloseTo(Math.max(...foot.map((p) => p[0])), 12);
    });
  });
});

describe("openings", () => {
  it("a door leaves a hole: the wall on either side of it, nothing over it", () => {
    const w = wall1(room([open({ from: 6 * IN, to: 36 * IN })]));
    expect(w).toHaveLength(2);
    expect(w[0].x1).toBeCloseTo(6 * IN, 12);
    expect(w[1].x0).toBeCloseTo(36 * IN, 12);
    expect(w.every((b) => b.z0 === 0 && Math.abs(b.z1 - LOW) < 1e-12)).toBe(true);
  });
  it("a walkway leaves a hole too", () => {
    const w = wall1(room([open({ kind: "walkway", head: 84 * IN })]));
    expect(w).toHaveLength(2);
    expect(w[0].x1).toBeCloseTo(6 * IN, 12);
  });
  it("a window whose sill is above LOW_WALL leaves no hole: one stand-in the wall's whole length", () => {
    const r = room([open({ kind: "window", from: 10 * IN, to: 30 * IN, sill: 36 * IN, head: 72 * IN })]);
    const w = wall1(r);
    expect(w).toHaveLength(1);
    expect(w[0].z0).toBe(0);
    expect(w[0].z1).toBeCloseTo(LOW, 12);
    // Over the window's span too: the stand-in runs across it.
    expect(w[0].x0).toBeLessThan(1e-9);
    expect(w[0].x1).toBeGreaterThan(41 * IN);
  });
  it("a window whose sill is below LOW_WALL is a hole above its sill, the wall under it at the sill's height", () => {
    const w = wall1(room([open({ kind: "window", from: 10 * IN, to: 30 * IN, sill: 3 * IN, head: 50 * IN })]));
    expect(w).toHaveLength(3);
    const under = w.find((b) => b.x0 > 9.9 * IN && b.x1 < 30.1 * IN);
    expect(under?.z0).toBe(0);
    expect(under?.z1).toBeCloseTo(3 * IN, 12);
  });
  it("an opening on another wall changes nothing here", () => {
    const w = wall1(room([open({ wall: 2 })]));
    expect(w).toHaveLength(1);
  });
});

describe("half walls and lines", () => {
  const half = (height: number, thickness = 4 * IN) => [{ id: 1, a: [10 * IN, 15 * IN] as [number, number], b: [30 * IN, 15 * IN] as [number, number], thickness, height }];
  it("a half wall taller than LOW_WALL is cut to it", () => {
    const i = lowItems(room([], half(36 * IN)), LOW).find((x) => x.name === "Half wall H1 (low)");
    expect(i && bounds(i).z1).toBeCloseTo(LOW, 12);
  });
  it("a half wall lower than LOW_WALL is drawn at its own height", () => {
    const r = room([], half(4 * IN));
    const i = lowItems(r, LOW).find((x) => x.name === "Half wall H1 (low)");
    expect(i && bounds(i).z1).toBeCloseTo(4 * IN, 12);
    expect(halfPieces(r)[0].z1).toBeCloseTo(4 * IN, 12);
  });
  it("an invisible wall keeps its floor mark as it is", () => {
    const i = lowItems(room([], half(36 * IN, 0)), LOW).find((x) => x.name === "Invisible wall H1");
    expect(i && bounds(i).z1).toBeCloseTo(MARK, 12);
    expect(lowItems(room([], half(36 * IN, 0)), LOW).some((x) => x.name.startsWith("Half wall"))).toBe(false);
  });
});

describe("a sketch", () => {
  it("its flat marks stand as they are (nothing is raised to cut off)", () => {
    const r = { ...room(), sketch: true as const };
    const items = lowItems(r, LOW);
    expect(items.length).toBeGreaterThan(0);
    for (const i of items) expect(bounds(i).z1).toBeCloseTo(MARK, 12);
  });
});

describe("the full walls are not changed", () => {
  it("wallPieces and halfPieces with no height are what they were: the wall's own height, every opening a hole", () => {
    const r = room([open({}), open({ id: 2, kind: "window", wall: 1, from: 4 * IN, to: 20 * IN, sill: 36 * IN, head: 72 * IN })], [{ id: 1, a: [10 * IN, 15 * IN], b: [30 * IN, 15 * IN], thickness: 4 * IN, height: 36 * IN }]);
    expect(wallPieces(r)).toEqual(wallPieces(r, r.walls.height));
    expect(wallPieces(r).filter((p) => p.wall === 1)).toHaveLength(4);
    expect(halfPieces(r)[0].z1).toBe(36 * IN);
    expect(Math.max(...wallPieces(r).map((p) => p.z1))).toBe(r.walls.height);
  });
});

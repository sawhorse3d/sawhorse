import { describe, expect, it } from "vitest";
import { at, emptyRoom, face, IDENTITY, snapOnWall, startOn, type Cab, type Half, type Room, type Run } from "../../plugins/room-layout/room.js";

// A cabinet dropped against a wall with no run starts a run there (startOn). Its side may catch a half wall's end (snapOnWall).

const IN = 0.0254;
const inch = (m: number) => Math.round((m / IN) * 1e6) / 1e6;
const box = (w: number, d: number, h: number, z = 0) => ({ min: [0, 0, z * IN] as [number, number, number], max: [w * IN, d * IN, (h + z) * IN] as [number, number, number] });
/** A cabinet standing on the floor (or hung at `z` inches) with its world at the origin. */
const cab = (w: number, d: number, h: number, z = 0): Cab => ({ id: 7, name: "B24", ...box(w, d, h, z), world: IDENTITY });

function room(): Room {
  const r = emptyRoom(false);
  r.walls.pts = [[0, 0], [144 * IN, 0], [144 * IN, 120 * IN], [0, 120 * IN]];
  r.walls.closed = true;
  return r;
}
const run = (id: string, wall: number | string, from: number, to: number, kind: Run["kind"] = "base"): Run => ({ id, wall, from: from * IN, to: to * IN, kind, depth: 24 * IN, height: 34.5 * IN, bottom: 0 });
/** A point `s` inches along a wall's face and `d` inches into the room. */
const on = (rm: Room, wall: number | string, s: number, d = 2) => at(face(rm, wall), s * IN, d * IN);

describe("startOn: a cabinet against a wall starts a run", () => {
  it("starts a run on the wall the cabinet is against, its back on the wall and its ends where it was dropped", () => {
    const rm = room();
    const h = startOn(rm, cab(24, 23.25, 34.5), on(rm, 0, 30), 12 * IN, 0, 2 * IN);
    expect(h).not.toBeNull();
    expect(h!.wall).toBe(0);
    expect(h!.joins).toBe(false);
    expect(h!.why).toBe("");
    expect(inch(h!.run.from)).toBeCloseTo(18, 4);
    expect(inch(h!.run.to)).toBeCloseTo(42, 4);
    expect(h!.run.kind).toBe("base");
    expect(inch(h!.t)).toBeCloseTo(0, 4);
  });

  it("works on a half wall's face and on an invisible wall (a line), either side", () => {
    const rm = room();
    const line: Half = { id: 1, a: [60 * IN, 60 * IN], b: [120 * IN, 60 * IN], thickness: 0, height: 36 * IN };
    rm.halves = [line];
    for (const y of [62, 58]) {
      const h = startOn(rm, cab(24, 23.25, 34.5), [90 * IN, y * IN], 12 * IN, 0, 2 * IN);
      expect(h?.wall).toMatch(/^h1[ab]$/);
      expect(h?.why).toBe("");
      // The line's s is from its own start (60 in), so 90 in is 30 along: the run's left end is 18 along.
      expect(inch(h!.run.from)).toBeCloseTo(18, 4);
    }
    const half: Half = { id: 2, a: [40 * IN, 0], b: [40 * IN, 60 * IN], thickness: 4 * IN, height: 36 * IN };
    rm.halves = [half];
    const side = startOn(rm, cab(24, 23.25, 34.5), on(rm, "h2a", 60, 1), 12 * IN, 0, 2 * IN);
    expect(side?.wall).toMatch(/^h2[ab]$/);
  });

  it("catches a side on a half wall's end: its right side flush with the end", () => {
    const rm = room();
    rm.halves = [{ id: 1, a: [40 * IN, 0], b: [40 * IN, 60 * IN], thickness: 4 * IN, height: 36 * IN }];
    const h = startOn(rm, cab(24, 23.25, 34.5), on(rm, 0, 28), 12 * IN, 0, 2 * IN);
    expect(inch(h!.run.from)).toBeCloseTo(16, 4);
    expect(inch(h!.run.to)).toBeCloseTo(40, 4);
  });

  it("joins the run of its kind it touches end to end, and keeps the run's id", () => {
    const rm = room();
    rm.runs = [run("A", 0, 0, 24)];
    const h = startOn(rm, cab(24, 23.25, 34.5), on(rm, 0, 36), 12 * IN, 0, 2 * IN);
    expect(h!.joins).toBe(true);
    expect(h!.run.id).toBe("A");
    expect(inch(h!.run.from)).toBeCloseTo(0, 4);
    expect(inch(h!.run.to)).toBeCloseTo(48, 4);
    // Wall 0's runs read from their right end: the cabinet at 24 to 48 is at the run's left end.
    expect(inch(h!.t)).toBeCloseTo(0, 4);
  });

  it("lengthens the run of its kind it stands partly on, and says why only when it is over a second one", () => {
    const rm = room();
    rm.runs = [run("A", 0, 0, 24)];
    const h = startOn(rm, cab(24, 23.25, 34.5), on(rm, 0, 30), 12 * IN, 0, 2 * IN);
    expect(h!.why).toBe("");
    expect(h!.joins).toBe(true);
    expect(h!.run.id).toBe("A");
    expect(inch(h!.run.from)).toBeCloseTo(0, 4);
    expect(inch(h!.run.to)).toBeCloseTo(42, 4);
    // Run B stands where the cabinet's other end would be: it is over that one.
    rm.runs = [run("A", 0, 0, 24), run("B", 0, 36, 60)];
    expect(startOn(rm, cab(24, 23.25, 34.5), on(rm, 0, 30), 12 * IN, 0, 0)!.why).toBe("over run B");
  });

  it("says why when a base cabinet would stand in a door", () => {
    const rm = room();
    rm.openings = [{ id: 1, wall: 0, from: 0, to: 30 * IN, kind: "door", sill: 0, head: 80 * IN }];
    const h = startOn(rm, cab(24, 23.25, 34.5), on(rm, 0, 24), 12 * IN, 0, 2 * IN);
    expect(h!.why).toBe("in a door or walkway");
  });

  it("says why when an upper would hang on a half wall", () => {
    const rm = room();
    rm.halves = [{ id: 1, a: [40 * IN, 0], b: [40 * IN, 60 * IN], thickness: 4 * IN, height: 36 * IN }];
    const h = startOn(rm, cab(24, 12, 30, 54), on(rm, "h1a", 60), 12 * IN, 0, 2 * IN);
    expect(h!.why).toMatch(/^on half wall H1: uppers hang on a full wall$/);
  });

  it("says why when the cabinet is wider than the wall", () => {
    const rm = room();
    const h = startOn(rm, cab(150, 23.25, 34.5), on(rm, 0, 60), 12 * IN, 0, 2 * IN);
    expect(h!.why).toBe("wider than wall 1");
  });

  it("is null when no face is near", () => {
    const rm = room();
    expect(startOn(rm, cab(24, 23.25, 34.5), [72 * IN, 60 * IN], 12 * IN, 0, 2 * IN)).toBeNull();
  });
});

describe("snapOnWall: a half wall's end only when asked", () => {
  const rm = room();
  rm.halves = [{ id: 1, a: [40 * IN, 0], b: [40 * IN, 60 * IN], thickness: 4 * IN, height: 36 * IN }];
  const near = 2 * IN;

  it("leaves a run's snap alone by default: the end is not a candidate", () => {
    const r = snapOnWall(rm, 0, 40 * IN + 0.5 * IN, 0, near, undefined);
    expect(r.snapped).toBe(false);
  });

  it("catches the half wall's end when asked", () => {
    const r = snapOnWall(rm, 0, 40 * IN + 0.5 * IN, 0, near, undefined, true);
    expect(r.snapped).toBe(true);
    expect(inch(r.s)).toBeCloseTo(40, 4);
  });
});

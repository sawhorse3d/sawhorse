import { describe, expect, it } from "vitest";
import { addSpot, alongRun, emptyRoom, floorFor, floorMoves, footprint, frameOnRun, frameUnder, IDENTITY, ON_FRAME, type Cab, type FrameBox, type Room, type Run } from "../../plugins/room-layout/room.js";

// Where a cabinet's bottom belongs when the room places it: the floor, or a base frame's top (floorFor).
// Never the height it happens to be at, so one cabinet left an inch up by a move does not put every
// cabinet placed after it an inch up too.

const IN = 0.0254;
const D = 23 / 32;
const r6 = (v: number) => Math.round(v * 1e6) / 1e6 + 0;
const inch = (m: number) => r6(m / IN);

function room(): Room {
  const r = emptyRoom(false);
  r.walls.pts = [[0, 0], [144 * IN, 0], [144 * IN, 120 * IN], [0, 120 * IN]];
  r.walls.closed = true;
  return r;
}
const run = (id: string, from: number, to: number, kind: Run["kind"] = "base"): Run => ({ id, wall: 0, from: from * IN, to: to * IN, kind, depth: 24 * IN, height: 34.5 * IN, bottom: kind === "wall" ? 54 * IN : 0 });
const box = (w: number, d: number, h = 34.5) => ({ min: [0, -D * IN, 0] as [number, number, number], max: [w * IN, d * IN, h * IN] as [number, number, number] });
const B24 = box(24, 23.25);
/** A cabinet on run `r` at `t` inches, its bottom `z` inches up. */
const cabOn = (rm: Room, r: Run, id: number, b: ReturnType<typeof box>, t: number, z: number): Cab => ({ id, name: `Base ${id}`, ...b, world: frameOnRun(rm, r, b, t * IN, z * IN, 0) });
/** A 3 1/2 in base frame (ladder) under a cabinet's spot on run `r`: `t` inches along, `w` inches long, its bottom `z` inches up. */
const frameOn = (rm: Room, r: Run, id: number, t: number, w: number, z: number, h = 3.5): FrameBox => {
  const b = { min: [0, 0, 0] as [number, number, number], max: [w * IN, 22 * IN, h * IN] as [number, number, number] };
  return { id, name: `Base frame ${id}`, ...b, world: frameOnRun(rm, r, b, t * IN, z * IN, 0) };
};
const z0 = (c: Cab) => inch(footprint(c).z0);

describe("frameUnder: the frame a cabinet stands on now", () => {
  const rm = room();
  const A = run("A", 0, 100);
  rm.runs = [A];

  it("is the frame under it whose top is at its bottom, within 1/8 in", () => {
    const f = frameOn(rm, A, 9, 0, 24, 0);
    expect(frameUnder(cabOn(rm, A, 1, B24, 0, 3.5), [f])?.name).toBe("Base frame 9");
    expect(frameUnder(cabOn(rm, A, 1, B24, 0, 3.6), [f])?.name).toBe("Base frame 9");
  });

  it("is none for a cabinet on the bare floor, one hanging over a frame, one beside a frame, or over something too tall to be one", () => {
    expect(frameUnder(cabOn(rm, A, 1, B24, 0, 0), [])).toBeNull();
    expect(frameUnder(cabOn(rm, A, 1, B24, 0, 4.45), [frameOn(rm, A, 9, 0, 24, 0)])).toBeNull();
    expect(frameUnder(cabOn(rm, A, 1, B24, 0, 3.5), [frameOn(rm, A, 9, 60, 24, 0)])).toBeNull();
    expect(frameUnder(cabOn(rm, A, 1, B24, 0, 20), [frameOn(rm, A, 9, 0, 24, 0, 20)])).toBeNull();
  });
});

describe("floorFor: where a cabinet's bottom belongs", () => {
  const rm = room();
  const A = run("A", 0, 100);
  rm.runs = [A];

  it("is the floor with no frame about, however high the cabinet was left", () => {
    for (const z of [0, 0.95, 4.45, -0.3]) expect(inch(floorFor(cabOn(rm, A, 1, B24, 0, z), []))).toBe(0);
  });

  it("is the frame's height for a cabinet standing on a frame, even when both float", () => {
    // On the floor as meant.
    expect(inch(floorFor(cabOn(rm, A, 1, B24, 0, 3.5), [frameOn(rm, A, 9, 0, 24, 0)]))).toBe(3.5);
    // The pair carried 0.95 in up by a bad move: back to 3.5, the frame's own height.
    expect(inch(floorFor(cabOn(rm, A, 1, B24, 0, 4.45), [frameOn(rm, A, 9, 0, 24, 0.95)]))).toBe(3.5);
    // Within 1/8 in of the frame's top still counts as standing on it.
    expect(inch(floorFor(cabOn(rm, A, 1, B24, 0, 3.5 + 0.1), [frameOn(rm, A, 9, 0, 24, 0)]))).toBe(3.5);
    expect(ON_FRAME).toBeCloseTo(0.125 * IN, 12);
  });

  it("is a floor-standing frame's top for a cabinet left hanging over it", () => {
    expect(inch(floorFor(cabOn(rm, A, 1, B24, 0, 0.95), [frameOn(rm, A, 9, 0, 24, 0)]))).toBe(3.5);
    // A frame elsewhere on the run, not under it, says nothing.
    expect(inch(floorFor(cabOn(rm, A, 1, B24, 0, 0.95), [frameOn(rm, A, 9, 60, 24, 0)]))).toBe(0);
    // Something tall named like a frame is not a frame.
    expect(inch(floorFor(cabOn(rm, A, 1, B24, 0, 0.95), [frameOn(rm, A, 9, 0, 24, 0, 20)]))).toBe(0);
  });

  it("going somewhere: a frame on the floor there gives its top; else the frame it stands on now; else the floor", () => {
    const c = cabOn(rm, A, 1, B24, 0, 0);
    const there = frameOnRun(rm, A, B24, 60 * IN, 0, 0);
    expect(inch(floorFor(c, [frameOn(rm, A, 9, 60, 24, 0)], there))).toBe(3.5);
    // A frame under where it is now does not come along, so it is not counted at the new spot...
    expect(inch(floorFor(cabOn(rm, A, 1, B24, 0, 0.95), [frameOn(rm, A, 9, 0, 24, 0)], there))).toBe(0);
    // ...unless the cabinet stands on it: then it keeps the frame's height (the frame is refit under it).
    expect(inch(floorFor(cabOn(rm, A, 1, B24, 0, 3.5), [frameOn(rm, A, 9, 0, 24, 0)], there))).toBe(3.5);
    expect(inch(floorFor(c, [], there))).toBe(0);
  });
});

describe("floorMoves: what puts a cabinet back where it belongs", () => {
  const rm = room();
  const A = run("A", 0, 100);
  rm.runs = [A];

  it("is nothing for a cabinet on the floor or on its frame on the floor", () => {
    expect(floorMoves(cabOn(rm, A, 1, B24, 0, 0), [])).toEqual([]);
    expect(floorMoves(cabOn(rm, A, 1, B24, 0, 3.5), [frameOn(rm, A, 9, 0, 24, 0)])).toEqual([]);
  });

  it("brings a cabinet and the frame it stands on down together", () => {
    const m = floorMoves(cabOn(rm, A, 1, B24, 0, 4.45), [frameOn(rm, A, 9, 0, 24, 0.95)]);
    expect(m.map((x) => x.id)).toEqual([1, 9]);
    for (const x of m) expect(inch(x.dz)).toBe(-0.95);
  });

  it("brings a cabinet alone down to the floor, or up onto the frame standing under it", () => {
    expect(floorMoves(cabOn(rm, A, 1, B24, 0, 0.95), []).map((x) => [x.id, inch(x.dz)])).toEqual([[1, -0.95]]);
    expect(floorMoves(cabOn(rm, A, 1, B24, 0, -0.3), []).map((x) => [x.id, inch(x.dz)])).toEqual([[1, 0.3]]);
    expect(floorMoves(cabOn(rm, A, 1, B24, 0, 0.95), [frameOn(rm, A, 9, 0, 24, 0)]).map((x) => [x.id, inch(x.dz)])).toEqual([[1, 2.55]]);
  });
});

describe("addSpot puts a cabinet on the floor or its frame, not at the height it was left at", () => {
  const rm = room();
  const A = run("A", 0, 100);
  rm.runs = [A];
  const loose = (z: number): Cab => ({ id: 1, name: "Base 1", ...B24, world: { ...IDENTITY, translation: [60 * IN, 60 * IN, z * IN] as [number, number, number] } });

  it("a cabinet left 4.45 in up lands on the floor (before, it kept the 4.45 in)", () => {
    const c = loose(4.45);
    const s = addSpot(rm, A, c, [c])!;
    expect(s).not.toBeNull();
    expect(z0({ ...c, world: s.frame })).toBe(0);
  });

  it("and on a frame standing at the spot it goes to", () => {
    const c = loose(4.45);
    const s = addSpot(rm, A, c, [c], [frameOn(rm, A, 9, 0, 24, 0)])!;
    expect(z0({ ...c, world: s.frame })).toBe(3.5);
    expect(inch(alongRun(rm, A, { ...c, world: s.frame }).t0)).toBe(0);
  });

  it("a cabinet on the floor, and one on its frame, place exactly as before", () => {
    // The rule before: keep its own height when 12 in or less. For these two that is the same answer.
    const onFloor = loose(0);
    expect(addSpot(rm, A, onFloor, [onFloor])!.frame).toEqual(frameOnRun(rm, A, onFloor, 0, 0, 0));
    const onFrame = cabOn(rm, A, 1, B24, 60, 3.5);
    const f = frameOn(rm, A, 9, 60, 24, 0);
    expect(addSpot(rm, A, onFrame, [onFrame], [f])!.frame).toEqual(frameOnRun(rm, A, onFrame, 0, 3.5 * IN, 0));
    // A wall run's bottom is the run's, as before.
    const U = run("U", 0, 100, "wall");
    const w = { id: 2, name: "Wall 2", min: [0, -D * IN, 0] as [number, number, number], max: [30 * IN, 11.25 * IN, 30 * IN] as [number, number, number], world: { ...IDENTITY, translation: [60 * IN, 60 * IN, 0] as [number, number, number] } };
    expect(z0({ ...w, world: addSpot({ ...rm, runs: [U] }, U, w, [w])!.frame })).toBe(54);
  });
});

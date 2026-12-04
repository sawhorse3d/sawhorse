import { describe, expect, it } from "vitest";
import { emptyRoom, type Room, type Run } from "../../plugins/room-layout/room.js";
import { runsAlong } from "../../plugins/room-layout/runalong.js";

// The L-shaped kitchen again (counter-clockwise: 144 along the bottom, 48 up, 60 left at y 48, 84 up, 84 left, 132 down the
// left side), runs put along its walls one at a time. Each expected span is worked out here from the room's coordinates.
const IN = 0.0254;
const P = (x: number, y: number): [number, number] => [x * IN, y * IN];
const inch = (m: number) => Math.round((m / IN) * 1e6) / 1e6;
const BASE = { depth: 24 * IN, height: 34.5 * IN, bottom: 0 };
const UPPER = { depth: 12 * IN, height: 30 * IN, bottom: 54 * IN };
function l(): Room {
  const r = emptyRoom(false);
  r.walls.pts = [P(0, 0), P(144, 0), P(144, 48), P(84, 48), P(84, 132), P(0, 132)];
  r.walls.closed = true;
  return r;
}
const along = (room: Room, key: number | string, kind: Run["kind"] = "base", sz = BASE) => runsAlong(room, key, kind, sz);
const spans = (rs: Run[]) => rs.map((r) => [r.id, inch(r.from), inch(r.to)]);
const add = (room: Room, rs: Run[]): Room => ({ ...room, runs: [...room.runs, ...rs] });

describe("a run along a wall", () => {
  it("takes the whole of a free wall", () => {
    expect(spans(along(l(), 0).runs)).toEqual([["A", 0, 144]]);
  });
  it("stops 24 in short of the corner where another run's strip already is: wall 6 after wall 1", () => {
    // Wall 1's run covers y 0..24 across x 0..144. Wall 6 runs from (0, 132) down to (0, 0): s = 132 - y, so the strip y 0..24 is s 108..132.
    const room = add(l(), along(l(), 0).runs);
    expect(spans(along(room, 5).runs)).toEqual([["B", 0, 108]]);
  });
  it("and the other way round: wall 1 after wall 6 stops where wall 6's strip (x 0..24) is, from the corner", () => {
    const room = add(l(), along(l(), 5).runs);
    // Wall 6's own run is y 132 down to 0 (all of it): its strip x 0..24 over y 0..132 takes wall 1's s 0..24.
    expect(spans(along(room, 0).runs)).toEqual([["B", 24, 144]]);
  });
  it("does not cross where runs only touch: wall 3 after wall 1 (the leg's top at y 48 against y 24)", () => {
    const room = add(l(), along(l(), 0).runs);
    expect(spans(along(room, 2).runs)).toEqual([["B", 0, 60]]);
  });
  it("stops at a door, in two pieces, and drops a piece under 9 in", () => {
    const room = { ...l(), openings: [{ id: 1, wall: 2, from: 10 * IN, to: 40 * IN, kind: "door" as const, sill: 0, head: 80 * IN }] };
    // The door's 10 to 40 in: 0 to 10 and 40 to 60 remain.
    expect(spans(along(room, 2).runs)).toEqual([["A", 0, 10], ["B", 40, 60]]);
    const near = { ...room, openings: [{ ...room.openings[0], from: 5 * IN }] };
    expect(spans(along(near, 2).runs)).toEqual([["A", 40, 60]]);
  });
  it("lets a window be: a base run goes under it, uppers stop at it", () => {
    const room = { ...l(), openings: [{ id: 1, wall: 0, from: 20 * IN, to: 40 * IN, kind: "window" as const, sill: 42 * IN, head: 78 * IN }] };
    expect(spans(along(room, 0).runs)).toEqual([["A", 0, 144]]);
    expect(spans(along(room, 0, "wall", UPPER).runs)).toEqual([["A", 0, 20], ["B", 40, 144]]);
  });
  it("lays a run in the middle of two others, round both corners: wall 5 after walls 4 and 6", () => {
    // Wall 4 (x 84 from y 48 up to 132) strip x 60..84: its s 0..24 end is at wall 5's start (84, 132): wall 5's s 0..24 is taken.
    // Wall 6's strip x 0..24 takes wall 5's far end (x 24..0, s 60..84). What is left: s 24..60.
    let room = l();
    room = add(room, along(room, 3).runs);
    room = add(room, along(room, 5).runs);
    expect(spans(room.runs)).toEqual([["A", 0, 84], ["B", 0, 132]]);
    expect(spans(along(room, 4).runs)).toEqual([["C", 24, 60]]);
  });
  it("goes on either face of a half wall and an invisible wall, and uppers refuse them", () => {
    let room = l();
    room.halves = [{ id: 1, a: P(30, 0), b: P(30, 90), thickness: 0, height: 34.5 * IN }];
    expect(spans(along(room, "h1a").runs)).toEqual([["A", 0, 90]]);
    room = add(room, along(room, "h1a").runs);
    expect(spans(along(room, "h1b").runs)).toEqual([["B", 0, 90]]);
    expect(along(room, "h1b", "wall", UPPER)).toMatchObject({ runs: [], why: expect.stringContaining("full wall") });
  });
  it("says why when nothing is left", () => {
    const room = add(l(), along(l(), 2).runs);
    expect(along(room, 2)).toMatchObject({ runs: [], why: expect.stringContaining("Nothing is free") });
  });
});

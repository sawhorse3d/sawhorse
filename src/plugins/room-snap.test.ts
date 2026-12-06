import { describe, expect, it } from "vitest";
import { at, emptyRoom, face, IDENTITY, snapAlong, snapOnWall, startOn, type Cab, type Room, type Run } from "../../plugins/room-layout/room.js";
import { caughtLine, gridOf, nearOf, penTail, readSnap, sayAfter, snapDefaults } from "../../plugins/room-layout/snap.js";

// Snap on or off, the catch distance, and what a snap says it caught.

const IN = 0.0254;
const cab = (w: number): Cab => ({ id: 7, name: "B24", min: [0, 0, 0], max: [w * IN, 23.25 * IN, 34.5 * IN], world: IDENTITY });
function room(): Room {
  const r = emptyRoom(false);
  r.walls.pts = [[0, 0], [144 * IN, 0], [144 * IN, 120 * IN], [0, 120 * IN]];
  r.walls.closed = true;
  return r;
}
const run = (id: string, from: number, to: number): Run => ({ id, wall: 0, from: from * IN, to: to * IN, kind: "base", depth: 24 * IN, height: 34.5 * IN, bottom: 0 });
const on = (rm: Room, s: number) => at(face(rm, 0), s * IN, 2 * IN);

describe("the snap settings", () => {
  const d = { snapOn: true, snapNear: 2 * IN };
  it("start on, catching within 2 in (50 mm in a metric document)", () => {
    expect(snapDefaults(false)).toEqual({ snapOn: true, snapNear: 2 * IN });
    expect(snapDefaults(true)).toEqual({ snapOn: true, snapNear: 0.05 });
  });
  it("an old saved settings object, with neither, keeps the starting values", () => {
    expect(readSnap({ grid: 0.0127, runKind: "base" }, d)).toEqual(d);
    expect(readSnap(null, d)).toEqual(d);
  });
  it("keeps what was saved, and drops what is not a switch or a length above zero", () => {
    expect(readSnap({ snapOn: false, snapNear: 0.05 }, d)).toEqual({ snapOn: false, snapNear: 0.05 });
    expect(readSnap({ snapOn: "no", snapNear: -1 }, d)).toEqual(d);
    expect(readSnap({ snapOn: true, snapNear: Number.NaN }, d)).toEqual(d);
    expect(readSnap({ snapNear: 0 }, d)).toEqual(d);
  });
  it("near is the catch distance with Snap on and 0 with it off; the grid goes with it", () => {
    expect(nearOf({ snapOn: true, snapNear: 0.05 })).toBe(0.05);
    expect(nearOf({ snapOn: false, snapNear: 0.05 })).toBe(0);
    expect(gridOf({ snapOn: true, grid: 0.0127 })).toBe(0.0127);
    expect(gridOf({ snapOn: false, grid: 0.0127 })).toBe(0);
  });
});

describe("snapAlong says what it caught", () => {
  const s = (want: number, taken: [number, number, string?][], grid = 0.5 * IN, near = 2 * IN) => snapAlong(want * IN, 18 * IN, 96 * IN, taken, grid, near, "A").caught;
  it("a neighbour by name, the run's end by its letter", () => {
    expect(s(25, [[0, 24 * IN, "Pantry 17"]])).toEqual({ kind: "cabinet", name: "Pantry 17" });
    expect(s(77, [])).toEqual({ kind: "runEnd", name: "run A" });
  });
  it("the grid, or nothing with Snap off (no catch distance, no grid)", () => {
    expect(s(40.2, [])).toEqual({ kind: "grid" });
    expect(s(25, [[0, 24 * IN, "Pantry 17"]], 0, 0)).toEqual({ kind: "free" });
    expect(snapAlong(25 * IN, 18 * IN, 96 * IN, [[0, 24 * IN]], 0, 0).t).toBe(25 * IN);
  });
});

describe("snapOnWall and startOn say what they caught", () => {
  it("the wall's end, a run's end, the grid, or free", () => {
    const rm = room();
    rm.runs = [run("A", 60, 90)];
    expect(snapOnWall(rm, 0, 1 * IN, 0.5 * IN, 2 * IN).caught).toEqual({ kind: "wall", name: "wall 1" });
    expect(snapOnWall(rm, 0, 91 * IN, 0.5 * IN, 2 * IN).caught).toEqual({ kind: "runEnd", name: "run A" });
    expect(snapOnWall(rm, 0, 30.2 * IN, 0.5 * IN, 2 * IN).caught).toEqual({ kind: "grid" });
    expect(snapOnWall(rm, 0, 30.2 * IN, 0, 0).caught).toEqual({ kind: "free" });
    expect(snapOnWall(rm, 0, 1 * IN, 0, 0)).toMatchObject({ snapped: false, caught: { kind: "free" } });
  });
  it("a cabinet against a wall: flush on it, then on the grid, then free", () => {
    const rm = room();
    expect(startOn(rm, cab(24), on(rm, 13), 12 * IN, 0.5 * IN, 2 * IN)?.caught).toEqual({ kind: "wall", name: "wall 1" });
    expect(startOn(rm, cab(24), on(rm, 60.2), 12 * IN, 0.5 * IN, 2 * IN)?.caught).toEqual({ kind: "grid" });
    expect(startOn(rm, cab(24), on(rm, 60.2), 12 * IN, 0, 0)?.caught).toEqual({ kind: "free" });
  });
  it("a cabinet that joins a run is at that run's end", () => {
    const rm = room();
    rm.runs = [run("A", 0, 36)];
    const h = startOn(rm, cab(24), on(rm, 48.5), 12 * IN, 0.5 * IN, 2 * IN);
    expect(h?.joins).toBe(true);
    expect(h?.caught).toEqual({ kind: "runEnd", name: "run A" });
  });
});

describe("the words", () => {
  it("one short line for each kind", () => {
    expect(caughtLine({ kind: "wall", name: "wall 2" })).toBe("Flush on wall 2.");
    expect(caughtLine({ kind: "cabinet", name: "Pantry 17" })).toBe("Against Pantry 17.");
    expect(caughtLine({ kind: "runEnd", name: "run A" })).toBe("At run A's end.");
    expect(caughtLine({ kind: "grid" })).toBe("On the grid.");
    expect(caughtLine({ kind: "free" })).toBe("Free.");
    expect(caughtLine(undefined)).toBe("");
  });
  it("a snap with no name still reads", () => {
    expect(caughtLine({ kind: "wall" })).toBe("Flush on the wall.");
    expect(caughtLine({ kind: "cabinet" })).toBe("Against a cabinet.");
    expect(caughtLine({ kind: "runEnd" })).toBe("At the run's end.");
  });
  it("the painter says the grid or free where the pen names nothing, and nothing where it already does", () => {
    expect(penTail("step", 0.0127)).toBe("On the grid.");
    expect(penTail("square", 0)).toBe("Free.");
    expect(penTail("free", 0.0127)).toBe("On the grid.");
    expect(penTail("end", 0.0127)).toBe("");
    expect(penTail("lined", 0)).toBe("");
    expect(penTail("face", 0)).toBe("");
    expect(sayAfter("")).toBe("");
    expect(sayAfter("Free.")).toBe(" Free.");
  });
});

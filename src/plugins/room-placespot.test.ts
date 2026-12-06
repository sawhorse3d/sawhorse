import { describe, expect, it } from "vitest";
import { spotFor, spotOnRun, startSpot } from "../../plugins/room-layout/placespot.js";
import { at, emptyRoom, face, frameOnRun, IDENTITY, type Cab, type Room, type Run } from "../../plugins/room-layout/room.js";

// Place's spot, worked out from what main.js read (placespot.js): over a run, against a wall, on the wrong kind of run, and
// with `only` (a right-click on one face) the other walls' runs and faces left out.

const IN = 0.0254;
const inch = (m: number) => Math.round((m / IN) * 1e6) / 1e6 + 0;
const B: { min: [number, number, number]; max: [number, number, number] } = { min: [0, 0, 0], max: [24 * IN, 23.25 * IN, 34.5 * IN] };
const cab = (id = 1): Cab => ({ id, name: `Base ${id}`, ...B, world: IDENTITY });
const run = (id: string, wall: number | string, from: number, to: number, kind: Run["kind"] = "base"): Run => ({ id, wall, from: from * IN, to: to * IN, kind, depth: 24 * IN, height: 34.5 * IN, bottom: kind === "wall" ? 54 * IN : 0 });
function room(): Room {
  const r = emptyRoom(false);
  r.walls.pts = [[0, 0], [144 * IN, 0], [144 * IN, 120 * IN], [0, 120 * IN]];
  r.walls.closed = true;
  return r;
}
const ctx = (rm: Room, grid = 0, near = 2 * IN) => ({ room: rm, frames: [], reach: 12 * IN, grid, near });

describe("placespot", () => {
  it("over a run: on that run, snapped against its end, standing on the floor", () => {
    const rm = room();
    rm.runs = [run("A", 0, 0, 96)];
    const s = spotFor(ctx(rm), at(face(rm, 0), 13 * IN, 3 * IN), cab(), [cab()]);
    expect(s?.run.id).toBe("A");
    expect(s?.made).toBe(false);
    expect(s?.ok).toBe(true);
    expect(inch(s!.frame.translation[2])).toBe(0);
  });

  it("over no run: against the wall it starts a run, made", () => {
    const rm = room();
    const s = spotFor(ctx(rm), at(face(rm, 0), 40 * IN, 2 * IN), cab(), [cab()]);
    expect(s?.made).toBe(true);
    expect(s?.run.id).toBe("A");
  });

  it("an uppers run is no place for a base cabinet away from a wall: the whole line, refused", () => {
    const rm = room();
    rm.runs = [run("B", 0, 0, 96, "wall")];
    const s = spotFor(ctx(rm), at(face(rm, 0), 40 * IN, 35.5 * IN), cab(), [cab()]);
    expect(s?.refused).toBe(true);
    expect(s?.why).toBe("Run B is uppers: a base cabinet does not go on it.");
  });

  it("only: another wall's run near the corner is left out, and so is another wall's face", () => {
    const rm = room();
    rm.runs = [run("A", 1, 0, 96)];
    // Wall 0, 10 in from its right end: wall 1's run (its back on x = 144 in) is within reach of the point.
    const p = at(face(rm, 0), 134 * IN, 0.1 * IN);
    expect(spotFor(ctx(rm), p, cab(), [cab()])?.run.wall).toBe(1);
    expect(spotFor(ctx(rm), p, cab(), [cab()], 0)?.run.wall).toBe(0);
    expect(startSpot(ctx(rm), p, cab(), [cab()], 1)).toBeNull();
  });

  it("spotOnRun: a cabinet past the run's end is refused with the run's name", () => {
    const rm = room();
    const r = run("A", 0, 0, 30);
    rm.runs = [r];
    const s = spotOnRun(ctx(rm), r, 10 * IN, cab(), []);
    expect(s.ok).toBe(false);
    expect(s.why).toBe("past run A's end");
    expect(frameOnRun(rm, r, B, 10 * IN, 0).translation).toEqual(s.frame.translation);
  });
});

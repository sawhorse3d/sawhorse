import { describe, expect, it } from "vitest";
import { check, emptyRoom, type Cab, type Room, type Run } from "../../plugins/room-layout/room.js";

// What the check's findings offer as a one-click fix (the panel turns each into a button).

const IN = 0.0254;
const fmt = (m: number) => `${Math.round((m / IN) * 1000) / 1000}`;
function room(): Room {
  const r = emptyRoom(false);
  r.walls.pts = [[0, 0], [144 * IN, 0], [144 * IN, 120 * IN], [0, 120 * IN]];
  r.walls.closed = true;
  return r;
}
const run = (id: string, from: number, to: number): Run => ({ id, wall: 0, from: from * IN, to: to * IN, kind: "base", depth: 24 * IN, height: 34.5 * IN, bottom: 0 });
const box = { min: [0, -0.75 * IN, 0] as [number, number, number], max: [24 * IN, 23.25 * IN, 34.5 * IN] as [number, number, number] };

describe("findings with a button", () => {
  it("a cabinet with its front to the wall: Place it, on that cabinet", () => {
    const rm = room();
    rm.runs = [run("A", 0, 100)];
    // Not turned at all: the model's own axes put its front at the wall, its back toward the room.
    const turned: Cab = { id: 7, name: "Base 7", ...box, world: { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [10 * IN, 0, 0] } };
    const f = check(rm, [turned], fmt).find((x) => /not square/.test(x.text));
    expect(f?.fix).toEqual({ kind: "place", cab: 7 });
  });

  it("a cabinet in a wall: Place it, on that cabinet", () => {
    const rm = room();
    const c: Cab = { id: 3, name: "Base 3", ...box, world: { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [10 * IN, -2 * IN, 0] } };
    const f = check(rm, [c], fmt).find((x) => /is in wall 1/.test(x.text));
    expect(f?.fix).toEqual({ kind: "place", cab: 3 });
  });

  it("a cabinet in a half wall: Place it", () => {
    const rm = room();
    rm.halves = [{ id: 1, a: [72 * IN, 0], b: [72 * IN, 60 * IN], thickness: 4.5 * IN, height: 34.5 * IN }];
    const c: Cab = { id: 4, name: "Base 4", ...box, world: { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [68 * IN, 20 * IN, 0] } };
    const f = check(rm, [c], fmt).find((x) => /stands in half wall H1/.test(x.text));
    expect(f?.fix).toEqual({ kind: "place", cab: 4 });
  });

  it("a run past its wall's end: Change run, on that run", () => {
    const rm = room();
    rm.runs = [run("A", 100, 160)];
    const f = check(rm, [], fmt).find((x) => /runs past the end of wall 1/.test(x.text));
    expect(f?.fix).toEqual({ kind: "change", run: "A" });
  });

  it("a run across a door or a walkway: Stop it there, and the button says which", () => {
    const rm = room();
    rm.runs = [run("A", 0, 100)];
    rm.openings = [{ id: 1, wall: 0, from: 40 * IN, to: 76 * IN, kind: "walkway", sill: 0, head: 80 * IN }];
    expect(check(rm, [], fmt).find((x) => /crosses the walkway/.test(x.text))?.fix).toEqual({ kind: "shorten", run: "A", what: "walkway" });
    rm.openings[0].kind = "door";
    expect(check(rm, [], fmt).find((x) => /crosses the door/.test(x.text))?.fix).toEqual({ kind: "shorten", run: "A", what: "door" });
  });
});

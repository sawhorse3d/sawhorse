import { describe, expect, it } from "vitest";
import { check, emptyRoom, frameOnRun, type Cab, type FrameBox, type Room, type Run } from "../../plugins/room-layout/room.js";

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

  it("a cabinet off the floor: Put it on the floor, on that cabinet; with its frame, both", () => {
    const rm = room();
    const A = run("A", 0, 100);
    rm.runs = [A];
    const at = (id: number, z: number): Cab => ({ id, name: `Base ${id}`, ...box, world: frameOnRun(rm, A, box, 0, z * IN, 0) });
    const frameAt = (z: number): FrameBox => {
      const b = { min: [0, 0, 0] as [number, number, number], max: [24 * IN, 22 * IN, 3.5 * IN] as [number, number, number] };
      return { id: 9, name: "Base frame 9", ...b, world: frameOnRun(rm, A, b, 0, z * IN, 0) };
    };
    // Floating alone, 0.95 in up (the Mate tool used to do this).
    const alone = check(rm, [at(1, 0.95)], fmt).filter((x) => x.fix?.kind === "floor");
    expect(alone).toHaveLength(1);
    expect(alone[0].text).toBe("Base 1 is 0.95 above the floor.");
    expect(alone[0].tone).toBe("error");
    expect(alone[0].fix).toEqual({ kind: "floor", cab: 1 });
    // Below the floor.
    expect(check(rm, [at(2, -0.3)], fmt).find((x) => x.fix?.kind === "floor")?.text).toBe("Base 2 is 0.3 below the floor.");
    // On a frame that floats with it: both come down.
    const pair = check(rm, [at(3, 4.45)], fmt, null, [frameAt(0.95)]).find((x) => x.fix?.kind === "floor");
    expect(pair?.text).toBe("Base 3 and its base frame are 0.95 above the floor.");
    expect(pair?.fix).toEqual({ kind: "floor", cab: 3 });
    // Hanging over a frame on the floor: onto the frame.
    const over = check(rm, [at(4, 0.95)], fmt, null, [frameAt(0)]).find((x) => x.fix?.kind === "floor");
    expect(over?.text).toBe("Base 4 is 2.55 below its base frame's top.");
    expect(over?.fix).toEqual({ kind: "floor", cab: 4, what: "frame" });
    // On the floor, and on its frame on the floor: nothing to fix.
    expect(check(rm, [at(5, 0)], fmt).some((x) => x.fix?.kind === "floor")).toBe(false);
    expect(check(rm, [at(6, 3.5)], fmt, null, [frameAt(0)]).some((x) => x.fix?.kind === "floor")).toBe(false);
  });
});

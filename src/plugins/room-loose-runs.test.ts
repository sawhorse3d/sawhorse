import { describe, expect, it } from "vitest";
import { emptyRoom, frameOnRun, looseRuns, membership, type Cab, type Room, type Run, type V3 } from "../../plugins/room-layout/room.js";

// Cabinets standing against a wall with no run are put on runs as the row stands (room.js looseRuns).

const IN = 0.0254;
const inch = (m: number) => Math.round((m / IN) * 1e4) / 1e4 + 0;
const fmt = (m: number) => `${inch(m)} in`;
type Box = { min: V3; max: V3 };
const box = (w: number, d = 23.25, h = 34.5): Box => ({ min: [0, 0, 0], max: [w * IN, d * IN, h * IN] });
const run = (id: string, wall: number | string, from: number, to: number, kind: Run["kind"] = "base", bottom = 0): Run => ({ id, wall, from: from * IN, to: to * IN, kind, depth: 24 * IN, height: (kind === "tall" ? 84 : kind === "wall" ? 30 : 34.5) * IN, bottom: bottom * IN });
function room(): Room {
  const r = emptyRoom(false);
  r.walls.pts = [[0, 0], [144 * IN, 0], [144 * IN, 120 * IN], [0, 120 * IN]];
  r.walls.closed = true;
  return r;
}
/** A cabinet with its back on wall `wall`, from `s0` inches along the wall (from the wall's first point), `z` inches up: placed through a run made for it. */
function against(rm: Room, id: number, name: string, b: Box, wall: number, s0: number, z = 0): Cab {
  const w = inch(b.max[0] - b.min[0]);
  const r = run("ZZ", wall, s0, s0 + w);
  return { id, name, ...b, world: frameOnRun(rm, r, b, 0, z * IN, 0) };
}

describe("cabinets against a wall with no run are put on runs as the row stands", () => {
  it("a pantry, a drawer base, and one past the wall's end: a tall run, a base run, and the third left with its number", () => {
    const rm = room();
    const p = against(rm, 1, "Pantry 32", box(24, 23.25, 84), 0, 62);
    const d1 = against(rm, 2, "Drawer base 33", box(28), 0, 86);
    const d2 = against(rm, 3, "Drawer base 34", box(32), 0, 114);
    const x = looseRuns(rm, [p, d1, d2], fmt);
    expect(x.made.map((r) => [r.id, r.kind, inch(r.from), inch(r.to)])).toEqual([["A", "tall", 62, 86], ["B", "base", 86, 114]]);
    expect(x.on).toEqual([1, 2]);
    expect(x.left).toEqual([{ cab: 3, text: "Drawer base 34 ends 2 in past the end of wall 1: make it narrower, or move the row." }]);
    const m = membership(x.room, [p, d1, d2]);
    expect(m.loose.map((c) => c.id)).toEqual([3]);
  });

  it("a gap starts another run, a run of its kind that the row touches is lengthened, and a walkway is said with its number", () => {
    const rm = room();
    rm.runs = [run("A", 0, 0, 24)];
    rm.openings = [{ id: 1, wall: 0, from: 100 * IN, to: 130 * IN, kind: "walkway", sill: 0, head: 80 * IN }];
    const a = against(rm, 1, "Base 1", box(24), 0, 24);
    const b = against(rm, 2, "Base 2", box(24), 0, 60);
    const c = against(rm, 3, "Trash 3", box(18), 0, 86.5);
    const x = looseRuns(rm, [a, b, c], fmt);
    expect(x.made.map((r) => [r.id, inch(r.from), inch(r.to)])).toEqual([["A", 0, 48], ["B", 60, 84]]);
    expect(x.left).toEqual([{ cab: 3, text: "Trash 3 stands 4.5 in into the walkway on wall 1: move it (Place)." }]);
  });
});


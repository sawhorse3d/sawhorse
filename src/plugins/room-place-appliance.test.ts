import { describe, expect, it } from "vitest";
import { placeAppliance, standIn } from "../../plugins/room-layout/appliances.js";
import { spotFor } from "../../plugins/room-layout/placespot.js";
import { caughtLine } from "../../plugins/room-layout/snap.js";
import { at, emptyRoom, face, frameOnRun, IDENTITY, standingOn, whyNot, type Cab, type Room, type Run, type V3 } from "../../plugins/room-layout/room.js";

// An appliance is carried by Place as a cabinet is: its stand-in, the run made or lengthened for it, and its move.

const IN = 0.0254;
const inch = (m: number) => Math.round((m / IN) * 1e4) / 1e4 + 0;
type Box = { min: V3; max: V3 };
const box = (w: number, d = 23.25, h = 34.5): Box => ({ min: [0, 0, 0], max: [w * IN, d * IN, h * IN] });
const run = (id: string, wall: number | string, from: number, to: number, kind: Run["kind"] = "base", bottom = 0): Run => ({ id, wall, from: from * IN, to: to * IN, kind, depth: 24 * IN, height: (kind === "tall" ? 84 : kind === "wall" ? 30 : 34.5) * IN, bottom: bottom * IN });
function room(): Room {
  const r = emptyRoom(false);
  r.walls.pts = [[0, 0], [144 * IN, 0], [144 * IN, 120 * IN], [0, 120 * IN]];
  r.walls.closed = true;
  return r;
}
const on = (rm: Room, wall: number, s: number, d = 2) => at(face(rm, wall), s * IN, d * IN);
const ctx = (rm: Room) => ({ room: rm, frames: [], reach: 12 * IN, grid: 0, near: 2 * IN, hangAt: 54 * IN });

describe("an appliance is carried as a cabinet is", () => {
  it("its stand-in is as wide as it and its sides, and goes on its kind of run", () => {
    const rm = room();
    const f = standIn(rm, { kind: "refrigerator" })!;
    expect([inch(f.max[0]), inch(f.max[1]), inch(f.max[2])]).toEqual([37, 29, 71]);
    expect(f.kind).toBe("tall");
    expect(standIn(rm, { kind: "range" })!.kind).toBe("base");
    expect(standIn(rm, { kind: "range", id: 4 })).toBeNull();
  });

  it("a range against a wall with no run: a base run is made for it; a refrigerator beside a pantry lengthens the pantry's run", () => {
    const rm = room();
    const range = standIn(rm, { kind: "range" })!;
    const s = spotFor(ctx(rm), on(rm, 0, 60), range, [])!;
    expect(s.ok && s.made).toBe(true);
    const put = placeAppliance(rm, [], { kind: "range" }, s.run, s.t);
    if ("error" in put) throw new Error(put.error);
    expect(put.room.runs.map((r) => [r.id, r.kind, inch(r.to - r.from)])).toEqual([["A", "base", 30]]);
    expect(put.appliance).toMatchObject({ kind: "range", run: "A", at: 0 });

    const A = run("A", 0, 0, 24, "tall");
    const rm2 = { ...room(), runs: [A] };
    const pantry: Cab = { id: 1, name: "A1 · Pantry 1", ...box(24, 23.25, 84), world: frameOnRun(rm2, A, box(24, 23.25, 84), 0, 0, 0) };
    const fridge = standIn(rm2, { kind: "refrigerator" })!;
    const s2 = spotFor(ctx(rm2), on(rm2, 0, 43), fridge, [pantry])!;
    expect(s2.ok).toBe(true);
    expect(caughtLine(s2.caught)).toBe("Against Pantry 1.");
    const put2 = placeAppliance(rm2, [pantry], { kind: "refrigerator" }, s2.run, s2.t);
    if ("error" in put2) throw new Error(put2.error);
    expect(put2.room.runs.map((r) => [r.id, inch(r.from), inch(r.to)])).toEqual([["A", 0, 61]]);
    // Its box stands its 1/2 in side clearance off the pantry: 24 1/2 to 60 1/2 along the wall.
    const space = standingOn(put2.room, 0, []).map((o) => [inch(o.s0), inch(o.s1)]);
    expect(space).toEqual([[24, 61]]);
  });

  it("nothing is put in the space an appliance needs, and moving the appliance takes its emptied run with it", () => {
    const rm = room();
    const A = run("A", 0, 40, 77, "tall");
    const put = placeAppliance({ ...rm, runs: [A] }, [], { kind: "refrigerator" }, A, 0);
    if ("error" in put) throw new Error(put.error);
    const c: Cab = { id: 2, name: "Base 2", ...box(24), world: IDENTITY };
    const B = run("B", 0, 30, 54);
    expect(whyNot(put.room, B, { ...c, world: frameOnRun(put.room, B, c, 0, 0, 0) }, [])).toBe("in the space refrigerator needs");
    // Moved to wall 2: run A had nothing else on it.
    const moved = placeAppliance(put.room, [], { kind: "refrigerator", id: put.appliance.id }, run("C", 1, 10, 47, "tall"), 0);
    if ("error" in moved) throw new Error(moved.error);
    expect(moved.room.runs.map((r) => r.id)).toEqual(["C"]);
    expect(moved.room.appliances).toHaveLength(1);
    expect(moved.room.appliances![0]).toMatchObject({ id: put.appliance.id, run: "C" });
  });
});

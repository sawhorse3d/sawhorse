import { describe, expect, it } from "vitest";
import { spotFor } from "../../plugins/room-layout/placespot.js";
import { caughtLine } from "../../plugins/room-layout/snap.js";
import { alongRun, at, emptyRoom, face, frameOnRun, IDENTITY, membership, sideCatches, standingOn, startOn, withRun, type Cab, type Room, type Run, type V3 } from "../../plugins/room-layout/room.js";

// Place with no run to draw first: an upper standing low hangs at the uppers' bottom, sides catch what stands on the wall, and a
// run is lengthened to hold what is put past its end.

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
/** A cabinet with its back on wall `wall`, from `s0` inches along the wall (from the wall's first point), `z` inches up: placed through a run made for it. */
function against(rm: Room, id: number, name: string, b: Box, wall: number, s0: number, z = 0): Cab {
  const w = inch(b.max[0] - b.min[0]);
  const r = run("ZZ", wall, s0, s0 + w);
  return { id, name, ...b, world: frameOnRun(rm, r, b, 0, z * IN, 0) };
}
const ends = (rm: Room, wall: number, c: Cab) => standingOn(rm, wall, [c]).map((o) => [inch(o.s0), inch(o.s1)])[0];
const on = (rm: Room, wall: number, s: number, d = 2) => at(face(rm, wall), s * IN, d * IN);
const ctx = (rm: Room) => ({ room: rm, frames: [], reach: 12 * IN, grid: 0, near: 2 * IN, hangAt: 54 * IN });
const loose = (b: Box, id = 9, name = "Wall 9"): Cab => ({ id, name, ...b, world: { ...IDENTITY, translation: [60 * IN, 60 * IN, 3.5 * IN] } });

describe("an upper standing low", () => {
  it("hangs at the uppers' bottom in the run it starts, over a base cabinet, in line with its sides", () => {
    const rm = room();
    const base = against(rm, 1, "Drawer base 1", box(28), 0, 40);
    expect(ends(rm, 0, base)).toEqual([40, 68]);
    const upper = loose(box(28, 12.75, 38));
    const s = spotFor(ctx(rm), on(rm, 0, 55), upper, [base, upper])!;
    expect(s.ok).toBe(true);
    expect(s.made).toBe(true);
    expect(s.run.kind).toBe("wall");
    expect(inch(s.run.bottom)).toBe(54);
    expect([inch(s.run.from), inch(s.run.to)]).toEqual([40, 68]);
    expect(inch(alongRun(rm, s.run, { ...upper, world: s.frame }).z0)).toBe(54);
    expect(caughtLine(s.caught)).toBe("In line with Drawer base 1.");
  });

  it("without the uppers' bottom it is where it stood, in the base cabinet: refused, as before", () => {
    const rm = room();
    const base = against(rm, 1, "Drawer base 1", box(28), 0, 40);
    const upper = loose(box(28, 12.75, 38));
    const s = spotFor({ ...ctx(rm), hangAt: undefined }, on(rm, 0, 55), upper, [base, upper])!;
    expect(s.ok).toBe(false);
    expect(s.why).toBe("in Drawer base 1");
  });

  it("one that hangs already keeps its height", () => {
    const rm = room();
    const upper: Cab = { ...loose(box(28, 12.75, 30)), world: { ...IDENTITY, translation: [60 * IN, 60 * IN, 60 * IN] } };
    expect(inch(startOn(rm, upper, on(rm, 0, 55), 12 * IN, 0, 2 * IN, { hangAt: 54 * IN })!.run.bottom)).toBe(60);
  });
});


describe("sides catch what stands on the wall", () => {
  it("a base cabinet goes against the side of a cabinet that is on no run", () => {
    const rm = room();
    const pantry = against(rm, 1, "Pantry 1", box(24, 23.25, 84), 0, 30);
    const c: Cab = { id: 2, name: "Base 2", ...box(24), world: IDENTITY };
    const h = startOn(rm, c, on(rm, 0, 67), 12 * IN, 0, 2 * IN, { cabs: [pantry, c] })!;
    expect([inch(h.run.from), inch(h.run.to)]).toEqual([54, 78]);
    expect(caughtLine(h.caught)).toBe("Against Pantry 1.");
    expect(h.why).toBe("");
  });

  it("at its own height a side is caught against, never in line; at another height either side lines up", () => {
    const stood = [{ s0: 1, s1: 2, z0: 0, z1: 0.9, name: "Base 1" }];
    expect(sideCatches(stood, 0, 0.9)).toEqual({ low: [{ s: 2, caught: { kind: "cabinet", name: "Base 1" } }], high: [{ s: 1, caught: { kind: "cabinet", name: "Base 1" } }] });
    const up = sideCatches(stood, 1.4, 2.2);
    expect(up.low.map((x) => x.s)).toEqual([1, 2]);
    expect(up.high.map((x) => x.caught.kind)).toEqual(["inLine", "inLine"]);
  });
});


describe("a run grows to hold what is put past its end", () => {
  it("over the run but sticking out past its end: the run is lengthened, not refused", () => {
    const rm = room();
    const A = run("A", 0, 0, 24, "tall");
    rm.runs = [A];
    const pantry: Cab = { id: 1, name: "A1 · Pantry 1", ...box(24, 23.25, 84), world: frameOnRun(rm, A, box(24, 23.25, 84), 0, 0, 0) };
    const next: Cab = { id: 2, name: "Pantry 2", ...box(24, 23.25, 84), world: IDENTITY };
    const s = spotFor(ctx(rm), on(rm, 0, 35), next, [pantry, next])!;
    expect(s.ok).toBe(true);
    expect(s.made).toBe(true);
    expect(s.run.id).toBe("A");
    expect([inch(s.run.from), inch(s.run.to)]).toEqual([0, 48]);
    // Both stand on the lengthened run, side by side.
    const after = withRun(rm, s.run);
    expect((membership(after, [pantry, { ...next, world: s.frame }]).byRun.get("A") ?? []).map((m) => m.cab.id).sort()).toEqual([1, 2]);
  });

  it("withRun keeps a run's appliances where they stand when its left end moves", () => {
    const rm = room();
    const A = run("A", 0, 40, 80, "tall");
    const fridge = { id: 1, kind: "refrigerator" as const, name: "Refrigerator", run: "A", at: 0.5 * IN, width: 36 * IN, height: 70 * IN, depth: 29 * IN, bottom: 0, clear: { left: 0.5 * IN, right: 0.5 * IN, above: 1 * IN }, counter: "stop" as const, opens: "front" as const };
    const placed: Room = { ...rm, runs: [A], appliances: [fridge] };
    const before = standingOn(placed, 0, []).map((o) => [inch(o.s0), inch(o.s1)]);
    expect(before).toHaveLength(1);
    for (const longer of [{ ...A, from: 20 * IN }, { ...A, to: 100 * IN }]) expect(standingOn(withRun(placed, longer), 0, []).map((o) => [inch(o.s0), inch(o.s1)])).toEqual(before);
  });
});


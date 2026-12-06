import { describe, expect, it } from "vitest";
import { emptyRoom, face, frameOnRun, project, tops, type Cab, type Room, type Run } from "../../plugins/room-layout/room.js";

// The owner's pantry: a tall cabinet on a base run's wall, on its base frame. The countertop stops at it and does not rise to it.

const IN = 0.0254;
const inch = (m: number) => Math.round((m / IN) * 1e6) / 1e6;

function room(): Room {
  const r = emptyRoom(false);
  r.walls.pts = [[0, 0], [139 * IN, 0], [139 * IN, 120 * IN], [0, 120 * IN]];
  r.walls.closed = true;
  r.runs = [{ id: "A", wall: 0, from: 0, to: 139 * IN, kind: "base", depth: 24 * IN, height: 36 * IN, bottom: 0 } as Run];
  return r;
}

describe("a tall cabinet on a base run", () => {
  const rm = room();
  const run = rm.runs[0];
  const pantry: Cab = { id: 16, name: "Pantry 16", min: [0, 0, 0], max: [24 * IN, 23.25 * IN, 93 * IN], world: frameOnRun(rm, run, { min: [0, 0, 0], max: [24 * IN, 23.25 * IN, 93 * IN] }, 36 * IN, 3.5 * IN) };
  const frame: Cab = { id: 22, name: "Base frame 1", min: [0, 0, 0], max: [24 * IN, 23.25 * IN, 3.5 * IN], world: frameOnRun(rm, run, { min: [0, 0, 0], max: [24 * IN, 23.25 * IN, 3.5 * IN] }, 36 * IN, 0) };

  it("stops the countertop at it: two pieces, either side, at the run's height", () => {
    const t = tops(rm, [pantry, frame]);
    expect(t.map((x) => x.name)).toEqual(["Top A", "Top A (2)"]);
    for (const x of t) expect(inch(x.z0)).toBeCloseTo(36, 3);
    // Wall 0 runs from its right end: the pantry, 36 to 60 in from the run's left, stands at 79 to 103 along the wall.
    const along = t.map((x) => x.poly.map((p) => inch(project(face(rm, 0), p).s)));
    expect(Math.min(...along[0])).toBeCloseTo(0, 3);
    expect(Math.max(...along[0])).toBeCloseTo(79, 3);
    expect(Math.min(...along[1])).toBeCloseTo(103, 3);
    expect(Math.max(...along[1])).toBeCloseTo(139, 3);
  });

  it("is one top, as wide as the run, with no cabinet on it but the pantry (a frame does not make it higher)", () => {
    const t = tops(rm, [pantry]);
    expect(t.length).toBe(2);
    for (const x of t) expect(inch(x.z0)).toBeCloseTo(36, 3);
  });

  it("is unchanged for a base run with no tall cabinet on it", () => {
    const base: Cab = { id: 30, name: "Base 1", min: [0, 0, 0], max: [24 * IN, 23.25 * IN, 34.5 * IN], world: frameOnRun(rm, run, { min: [0, 0, 0], max: [24 * IN, 23.25 * IN, 34.5 * IN] }, 0, 0) };
    const t = tops(rm, [base]);
    expect(t.length).toBe(1);
    expect(inch(t[0].z0)).toBeCloseTo(34.5, 3);
  });
});

describe("the owner's wall: pantry, fridge, pantry, then base cabinets on one base run", () => {
  const rm = room();
  const run = rm.runs[0];
  const at = (box: { min: [number, number, number]; max: [number, number, number] }, t: number, z: number): Cab => ({ id: 0, name: "", ...box, world: frameOnRun(rm, run, box, t * IN, z * IN) });
  const pantry = () => ({ min: [0, 0, 0] as [number, number, number], max: [24 * IN, 23.25 * IN, 93 * IN] as [number, number, number] });
  const frame = { min: [0, 0, 0] as [number, number, number], max: [24 * IN, 23.25 * IN, 3.5 * IN] as [number, number, number] };
  const fridge = { min: [0, 0, 0] as [number, number, number], max: [36 * IN, 24 * IN, 84 * IN] as [number, number, number] };
  const base = { min: [0, 0, 0] as [number, number, number], max: [55 * IN, 23.25 * IN, 34.5 * IN] as [number, number, number] };
  const cabs: Cab[] = [
    { ...at(pantry(), 0, 3.5), id: 1, name: "Pantry 1" },
    { ...at(frame, 0, 0), id: 2, name: "Frame 1" },
    { ...at(fridge, 24, 0), id: 3, name: "Fridge" },
    { ...at(pantry(), 60, 3.5), id: 4, name: "Pantry 2" },
    { ...at(frame, 60, 0), id: 5, name: "Frame 2" },
    { ...at(base, 84, 0), id: 6, name: "Base 1" },
  ];

  it("the countertop runs only over the base cabinets: it stops at each pantry and at the fridge", () => {
    const t = tops(rm, cabs);
    expect(t.map((x) => x.name)).toEqual(["Top A"]);
    expect(inch(t[0].z0)).toBeCloseTo(34.5, 3);
    // Wall 0 runs from its right end: the base cabinets, 84 to 139 along the run, are 0 to 55 along the wall.
    const along = t[0].poly.map((p) => inch(project(face(rm, 0), p).s));
    expect(Math.min(...along)).toBeCloseTo(0, 3);
    expect(Math.max(...along)).toBeCloseTo(55, 3);
  });
});

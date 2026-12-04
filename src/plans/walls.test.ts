import { describe, expect, it } from "vitest";
import { emptyRoom, type Opening } from "../../plugins/room-layout/room.js";
import { base, IN, kitchen, run } from "../review/kitchen.testkit";
import { elevation } from "./elevation";
import { factsOf } from "./facts";
import { lengths } from "./units";
import { installPlan, type WallPlan } from "./walls";
import { blindPreset, lKitchen } from "./sample.testkit";

const plan = (input: ReturnType<typeof kitchen>) => installPlan(input, factsOf(input));
const near = (a: number, inches: number) => expect(a / IN).toBeCloseTo(inches, 9);

/** A 12 x 12 ft room, wall 0 144 in long, drawn anticlockwise (its left end, facing it, is its far x) or clockwise. */
function roomWith(clockwise: boolean) {
  const r = emptyRoom(false);
  r.walls.pts = clockwise ? [[0, 0], [0, 144 * IN], [144 * IN, 144 * IN], [144 * IN, 0]] : [[0, 0], [144 * IN, 0], [144 * IN, 144 * IN], [0, 144 * IN]];
  r.walls.closed = true;
  return r;
}

/** Wall 0's run A, 120 in long, ending 24 in short of the wall's left end... in plan A starts 24 in from the left end. */
function wallOf(clockwise: boolean, openings: Opening[] = []) {
  const A = clockwise ? run("A", 0, 24, 144) : run("A", 0, 0, 120);
  const rm = roomWith(clockwise);
  rm.runs = [A];
  rm.openings = openings;
  const input = kitchen(rm, [
    { sizes: base({ name: "Base 1" }), run: A, t: 0 },
    { sizes: base({ name: "Base 2", endRight: "filler", fillerRight: 2 * IN }), run: A, t: 24 * IN },
    { sizes: base({ name: "Base 3", width: 36 * IN, doors: "two" }), run: A, t: 50 * IN },
  ]);
  return plan(input).walls[0];
}

describe("an install plan's wall, in metres", () => {
  const w = wallOf(false);
  const by = (label: string) => w.cabinets.find((c) => c.fact.label === label)!;

  it("has each cabinet at its place along the wall, from the wall's left end", () => {
    expect(w.title).toBe("Wall 1");
    near(w.length, 144);
    near(w.height, 96);
    // The run starts 24 in in from the wall's left end; Base 1 is 24 wide, Base 2 24 wide then its filler, Base 3 36.
    expect([by("A1").x0, by("A1").x1].map((x) => Math.round((x / IN) * 1e6) / 1e6)).toEqual([24, 48]);
    expect([by("A2").x0, by("A2").x1].map((x) => Math.round((x / IN) * 1e6) / 1e6)).toEqual([48, 72]);
    expect([by("A3").x0, by("A3").x1].map((x) => Math.round((x / IN) * 1e6) / 1e6)).toEqual([74, 110]);
    near(by("A1").z0, 0);
    near(by("A1").z1, 34.5);
    near(by("A1").depth, 23.25);
  });

  it("draws a filler beside its cabinet, the cabinet's width plus the filler's", () => {
    const f = by("A2").pieces.find((p) => /filler/i.test(p.label))!;
    near(f.x0, 72);
    near(f.x1, 74);
    expect(by("A2").span.map((x) => Math.round((x / IN) * 1e6) / 1e6)).toEqual([48, 74]);
    expect(by("A2").ends.map((e) => [e.side, e.kind])).toEqual([["right", "filler"]]);
  });

  it("gives the running dimensions: every edge from the wall's left end, and the wall's length last", () => {
    expect(w.dims.map((d) => Math.round((d / IN) * 1e6) / 1e6)).toEqual([24, 48, 72, 74, 110, 144]);
  });

  it("gives the space left over on the run, and its heights", () => {
    expect(w.runs).toHaveLength(1);
    expect(w.runs[0].leftover).toHaveLength(1);
    near(w.runs[0].leftover[0][0], 110);
    near(w.runs[0].leftover[0][1], 144);
    expect(w.levels.map((l) => [l.label, Math.round((l.z / IN) * 1e6) / 1e6])).toEqual([["Floor", 0], ["Top of base cabinets", 34.5], ["Wall height", 96]]);
  });

  it("is the same wall when the room is drawn the other way round: left to right as you face it", () => {
    const m = wallOf(true);
    const a = w.cabinets.map((c) => [c.fact.label, c.x0, c.x1, c.z0, c.z1]);
    const b = m.cabinets.map((c) => [c.fact.label, c.x0, c.x1, c.z0, c.z1]);
    expect(b.map((r) => r[0])).toEqual(a.map((r) => r[0]));
    for (let i = 0; i < a.length; i++) for (let k = 1; k < 5; k++) expect(b[i][k] as number).toBeCloseTo(a[i][k] as number, 9);
    expect(m.dims.map((d) => Math.round((d / IN) * 1e6) / 1e6)).toEqual([24, 48, 72, 74, 110, 144]);
    expect(m.runs[0].leftover[0][0]).toBeCloseTo(w.runs[0].leftover[0][0], 9);
  });

  it("is drawn left to right in the elevation, each cabinet right of the one before", () => {
    for (const ww of [w, wallOf(true)]) {
      const e = elevation(ww, lengths({ units: "frac-in" }), { x: 36, y: 80, w: 720, h: 0 }, 330);
      const xs = ["A1", "A2", "A3"].map((l) => e.shapes.find((s) => s.k === "rect" && s.tag === `cab:${l}`)!);
      const x = xs.map((s) => (s as { x: number }).x);
      expect(x[0]).toBeLessThan(x[1]);
      expect(x[1]).toBeLessThan(x[2]);
      const first = xs[0] as { x: number; w: number };
      expect(first.w / e.scale / IN).toBeCloseTo(24, 6);
    }
  });

  it("places an opening from the wall's left end", () => {
    // A door on wall 0 at 126 to 138 in along the wall's own direction: 6 to 18 in from its left end (facing it) in this room.
    const o = wallOf(false, [{ id: 1, wall: 0, from: 126 * IN, to: 138 * IN, kind: "door", sill: 0, head: 80 * IN }]);
    expect(o.openings).toHaveLength(1);
    near(o.openings[0].x0, 6);
    near(o.openings[0].x1, 18);
    near(o.openings[0].z1, 80);
    expect(o.openings[0].kind).toBe("door");
    // And in the clockwise room, where the wall's direction and the view agree.
    const c = wallOf(true, [{ id: 1, wall: 0, from: 6 * IN, to: 18 * IN, kind: "door", sill: 0, head: 80 * IN }]);
    near(c.openings[0].x0, 6);
    near(c.openings[0].x1, 18);
  });
});

describe("wall cabinets and a blind corner base", () => {
  const input = lKitchen();
  const p = plan(input);
  const wall = p.walls.find((x) => x.key === 0) as WallPlan;

  it("holds a wall cabinet at its height off the floor", () => {
    const c = wall.cabinets.find((x) => x.fact.label === "C1")!;
    near(c.z0, 54);
    near(c.z1, 84);
    expect(c.kind).toBe("wall");
    expect(wall.levels.map((l) => l.label)).toContain("Bottom of wall cabinets");
  });

  it("marks the blind part of a blind corner base: at the corner end, over its blind width", () => {
    const a1 = wall.cabinets.find((x) => x.fact.label === "A1")!;
    expect(a1.blind?.side).toBe("left");
    const B = blindPreset().blindWidth;
    expect(a1.blind!.x1 - a1.blind!.x0).toBeCloseTo(B, 9);
    expect(a1.blind!.x0).toBeCloseTo(a1.x0, 9);
  });

  it("marks the blind part on the right end of a blind-right base, and hatches it", () => {
    const rm = roomWith(false);
    rm.runs = [run("A", 0, 0, 120)];
    const right = { ...blindPreset(), name: "Blind base 1", blind: "right" as const };
    const inp = kitchen(rm, [{ sizes: right, run: rm.runs[0], t: 0 }]);
    const w = plan(inp).walls[0];
    const c = w.cabinets[0];
    expect(c.blind?.side).toBe("right");
    expect(c.blind!.x1).toBeCloseTo(c.x1, 9);
    expect(c.blind!.x1 - c.blind!.x0).toBeCloseTo(blindPreset().blindWidth, 9);
    const e = elevation(w, lengths({ units: "frac-in" }), { x: 36, y: 80, w: 720, h: 0 }, 330);
    const hatch = e.shapes.filter((s) => s.k === "line" && s.tag === "blind:A1") as { x1: number; x2: number }[];
    const X = (m: number) => 36 + m * e.scale;
    expect(hatch.length).toBeGreaterThan(4);
    for (const h of hatch) for (const x of [h.x1, h.x2]) expect(x).toBeGreaterThanOrEqual(X(c.blind!.x0) - 1e-6), expect(x).toBeLessThanOrEqual(X(c.blind!.x1) + 1e-6);
    expect(e.shapes.some((s) => s.k === "text" && s.s === "blind")).toBe(true);
  });

  it("puts the neighbour that stands round the corner on the other wall's run, in the way, not left over", () => {
    const w2 = p.walls.find((x) => x.key === 1) as WallPlan;
    expect(w2.runs[0].blocked.length).toBe(1);
    const b = w2.runs[0].blocked[0];
    const lo = w2.runs[0].leftover;
    for (const [a, c] of lo) expect(c <= b.x0 + 1e-9 || a >= b.x1 - 1e-9).toBe(true);
  });

  it("keeps a cabinet's appliance opening out of the space left over", () => {
    const a3 = wall.cabinets.find((x) => x.fact.label === "A3")!;
    expect(a3.openings).toHaveLength(1);
    near(a3.openings[0].x1 - a3.openings[0].x0, 24);
    // A run 120 long holds 42 + 24 + 18 of cabinets and a 24 in opening: 12 in left.
    const left = wall.runs.find((r) => r.id === "A")!.leftover;
    expect(left).toHaveLength(1);
    near(left[0][1] - left[0][0], 12);
  });
});

describe("a half wall's face", () => {
  it("is its own page-worth: named for the half wall, as high as the half wall", () => {
    const rm = roomWith(false);
    rm.halves = [{ id: 1, a: [48 * IN, 60 * IN], b: [96 * IN, 60 * IN], thickness: 4.5 * IN, height: 34.5 * IN }];
    const R = run("A", "h1a", 0, 48);
    rm.runs = [R];
    const input = kitchen(rm, [{ sizes: base({ name: "Base 1" }), run: R, t: 0 }]);
    const w = plan(input).walls[0];
    expect(w.title).toBe("Half wall H1a");
    near(w.length, 48);
    near(w.height, 34.5);
    expect(w.cabinets[0].fact.label).toBe("A1");
    near(w.cabinets[0].x1 - w.cabinets[0].x0, 24);
  });
});

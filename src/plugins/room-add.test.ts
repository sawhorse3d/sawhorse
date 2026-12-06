import { describe, expect, it } from "vitest";
import { addSpot, alongRun, emptyRoom, frameOnRun, freeAt, frontLine, isPlain, membership, moveTo, runTakes, wrongKind, IDENTITY, type Cab, type Frame, type Room, type Run } from "../../plugins/room-layout/room.js";

// "Add <cabinet> to run A": the first space on the run that fits, its back on the wall, its doors to the room.

const IN = 0.0254;
const D = 23 / 32;
const r6 = (v: number) => Math.round(v * 1e6) / 1e6 + 0;
const inch = (m: number) => r6(m / IN);
const spans = (x: [number, number][]) => x.map(([a, b]) => [a * IN, b * IN] as [number, number]);

describe("freeAt", () => {
  const L = 100 * IN;
  const w = 24 * IN;
  const at = (taken: [number, number][], block: [number, number][] = [], width = w) => {
    const t = freeAt(L, spans(taken), spans(block), width);
    return t == null ? null : inch(t);
  };
  it("is the run's left end for an empty run", () => expect(at([])).toBe(0));
  it("is after the cabinets when they stand from the left end", () => expect(at([[0, 24], [24, 48]])).toBe(48));
  it("is a gap in the middle that fits: the first space that fits wins", () => {
    expect(at([[0, 24], [60, 84]])).toBe(24);
    expect(at([[0, 24], [40, 64]])).toBe(64);
    expect(at([[0, 24], [40, 64]], [], 16 * IN)).toBe(24);
  });
  it("is null for a run too full for it", () => {
    expect(at([[0, 24], [24, 48], [48, 72], [72, 96]])).toBeNull();
    expect(at([[0, 90]], [], 11)).toBeNull();
  });
  it("starts past an obstacle at the corner", () => expect(at([], [[0, 27]])).toBe(27));
  it("skips an obstacle in the middle that would take part of a gap", () => expect(at([[0, 24]], [[30, 40]])).toBe(40));
});

function room(): Room {
  const r = emptyRoom(false);
  r.walls.pts = [[0, 0], [144 * IN, 0], [144 * IN, 120 * IN], [0, 120 * IN]];
  r.walls.closed = true;
  return r;
}
const run = (id: string, wall: number | string, from: number, to: number, depth: number, kind: Run["kind"] = "base"): Run => ({ id, wall, from: from * IN, to: to * IN, kind, depth: depth * IN, height: 34.5 * IN, bottom: kind === "wall" ? 54 * IN : 0 });
const box = (w: number, d: number, h = 34.5) => ({ min: [0, -D * IN, 0] as [number, number, number], max: [w * IN, d * IN, h * IN] as [number, number, number] });
const B24 = box(24, 23.25);
const cabOn = (rm: Room, r: Run, id: number, name: string, b: ReturnType<typeof box>, t: number, back = 0): Cab => ({ id, name, ...b, world: frameOnRun(rm, r, b, t * IN, 0, back * IN) });
/** A loose cabinet in the middle of the room, turned `q` quarters. */
const loose = (id: number, name: string, b: ReturnType<typeof box>, q = 0): Cab => {
  const c = Math.round(Math.cos((q * Math.PI) / 2));
  const s = Math.round(Math.sin((q * Math.PI) / 2));
  return { id, name, ...b, world: { linear: [[c, -s, 0], [s, c, 0], [0, 0, 1]], translation: [60 * IN, 60 * IN, 0] } };
};
/** What the Place tool does to the instance, then the cabinet's frame afterwards (the transform carries the move). */
const after = (c: Cab, frame: Frame): Cab => ({ ...c, world: frame });
void moveTo;
void IDENTITY;

describe("addSpot on a wall run", () => {
  const rm = room();
  const A = run("A", 0, 0, 100, 24);
  rm.runs = [A];

  it("puts a loose cabinet, however it is turned, at the left end of an empty run, back on the wall, doors to the room", () => {
    for (const q of [0, 1, 2, 3]) {
      const c = loose(1, "Base 1", B24, q);
      const s = addSpot(rm, A, c, [c])!;
      expect(s).not.toBeNull();
      const a = alongRun(rm, A, after(c, s.frame));
      expect(inch(a.t0)).toBe(0);
      expect(inch(a.back)).toBe(0);
      expect(inch(a.front)).toBe(23.25 + D);
    }
  });

  it("goes after the run's cabinets, is on the run, and is labelled last", () => {
    const a1 = cabOn(rm, A, 2, "A1 · Base 2", B24, 0);
    const a2 = cabOn(rm, A, 3, "A2 · Base 3", B24, 24);
    const c = loose(1, "Base 1", B24, 1);
    const s = addSpot(rm, A, c, [a1, a2, c])!;
    expect(inch(alongRun(rm, A, after(c, s.frame)).t0)).toBe(48);
    const m = membership(rm, [a1, a2, after(c, s.frame)]);
    expect(m.byRun.get("A")!.map((x) => x.cab.id)).toEqual([2, 3, 1]);
    expect(m.loose).toEqual([]);
  });

  it("takes a gap in the middle that fits, the first one", () => {
    const a1 = cabOn(rm, A, 2, "Base 2", B24, 0);
    const a2 = cabOn(rm, A, 3, "Base 3", B24, 60);
    const c = loose(1, "Base 1", B24);
    expect(inch(alongRun(rm, A, after(c, addSpot(rm, A, c, [a1, a2, c])!.frame)).t0)).toBe(24);
  });

  it("is null for a run too full, and for a cabinet that would stand in another", () => {
    const full = [0, 24, 48, 72].map((t, k) => cabOn(rm, A, 10 + k, `Base ${k}`, B24, t));
    const c = loose(1, "Base 1", B24);
    expect(addSpot(rm, A, c, [...full, c])).toBeNull();
    expect(addSpot(rm, A, c, [...full.slice(0, 3), c])).not.toBeNull();
  });

  it("is null for a kind the run does not take, and for one tilted or scaled", () => {
    const wallBox = { min: [0, -D * IN, 0] as [number, number, number], max: [30 * IN, 11.25 * IN, 30 * IN] as [number, number, number] };
    const w = loose(1, "Wall 1", wallBox);
    expect(runTakes(A, w)).toBe(false);
    expect(addSpot(rm, A, w, [w])).toBeNull();
    const up = run("U", 0, 0, 100, 12, "wall");
    expect(runTakes(up, w)).toBe(true);
    const base = loose(2, "Base 1", B24);
    expect(runTakes(up, base)).toBe(false);
    const tilt = { ...base, world: { linear: [[1, 0, 0], [0, Math.cos(0.2), -Math.sin(0.2)], [0, Math.sin(0.2), Math.cos(0.2)]], translation: [0, 0, 0] as [number, number, number] } };
    expect(isPlain(tilt.world)).toBe(false);
    expect(addSpot(rm, A, tilt, [tilt])).toBeNull();
    const scaled = { ...base, world: { linear: [[2, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 0] as [number, number, number] } };
    expect(isPlain(scaled.world)).toBe(false);
    expect(addSpot(rm, A, scaled, [scaled])).toBeNull();
  });
});

describe("addSpot on an invisible wall", () => {
  // Line at x = 72 in out from wall 1, 80 in; A (24 in) on "h1b" (left end at the wall), B (12 in) on "h1a" (left end the far end).
  const rm = room();
  rm.halves = [{ id: 1, a: [72 * IN, 0], b: [72 * IN, 80 * IN], thickness: 0, height: 34.5 * IN }];
  const A = run("A", "h1b", 0, 75, 24);
  const B = run("B", "h1a", 0, 75, 12);
  rm.runs = [A, B];
  const B12 = box(24, 11.25);
  const DEEP = box(27, 34.5 - D);

  it("puts a deep cabinet on the 12 in run with its front in line with the 12 in cabinets' fronts and its back past the line", () => {
    const b1 = cabOn(rm, B, 2, "Base 2", B12, 0); // s 51 to 75 (B's left end is the far end)
    const c = loose(1, "Base 1", DEEP);
    const s = addSpot(rm, B, c, [b1, c])!;
    expect(s).not.toBeNull();
    const a = alongRun(rm, B, after(c, s.frame));
    expect(a.t0 / IN).toBeCloseTo(24, 9);
    expect(a.front / IN).toBeCloseTo(11.96875, 9);
    expect(a.back / IN).toBeCloseTo(-22.53125, 9);
    expect(frontLine(rm, B, [b1])).toBeCloseTo(11.96875 * IN, 9);
    const m = membership(rm, [b1, after(c, s.frame)]);
    expect(m.byRun.get("B")!.map((x) => x.cab.id)).toEqual([2, 1]);
  });

  it("puts one no deeper than the run back on the line, as the Place tool does", () => {
    const c = loose(1, "Base 1", B12);
    const a = alongRun(rm, B, after(c, addSpot(rm, B, c, [c])!.frame));
    expect(inch(a.back)).toBe(0);
  });

  it("starts the 24 in run's new cabinet past the deep one standing in its way (0 to 27 in)", () => {
    // The deep cabinet at the wall end of B (s 0 to 27): B's t from 48 to 75.
    const b1 = cabOn(rm, B, 2, "Base 2", B12, 0);
    const front = frontLine(rm, B, [b1]);
    const deep = cabOn(rm, B, 3, "Base 3", DEEP, 48, (front - (DEEP.max[1] - DEEP.min[1])) / IN);
    const c = loose(1, "Drawer base 1", B24);
    const s = addSpot(rm, A, c, [b1, deep, c])!;
    expect(s).not.toBeNull();
    expect(inch(alongRun(rm, A, after(c, s.frame)).t0)).toBe(27);
  });
});

describe("wrongKind: Place says why a run does not take a cabinet", () => {
  const rm = emptyRoom(false);
  rm.walls.pts = [[0, 0], [144 * IN, 0], [144 * IN, 120 * IN], [0, 120 * IN]];
  rm.walls.closed = true;
  const uppers: Run = { id: "B", wall: 0, from: 0, to: 60 * IN, kind: "wall", depth: 12 * IN, height: 30 * IN, bottom: 54 * IN };
  const base: Run = { id: "A", wall: 0, from: 0, to: 60 * IN, kind: "base", depth: 24 * IN, height: 34.5 * IN, bottom: 0 };
  const box = (w: number, d: number, h: number, z = 0): Cab => ({ id: 1, name: "Base 1", min: [0, 0, z * IN], max: [w * IN, d * IN, (h + z) * IN], world: IDENTITY });
  it("a base cabinet over an uppers run: one line naming the run's kind and the cabinet's", () => {
    expect(wrongKind(uppers, box(24, 23.25, 34.5))).toBe("Run B is uppers: a base cabinet does not go on it.");
    expect(wrongKind(base, box(24, 23.25, 34.5))).toBe("");
  });
  it("an uppers cabinet over a base run of another height, and a tall one over uppers", () => {
    expect(wrongKind(base, box(30, 12, 30, 54))).toBe("Run A is base: an uppers cabinet does not go on it.");
    expect(wrongKind(uppers, box(30, 12, 30, 54))).toBe("");
    expect(wrongKind(uppers, box(24, 24, 84))).toBe("Run B is uppers: a tall cabinet does not go on it.");
  });
  it("a 12 in deep cabinet as high as the base run's cabinets goes on a base run (a bar-side base)", () => {
    expect(wrongKind(base, box(24, 12, 34.5))).toBe("");
  });
});

import { describe, expect, it } from "vitest";
import { check, emptyRoom, frameOnRun, membership, obstacles, pack, packAround, packHeld, packPlan, type Cab, type Room, type Run, type WallKey } from "../../plugins/room-layout/room.js";

const IN = 0.0254;
const r6 = (v: number) => Math.round(v * 1e6) / 1e6 + 0;
const fmt = (m: number) => `${r6(m / IN)}`;
const inches = (spans: [number, number][]) => spans.map(([a, b]) => [r6(a / IN), r6(b / IN)]);

/** A 12 x 10 ft room, its inside faces drawn anticlockwise from the origin. */
function room(extra: Partial<Room> = {}): Room {
  const r = emptyRoom(false);
  r.walls.pts = [[0, 0], [144 * IN, 0], [144 * IN, 120 * IN], [0, 120 * IN]];
  r.walls.closed = true;
  return { ...r, ...extra };
}
const run = (id: string, wall: WallKey, from: number, to: number, kind: Run["kind"] = "base"): Run => ({ id, wall, from: from * IN, to: to * IN, kind, depth: kind === "wall" ? 12 * IN : 24 * IN, height: kind === "wall" ? 30 * IN : 34.5 * IN, bottom: kind === "wall" ? 54 * IN : 0 });
/** A base cabinet's box: 23 1/4 deep with a 3/4 door in front of y = 0 (24 in from its wall). */
const box = (w: number, d = 23.25, h = 34.5) => ({ min: [0, -0.75 * IN, 0] as [number, number, number], max: [w * IN, d * IN, h * IN] as [number, number, number] });
const cabOn = (rm: Room, r: Run, id: number, name: string, w: number, t: number, b = box(w), z0 = r.bottom): Cab => ({ id, name, ...b, world: frameOnRun(rm, r, b, t * IN, z0) });

/** An L: run A on wall 0 with its right end in the corner at the origin, run B on wall 3 with its
 * left end in the same corner (wall 3 runs from (0, 120) to the corner). A's corner cabinet, 36 wide
 * and 24 deep, stands in B's strip for B's first 24 in. */
function ell(bFrom = 24) {
  const rm = room();
  const a = run("A", 0, 0, 96);
  const b = run("B", 3, bFrom, 120);
  rm.runs = [a, b];
  const a1 = cabOn(rm, a, 1, "A1 · Base 1", 36, 60);
  return { rm, a, b, a1 };
}
const onB = (f: ReturnType<typeof check>) => f.filter((x) => x.text.startsWith("Run B") || x.fix?.run === "B");
const packOf = (f: ReturnType<typeof check>, id: string) => f.filter((x) => x.fix?.kind === "pack" && x.fix.run === id);

describe("obstacles on a run", () => {
  it("is another run's corner cabinet, as a span along the run from its left end", () => {
    const { rm, b, a1 } = ell();
    const b1 = cabOn(rm, b, 2, "B1 · Base 2", 36, 24);
    expect(inches(obstacles(rm, b, [a1, b1], [b1]))).toEqual([[0, 24]]);
    // Seen from run A the other way: B1 is clear of A's strip, so nothing blocks A.
    const a = rm.runs[0];
    expect(obstacles(rm, a, [a1, b1], [a1])).toEqual([]);
  });

  it("leaves out the run's own cabinets, and a run with none has none", () => {
    const { rm, b, a1 } = ell();
    const b1 = cabOn(rm, b, 2, "B1 · Base 2", 36, 24);
    expect(obstacles(rm, b, [b1], [b1])).toEqual([]);
    expect(obstacles(rm, b, [a1, b1], [])).toEqual([]);
  });

  it("does not count a wall cabinet over a base run, but does a tall one", () => {
    const { rm, b } = ell();
    const b1 = cabOn(rm, b, 2, "B1 · Base 2", 36, 0);
    // Hung 54 in up, 12 deep, 24 wide at the corner: over B's first 12 in, above its cabinets.
    const wallRun = run("U", 0, 0, 24, "wall");
    const w = cabOn(rm, wallRun, 3, "Wall 1", 24, 0, { min: [0, -0.75 * IN, 0], max: [24 * IN, 11.25 * IN, 30 * IN] });
    expect(obstacles(rm, b, [w, b1], [b1])).toEqual([]);
    const tall = cabOn(rm, run("T", 0, 0, 24, "tall"), 4, "Tall 1", 24, 0, box(24, 23.25, 84));
    expect(inches(obstacles(rm, b, [tall, b1], [b1]))).toEqual([[0, 24]]);
  });

  it("merges obstacles that touch or overlap, cuts them to the run, and ignores ones off its strip", () => {
    const { rm, b } = ell();
    const b1 = cabOn(rm, b, 2, "B1 · Base 2", 36, 60);
    // Other cabinets (not B's own) standing in B's strip: one hanging 10 in past its left end, two touching.
    const o1 = cabOn(rm, b, 5, "X1", 24, -10);
    const o2 = cabOn(rm, b, 6, "X2", 16, 14);
    const o3 = cabOn(rm, b, 7, "X3", 10, 30);
    expect(inches(obstacles(rm, b, [b1, o1, o2, o3], [b1]))).toEqual([[0, 40]]);
    // A cabinet of run C on the far wall (x = 144) is nowhere near B's strip.
    const far = run("C", 1, 0, 60);
    expect(obstacles(rm, b, [b1, cabOn(rm, far, 8, "C1", 24, 0)], [b1])).toEqual([]);
  });
});

describe("packing around obstacles", () => {
  it("is pack when nothing is in the way", () => {
    const w = [24 * IN, 36 * IN, 30 * IN];
    const p = packAround(96 * IN, w, []);
    expect(p.t).toEqual(pack(96 * IN, w).t);
    expect(r6(p.left / IN)).toBe(6);
    expect(p.fits).toBe(true);
  });

  it("starts a cabinet that would overlap an obstacle at its far edge", () => {
    const blocked: [number, number][] = [[0, 24 * IN], [40 * IN, 50 * IN]];
    const p = packAround(100 * IN, [30 * IN, 30 * IN], blocked);
    // 30 in cannot start at 0 (obstacle to 24), nor at 24 (it would reach 54, into 40..50): it starts at 50.
    expect(p.t.map((v) => r6(v / IN))).toEqual([50, 80]);
    expect(r6(p.end / IN)).toBe(110);
    expect(p.fits).toBe(false);
    // A cabinet that fits before the obstacle stays before it.
    expect(packAround(100 * IN, [10 * IN, 10 * IN], [[24 * IN, 40 * IN]]).t.map((v) => r6(v / IN))).toEqual([0, 10]);
    // Touching is not overlapping.
    expect(packAround(100 * IN, [24 * IN], [[24 * IN, 40 * IN]]).t[0]).toBe(0);
  });

  it("does not fit when the skipping runs past the end", () => {
    const p = packAround(60 * IN, [24 * IN, 24 * IN], [[0, 24 * IN]]);
    expect(p.fits).toBe(false);
    expect(r6((p.end - 60 * IN) / IN)).toBe(12);
  });
});

describe("check: runs that meet in a corner", () => {
  it("run B's first cabinet standing at the obstacle's edge is no gap, and has no Pack", () => {
    const { rm, a1, b } = ell();
    const cabs = [a1, cabOn(rm, b, 2, "B1 · Base 2", 36, 24), cabOn(rm, b, 3, "B2 · Base 3", 36, 60)];
    const f = check(rm, cabs, fmt);
    expect(onB(f)).toEqual([]);
    expect(f.filter((x) => x.tone === "error")).toEqual([]);
    expect(membership(rm, cabs).byRun.get("B")!.map((m) => m.label)).toEqual(["B1", "B2"]);
  });

  it("the same cabinet 4 in further on says where, and Pack moves it to the obstacle's edge", () => {
    const { rm, a1, b } = ell();
    const cabs = [a1, cabOn(rm, b, 2, "B1 · Base 2", 36, 28)];
    const f = onB(check(rm, cabs, fmt));
    expect(f).toEqual([
      { tone: "info", text: "Run B: 4 left over between the corner and B1 (select a cabinet of that row: its checks offer what fills the gap).", fix: { kind: "pack", run: "B" } },
      { tone: "info", text: "Run B: 32 left over at its right end.", fill: { run: "B", a: expect.any(Number), b: expect.any(Number), where: "at its right end" } },
    ]);
    // What Pack does: its start is the obstacle's far edge, not the run's start.
    const list = membership(rm, cabs).byRun.get("B")!;
    const p = packAround(rm.runs[1].to - rm.runs[1].from, list.map((m) => m.t1 - m.t0), obstacles(rm, rm.runs[1], cabs, list.map((m) => m.cab)));
    expect(p.t.map((v) => r6(v / IN))).toEqual([24]);
    expect(p.fits).toBe(true);
  });

  it("a gap between two of B's cabinets next to the obstacle is named by their labels", () => {
    const { rm, a1, b } = ell();
    const f = onB(check(rm, [a1, cabOn(rm, b, 2, "B1 · Base 2", 30, 24), cabOn(rm, b, 3, "B2 · Base 3", 30, 60)], fmt));
    expect(f[0]).toMatchObject({ text: expect.stringContaining("6 left over between B1 and B2"), fix: { kind: "pack", run: "B" } });
  });

  it("a wall cabinet over the corner does not block a base run", () => {
    const { rm, a, b } = ell();
    const wallRun = run("U", 0, 0, 24, "wall");
    rm.runs = [a, b, wallRun];
    const w = cabOn(rm, wallRun, 9, "U1 · Wall 1", 24, 0, { min: [0, -0.75 * IN, 0], max: [24 * IN, 11.25 * IN, 30 * IN] });
    // B's first cabinet right in the corner, under the wall cabinet.
    const b1 = cabOn(rm, b, 2, "B1 · Base 2", 36, 0);
    const f = check(rm, [w, b1], fmt);
    expect(obstacles(rm, b, [w, b1], [b1])).toEqual([]);
    expect(f.filter((x) => x.tone === "error")).toEqual([]);
    expect(onB(f).map((x) => x.text)).toEqual([expect.stringContaining("Run B: 60 left over at its right end")]);
  });

  it("cabinets that no longer fit around the obstacle give the error, counting it, and no Pack", () => {
    // B is 60 long: 48 in of cabinets would fit it, 24 in is taken by A's corner cabinet.
    const { rm, a1, b } = ell(60);
    const cabs = [a1, cabOn(rm, b, 2, "B1 · Base 2", 24, 24), cabOn(rm, b, 3, "B2 · Base 3", 24, 48)];
    const f = check(rm, cabs, fmt);
    expect(f.find((x) => x.tone === "error" && x.text.startsWith("Run B"))?.text).toBe("Run B is 12 short: its cabinets are 48 on 60, 24 of it taken by other cabinets. Make one narrower, or take one off.");
    expect(packOf(f, "B")).toEqual([]);
    expect(onB(f).filter((x) => x.tone === "info")).toEqual([]);
  });

  it("with no corner, a straight run is as before: the same findings, Pack only when it moves something", () => {
    const rm = room();
    const r = run("A", 0, 0, 96);
    rm.runs = [r];
    const packed = [cabOn(rm, r, 1, "A1 · Base 1", 24, 0), cabOn(rm, r, 2, "A2 · Base 2", 36, 24)];
    expect(check(rm, packed, fmt)).toEqual([{ tone: "info", text: "Run A: 36 left over at its right end.", fill: { run: "A", a: expect.closeTo(60 * IN, 9), b: expect.closeTo(96 * IN, 9), where: "at its right end" } }]);
    expect(obstacles(rm, r, packed, packed)).toEqual([]);
    const apart = [packed[0], cabOn(rm, r, 2, "A2 · Base 2", 36, 30)];
    expect(check(rm, apart, fmt).map((x) => [x.text, x.fix?.kind])).toEqual([
      ["Run A: 6 left over between A1 and A2 (select a cabinet of that row: its checks offer what fills the gap).", "pack"],
      ["Run A: 30 left over at its right end.", undefined],
    ]);
    // Leading space: at the left end.
    expect(check(rm, [cabOn(rm, r, 1, "A1 · Base 1", 24, 10)], fmt)[0]).toMatchObject({ text: expect.stringContaining("10 left over at its left end"), fix: { kind: "pack", run: "A" } });
  });
});

/** A real base: 23 1/4 in box and a 23/32 in door in front, so 23.96875 in from its wall. */
const DOOR = 23 / 32;
const FRONT = 23.25 + DOOR;
const real = (w: number) => ({ min: [0, -DOOR * IN, 0] as [number, number, number], max: [w * IN, 23.25 * IN, 34.5 * IN] as [number, number, number] });

describe("real cabinet sizes: a door's 23/32 in is not an obstacle", () => {
  /** Run A's corner cabinet 42 wide, its end in the corner; run B's first cabinet 24 wide and a 2 in
   * filler strip on its near side (26 in of box) standing exactly at A's door face. */
  function blind(bAt = FRONT) {
    const { rm, a, b } = ell();
    const a1 = cabOn(rm, a, 1, "A1 · Base 1", 42, 54, real(42));
    const b1 = cabOn(rm, b, 2, "B1 · Base 2", 26, bAt, real(26));
    const b2 = cabOn(rm, b, 3, "B2 · Base 3", 24, bAt + 26, real(24));
    return { rm, a, b, a1, b1, b2, cabs: [a1, b1, b2] };
  }

  it("B1 is no obstacle on A, A's corner cabinet is one on B from 0 to its door face", () => {
    const { rm, a, b, a1, b1, b2, cabs } = blind();
    expect(obstacles(rm, a, cabs, [a1])).toEqual([]);
    expect(inches(obstacles(rm, b, cabs, [b1, b2]))).toEqual([[0, FRONT]]);
  });

  it("no short error on either run, no gap at the corner, no Pack on B", () => {
    const { rm, cabs } = blind();
    const f = check(rm, cabs, fmt);
    expect(f.filter((x) => x.tone === "error")).toEqual([]);
    expect(f.some((x) => /short|between the corner/.test(x.text))).toBe(false);
    expect(packOf(f, "B")).toEqual([]);
    expect(packOf(f, "A")).toEqual([]);
  });

  it("a cabinet that really stands in the band is an obstacle (and the cabinets are in each other)", () => {
    // B1 half an inch nearer the corner: its box reaches 0.53 in into A's cabinets' band.
    const { rm, a, a1, cabs } = blind(FRONT - 0.53125);
    expect(inches(obstacles(rm, a, cabs, [a1]))).toEqual([[96 - FRONT, 96]]);
    expect(check(rm, cabs, fmt).some((x) => x.tone === "error" && x.text.includes(" overlap: move one"))).toBe(true);
  });
});

describe("Pack never moves a corner cabinet", () => {
  /** An L as `ell()` (A's corner at its right end, held by B's cabinet being in its way), with A2 and A3 on A. */
  it("corner at the right end: the middle gaps close toward it, it stays, the space ends up at the left", () => {
    const { rm, a, b, a1 } = ell();
    const a2 = cabOn(rm, a, 2, "A2 · Base 2", 20, 10);
    const a3 = cabOn(rm, a, 3, "A3 · Base 3", 20, 36);
    const b1 = cabOn(rm, b, 4, "B1 · Base 4", 36, 24);
    const cabs = [a2, a3, a1, b1];
    const by = membership(rm, cabs).byRun;
    const plan = packPlan(rm, a, cabs, by);
    expect(plan.held.has(a1.id)).toBe(true);
    expect(plan.held.has(b1.id)).toBe(false);
    expect(plan.t.map((v) => r6(v / IN))).toEqual([20, 40, 60]);
    expect(plan).toMatchObject({ fits: true, moves: true, anyHeld: true });
    const f = check(rm, cabs, fmt).filter((x) => x.text.startsWith("Run A"));
    expect(f[0]).toMatchObject({ text: expect.stringContaining("10 left over at its left end"), fix: { kind: "pack", run: "A" } });
    expect(f.filter((x) => x.fix)).toHaveLength(1);
  });

  it("nothing to move, or already against the corner: no Pack", () => {
    const { rm, a, b, a1 } = ell();
    const cabs = [cabOn(rm, a, 2, "A2 · Base 2", 20, 40), a1, cabOn(rm, b, 4, "B1 · Base 4", 36, 24)];
    expect(packOf(check(rm, cabs, fmt), "A")).toEqual([]);
    expect(packPlan(rm, a, cabs, membership(rm, cabs).byRun).moves).toBe(false);
  });

  it("corner at the left end: the cabinets pack against its right side, the space is at the right", () => {
    // The L the other way round: A on wall 0 with its left end in the corner (144, 0), B on wall 1 from it.
    const rm = room();
    const a = run("A", 0, 48, 144);
    const b = run("B", 1, 0, 96);
    rm.runs = [a, b];
    const a1 = cabOn(rm, a, 1, "A1 · Base 1", 36, 0);
    const a2 = cabOn(rm, a, 2, "A2 · Base 2", 20, 40);
    const a3 = cabOn(rm, a, 3, "A3 · Base 3", 20, 64);
    const b1 = cabOn(rm, b, 4, "B1 · Base 4", 24, 0);
    const cabs = [a1, a2, a3, b1];
    const plan = packPlan(rm, a, cabs, membership(rm, cabs).byRun);
    expect(plan.held.has(a1.id)).toBe(true);
    expect(plan.t.map((v) => r6(v / IN))).toEqual([0, 36, 56]);
    const f = check(rm, cabs, fmt).filter((x) => x.text.startsWith("Run A"));
    expect(f.map((x) => [x.text.replace(/ \(select a cabinet.*|\.$/, ""), x.fix?.kind])).toEqual([
      ["Run A: 4 left over between A1 and A2", "pack"],
      ["Run A: 4 left over between A2 and A3", undefined],
      ["Run A: 12 left over at its right end", undefined],
    ]);
  });

  it("a held cabinet at both ends: the free ones between pack against the left one", () => {
    const rm = room();
    const a = run("A", 0, 0, 144);
    const b = run("B", 3, 24, 120);
    const c = run("C", 1, 0, 96);
    rm.runs = [a, b, c];
    const a0 = cabOn(rm, a, 10, "A1 · Base 1", 36, 0);
    const a2 = cabOn(rm, a, 12, "A2 · Base 2", 20, 50);
    const a3 = cabOn(rm, a, 13, "A3 · Base 3", 20, 70);
    const a1 = cabOn(rm, a, 11, "A4 · Base 4", 36, 108);
    const b1 = cabOn(rm, b, 14, "B1 · Base 5", 36, 24);
    const c1 = cabOn(rm, c, 15, "C1 · Base 6", 24, 0);
    const cabs = [a0, a1, a2, a3, b1, c1];
    const plan = packPlan(rm, a, cabs, membership(rm, cabs).byRun);
    expect([a0, a1].every((x) => plan.held.has(x.id))).toBe(true);
    expect(plan.t.map((v) => r6(v / IN))).toEqual([0, 36, 56, 108]);
    expect(plan.moves).toBe(true);
  });

  it("a held cabinet sticking out past the run's end is an error with no Pack", () => {
    const { rm, a, b } = ell();
    const a1 = cabOn(rm, a, 1, "A1 · Base 1", 36, 70);
    const cabs = [a1, cabOn(rm, b, 4, "B1 · Base 4", 36, 24)];
    const f = check(rm, cabs, fmt).filter((x) => x.text.includes("A1 sticks out"));
    expect(f).toEqual([{ tone: "error", text: "A1 sticks out past run A's end." }]);
  });

  it("does not fit: no Pack and the amount short; skips an obstacle on the way", () => {
    const p = packHeld(100 * IN, [{ w: 30 * IN, t0: 5 * IN, held: false }, { w: 36 * IN, t0: 20 * IN, held: true }], []);
    expect(p).toMatchObject({ fits: false, moves: true });
    expect(r6(p.short / IN)).toBe(10);
    // Skips an obstacle as it packs toward the held cabinet.
    const q = packHeld(100 * IN, [{ w: 10 * IN, t0: 0, held: false }, { w: 20 * IN, t0: 55 * IN, held: true }], [[45 * IN, 50 * IN]]);
    expect(q.t.map((v) => r6(v / IN))).toEqual([35, 55]);
  });

  it("with none held it is the old pack from the left end", () => {
    const rm = room();
    const r = run("A", 0, 0, 96);
    rm.runs = [r];
    const cabs = [cabOn(rm, r, 1, "A1 · Base 1", 24, 10), cabOn(rm, r, 2, "A2 · Base 2", 36, 50)];
    const plan = packPlan(rm, r, cabs, membership(rm, cabs).byRun);
    expect(plan).toMatchObject({ anyHeld: false, moves: true, fits: true });
    expect(plan.t).toEqual(pack(96 * IN, [24 * IN, 36 * IN]).t);
    expect(r6(plan.left / IN)).toBe(36);
  });
});

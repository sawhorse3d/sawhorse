import { describe, expect, it } from "vitest";
import { alongRun, apply, bareName, cabinetFrame, check, emptyRoom, face, footprint, frameFromParts, frameOnRun, IDENTITY, labelled, membership, moveTo, runOf, type Cab, type Frame, type Room, type Run, type V3 } from "../../plugins/room-layout/room.js";

// A cabinet's true frame, read from its parts. The Cabinet generator builds a cabinet beside (or
// round the corner from) a neighbour directly in model coordinates, already turned, and leaves its
// transform at identity: the room must read the parts, not the transform alone.

const IN = 0.0254;
const r4 = (v: number) => Math.round(v * 1e4) / 1e4 + 0;
type Part = { name: string; min: V3; max: V3 };
const v = (a: number[]) => a.map((n) => n * IN) as V3;

/** A 24 wide, 23 1/4 deep, 34 1/2 high base in its own axes: left side at x = 0, front at y = 0, a door 3/4 proud of it. */
const LOCAL: Part[] = [
  { name: "Left side", min: v([0, 0, 0]), max: v([0.75, 23.25, 34.5]) },
  { name: "Right side", min: v([23.25, 0, 0]), max: v([24, 23.25, 34.5]) },
  { name: "Back", min: v([0.75, 22.5, 0]), max: v([23.25, 23.25, 34.5]) },
  { name: "Bottom", min: v([0.75, 0, 3]), max: v([23.25, 22.5, 3.75]) },
  { name: "Door", min: v([0, -0.75, 0]), max: v([24, 0, 34.5]) },
];
const BOX = { min: v([0, -0.75, 0]), max: v([24, 23.25, 34.5]) };

/** Its parts under a frame: each part's bounds in the model (a quarter turn keeps a box a box). */
function under(f: Frame, parts = LOCAL): Part[] {
  return parts.map((p) => {
    const cs = [0, 1].flatMap((i) => [0, 1].flatMap((j) => [0, 1].map((k) => apply(f, [(i ? p.max : p.min)[0], (j ? p.max : p.min)[1], (k ? p.max : p.min)[2]]))));
    return { name: p.name, min: [0, 1, 2].map((a) => Math.min(...cs.map((c) => c[a]))) as V3, max: [0, 1, 2].map((a) => Math.max(...cs.map((c) => c[a]))) as V3 };
  });
}
const sides = (ps: Part[]) => ({ left: ps.find((p) => p.name === "Left side")!, right: ps.find((p) => p.name === "Right side")!, all: ps });
const turn = (quarters: number, at: V3 = [0, 0, 0]): Frame => {
  const c = Math.round(Math.cos((quarters * Math.PI) / 2));
  const s = Math.round(Math.sin((quarters * Math.PI) / 2));
  return { linear: [[c, -s, 0], [s, c, 0], [0, 0, 1]], translation: at };
};
const close = (a: Frame, b: Frame) => {
  a.linear.forEach((row, r) => row.forEach((n, c) => expect(r4(n), `linear ${r}${c}`).toBe(r4(b.linear[r][c]))));
  a.translation.forEach((n, k) => expect(r4(n), `translation ${k}`).toBe(r4(b.translation[k])));
};

function room(): Room {
  const r = emptyRoom(false);
  r.walls.pts = [[0, 0], [144 * IN, 0], [144 * IN, 120 * IN], [0, 120 * IN]];
  r.walls.closed = true;
  return r;
}
const run = (id: string, wall: number, from: number, to: number): Run => ({ id, wall, from: from * IN, to: to * IN, kind: "base", depth: 24 * IN, height: 34.5 * IN, bottom: 0 });
/** What the room made of a cabinet before: its component's box under its transform alone. */
const asBefore = (id: number, name: string, world: Frame): Cab => ({ id, name, min: BOX.min, max: BOX.max, world });
/** What it makes of it now: the parts read in the model, under the transform. */
/** `box`: the component's box in its own axes, which for a cabinet built in the model's axes under an identity transform is its parts' hull. */
const hull = (ps: Part[]) => ({ min: [0, 1, 2].map((a) => Math.min(...ps.map((p) => p.min[a]))) as V3, max: [0, 1, 2].map((a) => Math.max(...ps.map((p) => p.max[a]))) as V3 });
const asNow = (id: number, name: string, world: Frame, parts: Part[], box = hull(parts)): Cab => ({ id, name, ...cabinetFrame(world, box, sides(parts)) });
const corners = (c: Cab) => footprint(c).corners.map(([x, y]) => `${r4(x)},${r4(y)}`).sort();

describe("frameFromParts", () => {
  it("reads a cabinet in the model's own axes: identity frame, the doors' 3/4 in in front", () => {
    const f = frameFromParts(...(Object.values(sides(LOCAL)) as [Part, Part, Part[]]))!;
    close(f.world, IDENTITY);
    expect(f.min.map((n) => r4(n / IN))).toEqual([0, -0.75, 0]);
    expect(f.max.map((n) => r4(n / IN))).toEqual([24, 23.25, 34.5]);
  });

  it.each([1, 2, 3])("reads a cabinet turned %i quarter turn(s) and moved: the frame is the turn, the box the same", (q) => {
    const T = turn(q, [10 * IN, 7 * IN, 0]);
    const f = frameFromParts(...(Object.values(sides(under(T))) as [Part, Part, Part[]]))!;
    close(f.world, T);
    expect(f.min.map((n) => r4(n / IN))).toEqual([0, -0.75, 0]);
    expect(f.max.map((n) => r4(n / IN))).toEqual([24, 23.25, 34.5]);
  });

  it("takes the direction from the sides' centres at any angle, and the height from the lowest side", () => {
    const a = (30 * Math.PI) / 180;
    const left = { min: v([0, 0, 2]), max: v([1, 1, 3]) };
    const right = { min: v([10 * Math.cos(a), 10 * Math.sin(a), 2]), max: v([10 * Math.cos(a) + 1, 10 * Math.sin(a) + 1, 3]) };
    const f = frameFromParts(left, right, [left, right])!;
    expect(r4(f.world.linear[0][0])).toBe(r4(Math.cos(a)));
    expect(r4(f.world.linear[1][0])).toBe(r4(Math.sin(a)));
    expect(r4(f.world.linear[0][1])).toBe(r4(-Math.sin(a)));
    expect(f.world.translation[2]).toBeCloseTo(2 * IN, 9);
  });

  it("is null for sides that share a centre or stand one above the other, or no parts", () => {
    const b = { min: v([0, 0, 0]), max: v([1, 1, 1]) };
    expect(frameFromParts(b, b, [b])).toBeNull();
    expect(frameFromParts(b, { min: v([0, 0, 5]), max: v([1, 1, 6]) }, [b])).toBeNull();
    expect(frameFromParts(LOCAL[0], LOCAL[1], [])).toBeNull();
  });
});

describe("cabinetFrame", () => {
  it("is the transform and the component's box with no Left side or no Right side (old or other cabinets)", () => {
    const T = turn(1, [IN, 0, 0]);
    for (const parts of [null, undefined, { all: LOCAL }, { left: LOCAL[0], all: LOCAL }, { right: LOCAL[1], all: LOCAL }]) {
      const c = cabinetFrame(T, BOX, parts);
      expect(c.world).toBe(T);
      expect(c.min).toBe(BOX.min);
      expect(c.max).toBe(BOX.max);
    }
  });

  it("keeps the transform and the component's box when the parts agree with it (made apart, then placed)", () => {
    const T = turn(3, [30 * IN, 2 * IN, 0]);
    // The parts as the model lists them: the component's own parts under the transform.
    const c = cabinetFrame(T, BOX, sides(under(T)));
    expect(c.world).toBe(T);
    expect(c.min).toBe(BOX.min);
  });

  it("reads the parts when the transform is identity and the parts are turned", () => {
    const T = turn(1, [30 * IN, 2 * IN, 0]);
    const c = cabinetFrame(IDENTITY, hull(under(T)), sides(under(T)));
    close(c.world, T);
  });

  it.each([0, 1, 2, 3])("leaves out a farmhouse sink drawn in the cabinet, turned %i quarter turn(s)", (q) => {
    const T = turn(q, [30 * IN, 2 * IN, 0]);
    // The component's box reaches the apron, 2 1/4 in in front; the parts without the sink stop at the door.
    const withSink = { min: v([0, -2.25, 0]), max: BOX.max };
    const c = cabinetFrame(T, withSink, { ...sides(under(T)), shown: true });
    expect(c.world).toBe(T);
    expect(c.min.map((n) => r4(n / IN))).toEqual([0, -0.75, 0]);
    expect(c.max.map((n) => r4(n / IN))).toEqual([24, 23.25, 34.5]);
  });

  it("keeps the transform of a cabinet tilted by hand", () => {
    const tilt: Frame = { linear: [[1, 0, 0], [0, Math.cos(0.1), -Math.sin(0.1)], [0, Math.sin(0.1), Math.cos(0.1)]], translation: [0, 0, 0] };
    expect(cabinetFrame(tilt, BOX, sides(under(turn(1)))).world).toBe(tilt);
  });
});

describe("a cabinet whose parts are turned, under an identity transform", () => {
  const rm = room();
  // Run A on wall 0 (y = 0), B on wall 1 (x = 144), C on wall 2 (y = 120), D on wall 3 (x = 0): a cabinet standing on each is turned a quarter more.
  rm.runs = [run("A", 0, 0, 144), run("B", 1, 0, 120), run("C", 2, 0, 144), run("D", 3, 0, 120)];

  it.each([0, 1, 2, 3])("on wall %i: the old reading says it is not on a run; the new one has its run, its label and no complaint", (w) => {
    const r = rm.runs[w];
    const T = frameOnRun(rm, r, BOX, 30 * IN, 0);
    const parts = under(T);
    const before = asBefore(1, "Base 1", IDENTITY);
    const now = asNow(1, "Base 1", IDENTITY, parts);
    if (w > 0) expect(runOf(rm, before), "the old reading").toBeNull();
    // Wherever its frame is put, it stands where the cabinet made right (its box under T) does.
    expect(corners(now)).toEqual(corners(asBefore(2, "x", T)));
    expect(footprint(now).z1).toBeCloseTo(34.5 * IN, 9);
    const on = runOf(rm, now)!;
    expect(on.run.id).toBe(r.id);
    const m = membership(rm, [now]);
    expect(m.loose).toEqual([]);
    expect(labelled(m.byRun.get(r.id)![0].label, "Base 1")).toBe(`${r.id}1 · Base 1`);
    expect(check(rm, [now], (n) => `${r4(n / IN)}`).filter((f) => /square|faces the wall/.test(f.text))).toEqual([]);
    // Its back is on the wall, 30 in along: the doors are further into the room.
    const a = alongRun(rm, r, now);
    expect(r4(a.back / IN)).toBe(0);
    expect(r4(a.front / IN)).toBe(24);
    expect(r4(a.t0 / IN)).toBe(30);
    expect(r4(a.t1 / IN)).toBe(54);
  });

  it.each([0, 1, 2, 3])("Place from a loose cabinet turned %i quarter turn(s): after the move its back is on the wall, its doors face the room, it is on the run", (q) => {
    const r = rm.runs[0];
    const g = face(rm, r.wall);
    const loose = turn(q, [60 * IN, 60 * IN, 0]);
    const parts = under(loose);
    const me = asNow(1, "Base 2", IDENTITY, parts);
    expect(corners(me)).toEqual(corners(asBefore(2, "x", loose)));
    // The Place tool's move: the spot, then the transform that takes the cabinet there (applied to its identity transform).
    const target = frameOnRun(rm, r, me, 12 * IN, 0);
    const delta = moveTo(IDENTITY, me.world, target);
    // After it: the model lists the parts under the move, and the instance carries it as its transform.
    const after = asNow(1, "Base 2", delta, under(delta, parts), hull(parts));
    const a = alongRun(rm, r, after);
    expect(runOf(rm, after)?.run.id).toBe("A");
    expect(r4(a.back / IN)).toBe(0);
    expect(r4(a.t0 / IN)).toBe(12);
    // The old reading (the hull as the box under an identity transform) is what turned the doors to the wall (or sideways).
    const oldCab: Cab = { id: 1, name: "Base 2", ...hull(parts), world: IDENTITY };
    const oldMove = moveTo(IDENTITY, IDENTITY, frameOnRun(rm, r, oldCab, 12 * IN, 0));
    const oldParts = under(oldMove, parts);
    const d0 = (p: Part) => ((p.min[0] + p.max[0]) / 2 - g.a[0]) * g.n[0] + ((p.min[1] + p.max[1]) / 2 - g.a[1]) * g.n[1];
    const faced = d0(oldParts.find((p) => p.name === "Door")!) > d0(oldParts.find((p) => p.name === "Back")!);
    expect(faced, "the old reading faced the room only for the straight cabinet").toBe(q === 0);
    // The doors are further from the wall than the carcass's back.
    const door = under(delta, parts).find((p) => p.name === "Door")!;
    const back = under(delta, parts).find((p) => p.name === "Back")!;
    const dist = (p: Part) => ((p.min[0] + p.max[0]) / 2 - g.a[0]) * g.n[0] + ((p.min[1] + p.max[1]) / 2 - g.a[1]) * g.n[1];
    expect(dist(door)).toBeGreaterThan(dist(back));
    expect(r4(dist(back) / IN)).toBe(0.375); // the back panel's centre, half its 3/4 in from the wall
    expect(r4(dist(door) / IN)).toBe(23.625); // the door's centre: 23 1/4 in carcass and half its 3/4 in
  });
});

describe("the footprint of a read cabinet", () => {
  it("is the same four corners whichever way it was made", () => {
    const T = frameOnRun(room(), run("A", 0, 0, 144), BOX, 30 * IN, 0);
    const now = asNow(1, "Base 1", IDENTITY, under(T));
    const same = asBefore(1, "Base 1", T);
    const key = (c: Cab) => footprint(c).corners.map(([x, y]) => `${r4(x)},${r4(y)}`).sort();
    expect(key(now)).toEqual(key(same));
    expect(bareName("A1 · Base 1")).toBe("Base 1");
  });
});

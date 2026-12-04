import { describe, expect, it } from "vitest";
import { alongRun, check, emptyRoom, frameOnRun, frontLine, footprint, halfFace, halfLines, halfPieces, labelled, lineOf, membership, nearestWall, packPlan, readRoom, runOf, tops, type Cab, type Room, type Run } from "../../plugins/room-layout/room.js";

// An invisible wall: a half wall of no thickness. Base runs back to back on its two faces (24 in and 12 in
// deep), and a deep cabinet on the 12 in run, its front in line with the 12 in cabinets' fronts and its
// back past the line, in the 24 in run's void. 23/32 in doors: a 24 in drawer base is 23 1/4 + 23/32.

const IN = 0.0254;
const D = 23 / 32;
const r6 = (v: number) => Math.round(v * 1e6) / 1e6 + 0;
const inch = (m: number) => r6(m / IN);
const fmt = (m: number) => `${inch(m)}`;

/** A 144 x 120 in room with a line out from wall 1 (y = 0) at x = 72 in, 80 in long, running along +y. Face "h1a" looks toward -x
 * (its left end, facing it, is the line's far end), face "h1b" toward +x (its left end is the wall end). */
function room(thickness = 0): Room {
  const r = emptyRoom(false);
  r.walls.pts = [[0, 0], [144 * IN, 0], [144 * IN, 120 * IN], [0, 120 * IN]];
  r.walls.closed = true;
  r.halves = [{ id: 1, a: [72 * IN, 0], b: [72 * IN, 80 * IN], thickness: thickness * IN, height: 34.5 * IN }];
  return r;
}
const run = (id: string, wall: string, from: number, to: number, depth: number): Run => ({ id, wall, from: from * IN, to: to * IN, kind: "base", depth: depth * IN, height: 34.5 * IN, bottom: 0 });
/** A box in its own axes: the door D in front of y = 0, `d` deep behind it (the back at y = d). */
const box = (w: number, d: number, h = 34.5) => ({ min: [0, -D * IN, 0] as [number, number, number], max: [w * IN, d * IN, h * IN] as [number, number, number] });
const B24 = box(24, 23.25);
const B12 = box(24, 11.25);
/** 27 wide, 34 1/2 in deep in all: the door's 23/32 in and a 33 25/32 in box. */
const DEEP = box(27, 34.5 - D);
const cab = (rm: Room, r: Run, id: number, name: string, b: ReturnType<typeof box>, t: number, back = 0): Cab => ({ id, name, ...b, world: frameOnRun(rm, r, b, t * IN, 0, back * IN) });

/** The owner's peninsula, one way round: the 12 in run on `shallow`, the 24 in on the other face. Both from the wall, 75 in. */
function peninsula(shallow: "h1a" | "h1b") {
  const rm = room();
  const deepFace = shallow;
  const bigFace = shallow === "h1a" ? "h1b" : "h1a";
  rm.runs = [run("A", bigFace, 0, 75, 24), run("B", deepFace, 0, 75, 12)];
  return { rm, A: rm.runs[0], B: rm.runs[1] };
}

describe("an invisible wall", () => {
  it("has two faces on one line and no floor polygon to stand in; a mark is drawn for it", () => {
    const rm = room();
    const h = rm.halves[0];
    const fa = halfFace(h, "a");
    const fb = halfFace(h, "b");
    expect(fa.a).toEqual(fb.a);
    expect(fa.b).toEqual(fb.b);
    expect(fa.n[0]).toBeCloseTo(-fb.n[0], 12);
    expect(fa.n[1]).toBeCloseTo(-fb.n[1], 12);
    expect(halfPieces(rm)).toEqual([]);
    const marks = halfLines(rm);
    expect(marks).toHaveLength(1);
    expect(marks[0].z1).toBeGreaterThan(0);
    expect(lineOf(rm, "h1a")).toBe(h);
    expect(lineOf(rm, "h1b")).toBe(h);
    expect(lineOf(rm, 0)).toBeNull();
    // With a thickness it is a half wall as before.
    const thick = room(4.5);
    expect(halfPieces(thick)).toHaveLength(1);
    expect(halfLines(thick)).toEqual([]);
    expect(lineOf(thick, "h1a")).toBeNull();
  });

  it("is read back from the document with its thickness 0; a negative one is dropped", () => {
    const rm = room();
    rm.runs = [run("A", "h1a", 0, 75, 24)];
    const back = readRoom(JSON.parse(JSON.stringify(rm)));
    expect(back?.halves[0].thickness).toBe(0);
    expect(back?.runs).toHaveLength(1);
    const bad = JSON.parse(JSON.stringify(rm));
    bad.halves[0].thickness = -1;
    expect(readRoom(bad)?.halves).toEqual([]);
  });

  it("is the face a point is on the room side of: either side of the line, whichever is nearer", () => {
    const rm = room();
    expect(nearestWall(rm, [72 * IN - 3 * IN, 20 * IN], 6 * IN)?.wall).toBe("h1a");
    expect(nearestWall(rm, [72 * IN + 3 * IN, 20 * IN], 6 * IN)?.wall).toBe("h1b");
  });
});

describe("cabinets back to back on an invisible wall", () => {
  it("two 24 in cabinets each way are each on their run and not in each other", () => {
    const { rm, A, B } = peninsula("h1a");
    const cabs = [cab(rm, A, 1, "Base 1", B24, 0), cab(rm, A, 2, "Base 2", B24, 24), cab(rm, B, 3, "Base 3", B24, 0), cab(rm, B, 4, "Base 4", B24, 24)];
    const m = membership(rm, cabs);
    expect(m.loose).toEqual([]);
    expect(m.byRun.get("A")!.map((x) => x.cab.id)).toEqual([1, 2]);
    expect(m.byRun.get("B")!.map((x) => x.cab.id)).toEqual([3, 4]);
    expect(check(rm, cabs, fmt).filter((f) => f.tone === "error")).toEqual([]);
    // Their backs meet on the line: x = 72 in for both.
    const fa = footprint(cabs[0]); // run A is on the +x face
    const fb = footprint(cabs[2]);
    expect(inch(Math.min(...fa.corners.map((p) => p[0])))).toBe(72);
    expect(inch(Math.max(...fb.corners.map((p) => p[0])))).toBe(72);
  });

  it("an overlap of the other face's cabinets is still an error", () => {
    const { rm, A, B } = peninsula("h1a");
    const cabs = [cab(rm, A, 1, "Base 1", B24, 0), cab(rm, B, 3, "Base 3", B24, 51)];
    // Base 3 (B's left end is the line's far end: t = 51 is the wall end, s 0 to 24, as Base 1's) pushed 2 in through the line into Base 1: its back passes the line, its front is not in line.
    const pushed = { ...cabs[1], world: frameOnRun(rm, B, B24, 51 * IN, 0, -2 * IN) };
    const errs = check(rm, [cabs[0], pushed], fmt).filter((f) => f.tone === "error");
    expect(errs.some((f) => /in each other/.test(f.text))).toBe(true);
  });
});

describe("a deep cabinet on an invisible wall", () => {
  // The 12 in run on face "h1b" (its left end is the wall end), 12 in cabinets at 27 and 51 in, the deep one at the wall end.
  const setup = () => {
    const { rm, A, B } = peninsula("h1b");
    const b2 = cab(rm, B, 2, "Base 2", B12, 27);
    const b3 = cab(rm, B, 3, "Base 3", B12, 51);
    const front = frontLine(rm, B, [b2, b3]);
    const back = front - (DEEP.max[1] - DEEP.min[1]);
    const deep = cab(rm, B, 1, "Base 1", DEEP, 0, back / IN);
    return { rm, A, B, b2, b3, deep, front, back };
  };

  it("has its front in line with the 12 in cabinets' fronts (11.96875 in) and its back 22.53125 in past the line", () => {
    const { rm, B, front, back, deep } = setup();
    expect(front / IN).toBeCloseTo(11.96875, 9);
    expect(back / IN).toBeCloseTo(-22.53125, 9);
    const a = alongRun(rm, B, deep);
    expect(a.front / IN).toBeCloseTo(11.96875, 9);
    expect(a.back / IN).toBeCloseTo(-22.53125, 9);
    // The run's depth when it has no cabinets yet.
    expect(frontLine(rm, B, [])).toBeCloseTo(12 * IN, 12);
    expect(frontLine(rm, B, [deep])).toBeCloseTo(12 * IN, 12);
  });

  it("is on that run, first from its end, labelled before the others; the others keep their places", () => {
    const { rm, b2, b3, deep } = setup();
    const m = membership(rm, [b3, deep, b2]);
    expect(m.loose).toEqual([]);
    expect(m.byRun.get("B")!.map((x) => `${x.label}:${x.cab.id}`)).toEqual(["B1:1", "B2:2", "B3:3"]);
    expect(labelled("B1", "Base 1")).toBe("B1 · Base 1");
    expect(runOf(rm, deep)?.run.id).toBe("B");
  });

  it("is not on the run when its front is not in line with the fronts (more than 1 1/2 in off)", () => {
    const { rm, B, b2, b3, back } = setup();
    const off = cab(rm, B, 1, "Base 1", DEEP, 0, back / IN + 3);
    expect(membership(rm, [b2, b3, off]).loose.map((c) => c.id)).toEqual([1]);
    const near = cab(rm, B, 1, "Base 1", DEEP, 0, back / IN + 1);
    expect(membership(rm, [b2, b3, near]).loose).toEqual([]);
  });

  it("is not on the other face's run, nor a wall's or a thick half wall's: its back may not pass those", () => {
    const { B, b2, b3, back } = setup();
    // The same cabinet on a half wall with a thickness, its back past the face: on no run.
    const thick = room(4.5);
    thick.runs = [run("B", "h1b", 0, 75, 12)];
    const t2 = cab(thick, thick.runs[0], 2, "Base 2", B12, 27);
    const td = cab(thick, thick.runs[0], 1, "Base 1", DEEP, 0, back / IN);
    expect(membership(thick, [t2, td]).loose.map((c) => c.id)).toEqual([1]);
    void B;
    void b3;
    void b2;
  });

  it("brings no 'deeper than its run', 'in a wall' or 'stands in a half wall' finding, and no error", () => {
    const { rm, b2, b3, deep } = setup();
    const f = check(rm, [deep, b2, b3], fmt);
    expect(f.filter((x) => /deeper than|in wall|stands in/.test(x.text))).toEqual([]);
    expect(f.filter((x) => x.tone === "error")).toEqual([]);
    // A cabinet deeper than its run with its back on the line still warns, as before.
    const plain = cab(rm, rm.runs[1], 5, "Base 5", box(24, 20), 0);
    expect(check(rm, [plain], fmt).some((x) => /deeper than run B/.test(x.text))).toBe(true);
  });

  it("is an error for it to overlap the other face's cabinets", () => {
    const { rm, A, b2, b3, deep } = setup();
    // A's left end is the far end of the line; a 24 in cabinet at the wall end (s from 0 to 24) is where the deep one's back is.
    const hit = cab(rm, A, 9, "Base 9", B24, 75 - 24);
    const errs = check(rm, [deep, b2, b3, hit], fmt).filter((x) => x.tone === "error");
    expect(errs.some((x) => /Base 1 and Base 9 are in each other|Base 9 and Base 1 are in each other/.test(x.text))).toBe(true);
  });

  it("is an obstacle in the 24 in run's way, 0 to 27 in from the wall end; its cabinets pack past it, never into it", () => {
    // The 24 in run on face "h1b" (left end at the wall), the 12 in run on "h1a": the deep cabinet at the wall end stands in the 24 in run's first 27 in.
    const { rm, A, B } = peninsula("h1a");
    const b2 = cab(rm, B, 2, "Base 2", B12, 0);
    const front = frontLine(rm, B, [b2]);
    // B's left end is the far end: the deep one at the wall end is its last, at t = 75 - 27 = 48.
    const deep = cab(rm, B, 1, "Base 1", DEEP, 48, (front - (DEEP.max[1] - DEEP.min[1])) / IN);
    const a1 = cab(rm, A, 3, "Base 3", B24, 30);
    const a2 = cab(rm, A, 4, "Base 4", B24, 54);
    const cabs = [deep, b2, a1, a2];
    const m = membership(rm, cabs);
    expect(m.byRun.get("A")!.map((x) => x.cab.id)).toEqual([3, 4]);
    expect(m.byRun.get("B")!.map((x) => x.cab.id)).toEqual([2, 1]);
    const plan = packPlan(rm, A, cabs, m.byRun);
    expect(plan.block.map(([a, b]) => [inch(a), inch(b)])).toEqual([[0, 27]]);
    expect(plan.t.map(inch)).toEqual([27, 51]);
    expect(plan.held.has(1)).toBe(true);
    expect(plan.held.has(3)).toBe(false);
    expect(plan.fits).toBe(true);
  });

  it("is the same obstacle from the other run's side when the layout is mirrored (the deep one at the 24 in run's far end)", () => {
    const { rm, A, B } = peninsula("h1b");
    const b2 = cab(rm, B, 2, "Base 2", B12, 27);
    const front = frontLine(rm, B, [b2]);
    const deep = cab(rm, B, 1, "Base 1", DEEP, 0, (front - (DEEP.max[1] - DEEP.min[1])) / IN);
    const a1 = cab(rm, A, 3, "Base 3", B24, 0);
    const m = membership(rm, [deep, b2, a1]);
    expect(packPlan(rm, A, [deep, b2, a1], m.byRun).block.map(([a, b]) => [inch(a), inch(b)])).toEqual([[48, 75]]);
  });
});

describe("the countertop over an invisible wall", () => {
  it("is one top from front to front, over runs of different depths", () => {
    const { rm } = peninsula("h1b");
    const t = tops(rm);
    expect(t).toHaveLength(1);
    const xs = t[0].poly.map((p) => inch(p[0]));
    const ys = t[0].poly.map((p) => inch(p[1]));
    // 24 in on face h1a (toward -x) and 12 in on h1b, each and the 1 in overhang, past the line at x = 72.
    expect(Math.min(...xs)).toBe(72 - 25);
    expect(Math.max(...xs)).toBe(72 + 13);
    expect(Math.min(...ys)).toBe(0);
    expect(Math.max(...ys)).toBe(75);
    expect(r6(t[0].z0 / IN)).toBe(34.5);
  });

  it("is the same as before for a half wall with a thickness", () => {
    const rm = room(4.5);
    rm.runs = [run("A", "h1a", 0, 75, 24), run("B", "h1b", 0, 75, 12)];
    const xs = tops(rm)[0].poly.map((p) => inch(p[0]));
    // Each face 2 1/4 in off the centre line, then its depth and the overhang.
    expect(Math.min(...xs)).toBe(72 - 2.25 - 25);
    expect(Math.max(...xs)).toBe(72 + 2.25 + 13);
    expect(tops(rm)).toHaveLength(1);
  });

  it("covers what a deep cabinet covers: past the line as far as its back, and the overhang", () => {
    const rm = room();
    rm.runs = [run("A", "h1a", 0, 75, 12), run("B", "h1b", 0, 75, 12)];
    const b2 = cab(rm, rm.runs[1], 2, "Base 2", B12, 27);
    const deep = cab(rm, rm.runs[1], 1, "Base 1", DEEP, 0, (frontLine(rm, rm.runs[1], [b2]) - (DEEP.max[1] - DEEP.min[1])) / IN);
    const without = tops(rm).map((t) => Math.min(...t.poly.map((p) => inch(p[0]))));
    const withDeep = tops(rm, [deep, b2]).map((t) => Math.min(...t.poly.map((p) => inch(p[0]))));
    expect(without).toEqual([72 - 13]);
    expect(withDeep).toEqual([r6(72 - 22.53125 - 1)]);
  });
});

describe("how deep the space is", () => {
  it("a free end of a run on a line says how deep it is through to the other run's fronts, with nothing standing there", () => {
    const { rm, A, B } = peninsula("h1b");
    const b2 = cab(rm, B, 2, "Base 2", B12, 27);
    const f = check(rm, [b2], fmt).map((x) => x.text);
    expect(f.some((t) => /^Run B: 27 left over at its left end, up to 36 deep here, through to run A's fronts/.test(t))).toBe(true);
    // Run A has nothing standing on its whole length: its own leftover says how deep it is too: 24 and 12.
    expect(f.some((t) => /^Run B: 24 left over at its right end, up to 36 deep here/.test(t))).toBe(true);
    void A;
  });

  it("says nothing more where the other face has a cabinet standing, or no run, or on a wall or a thick half wall", () => {
    const { rm, A, B } = peninsula("h1b");
    const b2 = cab(rm, B, 2, "Base 2", B12, 27);
    const a1 = cab(rm, A, 3, "Base 3", B24, 75 - 24);
    // Base 3 stands where run B's wall-end space is (s from 0 to 24): that leftover has no depth added.
    const f = check(rm, [b2, a1], fmt).map((x) => x.text);
    expect(f.some((t) => /^Run B: 27 left over at its left end \(/.test(t))).toBe(true);
    const noOther = room();
    noOther.runs = [run("B", "h1b", 0, 75, 12)];
    expect(check(noOther, [cab(noOther, noOther.runs[0], 2, "Base 2", B12, 27)], fmt).some((t) => /deep here/.test(t.text))).toBe(false);
    const thick = room(4.5);
    thick.runs = [run("A", "h1a", 0, 75, 24), run("B", "h1b", 0, 75, 12)];
    expect(check(thick, [cab(thick, thick.runs[1], 2, "Base 2", B12, 27)], fmt).some((t) => /deep here/.test(t.text))).toBe(false);
  });
});

describe("a cabinet on a wall run keeps its old rules", () => {
  it("its back may not pass the wall: it is on no run", () => {
    const rm = emptyRoom(false);
    rm.walls.pts = [[0, 0], [144 * IN, 0], [144 * IN, 120 * IN], [0, 120 * IN]];
    rm.walls.closed = true;
    rm.runs = [{ id: "A", wall: 0, from: 0, to: 100 * IN, kind: "base", depth: 24 * IN, height: 34.5 * IN, bottom: 0 }];
    const c = cab(rm, rm.runs[0], 1, "Base 1", DEEP, 0, -22);
    expect(membership(rm, [c]).loose.map((x) => x.id)).toEqual([1]);
  });
});

// Cabinets against a wall with no run: one finding per wall, and the one run that takes exactly them (room.js noRun, runFor, check).
// Worked by hand in inches on a 144 x 120 in room. Drawn counter-clockwise (the room is left of each wall): a wall's cabinets run
// from its LEFT end toward lower distances along it (a "reversed" wall, u = -dir); drawn clockwise they run toward higher ones.
import { describe, expect, it } from "vitest";
import { check, emptyRoom, frameOnRun, membership, noRun, runFor, type Cab, type Room, type Run } from "../../plugins/room-layout/room.js";

const IN = 0.0254;
const inch = (m: number) => Math.round((m / IN) * 1e6) / 1e6;
const fmt = (m: number) => `${inch(m)}`;
const pts: [number, number][] = [[0, 0], [144 * IN, 0], [144 * IN, 120 * IN], [0, 120 * IN]];
const room = (clockwise = false): Room => {
  const r = emptyRoom(false);
  r.walls.pts = clockwise ? [...pts].reverse() : pts;
  r.walls.closed = true;
  return r;
};
/** A stand-in run to find a frame from: a cabinet `t` inches from the left end of the face, its bottom at `z`. */
const stand = (rm: Room, wall: number | string, id: number, name: string, w: number, d: number, h: number, t: number, z = 0, from = 20, to = 110): Cab => {
  const box = { min: [0, 0, 0] as [number, number, number], max: [w * IN, d * IN, h * IN] as [number, number, number] };
  const r: Run = { id: "T", wall, from: from * IN, to: to * IN, kind: "base", depth: d * IN, height: h * IN, bottom: 0 };
  return { id, name, ...box, world: frameOnRun(rm, r, box, t * IN, z * IN) };
};
const uppers = (rm: Room, wall: number | string = 0) => [stand(rm, wall, 1, "Wall 1", 24, 12, 39, 0, 54), stand(rm, wall, 2, "Wall 2", 18, 12, 39, 24, 54), stand(rm, wall, 3, "Wall 3", 30, 12, 39, 42, 54)];
const finding = (rm: Room, cabs: Cab[]) => check(rm, cabs, fmt).find((f) => /have no run|has no run/.test(f.text));

describe("uppers against a wall with no run", () => {
  it("a reversed wall: the run spans exactly the three, from the leftmost to the rightmost along the wall", () => {
    const rm = room();
    const cabs = uppers(rm);
    const f = finding(rm, cabs);
    expect(f?.text).toBe("3 uppers on wall 1 have no run.");
    expect(f?.tone).toBe("info");
    expect(f?.fix).toEqual({ kind: "run", run: "A", wall: 0, cabs: [1, 2, 3] });
    const r = runFor(rm, 0, cabs);
    if ("error" in r) throw new Error(r.error);
    // Hand: the left end of a run drawn 20..110 is at 110 (the wall's u is against its direction); the three, 24 + 18 + 30 = 72 in
    // wide, stand from 110 back to 38. Depth 12 in, 39 in high from 54 in: 54 + 39 = 93 in.
    expect([inch(r.run.from), inch(r.run.to), inch(r.run.depth), inch(r.run.height), inch(r.run.bottom), r.run.kind, r.run.id]).toEqual([38, 110, 12, 39, 54, "wall", "A"]);
    // Their own arithmetic: the run is as long as the cabinets' widths.
    expect(r.run.to - r.run.from).toBeCloseTo((24 + 18 + 30) * IN, 9);
  });

  it("a forward wall: the same, the cabinets running the other way", () => {
    const rm = room(true);
    const cabs = uppers(rm);
    expect(finding(rm, cabs)?.text).toBe("3 uppers on wall 1 have no run.");
    const r = runFor(rm, 0, cabs);
    if ("error" in r) throw new Error(r.error);
    // Hand: drawn clockwise the left end of a run 20..110 is at 20; the three stand from 20 to 20 + 72 = 92.
    expect([inch(r.run.from), inch(r.run.to), inch(r.run.depth), inch(r.run.height), inch(r.run.bottom), r.run.kind]).toEqual([20, 92, 12, 39, 54, "wall"]);
  });

  it("with the run made the cabinets are on it, in order, and the finding is gone", () => {
    for (const clockwise of [false, true]) {
      const rm = room(clockwise);
      const cabs = uppers(rm);
      const r = runFor(rm, 0, cabs);
      if ("error" in r) throw new Error(r.error);
      rm.runs = [r.run];
      const m = membership(rm, cabs);
      expect(m.loose).toEqual([]);
      expect(m.byRun.get("A")?.map((x) => [x.label, x.cab.name])).toEqual([["A1", "Wall 1"], ["A2", "Wall 2"], ["A3", "Wall 3"]]);
      expect(finding(rm, cabs)).toBeUndefined();
    }
  });

  it("the next free letter, and one upper says so in the singular", () => {
    const rm = room();
    rm.runs = [{ id: "A", wall: 1, from: 0, to: 40 * IN, kind: "base", depth: 24 * IN, height: 34.5 * IN, bottom: 0 }];
    const f = finding(rm, [uppers(rm)[0]]);
    expect(f?.text).toBe("1 upper on wall 1 has no run.");
    expect(f?.fix?.run).toBe("B");
  });

  it("on a half wall is refused: uppers hang on a full wall, and no button is offered", () => {
    const rm = room();
    rm.halves = [{ id: 1, a: [72 * IN, 20 * IN], b: [72 * IN, 110 * IN], thickness: 4.5 * IN, height: 34.5 * IN }];
    const cabs = [stand(rm, "h1a", 1, "Wall 1", 24, 12, 39, 0, 54, 10, 90), stand(rm, "h1a", 2, "Wall 2", 18, 12, 39, 24, 54, 10, 90), stand(rm, "h1a", 3, "Wall 3", 30, 12, 39, 42, 54, 10, 90)];
    expect(noRun(rm, cabs).map((g) => [g.wall, g.up, g.cabs.length])).toEqual([["h1a", true, 3]]);
    expect(runFor(rm, "h1a", cabs)).toEqual({ error: "Uppers hang on a full wall." });
    const f = finding(rm, cabs);
    expect(f?.text).toBe("3 uppers on wall H1a have no run. Uppers hang on a full wall.");
    expect(f?.fix).toBeUndefined();
  });
});

describe("base and tall cabinets against a wall with no run", () => {
  it("two bases on wall 2 (the east wall): one run, from the first to the last, on the floor, the cabinets' depth and height", () => {
    const rm = room();
    const cabs = [stand(rm, 1, 1, "Base 1", 24, 23.25, 34.5, 0), stand(rm, 1, 2, "Base 2", 18, 23.25, 34.5, 24)];
    const f = finding(rm, cabs);
    expect(f?.text).toBe("2 cabinets on wall 2 have no run.");
    expect(f?.fix).toEqual({ kind: "run", run: "A", wall: 1, cabs: [1, 2] });
    const r = runFor(rm, 1, cabs);
    if ("error" in r) throw new Error(r.error);
    expect([inch(r.run.to - r.run.from), inch(r.run.depth), inch(r.run.height), inch(r.run.bottom), r.run.kind]).toEqual([42, 23.25, 34.5, 0, "base"]);
  });

  it("a pantry among them makes it a tall run; a door in the way refuses it", () => {
    const rm = room();
    const cabs = [stand(rm, 0, 1, "Base 1", 24, 23.25, 34.5, 0), stand(rm, 0, 2, "Pantry 2", 24, 23.25, 84, 24)];
    const r = runFor(rm, 0, cabs);
    if ("error" in r) throw new Error(r.error);
    expect([r.run.kind, inch(r.run.height)]).toEqual(["tall", 84]);
    rm.openings = [{ id: 1, wall: 0, kind: "door", from: 60 * IN, to: 92 * IN, sill: 0, head: 80 * IN }];
    expect(runFor(rm, 0, cabs)).toEqual({ error: "They are in a door or walkway." });
    expect(finding(rm, cabs)?.fix).toBeUndefined();
  });

  it("past the wall's end, or over a run already there, is refused", () => {
    const rm = room();
    const far = [stand(rm, 0, 1, "Base 1", 24, 23.25, 34.5, 0, 0, 0, 160)];
    expect(runFor(rm, 0, far)).toEqual({ error: "They run past the end of wall 1." });
    rm.runs = [{ id: "A", wall: 0, from: 70 * IN, to: 120 * IN, kind: "base", depth: 24 * IN, height: 34.5 * IN, bottom: 0 }];
    expect(runFor(rm, 0, [stand(rm, 0, 1, "Base 1", 24, 23.25, 34.5, 0, 0, 30, 100)])).toEqual({ error: "Run A is there already: shorten it first (Change run)." });
  });
});

describe("nothing changes for cabinets that are on a run, or not against a wall", () => {
  it("a cabinet on its run, one in the middle of the room, and one turned away say nothing new", () => {
    const rm = room();
    rm.runs = [{ id: "A", wall: 0, from: 20 * IN, to: 110 * IN, kind: "base", depth: 24 * IN, height: 34.5 * IN, bottom: 0 }];
    const onRun = stand(rm, 0, 1, "Base 1", 24, 23.25, 34.5, 0);
    const middle: Cab = { ...onRun, id: 2, name: "Base 2", world: { ...onRun.world, translation: [60 * IN, 60 * IN, 0] } };
    const turned: Cab = { ...onRun, id: 3, name: "Base 3", world: { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [10 * IN, 0, 0] } };
    const texts = check(rm, [onRun, middle, turned], fmt).map((f) => f.text);
    expect(texts.some((t) => /no run/.test(t))).toBe(false);
    expect(noRun(rm, [middle, turned])).toEqual([]);
  });
});

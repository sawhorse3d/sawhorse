import { describe, expect, it } from "vitest";
import { against, NOT_BACK_FACE, placeFirst, SELECT_FIRST, WALL_OR_SIDE, type Face } from "../../plugins/room-layout/against.js";
import { alongRun, apply, at, bareName, emptyRoom, face, frameOnRun, halfFace, IDENTITY, startOn, type Cab, type FrameBox, type Room, type Run, type V3 } from "../../plugins/room-layout/room.js";

// Right-click a face: the selected cabinet goes against it (against.js). A wall's face: its back on the face, as Place puts it for the floor
// point under the click. A cabinet's side: beside it on its run. Every refusal is one line.

const IN = 0.0254;
const inch = (m: number) => Math.round((m / IN) * 1e6) / 1e6 + 0;
const SET = { reach: 12 * IN, grid: 0, near: 2 * IN };
type Box = { min: V3; max: V3 };
const box = (w: number, d = 23.25, h = 34.5): Box => ({ min: [0, 0, 0], max: [w * IN, d * IN, h * IN] });
const run = (id: string, wall: number | string, from: number, to: number, kind: Run["kind"] = "base"): Run => ({ id, wall, from: from * IN, to: to * IN, kind, depth: 24 * IN, height: 34.5 * IN, bottom: 0 });
function room(): Room {
  const r = emptyRoom(false);
  r.walls.pts = [[0, 0], [144 * IN, 0], [144 * IN, 120 * IN], [0, 120 * IN]];
  r.walls.closed = true;
  return r;
}
/** A cabinet standing on run `r`, its left side `t` inches from the run's left end. */
const onRun = (rm: Room, r: Run, id: number, name: string, b: Box, t: number): Cab => ({ id, name, ...b, world: frameOnRun(rm, r, b, t * IN, 0, 0) });
/** A cabinet standing in the middle of the room, on no run. */
const loose = (id: number, name: string, b: Box = box(24)): Cab => ({ id, name, ...b, world: { ...IDENTITY, translation: [60 * IN, 60 * IN, 0] } });
/** A click on wall face `key` `s` inches along it and `z` inches up. */
const wall = (rm: Room, key: number | string, s: number, z = 40): Face => {
  const g = face(rm, key);
  const p = at(g, s * IN);
  return { part: "wall", normal: [g.n[0], g.n[1], 0], point: [p[0], p[1], z * IN] };
};
/** A click on a cabinet's side: `edge` its box's x (own axes), `dir` +1 for its right side, -1 for its left. */
const side = (c: Cab, edge: number, dir: 1 | -1): Face => {
  const x: V3 = [c.world.linear[0][0] * dir, c.world.linear[1][0] * dir, c.world.linear[2][0] * dir];
  return { part: "cabinet", cab: c.id, normal: x, point: apply(c.world, [edge, 10 * IN, 20 * IN]) };
};
const ok = (r: ReturnType<typeof against>) => {
  if ("error" in r) throw new Error(r.error);
  return r;
};

describe("against: a wall's face", () => {
  it("puts the cabinet's back on the wall at the clicked place, as Place does for the floor point under the click", () => {
    const rm = room();
    const sel = loose(1, "Base 1");
    const { spot } = ok(against(rm, [sel], [], 1, wall(rm, 0, 60), SET));
    const p = at(face(rm, 0), 60 * IN, 0.0001);
    const same = startOn(rm, sel, p, SET.reach, SET.grid, SET.near)!;
    expect(spot.made).toBe(true);
    expect(spot.run).toEqual(same.run);
    expect(spot.t).toBeCloseTo(same.t, 9);
    // Centred on the click: 60 in along, a 24 in cabinet from 48 to 72.
    expect(inch(spot.run.from)).toBe(48);
    expect(inch(spot.run.to)).toBe(72);
    // Its back on the wall, standing on the floor.
    const a = alongRun(rm, spot.run, { ...sel, world: spot.frame });
    expect(inch(a.back)).toBe(0);
    expect(inch(a.z0)).toBe(0);
  });

  it("is on the floor, or a ladder's top, never the clicked height", () => {
    const rm = room();
    const sel = loose(1, "Base 1");
    for (const z of [0.5, 40, 90]) expect(inch(ok(against(rm, [sel], [], 1, wall(rm, 0, 60, z), SET)).spot.frame.translation[2])).toBe(0);
    // A 3 1/2 in ladder lying on the floor where it goes: its top.
    const fb = { min: [0, 0, 0] as V3, max: [24 * IN, 22 * IN, 3.5 * IN] as V3 };
    const frame: FrameBox = { id: 9, name: "Base frame", ...fb, world: { ...IDENTITY, translation: [48 * IN, 0, 0] } };
    expect(inch(ok(against(rm, [sel], [frame], 1, wall(rm, 0, 60, 90), SET)).spot.frame.translation[2])).toBe(3.5);
  });

  it("on a run already there, it goes on that run, snapped as Place snaps; it is the face's own wall", () => {
    const rm = room();
    const A = run("A", 0, 0, 96);
    rm.runs = [A];
    const t1 = onRun(rm, A, 2, "A1 · Base 2", box(24), 0);
    const { spot } = ok(against(rm, [t1, loose(1, "Base 1")], [], 1, wall(rm, 0, 59), SET));
    expect(spot.made).toBe(false);
    expect(spot.run.id).toBe("A");
    // 59 in along (wall 0's runs read from the right end, 96 in): its left would be 25 in from the run's left; the neighbour's side is 24 in, within the 2 in catch.
    expect(inch(spot.t)).toBe(24);
  });

  it("both faces of a half wall, and an invisible wall's two faces, each its own", () => {
    const rm = room();
    rm.halves = [{ id: 1, a: [40 * IN, 60 * IN], b: [100 * IN, 60 * IN], thickness: 4 * IN, height: 36 * IN }, { id: 2, a: [40 * IN, 90 * IN], b: [100 * IN, 90 * IN], thickness: 0, height: 36 * IN }];
    const sel = loose(1, "Base 1");
    for (const key of ["h1a", "h1b", "h2a", "h2b"]) {
      const { spot } = ok(against(rm, [sel], [], 1, wall(rm, key, 30), SET));
      expect(spot.run.wall).toBe(key);
      expect(spot.made).toBe(true);
    }
    expect(halfFace(rm.halves[0], "a").n).not.toEqual(halfFace(rm.halves[0], "b").n);
  });

  it("refuses a wall's end, its top, and its outside face: that is not a face a back goes on", () => {
    const rm = room();
    const sel = loose(1, "Base 1");
    const g = face(rm, 0);
    const p = at(g, 60 * IN);
    const top: Face = { part: "wall", normal: [0, 0, 1], point: [p[0], p[1], 96 * IN] };
    const end: Face = { part: "wall", normal: [g.dir[0], g.dir[1], 0], point: [g.b[0], g.b[1], 40 * IN] };
    const outside: Face = { part: "wall", normal: [-g.n[0], -g.n[1], 0], point: [p[0] - g.n[0] * 4.5 * IN, p[1] - g.n[1] * 4.5 * IN, 40 * IN] };
    for (const f of [top, end, outside]) expect(against(rm, [sel], [], 1, f, SET)).toEqual({ error: NOT_BACK_FACE });
  });

  it("says what Place says when the room's rules refuse the spot", () => {
    const rm = room();
    const A = run("A", 0, 0, 96);
    rm.runs = [A];
    const other = onRun(rm, A, 2, "A1 · Base 2", box(24), 24);
    expect(against(rm, [other, loose(1, "Base 1")], [], 1, wall(rm, 0, 60), SET)).toEqual({ error: "Base 1 would be in A1 · Base 2: move it along the run." });
    // Past a wall's own end: wider than the wall, or sticking out.
    const wide = loose(1, "Base 1", box(150));
    expect(against(rm, [wide], [], 1, wall(rm, 1, 60), SET)).toEqual({ error: "Base 1 would be wider than wall 2: move it along the run." });
  });
});

describe("against: a cabinet's side", () => {
  const rm = room();
  const A = run("A", 0, 0, 96);
  rm.runs = [A];
  const target = onRun(rm, A, 2, "A1 · Pantry 29", box(24), 24);
  const sel = loose(1, "Pantry 30");

  it("its right side: the selected cabinet beside it, side to side, backs in line, on the target's run", () => {
    const { spot } = ok(against(rm, [target, sel], [], 1, side(target, 24 * IN, 1), SET));
    const a = alongRun(rm, spot.run, { ...sel, world: spot.frame });
    const t = alongRun(rm, A, target);
    expect(spot.run.id).toBe("A");
    expect(spot.made).toBe(false);
    expect(inch(a.t0)).toBe(inch(t.t1));
    expect(inch(a.back)).toBe(inch(t.back));
    expect(inch(a.z0)).toBe(0);
  });

  it("its left side: beside it on the other side", () => {
    const { spot } = ok(against(rm, [target, sel], [], 1, side(target, 0, -1), SET));
    const a = alongRun(rm, spot.run, { ...sel, world: spot.frame });
    const t = alongRun(rm, A, target);
    expect(inch(a.t1)).toBe(inch(t.t0));
    expect(inch(a.back)).toBe(inch(t.back));
  });

  it("a target with a filler on that side: beyond the filler", () => {
    const wide = onRun(rm, A, 2, "A1 · Pantry 29", { min: [0, 0, 0], max: [26 * IN, 23.25 * IN, 34.5 * IN] }, 24);
    const { spot } = ok(against(rm, [wide, sel], [], 1, side(wide, 26 * IN, 1), SET));
    expect(inch(alongRun(rm, spot.run, { ...sel, world: spot.frame }).t0)).toBe(50);
  });

  it("beside the last cabinet of a run: the run is lengthened (the same spot and drop as Place)", () => {
    const B = run("B", 0, 24, 72);
    const r2 = room();
    r2.runs = [B];
    const last = onRun(r2, B, 2, "A1 · Pantry 29", box(24), 24);
    const { spot } = ok(against(r2, [last, sel], [], 1, side(last, 24 * IN, 1), SET));
    expect(spot.made).toBe(true);
    expect(spot.run.id).toBe("B");
    expect(inch(spot.run.to - spot.run.from)).toBe(72);
  });

  it("beside a cabinet at the wall's end, with no room left: past the wall's end, in Place's words", () => {
    const B = run("B", 0, 0, 48);
    const r2 = room();
    r2.runs = [B];
    const last = onRun(r2, B, 2, "A1 · Pantry 29", box(24), 24);
    expect(against(r2, [last, sel], [], 1, side(last, 24 * IN, 1), SET)).toEqual({ error: "Pantry 30 would stick past wall 1's end: move it along the run." });
  });

  it("a target on no run: Place it first", () => {
    const stray = loose(2, "A1 · Pantry 29");
    expect(against(rm, [stray, sel], [], 1, side(stray, 24 * IN, 1), SET)).toEqual({ error: "Place Pantry 29 first: Pantry 30 goes beside it on its run." });
    expect(placeFirst(bareName("A1 · Pantry 29"), "Pantry 30")).toBe("Place Pantry 29 first: Pantry 30 goes beside it on its run.");
  });

  it("the room's rule for the kind of run, and a cabinet already there, in Place's words", () => {
    const uppers = loose(1, "Upper 1", box(24, 12, 30));
    expect(against(rm, [target, uppers], [], 1, side(target, 24 * IN, 1), SET)).toEqual({ error: "Run A is base: an uppers cabinet does not go on it." });
    const next = onRun(rm, A, 3, "A2 · Base 3", box(24), 48);
    expect(against(rm, [target, next, sel], [], 1, side(target, 24 * IN, 1), SET)).toEqual({ error: "Pantry 30 would be in A2 · Base 3: move it along the run." });
  });

  it("a front, back, top, bottom, a face inside it, the selected cabinet's own: right-click a wall, or the side of a cabinet", () => {
    const c = target.world.linear;
    const into = (v: V3): V3 => [c[0][0] * v[0] + c[0][1] * v[1], c[1][0] * v[0] + c[1][1] * v[1], 0];
    const at3 = (l: V3) => apply(target.world, l);
    const faces: Face[] = [
      { part: "cabinet", cab: 2, normal: into([0, -1, 0]), point: at3([12 * IN, 0, 20 * IN]) },
      { part: "cabinet", cab: 2, normal: into([0, 1, 0]), point: at3([12 * IN, 23.25 * IN, 20 * IN]) },
      { part: "cabinet", cab: 2, normal: [0, 0, 1], point: at3([12 * IN, 10 * IN, 34.5 * IN]) },
      { part: "cabinet", cab: 2, normal: [0, 0, -1], point: at3([12 * IN, 10 * IN, 0]) },
      // The inside of its left panel (it faces right) and a panel inside it.
      { part: "cabinet", cab: 2, normal: into([1, 0, 0]), point: at3([0, 10 * IN, 20 * IN]) },
      { part: "cabinet", cab: 2, normal: into([1, 0, 0]), point: at3([12 * IN, 10 * IN, 20 * IN]) },
      { part: "cabinet", cab: 1, normal: [1, 0, 0], point: [84 * IN, 60 * IN, 20 * IN] },
      { part: "other", normal: [0, 0, 1], point: [0, 0, 0] },
    ];
    for (const f of faces) expect(against(rm, [target, sel], [], 1, f, SET)).toEqual({ error: WALL_OR_SIDE });
  });
});

describe("against: which cabinet", () => {
  it("none, or not a cabinet the room knows: select one cabinet first", () => {
    const rm = room();
    const sel = loose(1, "Base 1");
    expect(against(rm, [sel], [], null, wall(rm, 0, 60), SET)).toEqual({ error: SELECT_FIRST });
    expect(against(rm, [sel], [], 77, wall(rm, 0, 60), SET)).toEqual({ error: SELECT_FIRST });
    expect(SELECT_FIRST).toBe("Select one cabinet first, then right-click the face it goes against.");
    expect(against(rm, [sel], [], 1, null, SET)).toEqual({ error: WALL_OR_SIDE });
    expect(WALL_OR_SIDE).toBe("Right-click a wall, or the side of a cabinet.");
    expect(NOT_BACK_FACE).toBe("That is not a face a cabinet's back goes on.");
  });
});

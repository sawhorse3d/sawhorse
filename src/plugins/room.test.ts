import { describe, expect, it } from "vitest";
import { halvesAcross, alongRun, apply, bareName, check, clearOfDoors, compose, emptyRoom, face, footprint, frameOnRun, IDENTITY, invert, labelled, membership, MIN_RUN, moveTo, nearestWall, nextRunId, outsidePts, overlaps, pack, prism, readRoom, runEnds, runMark, seg, snapAlong, snapOnWall, spansLeft, tops, uppersOver, wallName, wallPieces, type Cab, type Room, type Run, type WallKey } from "../../plugins/room-layout/room.js";

const IN = 0.0254;
const r6 = (v: number) => Math.round(v * 1e6) / 1e6 + 0;
const fmt = (m: number) => `${r6(m / IN)}`;

/** A 12 x 10 ft room, its inside faces drawn anticlockwise from the origin. */
function room(extra: Partial<Room> = {}): Room {
  const r = emptyRoom(false);
  r.walls.pts = [[0, 0], [144 * IN, 0], [144 * IN, 120 * IN], [0, 120 * IN]];
  r.walls.closed = true;
  return { ...r, ...extra };
}
const run = (id: string, wall: WallKey, from: number, to: number, kind: Run["kind"] = "base"): Run => ({ id, wall, from: from * IN, to: to * IN, kind, depth: 24 * IN, height: kind === "wall" ? 30 * IN : 34.5 * IN, bottom: kind === "wall" ? 54 * IN : 0 });
/** A base cabinet's box: 23 1/4 deep with a 3/4 door in front of y = 0. */
const box = (w: number, d = 23.25, h = 34.5) => ({ min: [0, -0.75 * IN, 0] as [number, number, number], max: [w * IN, d * IN, h * IN] as [number, number, number] });
const cabOn = (rm: Room, r: Run, id: number, name: string, w: number, t: number, b = box(w), z0 = r.bottom): Cab => ({ id, name, ...b, world: frameOnRun(rm, r, b, t * IN, z0) });

describe("walls", () => {
  it("finds the room inside a closed room whichever way it was drawn", () => {
    const ccw = room();
    const cw = room();
    cw.walls.pts = [...ccw.walls.pts].reverse();
    for (const rm of [ccw, cw]) {
      // Every wall's inward normal points at the room's middle.
      for (let i = 0; i < 4; i++) {
        const g = seg(rm.walls, i);
        const mid = [(g.a[0] + g.b[0]) / 2, (g.a[1] + g.b[1]) / 2];
        const toCentre = [72 * IN - mid[0], 60 * IN - mid[1]];
        expect(g.n[0] * toCentre[0] + g.n[1] * toCentre[1]).toBeGreaterThan(0);
      }
    }
  });

  it("runs a cabinet's width left to right as you face the wall", () => {
    // Facing the first wall (y = 0) from inside, looking toward -y, right is -x.
    const g = seg(room().walls, 0);
    expect(g.n.map(r6)).toEqual([0, 1]);
    expect(g.u.map(r6)).toEqual([-1, 0]);
  });

  it("mitres the outside corners, and squares an open chain's ends", () => {
    const rm = room();
    const t = rm.walls.thickness;
    expect(outsidePts(rm.walls)[0].map(r6)).toEqual([r6(-t), r6(-t)]);
    const open = room();
    open.walls.closed = false;
    open.walls.pts = [[0, 0], [100 * IN, 0], [100 * IN, 80 * IN]];
    // Room on the left of the direction drawn: above the first wall.
    const o = outsidePts(open.walls);
    expect(o[0].map(r6)).toEqual([0, r6(-t)]);
    expect(o[1].map(r6)).toEqual([r6(100 * IN + t), r6(-t)]);
    expect(o[2].map(r6)).toEqual([r6(100 * IN + t), r6(80 * IN)]);
    open.walls.flip = true;
    expect(outsidePts(open.walls)[0].map(r6)).toEqual([0, r6(t)]);
  });

  it("finds the wall nearest a point, behind its face too", () => {
    const w = room();
    expect(nearestWall(w, [50 * IN, 3 * IN], 6 * IN)).toMatchObject({ wall: 0 });
    expect(nearestWall(w, [50 * IN, -2 * IN], 6 * IN)).toMatchObject({ wall: 0 });
    expect(nearestWall(w, [141 * IN, 50 * IN], 6 * IN)).toMatchObject({ wall: 1 });
    expect(nearestWall(w, [72 * IN, 60 * IN], 6 * IN)).toBeNull();
  });

  it("builds closed, outward-facing wall pieces, split around a door and a window", () => {
    const rm = room({ openings: [{ id: 1, wall: 0, from: 20 * IN, to: 56 * IN, kind: "door", sill: 0, head: 80 * IN }, { id: 2, wall: 1, from: 30 * IN, to: 66 * IN, kind: "window", sill: 42 * IN, head: 78 * IN }] });
    const pieces = wallPieces(rm);
    // Wall 0: two full pieces and a header; wall 1: two full, under and over the window; walls 2, 3 whole.
    expect(pieces.filter((p) => p.wall === 0).length).toBe(3);
    expect(pieces.filter((p) => p.wall === 1).length).toBe(4);
    expect(pieces.filter((p) => p.wall === 2).length).toBe(1);
    const header = pieces.find((p) => p.wall === 0 && p.z0 > 0)!;
    expect(r6(header.z0)).toBe(r6(80 * IN));
    for (const p of pieces) {
      const m = prism(p.poly, p.z0, p.z1);
      // Signed volume by the divergence theorem: positive when every face points out.
      let vol = 0;
      for (const [ring] of m.faces) {
        const pts = ring.map((k) => m.positions[k]);
        for (let i = 1; i + 1 < pts.length; i++) {
          const [a, b, c] = [pts[0], pts[i], pts[i + 1]];
          vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
        }
      }
      expect(vol).toBeGreaterThan(0);
    }
  });

  it("takes spans out of a wall", () => {
    expect(spansLeft(10, [[2, 3], [5, 7]])).toEqual([[0, 2], [3, 5], [7, 10]]);
    expect(spansLeft(10, [[0, 4], [3, 10]])).toEqual([]);
  });
});

describe("runs", () => {
  it("names runs A, B ... Z, AA", () => {
    expect(nextRunId([])).toBe("A");
    expect(nextRunId([run("A", 0, 0, 1), run("C", 0, 0, 1)])).toBe("B");
    const all = Array.from({ length: 26 }, (_, k) => run(String.fromCharCode(65 + k), 0, 0, 1));
    expect(nextRunId(all)).toBe("AA");
  });

  it("marks a base run on the floor and a wall run on the wall's face", () => {
    const rm = room();
    expect(runMark(rm, run("A", 0, 10, 50)).z1).toBeLessThan(0.01);
    const w = runMark(rm, run("B", 0, 10, 50, "wall"));
    expect(r6(w.z0)).toBe(r6(54 * IN));
    expect(r6(w.z1)).toBe(r6(84 * IN));
  });

  it("snaps a run's end to the wall's ends, openings and other runs, else the grid", () => {
    const rm = room({ openings: [{ id: 1, wall: 0, from: 40 * IN, to: 76 * IN, kind: "door", sill: 0, head: 80 * IN }] });
    expect(r6(snapOnWall(rm, 0, 41 * IN, 0.5 * IN, 2 * IN).s)).toBe(r6(40 * IN));
    expect(r6(snapOnWall(rm, 0, 1 * IN, 0.5 * IN, 2 * IN).s)).toBe(0);
    expect(r6(snapOnWall(rm, 0, 20.3 * IN, 0.5 * IN, 2 * IN).s)).toBe(r6(20.5 * IN));
  });

  it("stops a base run at a door, keeping the side it was started on", () => {
    const rm = room({ openings: [{ id: 1, wall: 0, from: 40 * IN, to: 76 * IN, kind: "door", sill: 0, head: 80 * IN }] });
    expect(clearOfDoors(rm, run("A", 0, 0, 144), 0)).toMatchObject({ from: 0, to: 40 * IN });
    expect(clearOfDoors(rm, run("A", 0, 0, 144), 144 * IN)).toMatchObject({ from: 76 * IN, to: 144 * IN });
    // A wall run goes over the door.
    expect(clearOfDoors(rm, run("A", 0, 0, 144, "wall"), 0)).toMatchObject({ from: 0, to: 144 * IN });
    expect(clearOfDoors(rm, run("A", 0, 50, 60), 55 * IN)).toBeNull();
  });
});

describe("cabinets on a run", () => {
  it("puts a cabinet's back on the wall, its left side at the run's left end, square to it", () => {
    const rm = room();
    const r = run("A", 0, 24, 120);
    const b = box(24);
    const c: Cab = { id: 1, name: "Base 1", ...b, world: frameOnRun(rm, r, b, 0, 0) };
    // Facing wall 0 the run's left end is its far end along the wall (x = 120 in), and x runs to -x.
    const fp = footprint(c);
    const xs = fp.corners.map((p) => r6(p[0] / IN));
    const ys = fp.corners.map((p) => r6(p[1] / IN));
    expect(Math.max(...xs)).toBe(120);
    expect(Math.min(...xs)).toBe(96);
    expect(Math.min(...ys)).toBe(0);
    expect(Math.max(...ys)).toBe(24);
    expect(r6(fp.z0)).toBe(0);
    // Its own front (y = 0) faces into the room: the door is 3/4 in further out than the box's front.
    const front = apply(c.world, [12 * IN, 0, 0]);
    expect(r6(front[1] / IN)).toBe(23.25);
    const a = alongRun(rm, r, c);
    expect(r6(a.t0)).toBe(0);
    expect(r6(a.t1 / IN)).toBe(24);
    expect(r6(a.back)).toBe(0);
  });

  it("places on every wall of the room, the cabinet's width along the wall", () => {
    const rm = room();
    for (let w = 0; w < 4; w++) {
      const r = run("A", w, 10, 100);
      const c = cabOn(rm, r, 1, "B", 30, 5);
      const a = alongRun(rm, r, c);
      expect(r6(a.t0 / IN)).toBe(5);
      expect(r6(a.t1 / IN)).toBe(35);
      expect(r6(a.back)).toBe(0);
      expect(r6(a.front / IN)).toBe(24);
    }
  });

  it("hangs a wall cabinet at the run's bottom", () => {
    const rm = room();
    const r = run("W", 0, 0, 100, "wall");
    rm.runs = [r];
    const c = cabOn(rm, r, 1, "Wall 1", 30, 0, box(30, 12, 30));
    expect(r6(footprint(c).z0 / IN)).toBe(54);
    expect(membership(rm, [c]).byRun.get("W")?.[0].label).toBe("W1");
  });

  it("labels each run's cabinets left to right, and lists the loose ones", () => {
    const rm = room();
    const r = run("A", 0, 0, 144);
    rm.runs = [r];
    const cabs = [cabOn(rm, r, 7, "Sink base 3", 36, 24), cabOn(rm, r, 5, "Base 1", 24, 0), { id: 9, name: "Apart", ...box(24), world: { ...IDENTITY, translation: [60 * IN, 60 * IN, 0] as [number, number, number] } }];
    const m = membership(rm, cabs);
    expect(m.byRun.get("A")!.map((x) => [x.label, x.cab.name])).toEqual([["A1", "Base 1"], ["A2", "Sink base 3"]]);
    expect(m.loose.map((c) => c.name)).toEqual(["Apart"]);
  });

  it("does not take a cabinet standing off the wall or turned across it", () => {
    const rm = room();
    const r = run("A", 0, 0, 144);
    rm.runs = [r];
    const b = box(24);
    const off = frameOnRun(rm, r, b, 0, 0);
    const away: Cab = { id: 1, name: "Away", ...b, world: { ...off, translation: [off.translation[0], off.translation[1] + 6 * IN, 0] } };
    const turned: Cab = { id: 2, name: "Turned", ...b, world: compose({ linear: [[0, -1, 0], [1, 0, 0], [0, 0, 1]], translation: [0, 0, 0] }, IDENTITY) };
    expect(membership(rm, [away, turned]).loose.length).toBe(2);
  });

  it("moves a node in its parent's axes", () => {
    const parent = { linear: [[0, -1, 0], [1, 0, 0], [0, 0, 1]], translation: [1, 2, 0] as [number, number, number] };
    const now = compose(parent, { ...IDENTITY, translation: [0.5, 0, 0] });
    const target = { ...IDENTITY, translation: [3, 3, 0] as [number, number, number] };
    const delta = moveTo(parent, now, target);
    // The node's transform in its parent, moved by the delta (in the parent's axes), lands it on target.
    const local = compose(invert(parent), now);
    const after = compose(parent, compose(delta, local));
    for (let k = 0; k < 3; k++) expect(r6(after.translation[k])).toBe(r6(target.translation[k]));
  });

  it("packs a run's cabinets from its left end and says what is left", () => {
    const p = pack(96 * IN, [24 * IN, 36 * IN, 30 * IN]);
    expect(p.t.map((v) => r6(v / IN))).toEqual([0, 24, 60]);
    expect(r6(p.left / IN)).toBe(6);
    expect(pack(80 * IN, [24 * IN, 36 * IN, 30 * IN]).left).toBeCloseTo(-10 * IN, 9);
  });

  it("snaps against a neighbour or the run's end, else to the grid", () => {
    const g = 0.5 * IN;
    const near = 2 * IN;
    const s = (want: number, taken: [number, number][] = []) => {
      const r = snapAlong(want * IN, 18 * IN, 96 * IN, taken, g, near);
      return [r6(r.t / IN), r.kind];
    };
    expect(s(25, [[0, 24 * IN]])).toEqual([24, "neighbour"]);
    expect(s(77)).toEqual([78, "end"]);
    expect(s(40.2)).toEqual([40, "grid"]);
  });

  it("finds overlap but not touching", () => {
    const a: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
    expect(overlaps(a, [[1, 0], [2, 0], [2, 1], [1, 1]])).toBe(false);
    expect(overlaps(a, [[0.9, 0], [2, 0], [2, 1], [0.9, 1]])).toBe(true);
    // A diamond whose box overlaps but which does not.
    expect(overlaps(a, [[1.5, 0.9], [2.1, 1.5], [1.5, 2.1], [0.9, 1.5]])).toBe(false);
  });
});

describe("check", () => {
  it("space under 9 in, and space beside a cabinet that sticks out past the run's end, is not offered to be filled", () => {
    const rm = room();
    const r = run("A", 0, 0, 57);
    rm.runs = [r];
    const small = check(rm, [cabOn(rm, r, 1, "A1 · Base 1", 50, 0)], fmt);
    expect(small).toEqual([{ tone: "info", text: "Run A: 7 left over at its right end (select a cabinet of that row: its checks offer what fills the gap)." }]);
    // A tall cabinet 24 in wide with 2 in of it on the run: 55 in looks free, 33 in is.
    const tall = { min: [0, 0, 0] as [number, number, number], max: [24 * IN, 24 * IN, 84 * IN] as [number, number, number] };
    const out = check(rm, [cabOn(rm, r, 1, "A1 · Pantry 1", 24, -22, tall)], fmt).filter((f) => f.text.includes("left over"));
    expect(out).toEqual([{ tone: "info", text: "Run A: 55 left over at its right end (select a cabinet of that row: its checks offer what fills the gap)." }]);
  });
  it("space beside an appliance names the appliance, not 'the corner'", () => {
    const rm = room();
    const r = run("A", 0, 0, 96);
    rm.runs = [r];
    rm.appliances = [{ id: 1, kind: "range", name: "Range", run: "A", at: 36 * IN, width: 30 * IN, height: 36 * IN, depth: 25 * IN, bottom: 0, clear: { left: 0, right: 0, above: 0 }, counter: "stop", opens: "front" }];
    const f = check(rm, [cabOn(rm, r, 1, "A1 · Base 1", 24, 0), cabOn(rm, r, 2, "A2 · Base 2", 18, 78)], fmt).filter((x) => x.text.includes("left over"));
    expect(f.map((x) => [x.text, x.fill?.where])).toEqual([
      ["Run A: 12 left over between A1 and Range.", "between A1 and Range"],
      ["Run A: 12 left over between Range and A2.", "between Range and A2"],
    ]);
  });
  it("says what is left on a run, and offers to close gaps", () => {
    const rm = room();
    const r = run("A", 0, 0, 96);
    rm.runs = [r];
    const f = check(rm, [cabOn(rm, r, 1, "A1 · Base 1", 24, 0), cabOn(rm, r, 2, "A2 · Base 2", 36, 30)], fmt);
    // Where the 36 is: 6 in between the cabinets (Pack closes it) and 30 in at the right end.
    expect(f).toEqual([
      { tone: "info", text: "Run A: 6 left over between A1 and A2 (select a cabinet of that row: its checks offer what fills the gap).", fix: { kind: "pack", run: "A" } },
      // 9 in or more takes a cabinet: the line carries the space for the room's Fill button, and less is left to the row's checks.
      { tone: "info", text: "Run A: 30 left over at its right end.", fill: { run: "A", a: expect.closeTo(66 * IN, 9), b: expect.closeTo(96 * IN, 9), where: "at its right end" } },
    ]);
  });

  it("stops for a run too short, a cabinet past its end, and cabinets in each other", () => {
    const rm = room();
    const r = run("A", 0, 0, 48);
    rm.runs = [r];
    const short = check(rm, [cabOn(rm, r, 1, "A1 · Base 1", 24, 0), cabOn(rm, r, 2, "A2 · Base 2", 30, 24)], fmt);
    expect(short[0]).toMatchObject({ tone: "error", text: expect.stringContaining("Run A is 6 short") });
    const past = check(rm, [cabOn(rm, r, 1, "A1 · Base 1", 24, 30)], fmt);
    expect(past[0]).toMatchObject({ tone: "error", fix: { kind: "pack", run: "A" } });
    const inside = check(rm, [cabOn(rm, r, 1, "A1 · Base 1", 24, 0), cabOn(rm, r, 2, "A2 · Base 2", 18, 20)], fmt);
    expect(inside.some((x) => x.tone === "error" && x.text.includes(" overlap: move one"))).toBe(true);
  });

  it("catches two runs' cabinets in each other in a corner", () => {
    const rm = room();
    // Run A on wall 0 runs to the corner at (144, 0); run B on wall 1 starts at that corner.
    const a = run("A", 0, 48, 144);
    const b = run("B", 1, 0, 96);
    rm.runs = [a, b];
    // A's right end facing wall 0 is at x = 48; its left end is the corner. B's right end facing wall 1 is at its first point (the same corner).
    const inCorner = [cabOn(rm, a, 1, "A1 · Base 1", 24, 0), cabOn(rm, b, 2, "B1 · Base 2", 24, 96 - 24)];
    expect(check(rm, inCorner, fmt).some((x) => x.text.includes(" overlap: move one"))).toBe(true);
    // B's cabinet moved 24 in out of the corner: clear.
    const clear = [cabOn(rm, a, 1, "A1 · Base 1", 24, 0), cabOn(rm, b, 2, "B1 · Base 2", 24, 96 - 48)];
    expect(check(rm, clear, fmt).some((x) => x.text.includes(" overlap: move one"))).toBe(false);
  });

  it("stops for a base cabinet in a door and a wall cabinet over a window, and warns of a counter over a sill", () => {
    const rm = room({ openings: [{ id: 1, wall: 0, from: 40 * IN, to: 76 * IN, kind: "door", sill: 0, head: 80 * IN }, { id: 2, wall: 1, from: 30 * IN, to: 66 * IN, kind: "window", sill: 35 * IN, head: 78 * IN }] });
    const a = run("A", 0, 0, 144);
    const w = run("W", 1, 0, 120, "wall");
    const b = run("B", 1, 0, 120);
    rm.runs = [a, w, b];
    // A's left end facing wall 0 is x = 144; a cabinet 70 in along runs from x = 74 to 50: in the door (40 to 76).
    const f = check(rm, [cabOn(rm, a, 1, "A1 · Base 1", 24, 70), cabOn(rm, w, 2, "W1 · Wall 1", 30, 120 - 66, box(30, 12, 30)), cabOn(rm, b, 3, "B1 · Base 2", 30, 120 - 66)], fmt);
    expect(f.find((x) => x.text.includes("stands in the door"))).toBeTruthy();
    expect(f.find((x) => x.text.includes("W1 covers the window"))).toBeTruthy();
    expect(f.find((x) => x.tone === "warning" && x.text.includes("countertop over B1"))).toBeTruthy();
    expect(f.find((x) => x.text.includes("Run A crosses the door"))?.fix).toEqual({ kind: "shorten", run: "A", what: "door" });
  });

  it("says when labels are out of date, and offers to relabel", () => {
    const rm = room();
    const r = run("A", 0, 0, 96);
    rm.runs = [r];
    const f = check(rm, [cabOn(rm, r, 1, "Base 1", 24, 0), cabOn(rm, r, 2, "A1 · Base 2", 24, 24)], fmt);
    expect(f.find((x) => x.fix?.kind === "relabel")?.text).toBe("Cabinet labels are out of date: A1, A2.");
    expect(labelled("A2", "A1 · Base 2")).toBe("A2 · Base 2");
    expect(bareName("B12 · Sink base")).toBe("Sink base");
  });
});

describe("a run through a half wall", () => {
  // A half wall 4 in thick out from wall 1 (y = 0) at x = 60, from the wall to 30 in into the room: its outline is x 58 to 62.
  const half = (id: number, from = 0, to = 30, height = 42, thickness = 4) => ({ id, a: [60 * IN, from * IN] as [number, number], b: [60 * IN, to * IN] as [number, number], thickness: thickness * IN, height: height * IN });
  const spans = (rm: Room, r: Run) => halvesAcross(rm, r).map((h) => [h.half, r6(h.from / IN), r6(h.to / IN)]);
  it("a base run that passes it: the span it takes along the wall", () => {
    expect(spans(room({ halves: [half(2)] }), run("A", 0, 0, 96))).toEqual([[2, 58, 62]]);
  });
  it("a run that stops at it, starts past it, or is on the far wall, does not pass it", () => {
    const rm = room({ halves: [half(2)] });
    expect(spans(rm, run("A", 0, 0, 58))).toEqual([]);
    expect(spans(rm, run("A", 0, 62, 96))).toEqual([]);
    expect(spans(rm, run("A", 2, 0, 144))).toEqual([]);
  });
  it("only what is within the run's depth counts: a half wall that starts 30 in out is past a 24 in run, one from 20 in out is in it", () => {
    expect(spans(room({ halves: [half(2, 30, 60)] }), run("A", 0, 0, 96))).toEqual([]);
    expect(spans(room({ halves: [half(2, 20, 60)] }), run("A", 0, 0, 96))).toEqual([[2, 58, 62]]);
  });
  it("uppers pass over a half wall lower than their bottom, not one that reaches them", () => {
    const up = run("B", 0, 0, 96, "wall");
    expect(spans(room({ halves: [half(2, 0, 30, 42)] }), up)).toEqual([]);
    expect(spans(room({ halves: [half(2, 0, 30, 60)] }), up)).toEqual([[2, 58, 62]]);
  });
  it("never the half wall the run is on, nor an invisible wall", () => {
    const rm = room({ halves: [half(2)] });
    expect(spans(rm, run("A", "h2a", 0, 30))).toEqual([]);
    expect(spans(rm, run("A", "h2b", 0, 30))).toEqual([]);
    expect(spans(room({ halves: [half(2, 0, 30, 42, 0)] }), run("A", 0, 0, 96))).toEqual([]);
  });
  it("the check says so, with one button for the run", () => {
    const rm = room({ halves: [half(2), { ...half(3), a: [80 * IN, 0], b: [80 * IN, 30 * IN] }] });
    rm.runs = [run("A", 0, 0, 96)];
    expect(check(rm, [], fmt).filter((f) => f.text.includes("half wall"))).toEqual([
      { tone: "error", text: "Run A runs through half wall H2.", fix: { kind: "shorten", run: "A", half: 2 } },
      { tone: "error", text: "Run A runs through half wall H3." },
    ]);
    rm.runs = [run("A", 0, 0, 58)];
    expect(check(rm, [], fmt).filter((f) => f.text.includes("half wall"))).toEqual([]);
  });
});

describe("reading a room back", () => {
  it("keeps a good room and drops what it cannot use", () => {
    const rm = room({ runs: [run("A", 0, 0, 96), { ...run("B", 9, 0, 96) }], openings: [{ id: 1, wall: 0, from: 1, to: 0.5, kind: "door", sill: 0, head: 2 }] });
    const back = readRoom(JSON.parse(JSON.stringify(rm)))!;
    expect(back.runs.map((r) => r.id)).toEqual(["A"]);
    expect(back.openings).toEqual([]);
    expect(readRoom({ walls: { pts: [[0, "x"]], thickness: 1, height: 1 } })).toBeNull();
    expect(readRoom(null)).toBeNull();
  });

  it("gives a run's left end as you face its wall", () => {
    const rm = room();
    const e = runEnds(rm, run("A", 0, 10, 50));
    expect(e.left.map((v) => r6(v / IN))).toEqual([50, 0]);
    expect(r6(e.length / IN)).toBe(40);
  });
});

describe("half walls, tops and uppers", () => {
  /** A peninsula: a 4 in half wall 60 in long across the room at y = 60, base runs on both faces. */
  function peninsula(height = 34.5) {
    const rm = room({ halves: [{ id: 1, a: [40 * IN, 60 * IN], b: [100 * IN, 60 * IN], thickness: 4 * IN, height: height * IN }] });
    const a = run("A", "h1a", 0, 48);
    const b = run("B", "h1b", 0, 48);
    rm.runs = [a, b];
    return { rm, a, b };
  }
  const inch = (v: number[]) => v.map((x) => r6(x / IN));

  it("gives each face of a half wall, facing out from it", () => {
    const { rm } = peninsula();
    const fa = face(rm, "h1a");
    const fb = face(rm, "h1b");
    expect([inch(fa.a), fa.n.map(r6), fa.u.map(r6)]).toEqual([[40, 62], [0, 1], [-1, 0]]);
    expect([inch(fb.a), fb.n.map(r6), fb.u.map(r6)]).toEqual([[40, 58], [0, -1], [1, 0]]);
    expect(wallName("h1a")).toBe("H1a");
    expect(wallName(2)).toBe("3");
    // The face on the side you are on.
    expect(nearestWall(rm, [70 * IN, 66 * IN], 6 * IN)).toMatchObject({ wall: "h1a" });
    expect(nearestWall(rm, [70 * IN, 55 * IN], 6 * IN)).toMatchObject({ wall: "h1b" });
    expect(nearestWall(rm, [70 * IN, 66 * IN], 6 * IN, true)).toBeNull();
  });

  it("puts cabinets back to back, labels both runs, and one top over both", () => {
    const { rm, a, b } = peninsula();
    const cabs = [cabOn(rm, a, 1, "A1 · Base 1", 24, 0), cabOn(rm, a, 2, "A2 · Base 2", 24, 24), cabOn(rm, b, 3, "B1 · Base 3", 24, 0)];
    const m = membership(rm, cabs);
    expect(m.byRun.get("A")!.map((x) => x.label)).toEqual(["A1", "A2"]);
    expect(m.byRun.get("B")!.map((x) => x.label)).toEqual(["B1"]);
    expect(check(rm, cabs, fmt).filter((x) => x.tone === "error")).toEqual([]);
    // Backs on the faces: A1's at y = 62, B1's at y = 58.
    expect(Math.min(...inch(footprint(cabs[0]).corners.map((p) => p[1])))).toBe(62);
    expect(Math.max(...inch(footprint(cabs[2]).corners.map((p) => p[1])))).toBe(58);
    const t = tops(rm);
    expect(t.map((x) => x.name)).toEqual(["Top H1"]);
    const ys = inch(t[0].poly.map((p) => p[1]));
    const xs = inch(t[0].poly.map((p) => p[0]));
    // 24 + 1 past each face, the wall between: 33 to 87; along the runs: 40 to 88.
    expect([Math.min(...ys), Math.max(...ys), Math.min(...xs), Math.max(...xs)]).toEqual([33, 87, 40, 88]);
    expect(r6(t[0].z0 / IN)).toBe(34.5);
    // Back-to-back ends line up.
    expect(r6(snapOnWall(rm, "h1b", 47.5 * IN, 0.5 * IN, 2 * IN, "base").s / IN)).toBe(48);
  });

  it("offers to lower a half wall higher than its cabinets, and stops for a cabinet in one", () => {
    const { rm, a } = peninsula(42);
    const low = check(rm, [], fmt).find((x) => x.fix?.kind === "lower");
    expect(low?.text).toBe("H1 is 7.5 higher than its base cabinets (34.5): the top over both sides would not sit on them.");
    expect(low?.fix?.half).toBe(1);
    expect(r6(low!.fix!.to! / IN)).toBe(34.5);
    expect(check({ ...rm, top: { ...rm.top, on: false } }, [], fmt).some((x) => x.fix?.kind === "lower")).toBe(false);
    // A cabinet standing across the half wall.
    const across = cabOn(rm, a, 1, "Base 1", 24, 0);
    across.world = { ...across.world, translation: [across.world.translation[0], 70 * IN, 0] };
    expect(check(rm, [across], fmt).some((x) => x.text === "Base 1 stands in half wall H1: move it (Place).")).toBe(true);
  });

  it("puts a top over a base run on a room wall, past its front by the overhang", () => {
    const rm = room();
    rm.runs = [run("A", 0, 0, 96), run("U", 0, 0, 96, "wall")];
    const t = tops(rm);
    expect(t.map((x) => x.name)).toEqual(["Top A"]);
    expect(Math.max(...inch(t[0].poly.map((p) => p[1])))).toBe(25);
    expect(tops({ ...rm, top: { ...rm.top, on: false } })).toEqual([]);
  });

  it("adds uppers over base runs, around a window and the uppers already there", () => {
    const rm = room({ openings: [{ id: 1, wall: 0, from: 40 * IN, to: 76 * IN, kind: "window", sill: 42 * IN, head: 78 * IN }] });
    rm.runs = [run("A", 0, 0, 120), run("B", 0, 100, 120, "wall")];
    const ups = uppersOver(rm, rm.runs, { depth: 12 * IN, height: 30 * IN, bottom: 54 * IN });
    expect(ups.map((u) => [u.id, u.kind, u.wall, r6(u.from / IN), r6(u.to / IN)])).toEqual([["C", "wall", 0, 0, 40], ["D", "wall", 0, 76, 100]]);
    // A gap narrower than a 9 in cabinet gets none.
    rm.runs.push(run("E", 0, 0, 35, "wall"));
    expect(uppersOver(rm, rm.runs, { depth: 12 * IN, height: 30 * IN, bottom: 54 * IN }).map((u) => u.id)).toEqual(["C"]);
    expect(MIN_RUN).toBeCloseTo(9 * IN);
  });

  it("reads half walls back, drops runs on one that is gone, and fills in an older room", () => {
    const { rm } = peninsula();
    rm.runs.push(run("C", "h7a", 0, 10));
    const back = readRoom(JSON.parse(JSON.stringify(rm)))!;
    expect(back.halves).toHaveLength(1);
    expect(back.runs.map((r) => r.id)).toEqual(["A", "B"]);
    const old = readRoom({ v: 1, walls: room().walls, runs: [run("A", 0, 0, 96)], openings: [] })!;
    expect(old.halves).toEqual([]);
    expect(old.top.on).toBe(true);
    expect(old.runs).toHaveLength(1);
  });
});

describe("check: what a layout must not get past", () => {
  const errors = (rm: Room, cabs: Cab[]) => check(rm, cabs, fmt).filter((f) => f.tone === "error").map((f) => f.text);
  /** The cabinet turned by `deg` about its box's middle, where it stands. */
  const turned = (c: Cab, deg: number): Cab => {
    const [co, si] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
    const L = c.world.linear;
    const linear = [0, 1, 2].map((i) => [0, 1, 2].map((j) => (i === 0 ? co * L[0][j] - si * L[1][j] : i === 1 ? si * L[0][j] + co * L[1][j] : L[2][j])));
    const mid = [0, 1, 2].map((k) => (c.min[k] + c.max[k]) / 2) as [number, number, number];
    const was = apply(c.world, mid);
    const now = apply({ linear, translation: [0, 0, 0] }, mid);
    return { ...c, world: { linear, translation: [was[0] - now[0], was[1] - now[1], was[2] - now[2]] } };
  };

  it("a clean run has no error, and the same cabinet turned to face the wall, or tilted 2 degrees, is one", () => {
    const rm = room();
    const A = run("A", 0, 0, 96);
    rm.runs = [A];
    const c = cabOn(rm, A, 1, "A1 · Base 1", 24, 12);
    expect(errors(rm, [c])).toEqual([]);
    expect(membership(rm, [c]).loose).toHaveLength(0);
    for (const deg of [180, 2, -2]) {
      const t = turned(c, deg);
      expect(membership(rm, [t]).loose, `${deg}`).toHaveLength(1);
      expect(errors(rm, [t]).join(" "), `${deg}`).toMatch(/not square to run A|is in wall 1/);
    }
    expect(errors(rm, [turned(c, 180)])).toEqual(["A1 · Base 1 is not square to run A, or faces the wall: Place it again."]);
  });

  it("a cabinet pushed into the wall is an error, and no longer on its run", () => {
    const rm = room();
    const A = run("A", 0, 0, 96);
    rm.runs = [A];
    const c = cabOn(rm, A, 1, "A1 · Base 1", 24, 12);
    const inside: Cab = { ...c, world: { ...c.world, translation: [c.world.translation[0], c.world.translation[1] - IN, c.world.translation[2]] } };
    expect(errors(rm, [inside])).toContain("A1 · Base 1 is in wall 1: move it (Place).");
    expect(membership(rm, [inside]).loose).toHaveLength(1);
  });

  it("a wall cabinet higher than the walls is an error", () => {
    const rm = room();
    rm.walls.height = 80 * IN;
    const A = run("A", 0, 0, 96, "wall");
    rm.runs = [A];
    const c = cabOn(rm, A, 1, "A1 · Wall 1", 24, 0, { min: [0, 0, 0], max: [24 * IN, 12 * IN, 30 * IN] });
    expect(errors(rm, [c])).toEqual(["A1 · Wall 1 is 4 higher than the walls (80)."]);
    rm.walls.height = 96 * IN;
    expect(errors(rm, [c])).toEqual([]);
  });

  it("runs on one wall may not overlap where they share the floor or the wall, and none runs past its wall", () => {
    const rm = room();
    rm.runs = [run("A", 0, 0, 60), run("B", 0, 40, 100)];
    expect(errors(rm, [])).toEqual(["Runs A and B overlap on wall 1: shorten one (Change run)."]);
    // Uppers over a base run are as meant; a tall run takes both.
    rm.runs = [run("A", 0, 0, 60), run("B", 0, 0, 60, "wall")];
    expect(errors(rm, [])).toEqual([]);
    rm.runs = [run("A", 0, 0, 60, "tall"), run("B", 0, 40, 100, "wall")];
    expect(errors(rm, [])).toHaveLength(1);
    rm.runs = [run("A", 0, 0, 60), run("B", 0, 60, 100), run("C", 1, 0, 60)];
    expect(errors(rm, [])).toEqual([]);
    rm.runs = [run("A", 0, 100, 200)];
    expect(errors(rm, [])).toEqual(["Run A is longer than wall 1: shorten it."]);
  });

  it("openings on one wall may not overlap, but one window may be over another", () => {
    const rm = room();
    const door = { id: 1, wall: 0, from: 24 * IN, to: 60 * IN, kind: "door" as const, sill: 0, head: 80 * IN };
    const window = { id: 2, wall: 0, from: 40 * IN, to: 76 * IN, kind: "window" as const, sill: 42 * IN, head: 78 * IN };
    rm.openings = [door, window];
    expect(errors(rm, [])).toEqual(["The door and the window on wall 1 overlap: change one."]);
    rm.openings = [window, { ...window, id: 3, sill: 80 * IN, head: 92 * IN }];
    expect(errors(rm, [])).toEqual([]);
    rm.openings = [door, { ...window, from: 60 * IN, to: 90 * IN }];
    expect(errors(rm, [])).toEqual([]);
  });

  it("a room read back keeps countertops off when its top's sizes are no good", () => {
    const rm = room();
    const raw = JSON.parse(JSON.stringify({ ...rm, top: { on: false, thickness: 0.03, overhang: -0.01 } }));
    expect(readRoom(raw)!.top.on).toBe(false);
  });
});

describe("a cabinet deeper than its run", () => {
  it("is one warning with a button that makes the run as deep as the cabinet", () => {
    const rm = room();
    const r = run("A", 0, 0, 96);
    rm.runs = [r];
    // box(w, d): the box is d + 3/4 in deep with its door, so d = 24.25 is 25 in deep.
    const f = check(rm, [cabOn(rm, r, 1, "A1 · Base 1", 24, 0, box(24, 24.25))], fmt).filter((x) => x.text.includes("deeper than run"));
    expect(f.map((x) => x.text)).toEqual(["A1 is 25 deep, deeper than run A (24)."]);
    expect(f[0].fix?.kind).toBe("depth");
    expect(f[0].fix?.run).toBe("A");
    expect(f[0].fix?.to).toBeCloseTo(25 * IN, 9);
  });

  it("offers one button, on the first cabinet, that makes the run as deep as the deepest", () => {
    const rm = room();
    const r = run("A", 0, 0, 96);
    rm.runs = [r];
    const f = check(rm, [cabOn(rm, r, 1, "A1 · Base 1", 24, 0, box(24, 24.25)), cabOn(rm, r, 2, "A2 · Base 2", 24, 24, box(24, 25.25))], fmt).filter((x) => x.text.includes("deeper than run"));
    expect(f.map((x) => x.text)).toEqual(["A1 is 25 deep, deeper than run A (24).", "A2 is 26 deep, deeper than run A (24)."]);
    expect(f.map((x) => x.fix?.kind)).toEqual(["depth", undefined]);
    expect(f[0].fix?.to).toBeCloseTo(26 * IN, 9);
  });

  it("a cabinet no deeper than its run has no such finding", () => {
    const rm = room();
    const r = run("A", 0, 0, 96);
    rm.runs = [r];
    const f = check(rm, [cabOn(rm, r, 1, "A1 · Base 1", 24, 0, box(24, 23.25))], fmt);
    expect(f.some((x) => x.text.includes("deeper than run"))).toBe(false);
    expect(f.some((x) => x.fix?.kind === "depth")).toBe(false);
  });
});

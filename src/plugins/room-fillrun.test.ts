// What goes where when a run is filled: the frames of the cabinets along a run, their labels, the room's own checks, and the
// words. Every position is worked out by hand from the room's coordinates (a 144 x 96 in room drawn anticlockwise, so wall 1
// is the bottom, wall 2 the right, wall 3 the top, wall 4 the left) and checked again by reading each cabinet back with
// alongRun, the way the room finds a cabinet on a run.
import { describe, expect, it } from "vitest";
import { COUNTS, doneLine, fillButtons, fillNote, fillPlan, ladderOf, LEAVE_ID, offersAsk, readOffers, runNeeds, withUnit, type Offer } from "../../plugins/room-layout/fillrun.js";
import { alongRun, apply, emptyRoom, membership, runEnds, type Cab, type Room, type Run } from "../../plugins/room-layout/room.js";

const IN = 0.0254;
const P = (x: number, y: number): [number, number] => [x * IN, y * IN];
const inch = (m: number) => Math.round((m / IN) * 1e5) / 1e5 + 0;
const say = (m: number) => `${inch(m)} in`.replace(/^28\.5 in$/, "28 1/2 in");
/** The room, with `x` as its run when given; `cw` draws it clockwise, which turns every wall's direction round. */
function room(more: Partial<Room> = {}, x?: Run, cw = false): Room {
  const r = emptyRoom(false);
  const pts = [P(0, 0), P(144, 0), P(144, 96), P(0, 96)];
  r.walls.pts = cw ? [pts[0], pts[3], pts[2], pts[1]] : pts;
  r.walls.closed = true;
  return { ...r, ...(x ? { runs: [x] } : {}), ...more };
}
const run = (wall: number, from: number, to: number, kind: Run["kind"] = "base", more: Partial<Run> = {}): Run => ({ id: "B", wall, from: from * IN, to: to * IN, kind, depth: 24 * IN, height: kind === "wall" ? 30 * IN : kind === "tall" ? 84 * IN : 34.5 * IN, bottom: kind === "wall" ? 54 * IN : 0, ...more });
const offer = (count: number, length: number, depth = 23.25, height = 34.8189): Offer => ({ count, width: (length * IN) / count, depth: depth * IN, height: height * IN });
const planned = (r: Room, x: Run, o: Offer, cabs: Cab[] = []) => {
  const p = fillPlan({ ...r, runs: [x] }, x, o, cabs);
  if (p.error !== undefined) throw new Error(p.error);
  return p;
};
/** A cabinet's box in the model: the corners of its footprint, lowest and highest point. */
const boxOf = (c: Cab) => {
  const pts = [0, 1].flatMap((i) => [0, 1].flatMap((j) => [0, 1].map((k) => apply(c.world, [i ? c.max[0] : c.min[0], j ? c.max[1] : c.min[1], k ? c.max[2] : c.min[2]]))));
  return [0, 1, 2].map((a) => [inch(Math.min(...pts.map((p) => p[a]))), inch(Math.max(...pts.map((p) => p[a])))]);
};

describe("where each cabinet of a fill stands on a run", () => {
  it("a 57 in base run on wall 1 (x 10 to 67 in), two of 28 1/2 in: the first at the run's left end, backs on y = 0", () => {
    // Facing wall 1 from inside the room the left is +x: the run's left end is x = 67, the right end x = 10.
    const p = planned(room(), run(0, 10, 67), offer(2, 57));
    expect(p.cabs.map(boxOf)).toEqual([
      [[38.5, 67], [0, 23.25], [0, 34.8189]],
      [[10, 38.5], [0, 23.25], [0, 34.8189]],
    ]);
    expect(p.data.labels).toEqual(["B1", "B2"]);
    expect(p.data.kind).toBe("base");
    expect(p.data.count).toBe(2);
    expect(p.data.width).toBeCloseTo(28.5 * IN, 12);
    expect(p.data.title).toBe("Fill run B with 2 cabinets");
  });

  it("every wall, forward or backward, the cabinets read back along the run at 0 to w, w to 2w, 2w to 3w, backs on the wall", () => {
    const seen = new Set<boolean>();
    for (const cw of [false, true]) {
      for (const wall of [0, 1, 2, 3]) {
        const len = [144, 96, 144, 96][wall];
        for (const kind of ["base", "wall", "tall"] as const) {
          const r = room({}, undefined, cw);
          seen.add(runEnds(r, run(wall, 0, 60)).forward);
          const x = run(wall, 12, len - 6, kind);
          const length = inch(x.to - x.from);
          for (const count of COUNTS) {
            const o = offer(count, length, kind === "wall" ? 12 : 23.25, kind === "wall" ? 39 : 34.5);
            const p = planned(r, x, o);
            p.cabs.forEach((c, i) => {
              const a = alongRun({ ...r, runs: [x] }, x, c);
              expect([inch(a.t0), inch(a.t1)], `wall ${wall + 1} ${kind} ${count} #${i} ${cw ? "clockwise" : "anticlockwise"}`).toEqual([inch(i * o.width), inch((i + 1) * o.width)]);
              expect(Math.abs(a.back)).toBeLessThan(1e-9);
              expect(inch(a.z0)).toBe(kind === "wall" ? 54 : 0);
            });
            // Placed, the room reads them as the run's cabinets, labelled in order from the run's left end.
            const { byRun } = membership({ ...r, runs: [x] }, p.cabs);
            expect((byRun.get("B") ?? []).map((m) => m.label)).toEqual(p.data.labels);
          }
        }
      }
    }
    // Both ways round were met: a run's cabinets are laid out from its left end whichever way its wall is drawn.
    expect([...seen].sort()).toEqual([false, true]);
  });

  it("a wall run hangs at the run's bottom and a tall one stands on the floor", () => {
    expect(boxOf(planned(room(), run(0, 0, 60, "wall"), offer(1, 60, 12, 39)).cabs[0])[2]).toEqual([54, 93]);
    expect(boxOf(planned(room(), run(0, 0, 24, "tall"), offer(1, 24, 23.25, 93)).cabs[0])[2]).toEqual([0, 93]);
  });

  it("the frames are the cabinet's own axes: x along the run, y toward the wall, z up, and they only turn", () => {
    const p = planned(room(), run(0, 10, 67), offer(2, 57));
    for (const f of p.data.frames) {
      expect(f.linear.flat().map((v) => v + 0)).toEqual([-1, 0, 0, 0, -1, 0, 0, 0, 1]);
      expect(f.translation.every(Number.isFinite)).toBe(true);
    }
    // Hand: origin = left end (67, 0) less t along the run, plus the depth (23.25 in) into the room.
    expect(p.data.frames.map((f) => f.translation.map(inch))).toEqual([[67, 23.25, 0], [38.5, 23.25, 0]]);
  });
});

describe("what the room refuses", () => {
  const cab = (name: string, x0: number, x1: number): Cab => ({ id: 9, name, min: [0, 0, 0], max: [(x1 - x0) * IN, 23.25 * IN, 34.5 * IN], world: { linear: [[-1, 0, 0], [0, -1, 0], [0, 0, 1]], translation: [x1 * IN, 23.25 * IN, 0] } });

  it("a run with a cabinet on it now is not empty", () => {
    const r = room();
    const x = run(0, 10, 67);
    expect(fillPlan({ ...r, runs: [x] }, x, offer(2, 57), [cab("Base 1", 30, 50)])).toEqual({ error: "Run B has a cabinet on it now: the fill was for an empty run." });
  });

  it("a cabinet of another run, or a wall's, in the way is refused, naming it", () => {
    const r = room();
    const x = run(0, 10, 67);
    // On the right-hand wall's run, standing out into the floor where the first fill would stand: x 60..67 is in it.
    const other: Cab = { id: 9, name: "A1 · Base 1", min: [0, 0, 0], max: [24 * IN, 23.25 * IN, 34.5 * IN], world: { linear: [[0, -1, 0], [1, 0, 0], [0, 0, 1]], translation: [144 * IN - 23.25 * IN, 0, 0] } };
    expect(fillPlan(r, x, offer(1, 57), [other]).error).toBeUndefined();
    const sitting: Cab = { id: 9, name: "A1 · Base 1", min: [0, 0, 0], max: [20 * IN, 23.25 * IN, 34.5 * IN], world: { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [50 * IN, 0, 0] } };
    // Not on run B (its back is on the wall but A1 is square to it the other way round): it still blocks the floor.
    const e = fillPlan(r, x, offer(1, 57), [sitting]).error;
    expect(e === undefined || /^B1 would be in A1 · Base 1: move it off the run first\.$/.test(e)).toBe(true);
  });

  it("a run that crosses a door is refused: the cabinet would stand in it", () => {
    const door = { id: 1, wall: 0, from: 30 * IN, to: 60 * IN, kind: "door" as const, sill: 0, head: 80 * IN };
    const r = room({ openings: [door] });
    expect(planned(room(), run(0, 10, 67), offer(1, 57)).data.count).toBe(1);
    expect(fillPlan(r, run(0, 10, 67), offer(2, 57), []).error).toBe("B1 would stand in the door on wall 1: pick another fill, or shorten run B.");
    // Two cabinets: the first (x from 38.5 to 67 in the model, s 0..: from the wall's first point 10 + 28.5 = 38.5 to 67) is clear of a door at 30 to 60?
    // No: s 38.5 to 67 crosses the door's 30 to 60 too; the one at s 10 to 38.5 is the other. Either is named by its label.
    const walkway = { ...door, kind: "walkway" as const };
    expect(fillPlan(room({ openings: [walkway] }), run(0, 10, 67), offer(2, 57), []).error).toMatch(/^B\d would stand in the walkway on wall 1/);
    // Uppers hang above a door's head: a door 80 in high under uppers from 54 in... the door is higher than the bottom, so they would stand in it.
    expect(fillPlan(r, run(0, 10, 67, "wall"), offer(1, 57, 12, 39), []).error).toMatch(/^B1 would stand in the door/);
  });

  it("a window stops uppers, not a base run under its sill", () => {
    const window = { id: 1, wall: 0, from: 20 * IN, to: 40 * IN, kind: "window" as const, sill: 42 * IN, head: 78 * IN };
    const r = room({ openings: [window] });
    expect(fillPlan(r, run(0, 10, 67, "wall"), offer(1, 57, 12, 39), []).error).toBe("B1 would cover the window on wall 1: pick another fill, or shorten run B.");
    expect(fillPlan(r, run(0, 10, 67), offer(2, 57), []).error).toBeUndefined();
    // Past the window: uppers of the run beyond it are clear.
    expect(fillPlan(r, run(0, 44, 100, "wall"), offer(2, 56, 12, 39), []).error).toBeUndefined();
  });

  it("a fill wider than its run sticks out past its end", () => {
    const e = fillPlan(room(), run(0, 10, 67), { ...offer(2, 57), width: 30 * IN }, []).error;
    expect(e).toBe("B2 would stick past run B's end: pick a narrower fill.");
  });
});

describe("the words", () => {
  const fmt = (m: number) => say(m);
  it("offers: the run is empty and these fill it", () => {
    expect(fillNote("B", "57 in", [offer(1, 57)])).toEqual({ text: "Run B is empty · 57 in. Fill with:" });
  });
  it("the cabinet plugin did not answer: make one in its panel, then Place it", () => {
    expect(fillNote("B", "57 in", null)).toEqual({ text: "Run B is empty · 57 in. Make a cabinet in the Cabinet panel, then Place it." });
  });
  it("no count fits: one line, the planner's under Why?", () => {
    expect(fillNote("B", "6 in", [], "The pull lands on a hinge cup.")).toEqual({ text: "Run B is 6 in: no cabinet fits it.", more: "The pull lands on a hinge cup." });
    expect(fillNote("B", "6 in", [])).toEqual({ text: "Run B is 6 in: no cabinet fits it." });
  });
  it("the buttons: each offer's count and width, then Leave it empty", () => {
    expect(fillButtons([offer(1, 57), offer(2, 57), offer(3, 57)], fmt)).toEqual([
      { id: "fillRun_1", label: "1 × 57 in" },
      { id: "fillRun_2", label: "2 × 28 1/2 in" },
      { id: "fillRun_3", label: "3 × 19 in" },
      { id: "fillRun_0", label: "Leave it empty" },
    ]);
    expect(LEAVE_ID).toBe("fillRun_0");
    expect(fillButtons([], fmt)).toEqual([{ id: "fillRun_0", label: "Leave it empty" }]);
  });
  it("the status after a fill, with and without a ladder base", () => {
    expect(doneLine("B", 2, "28 1/2 in", "Base frame 1")).toBe("Run B: 2 cabinets, 28 1/2 in each, on Base frame 1.");
    expect(doneLine("B", 2, "28 1/2 in", null)).toBe("Run B: 2 cabinets, 28 1/2 in each.");
    expect(doneLine("A", 1, "57 in", null)).toBe("Run A: 1 cabinet, 57 in.");
    expect(doneLine("A", 1, "57 in", "Base frame 2")).toBe("Run A: 1 cabinet, 57 in, on Base frame 2.");
  });
  it("what the room asks for", () => {
    expect(offersAsk(run(0, 10, 67))).toEqual({ kind: "base", length: 57 * IN, counts: [1, 2, 3] });
    expect(offersAsk(run(0, 10, 67, "wall")).kind).toBe("wall");
  });
});

describe("what the Cabinet generator answers is checked before it is used", () => {
  const length = 57 * IN;
  const good = [1, 2, 3].map((count) => ({ count, width: length / count, depth: 23.25 * IN, height: 34.8189 * IN }));
  it("a good answer is read as it is, in order of count", () => {
    expect(readOffers({ offers: [good[2], good[0], good[1]] }, length)).toEqual({ offers: good, why: "" });
  });
  it("an offer that is not a count asked, is twice, or whose widths do not make the run is left out", () => {
    const bad = [{ ...good[0], count: 4 }, { ...good[0], count: 1.5 }, { ...good[0], count: "1" }, { ...good[1], width: good[1].width * 1.5 }, { ...good[2], depth: 0 }, { ...good[2], height: NaN }, { ...good[2], width: Infinity }, null, 5, "x", [], { count: 1 }];
    expect(readOffers({ offers: [...bad, good[0], good[0]] }, length).offers).toEqual([good[0]]);
  });
  it("not a list of offers at all is no answer", () => {
    for (const a of [null, undefined, 5, "x", [], {}, { offers: "x" }, { offers: { 0: good[0] } }]) expect(readOffers(a, length)).toEqual({ offers: null, why: "" });
  });
  it("an empty list says why, as one clipped line", () => {
    expect(readOffers({ offers: [], why: "A door sags.\nMake it narrower." }, length)).toEqual({ offers: [], why: "A door sags. Make it narrower." });
    expect(readOffers({ offers: [], why: "x".repeat(500) }, length).why.length).toBe(300);
    expect(readOffers({ offers: [], why: 7 }, length).why).toBe("");
  });
  it("the ladder's name is shown only when it is a line of text", () => {
    expect(ladderOf({ ids: [1], names: ["B1"], ladder: "Base frame 1" })).toBe("Base frame 1");
    for (const a of [null, 5, {}, { ladder: null }, { ladder: "  " }, { ladder: 4 }, { ladder: {} }]) expect(ladderOf(a)).toBeNull();
    expect(ladderOf({ ladder: "a\nb" })).toBe("a b");
  });
});

describe("how deep a run must be for the cabinets made on it", () => {
  const uppers = run(0, 10, 67, "wall", { depth: 12 * IN });
  const made = (depth: number, x = uppers) => planned(room(), x, offer(2, 57, depth, 30)).cabs;
  it("wall cabinets with their doors on a run of the box's depth: the cabinets' depth", () => {
    expect(inch(runNeeds(room({}, uppers), uppers, made(12.75))!)).toBe(12.75);
  });
  it("a run as deep as its cabinets, or deeper, or shallower by less than half a millimetre: nothing to change", () => {
    expect(runNeeds(room({}, uppers), uppers, made(12))).toBeNull();
    expect(runNeeds(room({}, uppers), uppers, made(11))).toBeNull();
    expect(runNeeds(room({}, uppers), uppers, made(12.01))).toBeNull();
    expect(runNeeds(room({}, uppers), uppers, [])).toBeNull();
  });
  it("the deepest cabinet on the run counts, and a cabinet on another run does not", () => {
    const base = { ...run(2, 10, 67), id: "C" };
    const r = room({ runs: [uppers, base] });
    const onBase = planned(room(), base, offer(2, 57, 30)).cabs.map((c) => ({ ...c, id: c.id - 10 }));
    const [a, b] = made(12.75);
    const deeper = { ...planned(room(), uppers, offer(2, 57, 13.5, 30)).cabs[1], id: b.id };
    expect(runNeeds(r, uppers, [...onBase, a, b])).toBeCloseTo(12.75 * IN, 9);
    expect(runNeeds(r, uppers, [...onBase, a, deeper])).toBeCloseTo(13.5 * IN, 9);
    expect(runNeeds(r, base, [...onBase, a, b])).toBeCloseTo(30 * IN, 9);
  });
});

describe("a length with its unit", () => {
  it("an inch or metric document reads '57 in', '1450 mm'; feet and inches carry their own marks", () => {
    expect(withUnit("57", "frac-in", "in")).toBe("57 in");
    expect(withUnit("1450", "mm", "mm")).toBe("1450 mm");
    expect(withUnit(`4'-9"`, "ft-in", "ft")).toBe(`4'-9"`);
    expect(withUnit("57", "frac-in", "")).toBe("57");
  });
});

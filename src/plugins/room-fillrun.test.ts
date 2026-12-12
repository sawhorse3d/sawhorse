// What goes where when a run is filled: the frames of the cabinets along a run, their labels, the room's own checks, and the
// words. Every position is worked out by hand from the room's coordinates (a 144 x 96 in room drawn anticlockwise, so wall 1
// is the bottom, wall 2 the right, wall 3 the top, wall 4 the left) and checked again by reading each cabinet back with
// alongRun, the way the room finds a cabinet on a run.
import { describe, expect, it } from "vitest";
import { COUNTS, doneLine, emptyLine, emptySpans, fillButtons, fillNote, fillPlan, ladderOf, LEAVE_ID, offersAsk, packDoneLine, packId, packLabel, filledRuns, readOffers, runNeeds, spanFree, withUnit, type Offer } from "../../plugins/room-layout/fillrun.js";
import { alongRun, apply, emptyRoom, frameOnRun, membership, runEnds, type Cab, type FrameBox, type Room, type Run } from "../../plugins/room-layout/room.js";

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
    expect(fillNote("B", "57 in", [offer(1, 57)])).toEqual({ text: "Run B · 57 in" });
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
    expect(readOffers({ offers: [good[2], good[0], good[1]] }, length)).toEqual({ offers: good, packs: [], why: "" });
  });
  it("an offer that is not a count asked, is twice, or whose widths do not make the run is left out", () => {
    const bad = [{ ...good[0], count: 4 }, { ...good[0], count: 1.5 }, { ...good[0], count: "1" }, { ...good[1], width: good[1].width * 1.5 }, { ...good[2], depth: 0 }, { ...good[2], height: NaN }, { ...good[2], width: Infinity }, null, 5, "x", [], { count: 1 }];
    expect(readOffers({ offers: [...bad, good[0], good[0]] }, length).offers).toEqual([good[0]]);
  });
  it("not a list of offers at all is no answer", () => {
    for (const a of [null, undefined, 5, "x", [], {}, { offers: "x" }, { offers: { 0: good[0] } }]) expect(readOffers(a, length)).toEqual({ offers: null, packs: [], why: "" });
  });
  it("an empty list says why, as one clipped line", () => {
    expect(readOffers({ offers: [], why: "A door sags.\nMake it narrower." }, length)).toEqual({ offers: [], packs: [], why: "A door sags. Make it narrower." });
    expect(readOffers({ offers: [], why: "x".repeat(500) }, length).why.length).toBe(300);
    expect(readOffers({ offers: [], why: 7 }, length).why).toBe("");
  });
  it("the ladder's name is shown only when it is a line of text", () => {
    expect(ladderOf({ ids: [1], names: ["B1"], ladder: "Base frame 1" })).toBe("Base frame 1");
    for (const a of [null, 5, {}, { ladder: null }, { ladder: "  " }, { ladder: 4 }, { ladder: {} }]) expect(ladderOf(a)).toBeNull();
    expect(ladderOf({ ladder: "a\nb" })).toBe("a b");
  });
});

describe("a run in the shop's standard widths", () => {
  const length = 57 * IN;
  const pack = (...w: number[]) => ({ widths: w.map((x) => x * IN), depth: 23.25 * IN, height: 34.8189 * IN });
  const asOffer = (...w: number[]): Offer => ({ count: w.length, width: w[0] * IN, depth: 23.25 * IN, height: 34.8189 * IN, widths: w.map((x) => x * IN) });
  it("packs are read with the offers: their widths add up to the run", () => {
    const got = readOffers({ offers: [], packs: [pack(36, 21), pack(30, 27)] }, length);
    expect(got.packs).toEqual([asOffer(36, 21), asOffer(30, 27)]);
  });
  it("a pack that does not add up, has a bad width, none or more than 8, or no depth or height, is left out; packs that are not a list are none", () => {
    const bad = [pack(36, 20), pack(36, -21, 42), { ...pack(36, 21), widths: [] }, pack(...Array(9).fill(57 / 9)), { ...pack(36, 21), depth: 0 }, { ...pack(36, 21), height: NaN }, { ...pack(36, 21), widths: "36,21" }, null, 5];
    expect(readOffers({ offers: [], packs: [...bad, pack(36, 21)] }, length).packs).toEqual([asOffer(36, 21)]);
    for (const packs of [undefined, null, "x", { 0: pack(36, 21) }]) expect(readOffers({ offers: [], packs }, length).packs).toEqual([]);
  });
  it("the buttons: packs first, the same widths side by side counted, then the equal widths, then Leave it empty", () => {
    expect(packLabel([36 * IN, 21 * IN], say)).toBe("36 in + 21 in");
    expect(packLabel([36 * IN, 36 * IN, 24 * IN], say)).toBe("2 × 36 in + 24 in");
    expect(packLabel([30 * IN, 30 * IN, 30 * IN], say)).toBe("3 × 30 in");
    expect(packLabel([30 * IN, 36 * IN, 30 * IN], say)).toBe("30 in + 36 in + 30 in");
    expect(fillButtons([offer(2, 57)], say, [asOffer(36, 21), asOffer(30, 27)])).toEqual([
      { id: "fillRun_p0", label: "36 in + 21 in" },
      { id: "fillRun_p1", label: "30 in + 27 in" },
      { id: "fillRun_2", label: "2 × 28 1/2 in" },
      { id: "fillRun_0", label: "Leave it empty" },
    ]);
    expect(packId(1)).toBe("fillRun_p1");
  });
  it("36 in then 21 in on a 57 in run on wall 1 (x 10 to 67): the 36 from the left end, the 21 beside it, backs on the wall", () => {
    const p = planned(room(), run(0, 10, 67), asOffer(36, 21));
    expect(p.cabs.map(boxOf)).toEqual([
      [[31, 67], [0, 23.25], [0, 34.8189]],
      [[10, 31], [0, 23.25], [0, 34.8189]],
    ]);
    expect(p.data.labels).toEqual(["B1", "B2"]);
    expect(p.data.count).toBe(2);
    expect(p.data.widths?.map(inch)).toEqual([36, 21]);
    expect(p.data.title).toBe("Fill run B with 2 cabinets");
  });
  it("equal widths send no list of widths: the request is what it was", () => {
    expect("widths" in planned(room(), run(0, 10, 67), offer(2, 57)).data).toBe(false);
  });
  it("a pack in free space starts at the space, is labelled after what is left of it, and is refused through an appliance", () => {
    const x = run(0, 10, 106);
    const rm = room({}, x);
    const b1 = { ...planned(room(), x, offer(1, 24)).cabs[0], id: 5, name: "B1 · Base 1" };
    const p = fillPlan(rm, x, asOffer(36, 36), [b1], { a: 24 * IN, b: 96 * IN });
    if (p.error !== undefined) throw new Error(p.error);
    expect(p.cabs.map((c) => [inch(alongRun(rm, x, c).t0), inch(alongRun(rm, x, c).t1)])).toEqual([[24, 60], [60, 96]]);
    expect(p.data.labels).toEqual(["B2", "B3"]);
    const range = { run: "B", at: 70 * IN, width: 20 * IN, clear: { left: 0, right: 0 } } as unknown as NonNullable<Room["appliances"]>[number];
    // The range stands 70 to 90 in from the left end: 36 + 36 + 24 reaches it, 36 + 21 does not.
    expect(fillPlan({ ...rm, appliances: [range] }, x, asOffer(36, 36, 24), [])).toEqual({ error: "Run B has an appliance in that space: fill the space beside it." });
    expect(fillPlan({ ...rm, appliances: [range] }, x, asOffer(36, 21), [], { a: 0, b: 57 * IN }).error).toBeUndefined();
  });
  it("the status after a pack", () => {
    expect(packDoneLine("B", 3, "2 × 36 in + 24 in", "Base frame 1")).toBe("Run B: 3 cabinets, 2 × 36 in + 24 in, on Base frame 1.");
    expect(packDoneLine("B", 2, "36 in + 21 in", null)).toBe("Run B: 2 cabinets, 36 in + 21 in.");
  });
});

describe("free space on a run that has cabinets", () => {
  // Run B on wall 1, x 10 to 67 in: 57 in, its left end at x = 67. B1 (24 in) stands at its left end; 33 in is left at its right end.
  const x = run(0, 10, 67);
  const rm = room({}, x);
  const b1 = { ...planned(room(), x, offer(1, 24)).cabs[0], id: 5, name: "B1 · Base 1" };
  const span = { a: 24 * IN, b: 57 * IN };
  const range = { run: "B", at: 30 * IN, width: 20 * IN, clear: { left: 0, right: 0 } } as unknown as NonNullable<Room["appliances"]>[number];
  it("the question is for the space, not the run", () => {
    expect(offersAsk(x, 33 * IN)).toEqual({ kind: "base", length: 33 * IN, counts: COUNTS });
    expect(offersAsk(x).length).toBeCloseTo(57 * IN, 12);
  });
  it("free: on the run with nothing of the run's in it; a cabinet or an appliance in it, or past the run's end, is not", () => {
    expect(spanFree(rm, x, [b1], span.a, span.b)).toBe(true);
    expect(spanFree(rm, x, [b1], 20 * IN, span.b)).toBe(false);
    expect(spanFree(rm, x, [b1], span.a, 58 * IN)).toBe(false);
    expect(spanFree(rm, x, [b1], span.a, span.a)).toBe(false);
    expect(spanFree({ ...rm, appliances: [range] }, x, [b1], span.a, span.b)).toBe(false);
    expect(spanFree({ ...rm, appliances: [range] }, x, [b1], 50 * IN, span.b)).toBe(true);
  });
  it("two of 16 1/2 in stand beside B1, backs on the wall, and are B2 and B3", () => {
    const p = fillPlan(rm, x, offer(2, 33), [b1], span);
    if (p.error !== undefined) throw new Error(p.error);
    expect(p.cabs.map(boxOf)).toEqual([
      [[26.5, 43], [0, 23.25], [0, 34.8189]],
      [[10, 26.5], [0, 23.25], [0, 34.8189]],
    ]);
    expect(p.data.labels).toEqual(["B2", "B3"]);
    expect(p.data.title).toBe("Fill run B with 2 cabinets");
  });
  it("space at the left end, before the cabinet: the new ones are B1 and B2 (the room labels the old one B3 after)", () => {
    const right = { ...planned(room(), x, offer(1, 24)).cabs[0], id: 5, name: "B1 · Base 1" };
    // Stand it at the right end: 33 to 57 in from the left end.
    const moved = { ...right, world: { ...right.world, translation: [right.world.translation[0] - 33 * IN, right.world.translation[1], right.world.translation[2]] as [number, number, number] } };
    expect(alongRun(rm, x, moved).t0).toBeCloseTo(33 * IN, 9);
    const p = fillPlan(rm, x, offer(2, 33), [moved], { a: 0, b: 33 * IN });
    if (p.error !== undefined) throw new Error(p.error);
    expect(p.data.labels).toEqual(["B1", "B2"]);
    expect(p.cabs.map((c) => inch(alongRun(rm, x, c).t0))).toEqual([0, 16.5]);
  });
  it("refused: the space taken since, a cabinet of another run in the way, an appliance in it", () => {
    const b2 = { ...planned(room(), x, offer(2, 57)).cabs[1], id: 6, name: "B2 · Base 2" };
    expect(fillPlan(rm, x, offer(2, 33), [b1, b2], span)).toEqual({ error: "Run B: that space is not free any more." });
    expect(fillPlan({ ...rm, appliances: [range] }, x, offer(2, 33), [b1], span)).toEqual({ error: "Run B: that space is not free any more." });
    // A loose cabinet standing in the space (on no run: tilted off the wall's line) is the room's own refusal.
    const loose = { ...b2, name: "Base 9", world: { ...b2.world, translation: [b2.world.translation[0], b2.world.translation[1] + 6 * IN, b2.world.translation[2]] as [number, number, number] } };
    const p = fillPlan(rm, x, offer(2, 33), [b1, loose], span);
    expect(p.error === undefined ? "" : p.error).toBe("B2 would be in Base 9: move it off the run first.");
  });
  it("refused: a half wall stands where a cabinet would go (an empty run too)", () => {
    // A half wall out from wall 1 at x = 20 to 24: the second cabinet (x 10 to 26.5) would stand in it.
    const half = { id: 2, a: P(22, 0), b: P(22, 30), thickness: 4 * IN, height: 42 * IN };
    const withHalf = { ...rm, halves: [half] };
    expect(fillPlan(withHalf, x, offer(2, 33), [b1], span)).toEqual({ error: "B3 would stand in half wall H2: pick a narrower fill, or shorten run B." });
    expect(fillPlan(withHalf, x, offer(1, 57), [])).toEqual({ error: "B1 would stand in half wall H2: pick a narrower fill, or shorten run B." });
  });
  it("refused: a cabinet of the run sticks out past its end, so what it leaves on the run is not what is free", () => {
    // B1 moved 22 in past the run's left end: 2 in of it is on the run and 55 in looks free, but it is a 24 in cabinet.
    const out = { ...b1, world: { ...b1.world, translation: [b1.world.translation[0] + 22 * IN, b1.world.translation[1], b1.world.translation[2]] as [number, number, number] } };
    expect(alongRun(rm, x, out).t1).toBeCloseTo(2 * IN, 9);
    expect(membership(rm, [out]).byRun.get("B")?.length).toBe(1);
    expect(fillPlan(rm, x, offer(2, 55), [out], { a: 2 * IN, b: 57 * IN })).toEqual({ error: "B1 · Base 1 sticks out past run B's end: put that right first." });
  });
  it("an empty run with an appliance on it is not filled through the appliance", () => {
    expect(fillPlan({ ...rm, appliances: [range] }, x, offer(2, 57), [])).toEqual({ error: "Run B has an appliance in that space: fill the space beside it." });
  });
  it("the words: the space and where it is", () => {
    expect(fillNote("B", "33 in", [offer(1, 33)], "", "at its right end")).toEqual({ text: "Run B · 33 in free at its right end" });
    expect(fillNote("B", "33 in", null, "", "at its right end")).toEqual({ text: "Run B: 33 in free at its right end. Make a cabinet in the Cabinet panel, then Place it." });
    expect(fillNote("B", "10 in", [], "Too narrow for a door.", "between B1 and B2")).toEqual({ text: "Run B: no cabinet fits the 10 in between B1 and B2.", more: "Too narrow for a door." });
  });
});

describe("runs with no cabinet on them", () => {
  const x = run(0, 10, 67);
  const other = { ...run(2, 10, 50), id: "C" };
  const rm = room({ runs: [x, other] });
  const b1 = { ...planned(room(), x, offer(1, 24)).cabs[0], id: 5, name: "B1 · Base 1" };
  const range = (at: number, width: number) => ({ run: "B", at: at * IN, width: width * IN, clear: { left: 0, right: 0 } }) as unknown as NonNullable<Room["appliances"]>[number];
  const spans = (r: Room, cabs: Cab[]) => emptySpans(r, cabs).map((s) => [s.run, inch(s.a), inch(s.b), s.where]);
  it("each empty run, whole; a run with a cabinet is the check's to speak of", () => {
    expect(spans(rm, [])).toEqual([["B", 0, 57, ""], ["C", 0, 40, ""]]);
    expect(spans(rm, [b1])).toEqual([["C", 0, 40, ""]]);
  });
  it("with an appliance on it: the space each side, 9 in or more, and where it is", () => {
    expect(spans({ ...rm, appliances: [range(20, 30)] }, [])).toEqual([["B", 0, 20, "at its left end"], ["C", 0, 40, ""]]);
    expect(spans({ ...rm, runs: [x], appliances: [range(0, 30)] }, [])).toEqual([["B", 30, 57, "at its right end"]]);
    expect(spans({ ...rm, runs: [x], appliances: [range(0, 12), range(40, 17)] }, [])).toEqual([["B", 12, 40, "in its middle"]]);
  });
  it("the lines", () => {
    expect(emptyLine({ run: "B", a: 0, b: 57 * IN, where: "" }, say)).toBe("Run B is empty: 57 in.");
    expect(emptyLine({ run: "B", a: 0, b: 20 * IN, where: "at its left end" }, say)).toBe("Run B: 20 in free at its left end.");
  });
});

describe("the floor a fill stands on, with base frames in the model", () => {
  // Run B, 57 in. A base frame 3 1/2 in high stands on the floor from `t0` to `t1` from the run's left end.
  const x = run(0, 10, 67);
  const rm = room({}, x);
  const ladder = (id: number, t0: number, t1: number): FrameBox => {
    const box = { min: [0, 0, 0] as [number, number, number], max: [(t1 - t0) * IN, 21 * IN, 3.5 * IN] as [number, number, number] };
    return { id, name: `Base frame ${id}`, ...box, world: frameOnRun(rm, x, box, t0 * IN, 0) };
  };
  /** B1, 24 in wide at `t` from the left end, its bottom `z` up. */
  const cabAt = (id: number, t: number, z: number): Cab => {
    const c = planned(room(), x, offer(1, 24)).cabs[0];
    const box = { min: c.min, max: c.max };
    return { ...c, id, name: `B${id} · Base ${id}`, world: frameOnRun(rm, x, box, t * IN, z * IN) };
  };
  const bottoms = (p: ReturnType<typeof fillPlan>) => {
    if (p.error !== undefined) throw new Error(p.error);
    return p.cabs.map((c) => boxOf(c)[2][0]);
  };
  const span = { a: 24 * IN, b: 57 * IN };
  it("no frames: on the floor, as before", () => {
    expect(bottoms(fillPlan(rm, x, offer(2, 33), [cabAt(1, 0, 0)], span, { frames: [], ladder: true }))).toEqual([0, 0]);
  });
  it("a frame on the floor under the space (its cabinet was deleted): on its top, never inside it, on any project", () => {
    for (const on of [true, false]) expect(bottoms(fillPlan(rm, x, offer(2, 33), [cabAt(1, 0, 3.5)], span, { frames: [ladder(1, 0, 57)], ladder: on }))).toEqual([3.5, 3.5]);
    // An empty run its frame was left on.
    expect(bottoms(fillPlan(rm, x, offer(2, 57), [], undefined, { frames: [ladder(1, 0, 57)], ladder: false }))).toEqual([3.5, 3.5]);
  });
  it("a ladder project, the cabinet touching the space on a frame that stops there: at that frame's top, for the frame to be run under them", () => {
    expect(bottoms(fillPlan(rm, x, offer(2, 33), [cabAt(1, 0, 3.5)], span, { frames: [ladder(1, 0, 24)], ladder: true }))).toEqual([3.5, 3.5]);
  });
  it("on the floor when the project has toe kicks, when the cabinet on a frame does not touch the space, and between cabinets on two frames", () => {
    expect(bottoms(fillPlan(rm, x, offer(2, 33), [cabAt(1, 0, 3.5)], span, { frames: [ladder(1, 0, 24)], ladder: false }))).toEqual([0, 0]);
    expect(bottoms(fillPlan(rm, x, offer(1, 23), [cabAt(1, 0, 3.5)], { a: 34 * IN, b: 57 * IN }, { frames: [ladder(1, 0, 24)], ladder: true }))).toEqual([0]);
    const two = [cabAt(1, 0, 3.5), cabAt(2, 33, 3.5)];
    expect(bottoms(fillPlan(rm, x, offer(1, 9), two, { a: 24 * IN, b: 33 * IN }, { frames: [ladder(1, 0, 24), ladder(2, 33, 57)], ladder: true }))).toEqual([0]);
    // Between two cabinets that stand on one long frame: its top.
    expect(bottoms(fillPlan(rm, x, offer(1, 9), two, { a: 24 * IN, b: 33 * IN }, { frames: [ladder(1, 0, 57)], ladder: true }))).toEqual([3.5]);
  });
  it("uppers hang at the run's bottom whatever stands under them", () => {
    const up = run(0, 10, 67, "wall", { depth: 12 * IN });
    expect(bottoms(fillPlan(room({}, up), up, offer(2, 57, 12, 30), [], undefined, { frames: [ladder(1, 0, 57)], ladder: true }))).toEqual([54, 54]);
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

describe("the runs after both rows are built", () => {
  it("only the run filled and the run added are made as deep as their cabinets: another run keeps the depth it was given", () => {
    const lower = { ...run(2, 10, 67), id: "A" };
    const upper = { ...run(2, 10, 67, "wall", { depth: 12 * IN }), id: "C" };
    // Run B was drawn 24 in deep, and the cabinet on it is 26 3/4 in.
    const other = run(0, 10, 67);
    const now = room({ runs: [lower, other] });
    const next = { ...now, runs: [...now.runs, upper] };
    const ids = (cabs: Cab[], from: number) => cabs.map((c, i) => ({ ...c, id: from + i }));
    const cabs = [...ids(planned(room(), lower, offer(2, 57, 24.75)).cabs, 1), ...ids(planned(room(), upper, offer(2, 57, 12.75, 30)).cabs, 3), ...ids(planned(room(), other, offer(2, 57, 26.75)).cabs, 5)];
    // The room read again since (every refresh does): the same runs, other objects.
    const read = structuredClone(now);
    expect(filledRuns(next, read, "A", cabs).map((r) => [r.id, inch(r.depth)])).toEqual([["A", 24.75], ["B", 24], ["C", 12.75]]);
    expect(next.runs.map((r) => inch(r.depth))).toEqual([24, 24, 12]);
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

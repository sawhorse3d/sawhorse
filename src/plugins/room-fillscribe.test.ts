// A fill that meets a wall leaves room to scribe there (fillrun.js scribeRoom: 1/2 in, 12 mm), its equal widths rounded down to
// 1/16 in (1 mm), and what that leaves goes to the walls, never between cabinets. A space with no wall at an end is filled as before.
import { describe, expect, it } from "vitest";
import { createFill } from "../../plugins/room-layout/fillblock.js";
import { fillNote, fillStart, roundOffers, scribeSpan, wallsAt } from "../../plugins/room-layout/fillrun.js";
import { check, emptyRoom, frameOnRun, tops, type Cab, type Room, type Run } from "../../plugins/room-layout/room.js";

const IN = 0.0254;
const MM = 0.001;
const P = (x: number, y: number): [number, number] => [x * IN, y * IN];
const run = (id: string, from: number, to: number, kind: Run["kind"] = "base"): Run => ({ id, wall: 0, from: from * IN, to: to * IN, kind, depth: 24 * IN, height: kind === "wall" ? 30 * IN : 34.5 * IN, bottom: kind === "wall" ? 54 * IN : 0 });
/** A closed room W in wide (wall 0) and 96 in deep. */
const room = (W: number, ...runs: Run[]): Room => {
  const r = emptyRoom(false);
  r.walls.pts = [P(0, 0), P(W, 0), P(W, 96), P(0, 96)];
  r.walls.closed = true;
  return { ...r, runs };
};
const say = (m: number) => `${Math.round((m / IN) * 1e4) / 1e4} in`.replace(/^0\.5 in$/, "1/2 in");
const settle = () => new Promise((r) => setTimeout(r, 0));

/** The Cabinet generator stand-in: each count `length / count` wide (as runmake.js), and what it was asked to make. */
function stand(metric = false) {
  const made: { frames: { translation: number[] }[]; width: number; count: number }[] = [];
  const asked: number[] = [];
  const fill = createFill({
    ask: async (_p, request, data) => {
      const d = data as { length: number; counts: number[] };
      if (request === "run-offers") {
        asked.push(d.length);
        return { offers: d.counts.map((count) => ({ count, width: d.length / count, depth: 23.25 * IN, height: 34.5 * IN })) };
      }
      made.push(data as never);
      return { made: [] };
    },
    notify: () => undefined,
    fmt: say,
    redraw: () => undefined,
    metric: () => metric,
  });
  return { fill, made, asked };
}
/** Each made cabinet's span along wall 0, in inches (wall 0's u runs toward -x: a cabinet stands from x - w to x). */
const spans = (m: { frames: { translation: number[] }[]; width: number }) => m.frames.map((f) => [(f.translation[0] - m.width) / IN, f.translation[0] / IN]).sort((a, b) => a[0] - b[0]);

describe("where a fill meets a wall", () => {
  it("both ends of a wall-to-wall run meet a wall; a run in the middle of the wall meets none", () => {
    expect(wallsAt(room(96.5, run("A", 0, 96.5)), run("A", 0, 96.5), 0, 96.5 * IN)).toEqual({ left: true, right: true });
    expect(wallsAt(room(144, run("B", 10, 67)), run("B", 10, 67), 0, 57 * IN)).toEqual({ left: false, right: false });
    // From the corner to the middle: the wall at one end only (the run's left end is at the wall's far end, facing it).
    const r = run("C", 0, 60);
    const w = wallsAt(room(144, r), r, 0, 60 * IN);
    expect(w.left !== w.right).toBe(true);
  });

  it("an uppers run meets the walls too", () => {
    const r = run("U", 0, 96.5, "wall");
    expect(wallsAt(room(96.5, r), r, 0, 96.5 * IN)).toEqual({ left: true, right: true });
  });

  it("the space kept: 1/2 in at each wall, 12 mm metric; a space too short to keep it is taken whole", () => {
    const r = run("A", 0, 96.5);
    expect(scribeSpan(room(96.5, r), r, 0, 96.5 * IN, false)).toEqual({ a: 0.5 * IN, b: 96 * IN, left: true, right: true });
    const m = scribeSpan(room(96.5, r), r, 0, 96.5 * IN, true);
    expect([m.a, m.b]).toEqual([12 * MM, 96.5 * IN - 12 * MM]);
    const short = run("S", 0, 9.5);
    expect(scribeSpan(room(9.5, short), short, 0, 9.5 * IN, false)).toEqual({ a: 0, b: 9.5 * IN, left: false, right: false });
  });
});

describe("the widths and where they go", () => {
  it("rounded down to 1/16 in only when a wall takes what is left", () => {
    const read = { offers: [{ count: 3, width: (95.5 / 3) * IN, depth: 1, height: 1 }], packs: [{ count: 3, width: 36 * IN, widths: [36 * IN, 36 * IN, 23.5 * IN], depth: 1, height: 1 }], why: "" };
    const r = roundOffers(read, IN / 16, true);
    expect(r.offers![0].width / IN).toBeCloseTo(31 + 13 / 16, 9);
    expect(r.packs[0].widths!.map((w) => w / IN)).toEqual([36, 36, 23.5]);
    expect(roundOffers(read, IN / 16, false)).toBe(read);
  });

  it("what is left goes to the walls: half each with two, all at the one, none when no wall", () => {
    const s = { a: 1, b: 11, left: true, right: true };
    expect(fillStart(s, 9)).toBe(1.5);
    expect(fillStart({ ...s, right: false }, 9)).toBe(2);
    expect(fillStart({ ...s, left: false }, 9)).toBe(1);
    expect(fillStart({ ...s, left: false, right: false }, 9)).toBe(1);
  });

  it("the note says what is kept", () => {
    const o = [{ count: 1, width: 1, depth: 1, height: 1 }];
    expect(fillNote("A", "96 1/2 in", o, "", "", " (1/2 in kept at each wall)").text).toBe("Run A is empty · 96 1/2 in (1/2 in kept at each wall). Fill with:");
    expect(fillNote("A", "57 in", o).text).toBe("Run A is empty · 57 in. Fill with:");
  });
});

describe("a fill pressed in the Room panel", () => {
  it("a 96 1/2 in run wall to wall: asked for 95 1/2 in, three cabinets 31 13/16 in, 17/32 in to each wall", async () => {
    const r = run("A", 0, 96.5);
    const rm = room(96.5, r);
    const { fill, made, asked } = stand();
    fill.drawn("A");
    fill.sync(rm, [], "");
    await settle();
    expect(asked).toHaveLength(1);
    expect(asked[0] / IN).toBeCloseTo(95.5, 9);
    const f = fill.fields(rm, [], "");
    expect(f[0]).toMatchObject({ text: "Run A is empty · 96.5 in (1/2 in kept at each wall). Fill with:" });
    expect(f.find((x) => x.id === "fillRun_3")).toMatchObject({ label: "3 × 31.8125 in" });
    await fill.press("fillRun_3", rm, [], "");
    expect(made).toHaveLength(1);
    const s = spans(made[0]);
    expect(s[0][0]).toBeCloseTo(0.5 + 1 / 32, 9);
    expect(96.5 - s[2][1]).toBeCloseTo(0.5 + 1 / 32, 9);
    // Side by side: nothing between them.
    expect(s[1][0]).toBeCloseTo(s[0][1], 9);
    expect(s[2][0]).toBeCloseTo(s[1][1], 9);
  });

  it("free space between a wall and a cabinet: what is left goes to the wall, the new cabinet against the old one", async () => {
    const r = run("A", 0, 96.5);
    // A cabinet at the right of wall 0 as faced (x 0 to 30 in), the free space from x 30 to the wall at x 96.5.
    const on: Cab = { id: 1, name: "A2 · Base 1", min: [0, 0, 0], max: [30 * IN, 23.25 * IN, 34.5 * IN], world: { linear: [[-1, 0, 0], [0, -1, 0], [0, 0, 1]], translation: [30 * IN, 23.25 * IN, 0] } };
    const rm = room(96.5, r);
    const { fill, made, asked } = stand();
    fill.gap("A", 0, 66.5 * IN, "at its left end");
    fill.sync(rm, [on], "");
    await settle();
    expect(asked).toHaveLength(1);
    expect(asked[0] / IN).toBeCloseTo(66, 9);
    await fill.press("fillRun_3", rm, [on], "");
    const s = spans(made[0]);
    // 66 / 3 = 22 in each: on the step already, so nothing over; the wall keeps its 1/2 in, the old cabinet is butted.
    expect(s[0][0]).toBeCloseTo(30, 9);
    expect(96.5 - s[2][1]).toBeCloseTo(0.5, 9);
  });

  it("a run in the middle of a wall is filled as before: its whole length, the widths exact", async () => {
    const r = run("B", 10, 67);
    const rm = room(144, r);
    const { fill, made, asked } = stand();
    fill.drawn("B");
    fill.sync(rm, [], "");
    await settle();
    expect(asked).toHaveLength(1);
    expect(asked[0] / IN).toBeCloseTo(57, 9);
    await fill.press("fillRun_3", rm, [], "");
    expect(made[0].width / IN).toBeCloseTo(19, 9);
  });
});

describe("the room's check after such a fill", () => {
  it("says the space at each wall is to scribe, not left over; a wider one is left over as before", () => {
    const r = run("A", 0, 96.5);
    const rm = room(96.5, r);
    const box = { min: [0, 0, 0] as [number, number, number], max: [31.8125 * IN, 23.25 * IN, 34.5 * IN] as [number, number, number] };
    const cabs: Cab[] = [0, 1, 2].map((i) => ({ id: i + 1, name: `A${i + 1} · Base ${i + 1}`, ...box, world: frameOnRun(rm, r, box, (0.53125 + i * 31.8125) * IN, 0) }));
    const lines = check(rm, cabs, say).map((f) => f.text).filter((t) => t.startsWith("Run A:"));
    expect(lines).toEqual([
      "Run A: 0.5312 in at its left end, against the wall: scribe a filler to it (select a cabinet of that row: its checks offer one).",
      "Run A: 0.5312 in at its right end, against the wall: scribe a filler to it (select a cabinet of that row: its checks offer one).",
    ]);
    // Three inches at a wall is more than a scribe: left over, as before.
    const wide = cabs.slice(0, 2).map((c, i) => ({ ...c, world: frameOnRun(rm, r, box, (3 + i * 31.8125) * IN, 0) }));
    expect(check(rm, wide, say).map((f) => f.text).some((t) => t.startsWith("Run A: 3 in left over at its left end"))).toBe(true);
  });

  it("the countertop runs on to the walls over the room kept, and stops at a cabinet 3 in from a wall", () => {
    const r = run("A", 0, 96.5);
    const rm = room(96.5, r);
    const box = { min: [0, 0, 0] as [number, number, number], max: [31.8125 * IN, 23.25 * IN, 34.5 * IN] as [number, number, number] };
    const at = (lefts: number[]) => lefts.map((t, i): Cab => ({ id: i + 1, name: `A${i + 1} · Base ${i + 1}`, ...box, world: frameOnRun(rm, r, box, t * IN, 0) }));
    const xs = (cabs: Cab[]) => {
      const p = tops(rm, cabs)[0].poly.map((v) => v[0] / IN);
      return [Math.min(...p), Math.max(...p)];
    };
    const [lo, hi] = xs(at([0.53125, 32.34375, 64.15625]));
    expect(lo).toBeCloseTo(0, 9);
    expect(hi).toBeCloseTo(96.5, 9);
    // The run's left end, facing wall 0, is at x = 96.5: 3 in there is more than a scribe, so the top stops at the cabinet.
    const [, hi3] = xs(at([3, 34.8125]));
    expect(hi3).toBeCloseTo(93.5, 9);
  });
});

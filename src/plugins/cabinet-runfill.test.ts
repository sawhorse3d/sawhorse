// Filling space left on a run: the gap at each end of a row (past what stands beside the end
// cabinet) to the run strip's end or a cabinet in the way, the offers that fit it, and that each one
// leaves the row ending exactly at the obstacle. The run strip is found from its faces (the Room
// layout plugin draws it as a prism named Run A); the pure functions are all of it that is tested here.
import { describe, expect, it } from "vitest";
import { formatLength } from "../lib/units";
import { applyPreset, defaults, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { fillOffers, lineOf, withUnit, type End, type Offer } from "../../plugins/cabinet-generator/filloffers.js";
import { boxOf, runGaps, runUnder, stripBox, type RunBox } from "../../plugins/cabinet-generator/runfill.js";
import { apply, applyVector, compose, IDENTITY, invert, placeNext, reach, rowOf, translation, type Frame } from "../../plugins/cabinet-generator/row.js";
import { planCabinet, trimEnds, type Checked } from "../../plugins/cabinet-generator/trim.js";

const IN = 0.0254;
const MM = 0.001;
type V3 = [number, number, number];

const base = (metric = false, over: Partial<Sizes> = {}): Sizes => ({ ...applyPreset(defaults(metric), "base", metric), ...over });
const cab = (s: Sizes, id: number, world: Frame = IDENTITY, metric = false): Checked => ({ id, name: s.name, width: s.width, depth: s.depth, height: s.height, world, ends: trimEnds(s), sizes: s, metric });
/** A row from the origin: cabinets of these widths (in), side by side. */
function rowOfWidths(widths: number[], over: Partial<Sizes> = {}, first: Partial<Sizes> = {}, last: Partial<Sizes> = {}): Checked[] {
  const row: Checked[] = [];
  widths.forEach((w, i) => {
    const s = base(false, { name: `Base ${i + 1}`, width: w * IN, ...over, ...(i === 0 ? first : {}), ...(i === widths.length - 1 ? last : {}) });
    row.push(i === 0 ? cab(s, 1) : cab(s, i + 1, placeNext(row[i - 1], { ...s, ends: trimEnds(s) }, "right")));
  });
  return row;
}
const D = 23.25 * IN;
/** A floor run along the row's axes, x from a to b (in), as deep as `depth`, its wall at the cabinets' backs. */
const run = (a: number, b: number, depth = 24, name = "Run A"): RunBox => ({ name, x0: a * IN, x1: b * IN, y0: D - depth * IN, y1: D, z0: 0, z1: 2 * MM });
const fmt = (m: number) => `${Math.round((m / IN) * 1000) / 1000} in`;
const offers = (row: Checked[], r: RunBox, others: Checked[] = [], draft?: Sizes) => fillOffers({ row, run: r, others, metric: false, fmt, draft });
const ids = (e: End | undefined) => (e ? e.offers.map((o) => o.id) : null);
const at = (ends: End[], side: "left" | "right") => ends.find((e) => e.side === side);

/** Make the change an offer stands for, as main.js makes it (generateNow's update, with its row shift): the end
 * cabinet is rebuilt, moved by what its left side now takes plus `shift`, the cabinets right of it by the same plus
 * its width's growth. Returns the row as it stands after; for a new cabinet, that one is added beside the row's end. */
function after(row: Checked[], end: End, o: Offer, draft?: Sizes): Checked[] {
  if (o.id === "new") {
    const s = { ...(draft as Sizes), name: "New", width: o.width as number };
    const edge = end.side === "right" ? row[row.length - 1] : row[0];
    const made = cab(s, 99, placeNext(edge, { ...s, ends: trimEnds(s) }, end.side));
    return end.side === "right" ? [...row, made] : [made, ...row];
  }
  const i = end.side === "right" ? row.length - 1 : 0;
  const old = row[i];
  const s = o.sizes as Sizes;
  const was = old.ends!;
  const now = trimEnds(s);
  const dl = reach({ ends: now }, "left") - reach({ ends: was }, "left") + o.shift;
  const dw = dl + s.width + reach({ ends: now }, "right") - old.width - reach({ ends: was }, "right");
  return row.map((c, k) => {
    if (k === i) return { ...c, sizes: s, width: s.width, ends: now, world: compose(c.world, translation([dl, 0, 0])) };
    if (k > i) return { ...c, world: compose(translation(applyVector(old.world, [dw, 0, 0])), c.world) };
    return c;
  });
}
const extent = (row: Checked[]) => {
  const g = runGaps(row, run(-1000, 1000), []);
  return [g.x0, g.x1];
};

describe("the gap at each end of a row", () => {
  const row = rowOfWidths([24, 18, 30]); // 72 in
  it("right end: the run is longer", () => {
    const g = runGaps(row, run(0, 100), []);
    expect(g.right.gap / IN).toBeCloseTo(28, 9);
    expect(g.right.stop).toBe("Run A");
    expect(g.left.gap).toBe(0);
    expect(g.x1 / IN).toBeCloseTo(72, 9);
  });
  it("left end, and both ends", () => {
    expect(runGaps(row, run(-10, 72), []).left.gap / IN).toBeCloseTo(10, 9);
    expect(runGaps(row, run(-10, 72), []).right.gap).toBe(0);
    const both = runGaps(row, run(-6.5, 80.25), []);
    expect([both.left.gap / IN, both.right.gap / IN]).toEqual([expect.closeTo(6.5, 9), expect.closeTo(8.25, 9)]);
    expect(lineOf("Run A", "right", 2.375 * IN, "Run A", fmt)).toBe("Run A: 2.375 in left over at the right end");
    expect(lineOf("Run A", "left", 3 * IN, "Base 9", fmt)).toBe("Run A: 3 in left over at the left end, before Base 9");
  });
  it("the document's formatter has no unit: withUnit gives the sentence one, in the document's own way", () => {
    const frac = (m: number) => withUnit(formatLength(m, "frac-in"), "frac-in", "in");
    expect(lineOf("Run A", "right", 2.375 * IN, "Run A", frac)).toBe("Run A: 2 3/8 in left over at the right end");
    expect(withUnit("12", "mm", "mm")).toBe("12 mm");
    expect(withUnit("~ 285.8", "mm", "mm")).toBe("~ 285.8 mm");
    expect(withUnit("1' 2 1/2\"", "ft-in", "ft-in")).toBe("1' 2 1/2\"");
    expect(withUnit("7", "in", "")).toBe("7");
  });
  it("under half a millimetre is no gap; half a millimetre is", () => {
    expect(runGaps(row, { ...run(0, 72), x1: 72 * IN + 0.49 * MM }, []).right.gap).toBe(0);
    expect(runGaps(row, { ...run(0, 72), x1: 72 * IN + 0.5 * MM }, []).right.gap).toBeGreaterThan(0);
  });
  it("what stands beside the end cabinet counts: its filler and its opening are part of the row", () => {
    const r2 = rowOfWidths([24, 18], {}, { endLeft: "filler", fillerLeft: 2 * IN }, { endRight: "panel", openRight: "dw-ge", openRightWidth: 24 * IN });
    // x from -2 to 24 + 18 + T + 24 = 66.71875: the row's own extent, not its cabinets'.
    const [x0, x1] = extent(r2);
    expect(x0 / IN).toBeCloseTo(-2, 9);
    expect(x1 / IN).toBeCloseTo(42 + 23 / 32 + 24, 9);
    expect(runGaps(r2, run(-2, 70), []).right.gap / IN).toBeCloseTo(70 - (42 + 23 / 32 + 24), 9);
  });
  it("another cabinet's box in the way stops the gap before the strip's end", () => {
    // A cabinet standing at x from 80 in, its back on the wall, in the row's band.
    const other = cab(base(false, { name: "Tall 1", width: 24 * IN }), 20, translation([80 * IN, 0, 0]));
    const g = runGaps(row, run(0, 120), [other]);
    expect(g.right.gap / IN).toBeCloseTo(8, 9);
    expect(g.right.stop).toBe("Tall 1");
    // What stands beside it counts: its filler on the near side moves the stop toward the row.
    const filled = cab(base(false, { name: "Tall 1", endLeft: "filler", fillerLeft: 2 * IN }), 20, translation([80 * IN, 0, 0]));
    expect(runGaps(row, run(0, 120), [filled]).right.gap / IN).toBeCloseTo(6, 9);
    // The same on the left.
    const left = cab(base(false, { name: "Tall 0", width: 20 * IN }), 21, translation([-30 * IN, 0, 0]));
    expect(runGaps(row, run(-100, 72), [left]).left.gap / IN).toBeCloseTo(10, 9);
    expect(runGaps(row, run(-100, 72), [left]).left.stop).toBe("Tall 0");
    // A cabinet standing in the row's end (overlapping it) leaves no gap.
    expect(runGaps(row, run(0, 120), [cab(base(), 22, translation([70 * IN, 0, 0]))]).right.gap).toBe(0);
  });
  it("a cabinet round a corner stands in the way only where it stands in the row's band", () => {
    const end = row[row.length - 1];
    // In front of the end cabinet, round the corner, its back on the next wall (as Place makes it): not in the way.
    const rs = base(false, { name: "Corner 1" });
    const front = cab(rs, 30, placeNext(end, { ...rs, ends: trimEnds(rs) }, "cornerRight", 3 * IN));
    expect(runGaps(row, run(0, 100), [front]).right.gap / IN).toBeCloseTo(28, 9);
    // Against the next wall: its back at x = 103.25 in, its front toward the row, its side on this wall: in the way,
    // from its doors' faces, 23/32 in in front of its carcass front at x = 80.
    const turn: Frame = { linear: [[0, 1, 0], [-1, 0, 0], [0, 0, 1]], translation: [80 * IN, D, 0] };
    const wall = cab(base(false, { name: "Corner 2", width: 24 * IN }), 31, turn);
    const g = runGaps(row, run(0, 120), [wall]);
    expect(g.right.gap / IN).toBeCloseTo(80 - 72 - 23 / 32, 9);
    expect(g.right.stop).toBe("Corner 2");
    // Over the base cabinets (wall cabinets, bottoms at 54 in) is not in the way.
    const upper = cab(base(false, { name: "Wall 1", height: 30 * IN }), 32, translation([76 * IN, 0, 54 * IN]));
    expect(runGaps(row, run(0, 120), [upper]).right.gap / IN).toBeCloseTo(48, 9);
  });
});

describe("what fits", () => {
  const row = rowOfWidths([24, 18, 30]);
  const draft = base(false, { name: "Base 4" });
  const T = (23 / 32) * IN;
  it("1 in: a filler, a scribe filler, a wider cabinet; no panel, no new cabinet", () => {
    const e = at(offers(row, run(0, 73), [], draft), "right");
    expect(ids(e)).toEqual(["filler", "scribe", "wider"]);
    expect(e?.line).toBe("Run A: 1 in left over at the right end");
    expect(e?.offers.map((o) => o.label)).toEqual(["Filler", "Scribe filler", "Make Base 3 1 in wider"]);
    expect(at(offers(row, run(0, 73), [], draft), "left")).toBeUndefined();
  });
  it("exactly the stock's thickness: the end panel appears; within half a millimetre too", () => {
    expect(ids(at(offers(row, { ...run(0, 72), x1: 72 * IN + T }, [], draft), "right"))).toEqual(["filler", "scribe", "wider", "panel"]);
    expect(ids(at(offers(row, { ...run(0, 72), x1: 72 * IN + T + 0.49 * MM }, [], draft), "right"))).toContain("panel");
    expect(ids(at(offers(row, { ...run(0, 72), x1: 72 * IN + T + 0.6 * MM }, [], draft), "right"))).not.toContain("panel");
    expect(ids(at(offers(row, { ...run(0, 72), x1: 72 * IN + T - 0.6 * MM }, [], draft), "right"))).not.toContain("panel");
  });
  it("12 in: a new cabinet too; 8.9 in is too narrow for one, and without a draft there is none", () => {
    expect(ids(at(offers(row, run(0, 84), [], draft), "right"))).toEqual(["filler", "scribe", "wider", "new"]);
    expect(ids(at(offers(row, run(0, 80.9), [], draft), "right"))).toEqual(["filler", "scribe", "wider"]);
    expect(ids(at(offers(row, run(0, 84)), "right"))).toEqual(["filler", "scribe", "wider"]);
    expect(at(offers(row, run(0, 84), [], draft), "right")?.offers.find((o) => o.id === "new")?.width).toBeCloseTo(12 * IN, 12);
    // Metric: 229 mm is the least.
    const m = rowOfWidths([24]).map((c) => ({ ...c, metric: true }));
    const long = (mm: number) => fillOffers({ row: m, run: { ...run(0, 24), x1: 24 * IN + mm * MM }, others: [], metric: true, fmt: (v) => `${v / MM} mm`, draft });
    expect(ids(at(long(229), "right"))).toContain("new");
    expect(ids(at(long(228), "right"))).not.toContain("new");
  });
  it("the new cabinet's own end pieces come off its width, so it and they fill the gap", () => {
    const d2 = base(false, { name: "Base 4", endRight: "panel" });
    const o = at(offers(row, run(0, 84), [], d2), "right")?.offers.find((x) => x.id === "new");
    expect(o?.width).toBeCloseTo(12 * IN - T, 12);
    expect(ids(at(offers(row, run(0, 81), [], { ...d2, endLeft: "filler", fillerLeft: 1 * IN }), "right"))).not.toContain("new");
  });
  it("a scribe filler sets an allowance of 0 to 1/2 in (12 mm), and says it is your setting; one set is kept", () => {
    const e = at(offers(row, run(0, 74), [], draft), "right");
    const sc = e?.offers.find((o) => o.id === "scribe");
    expect(sc?.sizes).toMatchObject({ endRight: "scribe", endScribe: 0.5 * IN });
    expect(sc?.sizes?.fillerRight).toBeCloseTo(2 * IN, 12);
    expect(sc?.help).toMatch(/^Your setting: the scribe allowance is 0, so it is set to 0.5 in/);
    const kept = rowOfWidths([24, 18, 30], {}, {}, { endScribe: 1 * IN });
    const k = at(offers(kept, run(0, 74), [], draft), "right")?.offers.find((o) => o.id === "scribe");
    expect(k?.sizes?.endScribe).toBeCloseTo(1 * IN, 12);
    expect(k?.help).toMatch(/Cut 1 in wider/);
    const mm = rowOfWidths([24]).map((c) => ({ ...c, metric: true }));
    const r = fillOffers({ row: mm, run: { ...run(0, 24), x1: 24 * IN + 20 * MM }, others: [], metric: true, fmt: (v) => `${Math.round(v / MM)} mm`, draft });
    expect(at(r, "right")?.offers.find((o) => o.id === "scribe")?.sizes?.endScribe).toBeCloseTo(12 * MM, 12);
  });
  it("each offer's settings", () => {
    const e = at(offers(row, run(0, 74.5), [], draft), "right") as End;
    const get = (id: string) => e.offers.find((o) => o.id === id)?.sizes;
    expect(get("filler")).toMatchObject({ endRight: "filler", width: 30 * IN });
    expect(get("filler")?.fillerRight).toBeCloseTo(2.5 * IN, 12);
    expect(get("wider")?.width).toBeCloseTo(32.5 * IN, 12);
    expect(get("wider")).toMatchObject({ endRight: "none" });
    // The end cabinet is the right one at the right end, the first at the left.
    expect(get("filler")?.name).toBe("Base 3");
    expect(at(offers(row, run(-4, 72), [], draft), "left")?.offers.find((o) => o.id === "filler")?.sizes?.name).toBe("Base 1");
  });
});

describe("each offer leaves the row ending exactly at the obstacle", () => {
  const draft = base(false, { name: "Base 4" });
  const row = rowOfWidths([24, 18, 30]);
  /** What is stopped: the run, or the cabinet in the way; where the row must end afterwards (in), at its left and right. */
  const cases: [string, RunBox, Checked[], number | null, number | null][] = [
    ["the run's right end", run(0, 83.3125), [], null, 83.3125],
    ["the run's left end", run(-12.4375, 72), [], -12.4375, null],
    ["another cabinet before the run's end", run(0, 140), [cab(base(false, { name: "Tall 1" }), 40, translation([85.5 * IN, 0, 0]))], null, 85.5],
    ["both ends of the run", run(-9.5, 81.75), [], -9.5, 81.75],
  ];
  for (const [what, r, others, wantLeft, wantRight] of cases)
    it(`${what}: filler, scribe filler, wider and new cabinet each close it`, () => {
      const ends = offers(row, r, others, draft);
      expect(ends.length).toBeGreaterThan(0);
      for (const end of ends)
        for (const o of end.offers) {
          const next = after(row, end, o, draft);
          // The first cabinet may have moved: the run and the others stay, so they are read in its new axes.
          const dx = apply(invert(row[0].world), next[0].world.translation)[0];
          const ext = extent(next);
          const [x0, x1] = [ext[0] + dx, ext[1] + dx];
          const g = runGaps(next, { ...r, x0: r.x0 - dx, x1: r.x1 - dx }, others.map((c) => ({ ...c, world: compose(translation([-dx, 0, 0]), c.world) })));
          // The row now ends where the strip or the cabinet in the way does (within a hair), and no gap is left.
          const target = end.side === "right" ? g.right : g.left;
          expect(target.gap, `${what} ${end.side} ${o.id}`).toBe(0);
          if (end.side === "right") expect(x1 / IN).toBeCloseTo(wantRight as number, 9);
          else expect(x0 / IN).toBeCloseTo(wantLeft as number, 9);
          // The other end did not move, unless it has its own gap and it is closed too.
          if (end.side === "right" && wantLeft === null) expect(x0).toBeCloseTo(0, 9);
          if (end.side === "left" && wantRight === null) expect(x1 / IN).toBeCloseTo(72, 9);
          // The cabinets still stand in one row (nothing moved off it).
          expect(rowOf(next, next[0].id)).toHaveLength(next.length);
        }
    });
  it("the end panel closes a gap of its thickness, within half a millimetre", () => {
    const T = (23 / 32) * IN;
    for (const side of ["right", "left"] as const) {
      const r = side === "right" ? { ...run(0, 72), x1: 72 * IN + T } : { ...run(0, 72), x0: -T };
      const end = at(offers(row, r, [], draft), side) as End;
      const panel = end.offers.find((o) => o.id === "panel") as Offer;
      expect(panel.sizes).toMatchObject({ [side === "right" ? "endRight" : "endLeft"]: "panel" });
      expect(runGaps(after(row, end, panel), r, []).right.gap + runGaps(after(row, end, panel), r, []).left.gap).toBe(0);
      expect(Math.abs(runGaps(after(row, end, panel), r, [])[side].gap)).toBeLessThan(0.5 * MM);
    }
  });
  it("the left end grows left: the row's cabinets stay where they are, and the new piece fills the gap", () => {
    const end = at(offers(row, run(-6, 72), [], draft), "left") as End;
    const filler = after(row, end, end.offers.find((o) => o.id === "filler") as Offer);
    // Base 1 and the cabinets after it have not moved; its left filler stands from x = -6 in to 0.
    row.forEach((c, k) => expect(apply(invert(c.world), apply(filler[k].world, [0, 0, 0])).map((v) => Math.abs(v)).reduce((a, b) => a + b)).toBeLessThan(1e-12));
    const wide = after(row, end, end.offers.find((o) => o.id === "wider") as Offer);
    expect(apply(wide[0].world, [0, 0, 0])[0] / IN).toBeCloseTo(-6, 9);
    expect(wide[0].width / IN).toBeCloseTo(30, 9);
    expect(apply(wide[1].world, [0, 0, 0])[0] / IN).toBeCloseTo(24, 9);
  });
});

describe("a side that is taken, a blind end, and the planner", () => {
  const draft = base(false, { name: "Base 4" });
  it("an end panel or filler on the side: only what goes past it, a wider cabinet or a new one", () => {
    const row = rowOfWidths([24, 30], {}, {}, { endRight: "panel" });
    const e = at(offers(row, run(0, 54 + 12 + 23 / 32), [], draft), "right") as End;
    expect(e.gap / IN).toBeCloseTo(12, 9);
    expect(ids(e)).toEqual(["wider", "new"]);
    // It stacks: the wider cabinet's panel moves out, and the row ends at the run.
    const wide = e.offers.find((o) => o.id === "wider") as Offer;
    expect(runGaps(after(row, e, wide), run(0, 54 + 12 + 23 / 32), []).right.gap).toBe(0);
    const f = rowOfWidths([24, 30], {}, {}, { endRight: "scribe", fillerRight: 2 * IN });
    expect(ids(at(offers(f, run(0, 60), [], draft), "right"))).toEqual(["wider"]);
  });
  it("an opening only on the side: a filler goes between the cabinet and the opening, and the row still ends at the run", () => {
    const row = rowOfWidths([24, 30], {}, {}, { openRight: "dw-ge", openRightWidth: 24 * IN });
    const r = run(0, 54 + 24 + 5);
    const e = at(offers(row, r, [], draft), "right") as End;
    expect(ids(e)).toEqual(["filler", "scribe", "wider"]);
    const next = after(row, e, e.offers.find((o) => o.id === "filler") as Offer);
    expect(runGaps(next, r, []).right.gap).toBe(0);
    expect(next[1].ends?.right.map((p) => p.kind)).toEqual(["filler", "opening"]);
  });
  it("nothing fits and one line says why: a blind end with a panel, under 9 in", () => {
    const blind = applyPreset(defaults(false), "blind", false);
    expect(blind.blind).toBe("right");
    const row = [cab({ ...blind, name: "Blind 1", endRight: "panel" }, 1)];
    const e = at(offers(row, run(0, 42 + 5 + 23 / 32), [], draft), "right") as End;
    expect(e.offers).toEqual([]);
    expect(e.why).toMatch(/Right side already has an end panel or filler: clear it in 11 · Ends, fillers and openings/);
    expect(e.line).toBe("Run A: 5 in left over at the right end");
  });
  it("a blind corner base's blind end is never made wider; its free end is, and a filler fits the blind end", () => {
    const blind = applyPreset(defaults(false), "blind", false);
    const one = [cab({ ...blind, name: "Blind 1" }, 1)];
    expect(ids(at(offers(one, run(0, 42 + 4), [], draft), "right"))).toEqual(["filler", "scribe"]);
    expect(ids(at(offers(one, run(-4, 42), [], draft), "left"))).toEqual(["filler", "scribe", "wider"]);
    const left = [cab({ ...blind, blind: "left", name: "Blind 1" }, 1)];
    expect(ids(at(offers(left, run(-4, 42), [], draft), "left"))).toEqual(["filler", "scribe"]);
  });
  it("a change the planner refuses is not offered: a cabinet too wide for its doors", () => {
    const row = rowOfWidths([24, 60]);
    // 60 + 20 = 80 in: a door over 36 in sags, so the planner refuses a wider cabinet.
    expect(planCabinet({ ...row[1].sizes, width: 80 * IN }, false).error).toMatch(/sags/);
    const e = at(offers(row, run(0, 104), [], draft), "right") as End;
    expect(e.gap / IN).toBeCloseTo(20, 9);
    expect(ids(e)).toEqual(["filler", "scribe", "new"]);
    // Every offered setting is one the planner accepts, whatever the gap.
    for (const g of [0.6, 1, 5, 12, 40, 100]) for (const end of offers(row, run(0, 84 + g)) as End[]) for (const o of end.offers) if (o.sizes) expect(planCabinet(o.sizes, false).error).toBeNull();
  });
  it("no run under the row, and a gap that is no gap, show no offers", () => {
    const row = rowOfWidths([24, 18, 30]);
    expect(offers(row, run(0, 72), [], draft)).toEqual([]);
    expect(offers(row, run(0, 72.0001), [], draft)).toEqual([]);
  });
});

describe("finding the run under a row", () => {
  const row = rowOfWidths([24, 18, 30]);
  const floor = run(-5, 90, 24);
  const wall: RunBox = { ...run(-5, 80, 2 * MM / IN, "Run B"), z0: 54 * IN, z1: 84 * IN };
  it("a base row is on the floor strip, not the wall strip hung over it", () => {
    expect(runUnder(row, [wall, floor])?.name).toBe("Run A");
    expect(runUnder(row, [wall])).toBeNull();
    // A row of wall cabinets (bottoms at 54 in) is on the wall strip.
    const up = rowOfWidths([24, 24], { height: 30 * IN }).map((c) => ({ ...c, world: compose(translation([0, 0, 54 * IN]), c.world) }));
    expect(runUnder(up, [floor, wall])?.name).toBe("Run B");
  });
  it("its back on the wall or up to 1 1/2 in in front of it; never in it, never further", () => {
    // The run's wall edge moved away from the cabinets' backs by dy (in front of the wall, or in it).
    const off = (dy: number) => ({ ...floor, y0: floor.y0 + dy * IN, y1: floor.y1 + dy * IN });
    expect(runUnder(row, [off(0)])).not.toBeNull();
    expect(runUnder(row, [off(1.5)])).not.toBeNull();
    expect(runUnder(row, [off(1.75)])).toBeNull();
    expect(runUnder(row, [off(-0.25)])).toBeNull();
  });
  it("the row must overlap the run along it, and the larger overlap wins", () => {
    expect(runUnder(row, [run(100, 160)])).toBeNull();
    expect(runUnder(row, [{ ...run(0, 20), name: "Run C" }, floor])?.name).toBe("Run A");
  });
});

describe("the run strip's box from its faces", () => {
  /** The faces of a prism over x0..x1, y0..y1, z0..z1 (outward normals), carried by a frame. */
  const prism = (x0: number, x1: number, y0: number, y1: number, f: Frame, flip = 1) => {
    const mk = (n: V3, c: V3) => ({ normal: applyVectorOf(f, n.map((v) => v * flip) as V3), centroid: apply(f, c) });
    const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
    return [mk([1, 0, 0], [x1, my, 0]), mk([-1, 0, 0], [x0, my, 0]), mk([0, 1, 0], [mx, y1, 0]), mk([0, -1, 0], [mx, y0, 0]), mk([0, 0, 1], [mx, my, 0.002]), mk([0, 0, -1], [mx, my, 0])];
  };
  const applyVectorOf = (f: Frame, v: V3): V3 => applyVector(f, v);
  const turn = (deg: number, t: V3): Frame => {
    const c = Math.cos((deg * Math.PI) / 180);
    const s = Math.sin((deg * Math.PI) / 180);
    return { linear: [[c, -s, 0], [s, c, 0], [0, 0, 1]], translation: t };
  };
  it("the same box whichever way the room is turned, found from its faces and the first cabinet's frame", () => {
    for (const deg of [0, 30, 90, 213]) {
      const room = turn(deg, [3, -2, 0]);
      // The row stands in the room's axes: its first cabinet's frame is the room's.
      const box = stripBox({ min: [0, 0, 0], max: [0, 0, 0.002] }, prism(-0.1, 2.5, 0.05, 0.59, room), room);
      expect(box && [box.x0, box.x1, box.y0, box.y1, box.z0, box.z1]).toEqual([expect.closeTo(-0.1, 9), expect.closeTo(2.5, 9), expect.closeTo(0.05, 9), expect.closeTo(0.59, 9), 0, 0.002]);
    }
    // A cabinet frame turned the other way round (its back toward -y of the room) sees the strip behind it: no box change needed, the sides are found by direction.
    const row = turn(90, [0, 0, 0]);
    const box = stripBox({ min: [0, 0, 0], max: [0, 0, 0.002] }, prism(0, 1, 0, 0.5, IDENTITY), row);
    expect(box && [box.x0, box.x1, box.y0, box.y1].map((v) => Math.round(v * 1e9) / 1e9)).toEqual([0, 0.5, -1, 0]);
  });
  it("null for a strip not square to the row, with sides missing, or with its normals inward", () => {
    const faces = prism(0, 2, 0, 0.5, IDENTITY);
    expect(stripBox({ min: [0, 0, 0], max: [0, 0, 0.002] }, faces, turn(10, [0, 0, 0]))).toBeNull();
    expect(stripBox({ min: [0, 0, 0], max: [0, 0, 0.002] }, faces.slice(1), IDENTITY)).toBeNull();
    expect(stripBox({ min: [0, 0, 0], max: [0, 0, 0.002] }, prism(0, 2, 0, 0.5, IDENTITY, -1), IDENTITY)).toBeNull();
    expect(stripBox({ min: [0, 0, 0], max: [0, 0, 0.002] }, faces, IDENTITY)).toMatchObject({ x0: 0, x1: 2, y0: 0, y1: 0.5, z0: 0, z1: 0.002 });
  });
  it("boxOf: a cabinet's box in the row's axes, z in the model", () => {
    const c = cab(base(false, { width: 24 * IN }), 1, compose(turn(90, [1, 1, 0.5]), IDENTITY));
    const b = boxOf(invert(c.world), c);
    expect([b.x0, b.x1].map((v) => v / IN)).toEqual([expect.closeTo(0, 9), expect.closeTo(24, 9)]);
    expect([b.z0, b.z1]).toEqual([expect.closeTo(0.5, 9), expect.closeTo(0.5 + c.height, 9)]);
  });
});

// A dead corner: two rows stop at a corner and two filler strips, one on each end cabinet, meet at
// a right angle and close it. Worked from the geometry in deadcorner.js, in the anchor's axes, for
// inch and metric, right and left; that the strips touch and nothing overlaps; each refusal; and
// that a row made without a dead corner is placed as before.
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, type Part, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { deadCorner, deadSide } from "../../plugins/cabinet-generator/deadcorner.js";
import { apply, IDENTITY, placeNext, rowOf, type Frame } from "../../plugins/cabinet-generator/row.js";
import { frontProud, planCabinet, trimEnds } from "../../plugins/cabinet-generator/trim.js";
import { withUnit } from "../../plugins/cabinet-generator/filloffers.js";
import { formatLength } from "../lib/units";

const IN = 0.0254;
const MM = 0.001;
type V3 = [number, number, number];
type Box = { lo: V3; hi: V3 };

const base = (metric: boolean, over: Partial<Sizes> = {}): Sizes => ({ ...applyPreset(defaults(metric), "base", metric), ...over });
const asCab = (s: Sizes, id: number, world: Frame = IDENTITY) => ({ id, name: s.name, width: s.width, depth: s.depth, height: s.height, world, ends: trimEnds(s), sizes: s });
/** Each part copy's finished box (the band put back) by name, in the cabinet's own axes. */
function boxes(parts: Part[]): Map<string, Box> {
  const out = new Map<string, Box>();
  for (const p of parts)
    for (const c of p.copies) {
      const size = p.finished ?? p.blank;
      const off = p.offset ?? [0, 0, 0];
      const lo = c.at.map((v, k) => v - off[k]) as V3;
      out.set(c.name ?? p.name, { lo, hi: lo.map((v, k) => v + size[k]) as V3 });
    }
  return out;
}
/** A box moved by a frame (the frames here only turn quarters, so it stays a box). */
const moved = (b: Box, f: Frame): Box => {
  const pts = [0, 1].flatMap((i) => [0, 1].flatMap((j) => [0, 1].map((k) => apply(f, [i ? b.hi[0] : b.lo[0], j ? b.hi[1] : b.lo[1], k ? b.hi[2] : b.lo[2]]))));
  return { lo: [0, 1, 2].map((a) => Math.min(...pts.map((p) => p[a]))) as V3, hi: [0, 1, 2].map((a) => Math.max(...pts.map((p) => p[a]))) as V3 };
};
const overlap = (a: Box, b: Box) => [0, 1, 2].every((k) => Math.min(a.hi[k], b.hi[k]) - Math.max(a.lo[k], b.lo[k]) > 1e-9);
const close = (got: number[], want: number[], unit: number) => got.forEach((v, i) => expect(v / unit, `${i}`).toBeCloseTo(want[i], 9));
const six = (b: Box) => [...b.lo, ...b.hi];

/** The dead corner of a 24 wide Base anchor and a 24 wide Base neighbour, at the standard corner filler. */
function corner(metric: boolean, side: "right" | "left", anchorOver: Partial<Sizes> = {}, madeOver: Partial<Sizes> = {}, F = metric ? 75 * MM : 3 * IN) {
  const anchor = asCab(base(metric, { name: "Base 1", ...anchorOver }), 1);
  const made = base(metric, { name: "Base 2", ...madeOver });
  const r = deadCorner(anchor, made, side, F, metric);
  return { anchor, made, r, F };
}
/** Both cabinets' parts in the anchor's axes. */
function both(metric: boolean, side: "right" | "left") {
  const { anchor, r, F } = corner(metric, side);
  expect(r.error).toBeNull();
  const a = boxes(planCabinet(r.endSizes, metric).parts);
  const n = new Map([...boxes(planCabinet(r.sizes, metric).parts)].map(([k, b]) => [k, moved(b, r.frame as Frame)]));
  return { a, n, anchor, r, F, T: anchor.sizes.thickness };
}

describe("dead corner, right: the numbers", () => {
  it("inches: a 24 in Base anchor and a 24 in Base neighbour, 3 in corner filler", () => {
    const { a, n, anchor, r } = both(false, "right");
    const W = 24 * IN;
    const T = (23 / 32) * IN;
    const kick = anchor.sizes.toeKick;
    const H = anchor.sizes.height;
    expect(W).toBeCloseTo(anchor.width, 12);
    // The anchor's strip: x from W to W + 3, y from 0 to T, above the toe kick to the top.
    close(six(a.get("Right filler") as Box), [24, 0, kick / IN, 27, T / IN, H / IN], IN);
    // The new cabinet's: x from W + F to W + F + T, y from -F to T, as high as the anchor's.
    close(six(n.get("Left filler") as Box), [27, -3, kick / IN, 27 + T / IN, T / IN, H / IN], IN);
    // Its frame: carcass front plane at x = W + F, near side's outer face at y = -F, back at x = W + F + depth.
    close(apply(r.frame as Frame, [0, 0, 0]), [27, -3, 0], IN);
    close(apply(r.frame as Frame, [0, 23.25 * IN, 0]), [27 + 23.25, -3, 0], IN);
    close(apply(r.frame as Frame, [24 * IN, 0, 0]), [27, -27, 0], IN);
    // The left filler is F + T wide: its width is the strip's extent along y.
    expect(r.sizes.fillerLeft).toBeCloseTo(3 * IN + T, 12);
    expect(r.endSizes.fillerRight).toBeCloseTo(3 * IN, 12);
  });
  it("millimetres: 600 wide, 75 corner filler, 18 stock", () => {
    const { a, n, anchor, r } = both(true, "right");
    close(six(a.get("Right filler") as Box), [600, 0, 100, 675, 18, 870], MM);
    close(six(n.get("Left filler") as Box), [675, -75, 100, 693, 18, 870], MM);
    close(apply(r.frame as Frame, [0, 0, 0]), [675, -75, 0], MM);
    close(apply(r.frame as Frame, [0, anchor.depth, 0]), [675 + 560, -75, 0], MM);
    expect(r.sizes.fillerLeft).toBeCloseTo(93 * MM, 12);
  });
});

describe("dead corner, left: the mirror about x = W/2", () => {
  for (const metric of [false, true])
    it(`${metric ? "metric" : "inch"}: every box of both cabinets is the right corner's, mirrored`, () => {
      const R = both(metric, "right");
      const L = both(metric, "left");
      const W = R.anchor.width;
      const mirror = (b: Box): Box => ({ lo: [W - b.hi[0], b.lo[1], b.lo[2]], hi: [W - b.lo[0], b.hi[1], b.hi[2]] });
      for (const key of ["a", "n"] as const) {
        const want = [...R[key].values()].map((b) => six(mirror(b)));
        const got = [...L[key].values()].map(six);
        expect(got).toHaveLength(want.length);
        const free = [...got];
        for (const w of want) {
          const at = free.findIndex((g) => g.every((v, k) => Math.abs(v - w[k]) < 1e-9));
          expect(at, `${key}: a mirror of ${w.map((v) => (v / MM).toFixed(3))}`).toBeGreaterThanOrEqual(0);
          free.splice(at, 1);
        }
      }
      // The names swap sides: a left filler on the anchor, a right filler on the new cabinet.
      expect(L.a.has("Left filler")).toBe(true);
      expect(L.n.has("Right filler")).toBe(true);
      expect(L.a.has("Right filler")).toBe(false);
    });
});

describe("dead corner: the strips close the corner", () => {
  for (const metric of [false, true])
    for (const side of ["right", "left"] as const)
      it(`${metric ? "metric" : "inch"}, ${side}: the strips touch, overlap nowhere, and nothing of either cabinet is in the other`, () => {
        const { a, n, T, F, anchor } = both(metric, side);
        const sa = a.get(side === "right" ? "Right filler" : "Left filler") as Box;
        const sn = n.get(side === "right" ? "Left filler" : "Right filler") as Box;
        // Face to face on the plane x = W + F (right) or x = -F (left), over the anchor strip's whole thickness.
        const plane = side === "right" ? anchor.width + F : -F;
        expect(side === "right" ? sa.hi[0] : sa.lo[0]).toBeCloseTo(plane, 12);
        expect(side === "right" ? sn.lo[0] : sn.hi[0]).toBeCloseTo(plane, 12);
        expect(overlap(sa, sn)).toBe(false);
        expect(Math.min(sa.hi[1], sn.hi[1]) - Math.max(sa.lo[1], sn.lo[1])).toBeCloseTo(T, 12);
        // Their back faces are flush (y = T), so the corner is closed: no gap, no step.
        expect(sa.hi[1]).toBeCloseTo(T, 12);
        expect(sn.hi[1]).toBeCloseTo(T, 12);
        expect(sn.lo[1]).toBeCloseTo(-F, 12);
        // Same heights.
        expect(sa.lo[2]).toBeCloseTo(sn.lo[2], 12);
        expect(sa.hi[2]).toBeCloseTo(sn.hi[2], 12);
        // No part of one cabinet's parts (doors, pulls' fronts, strips, carcass) is inside the other's.
        for (const [an, ab] of a) for (const [nn, nb] of n) expect(overlap(ab, nb), `${an} and ${nn}`).toBe(false);
      });
});

describe("dead corner: refusals, each saying what to change", () => {
  it("a corner filler of 0, or not more than the fronts stand out", () => {
    const { anchor, made } = corner(false, "right");
    expect(deadCorner(anchor, made, "right", 0, false).error).toMatch(/more than 0/);
    expect(deadCorner(anchor, made, "right", -1 * IN, false).error).toMatch(/more than 0/);
    const proud = frontProud(anchor.sizes);
    expect(proud).toBeGreaterThan(0);
    expect(deadCorner(anchor, made, "right", proud, false).error).toMatch(/not more than the .* in the fronts stand out: make it bigger/);
    expect(deadCorner(anchor, made, "right", proud + 0.1 * MM, false).error).toBeNull();
    // Drawer fronts count too: the new cabinet's, when they stand out further.
    const thick = { ...made, layout: "drawers" as const, frontThickness: 1.25 * IN };
    expect(deadCorner(anchor, thick, "left", 1 * IN, false).error).toMatch(/fronts stand out/);
  });
  for (const [what, over] of [
    ["an end panel", { endRight: "panel" }],
    ["a filler", { endRight: "filler", fillerRight: 2 * IN }],
    ["a scribe filler", { endRight: "scribe", fillerRight: 2 * IN }],
    ["an opening", { openRight: "dw-ge", openRightWidth: 24 * IN }],
  ] as [string, Partial<Sizes>][])
    it(`the anchor's end has ${what}: refused, nothing silently replaced`, () => {
      const { r, anchor } = corner(false, "right", over);
      expect(r.error).toMatch(/Base 1's right side already has an end panel, filler or opening: set Right side and its opening to nothing/);
      expect(r.frame).toBeNull();
      // The other side is free: the left end still takes a dead corner.
      expect(deadCorner(anchor, base(false), "left", 3 * IN, false).error).toBeNull();
    });
  it("the new cabinet's near side has an end panel, a filler or an opening: refused", () => {
    expect(corner(false, "right", {}, { endLeft: "panel" }).r.error).toMatch(/takes the new cabinet's left side/);
    expect(corner(false, "right", {}, { endLeft: "filler", fillerLeft: 1 * IN }).r.error).toMatch(/takes the new cabinet's left side/);
    expect(corner(false, "right", {}, { openLeft: "dw-ge", openLeftWidth: 24 * IN }).r.error).toMatch(/takes the new cabinet's left side/);
    expect(corner(false, "left", {}, { endRight: "panel" }).r.error).toMatch(/takes the new cabinet's right side/);
    // Its far side may have one.
    expect(corner(false, "right", {}, { endRight: "panel" }).r.error).toBeNull();
  });
  it("a blind corner base on that side is refused; the other end is fine", () => {
    const blind = applyPreset(defaults(false), "blind", false);
    expect(blind.blind).toBe("right");
    const mk = (s: Sizes) => asCab({ ...s, name: "Blind 1" }, 1);
    expect(deadCorner(mk(blind), base(false), "right", 3 * IN, false).error).toMatch(/Blind 1 is blind at its right end, which is where the dead corner goes/);
    expect(deadCorner(mk(blind), base(false), "left", 3 * IN, false).error).toBeNull();
    expect(deadCorner(mk({ ...blind, blind: "left" }), base(false), "left", 3 * IN, false).error).toMatch(/blind at its left end/);
    // A new cabinet blind at the end that faces the corner has no neighbour to hide behind.
    expect(deadCorner(asCab(base(false), 1), blind, "left", 3 * IN, false).error).toMatch(/new cabinet is blind at its right end/);
    expect(deadCorner(asCab(base(false), 1), blind, "right", 3 * IN, false).error).toBeNull();
  });
  it("a place name picks the side", () => {
    expect(deadSide("deadRight")).toBe("right");
    expect(deadSide("deadLeft")).toBe("left");
    expect(deadSide("cornerRight")).toBeNull();
    expect(deadSide("right")).toBeNull();
  });
});

describe("dead corner: the new row goes on, and nothing else changes", () => {
  it("the new cabinet is turned a quarter, and a cabinet right of it goes toward the front, in its row", () => {
    const { anchor, r } = corner(false, "right");
    const first = asCab(r.sizes, 2, r.frame as Frame);
    // Not in the anchor's row (turned), and the row going on is its own.
    expect(rowOf([anchor, first], 1).map((c) => c.id)).toEqual([1]);
    const next = base(false, { name: "Base 3", width: 18 * IN });
    const world = placeNext(first, { ...next, ends: trimEnds(next) }, "right");
    const third = asCab(next, 3, world);
    expect(rowOf([anchor, first, third], 2).map((c) => c.id)).toEqual([2, 3]);
    // Its side at y = -F - 24 in: it runs down the new wall, toward negative y.
    close(apply(world, [0, 0, 0]), [27, -27, 0], IN);
  });
  it("a row made without a dead corner is placed as before, and its cabinets are planned as before", () => {
    const a = asCab(base(false), 1);
    const w = 18 * IN;
    const d = 23.25 * IN;
    const size = { width: w, depth: d };
    const at = (p: string, f: number) => placeNext(a, size, p as "right", f).translation.map((v) => Math.round((v / IN) * 1e6) / 1e6);
    expect(at("right", 0)).toEqual([24, 0, 0]);
    expect(at("left", 0)).toEqual([-18, 0, 0]);
    expect(at("cornerRight", 3 * IN)).toEqual([24 - 23.25, -3, 0]);
    expect(at("cornerLeft", 3 * IN)).toEqual([23.25, -21, 0]);
    // A cabinet that uses no row feature: planned as plan() plans it, whatever deadcorner.js is.
    for (const metric of [false, true]) {
      const s = base(metric);
      expect(planCabinet(s, metric).parts.some((p) => /filler/i.test(p.name))).toBe(false);
    }
  });
});

describe("dead corner: lengths written the document's way", () => {
  it("a writer given is used for every length; not given, the decimal text as before", () => {
    const { anchor, made } = corner(false, "right");
    const proud = frontProud(anchor.sizes);
    const frac = (m: number) => withUnit(formatLength(m, "frac-in"), "frac-in", "in");
    expect(deadCorner(anchor, made, "right", proud, false, frac).error).toBe(`The corner filler, ${frac(proud)}, is not more than the ${frac(proud)} the fronts stand out: make it bigger, so the two rows' fronts clear each other.`);
    expect(deadCorner(anchor, made, "right", proud, false, frac).error).toContain("~ 3/4 in, is not more than the ~ 3/4 in")  // 23/32 in is not on the 1/16 in grid: the formatter says so with its "~";
    expect(deadCorner(anchor, made, "right", proud, false).error).toContain("0.719 in, is not more than the 0.719 in");
  });
});

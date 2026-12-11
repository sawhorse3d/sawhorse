// The blind corner base: its door, fixed panel and stile, worked from first principles in both units;
// that a cabinet that is not blind is planned and kept as before; each refusal; the filler strip
// the next cabinet takes round the corner, and the warning for a neighbour that is not blind enough.
import { describe, expect, it } from "vitest";
import { applyPreset, bandClash, defaults, normalize, plan, PRESETS, type Part, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { blindIssue, blindLayout, blindStile } from "../../plugins/cabinet-generator/blind.js";
import { blindChecks, blindFixes, checksAround, CORNER_REACH, cornerPlace, stripDefault } from "../../plugins/cabinet-generator/blindrow.js";
import { BASELINE } from "../../plugins/cabinet-generator/baseline.js";
import { pack, unpack } from "../../plugins/cabinet-generator/keep.js";
import { apply, IDENTITY, placeNext, type Cab } from "../../plugins/cabinet-generator/row.js";
import { frontProud, planCabinet, trimEnds } from "../../plugins/cabinet-generator/trim.js";
import { withUnit } from "../../plugins/cabinet-generator/filloffers.js";
import { formatLength } from "../lib/units";
import fixture from "./fixtures/owner-kitchen-2026-12-11.json";

const IN = 0.0254;
const MM = 0.001;
const TOL = 1e-9;
type V3 = [number, number, number];

const blindBase = (metric: boolean, over: Partial<Sizes> = {}): Sizes => ({ ...applyPreset(defaults(metric), "blind", metric), ...over });
const ok = (s: Sizes, metric: boolean) => {
  const p = plan(s, metric);
  expect(p.error).toBeNull();
  return p;
};
/** Each copy's finished box (the band put back) by name, as [min, max]. */
function boxes(parts: Part[]) {
  const out = new Map<string, [V3, V3]>();
  for (const p of parts)
    for (const c of p.copies) {
      const size = p.finished ?? p.blank;
      const off = p.offset ?? [0, 0, 0];
      const lo = c.at.map((v, k) => v - off[k]) as V3;
      out.set(c.name ?? p.name, [lo, lo.map((v, k) => v + size[k]) as V3]);
    }
  return out;
}
const box = (m: Map<string, [V3, V3]>, name: string) => {
  const b = m.get(name);
  if (!b) throw new Error(`no ${name}`);
  return b;
};
const near = (got: number[], want: number[], unit: number) => got.forEach((v, i) => expect(v / unit, `${i}`).toBeCloseTo(want[i], 9));

describe("blind none: planned exactly as before", () => {
  it("a plan made from settings without the new keys is the plan with them, every preset, both units, three ways", () => {
    for (const metric of [false, true])
      for (const p of PRESETS.filter((x) => x.id !== "blind"))
        for (const o of [{}, { front: "inset" }, { shelfType: "fixed", band: true }] as Partial<Sizes>[]) {
          const s = normalize({ ...applyPreset(defaults(metric), p.id, metric), ...o }, metric);
          expect(s.blind).toBe("none");
          const { blind: _b, blindWidth: _w, blindPanel: _p, ...old } = s;
          expect(plan(s, metric), `${p.id} ${metric} ${JSON.stringify(o)}`).toEqual(plan(old as Sizes, metric));
          expect(planCabinet(s, metric)).toEqual(planCabinet(old as Sizes, metric));
        }
  });
  it("a blind width or panel typed with Blind corner off changes nothing", () => {
    const s = applyPreset(defaults(false), "base", false);
    expect(plan({ ...s, blindWidth: 5 * IN, blindPanel: 1 * IN }, false)).toEqual(plan(s, false));
  });
});

describe("blind right, 42 in preset: worked numbers", () => {
  const t = (23 / 32) * IN;
  for (const shelfType of ["adjustable", "fixed"] as const) {
    it(`inches, ${shelfType} shelves: door, panel, stile and the shelves' setback`, () => {
      const s = blindBase(false, { shelfType });
      expect(s).toMatchObject({ blind: "right", layout: "doors", shelves: 1, top: "stretchers", width: 42 * IN });
      expect(s.blindWidth).toBeCloseTo(26.25 * IN, 12);
      expect(s.blindPanel).toBeCloseTo(8 * IN, 12);
      const p = ok(s, false);
      const b = boxes(p.parts);
      // Overlay door: x from g/2 = 1/16 to W - B - g/2 = 42 - 26.25 - 1/16 = 15.6875, 15.625 wide; z from the kick (4) + 1/16 to 34.5 - 1/16.
      near([...box(b, "Door")[0], ...box(b, "Door")[1]], [0.0625, -23 / 32, 4.0625, 15.6875, 0, 34.4375], IN);
      // Panel: from W - B + g/2 = 15.8125 for 8 in, the door's height, y from -t to 0.
      near([...box(b, "Blind panel")[0], ...box(b, "Blind panel")[1]], [15.8125, -23 / 32, 4.0625, 23.8125, 0, 34.4375], IN);
      // Stile: 4 in from 15.8125, t deep, from the bottom's top face (4 + 23/32) to the stretcher's underside (34.5 - 23/32).
      near([...box(b, "Blind stile")[0], ...box(b, "Blind stile")[1]], [15.8125, 0, 4 + 23 / 32, 19.8125, 23 / 32, 34.5 - 23 / 32], IN);
      // Shelves: set back t + 3 mm, as behind an inset door.
      const shelf = box(b, "Shelf 1")[0][1];
      expect(shelf).toBeCloseTo(t + 3 * MM, 12);
      expect(plan({ ...s, blind: "none" }, false).parts.find((x) => x.name === "Shelf")?.copies[0].at[1]).toBe(0);
    });
  }
  it("millimetres: 1000 wide, 635 blind, 200 panel", () => {
    const p = ok(blindBase(true), true);
    const b = boxes(p.parts);
    const mm = (v: V3[]) => v.flat();
    // Door 1.5 to 1000 - 635 - 1.5 = 363.5; panel 366.5 to 566.5; stile 366.5 to 466.5, z from 100 + 18 to 870 - 18.
    near(mm([box(b, "Door")[0], box(b, "Door")[1]]), [1.5, -18, 101.5, 363.5, 0, 868.5], MM);
    near(mm([box(b, "Blind panel")[0], box(b, "Blind panel")[1]]), [366.5, -18, 101.5, 566.5, 0, 868.5], MM);
    near(mm([box(b, "Blind stile")[0], box(b, "Blind stile")[1]]), [366.5, 0, 118, 466.5, 18, 852], MM);
    expect(box(b, "Shelf 1")[0][1] / MM).toBeCloseTo(21, 9);
    expect(blindStile(true)).toBeCloseTo(100 * MM, 12);
    expect(blindStile(false)).toBeCloseTo(4 * IN, 12);
  });
  it("one door, hinged away from the corner, whatever Doors and Hinge side say; no holes in the panel or stile", () => {
    for (const o of [{ doors: "two" }, { doors: "one", hingeSide: "right" }, { doors: "auto", hingeSide: "left" }] as Partial<Sizes>[]) {
      const p = ok(blindBase(false, o), false);
      const doors = p.parts.filter((x) => /door$/i.test(x.name));
      expect(doors.map((d) => d.name)).toEqual(["Door"]);
      expect(p.parts.find((x) => x.name === "Left side")).toBeTruthy();
      expect(p.rows.some((r) => r[0] === "Left side" && /^Hinge plate/.test(r[1]))).toBe(true);
      expect(p.rows.some((r) => r[0] === "Right side" && /^Hinge plate/.test(r[1]))).toBe(false);
      expect(p.parts.find((x) => x.name === "Blind panel")).toMatchObject({ material: "Door plywood", grain: "length" });
      expect(p.parts.find((x) => x.name === "Blind stile")).toMatchObject({ material: "Cabinet plywood", grain: "length" });
      // The pull is on the edge away from the hinge: the blind edge.
      expect(p.rows.some((r) => r[0] === "Door" && /^Pull, .* from the opening edge/.test(r[1]))).toBe(true);
    }
  });
  it("the stile and the panel have Hand rows, and the door has the one Check row about its swing", () => {
    const rows = ok(blindBase(false), false).rows;
    expect(rows.find((r) => r[0] === "Blind stile")).toMatchObject({ 4: "Hand" });
    expect(rows.find((r) => r[0] === "Blind stile")?.[1]).toMatch(/Screw down through the front stretcher and up through the bottom into its ends; not drilled/);
    expect(rows.find((r) => r[0] === "Blind panel")).toMatchObject({ 4: "Hand" });
    expect(rows.find((r) => r[0] === "Blind panel")?.[1]).toMatch(/screw it to the blind stile from inside/);
    const check = rows.filter((r) => r[4] === "Check" && r[0] === "Door");
    expect(check).toHaveLength(1);
    expect(check[0][1]).toMatch(/opens away from the corner/);
    expect(rows.find((r) => r[0] === "Shelf")?.[1]).toMatch(/behind the blind stile/);
    const full = ok(blindBase(false, { top: "full" }), false).rows.find((r) => r[0] === "Blind stile")?.[1];
    expect(full).toMatch(/through the top and/);
  });
});

describe("blind left is the mirror of blind right", () => {
  for (const metric of [false, true])
    for (const top of ["full", "stretchers"] as const)
      for (const shelfType of ["adjustable", "fixed"] as const)
        for (const band of [false, true])
          it(`${metric ? "metric" : "inch"}, ${top}, ${shelfType}, ${band ? "banded" : "unbanded"}`, () => {
            const right = blindBase(metric, { blind: "right", top, shelfType, band, shelves: 2 });
            const left = { ...right, blind: "left" as const };
            const W = right.width;
            const six = (m: Map<string, [V3, V3]>) => [...m.values()].map(([lo, hi]) => [...lo, ...hi]);
            const r = boxes(ok(right, metric).parts);
            const l = boxes(ok(left, metric).parts);
            // Each of the right cabinet's boxes, mirrored about W/2, is one of the left cabinet's.
            const mirrored = six(r).map((b) => [W - b[3], b[1], b[2], W - b[0], b[4], b[5]]);
            const lefts = six(l);
            expect(lefts).toHaveLength(mirrored.length);
            const free = [...lefts];
            for (const m of mirrored) {
              const at = free.findIndex((b) => b.every((v, k) => Math.abs(v - m[k]) < 1e-9));
              expect(at, `a mirror of ${m.map((v) => (v / MM).toFixed(3))}`).toBeGreaterThanOrEqual(0);
              free.splice(at, 1);
            }
            expect([...l.keys()].sort()).toEqual([...r.keys()].sort());
            const lp = ok(left, metric);
            expect(lp.rows.some((x) => x[0] === "Right side" && /^Hinge plate/.test(x[1]))).toBe(true);
            expect(lp.rows.some((x) => x[0] === "Left side" && /^Hinge plate/.test(x[1]))).toBe(false);
          });
});

describe("blind corner with edge banding", () => {
  it("the panel is banded all round like a door, the stile not; the finished boxes are the unbanded ones; no band is against a joint", () => {
    for (const blind of ["left", "right"] as const)
      for (const metric of [false, true]) {
        const plain = ok(blindBase(metric, { blind }), metric);
        const s = blindBase(metric, { blind, band: true });
        const banded = ok(s, metric);
        const panel = banded.parts.find((x) => x.name === "Blind panel");
        expect(panel?.bands?.map((e) => e.edge).sort()).toEqual(["bottom", "left", "right", "top"]);
        expect(banded.parts.find((x) => x.name === "Blind stile")?.bands).toBeUndefined();
        expect(bandClash(banded.parts)).toBeNull();
        const a = boxes(plain.parts);
        const b = boxes(banded.parts);
        for (const [name, [lo, hi]] of a) {
          [...box(b, name)[0], ...box(b, name)[1]].forEach((v, k) => expect(Math.abs(v - [...lo, ...hi][k]), name).toBeLessThan(1e-9));
        }
        expect(panel?.bom?.some((x) => x.unit === "m")).toBe(true);
      }
  });
});

describe("a blind corner base that cannot be built is refused, with what to change", () => {
  const refused = (o: Partial<Sizes>, metric = false) => {
    const p = plan(blindBase(metric, o), metric);
    expect(p.error).not.toBeNull();
    return p.error as string;
  };
  it("a layout other than doors and shelves", () => {
    for (const layout of ["drawers", "mixed", "trash", "shelves"] as const) expect(refused({ layout })).toMatch(/takes the Doors layout.*set Style to Doors and shelves, or Blind corner to None/);
  });
  it("inset fronts", () => expect(refused({ front: "inset" })).toMatch(/full overlay fronts.*Fronts to Full overlay/));
  it("a blind width not more than 0", () => {
    expect(refused({ blindWidth: 0 })).toMatch(/blind width must be more than 0/);
    expect(refused({ blindWidth: -1 * IN })).toMatch(/blind width must be more than 0/);
  });
  it("a panel narrower than the stile", () => {
    expect(refused({ blindPanel: 3.99 * IN })).toMatch(/narrower than the .*4\.000 in.* stile.*at least/);
    expect(refused({ blindPanel: 99 * MM }, true)).toMatch(/narrower than the 100 mm/);
    expect(plan(blindBase(false, { blindPanel: 4 * IN }), false).error).toBeNull();
  });
  it("the panel reaching past the cabinet's end", () => {
    // W - B + g/2 + P > W: B = 7 in with P = 8 in.
    for (const blind of ["right", "left"] as const) expect(refused({ blind, blindWidth: 7 * IN })).toMatch(/blind panel runs .* past the cabinet's end: make the blind width larger, or the panel narrower/);
    expect(plan(blindBase(false, { blindWidth: 8.07 * IN }), false).error).toBeNull();
  });
  it("a stile that would stand in a side", () => {
    expect(refused({ blindPanel: 4 * IN, blindWidth: 4.1 * IN })).toMatch(/stile would stand in a side/);
  });
  it("a door with no room, or too wide: the message says to change the blind or the cabinet", () => {
    expect(refused({ width: 30 * IN, blindWidth: 29 * IN })).toMatch(/blind width leaves the door .* wide, no room: make the blind width smaller, or the cabinet wider/);
    expect(refused({ width: 80 * IN })).toMatch(/sags on its hinges: at most 36 in. Make the blind width larger, or the cabinet narrower/);
    expect(plan(blindBase(false, { width: 62 * IN }), false).error).toBeNull(); // door 35.625 in
  });
  it("blindIssue is null for a cabinet that is not blind", () => {
    expect(blindIssue({ ...blindBase(false), blind: "none", layout: "drawers" }, false, String)).toBeNull();
  });
});

describe("a blind corner base is a clean start", () => {
  it("picking Base after the blind corner preset is the Base picked first, both units", () => {
    for (const metric of [false, true])
      for (const p of PRESETS.filter((x) => x.id !== "blind")) {
        const first = applyPreset(defaults(metric), p.id, metric);
        const after = applyPreset(applyPreset({ ...defaults(metric), blindWidth: 30 * IN }, "blind", metric), p.id, metric);
        expect(after, p.id).toEqual(first);
        expect(first.blind).toBe("none");
      }
  });
  it("the preset: blind right, doors, one shelf, stretchers, the default blind width and panel", () => {
    const p = PRESETS.find((x) => x.id === "blind");
    expect(p?.label).toBe("Blind corner base · door, blind right");
    for (const metric of [false, true]) {
      const s = blindBase(metric);
      expect(s).toMatchObject({ blind: "right", layout: "doors", shelves: 1, top: "stretchers", base: "toekick" });
      expect(s.blindWidth).toBeCloseTo(metric ? 0.635 : 26.25 * IN, 12);
      expect(s.blindPanel).toBeCloseTo(metric ? 0.2 : 8 * IN, 12);
    }
  });
});

describe("keep: what is stored", () => {
  it("a cabinet that is not blind stores nothing new, even with a blind width typed", () => {
    for (const metric of [false, true]) {
      const s = applyPreset(defaults(metric), "base", metric);
      expect(pack(s, metric).d).not.toHaveProperty("blind");
      const typed = pack({ ...s, blindWidth: 30 * IN, blindPanel: 5 * IN }, metric).d;
      expect(Object.keys(typed).filter((k) => /^blind/.test(k))).toEqual([]);
      expect(Object.keys(pack(defaults(metric), metric).d)).toEqual(Object.keys(pack(unpack(pack(defaults(metric), metric), metric) as Sizes, metric).d));
    }
    expect(BASELINE.in).not.toHaveProperty("blind");
  });
  it("one that is blind keeps the end, and the widths when they are not the defaults; it round-trips", () => {
    for (const metric of [false, true]) {
      const s = blindBase(metric);
      expect(pack(s, metric).d.blind).toBe("right");
      expect(pack(s, metric).d).not.toHaveProperty("blindWidth");
      const custom = blindBase(metric, { blind: "left", blindWidth: 27 * IN, blindPanel: 9 * IN });
      const d = pack(custom, metric).d;
      expect(d).toMatchObject({ blind: "left", blindWidth: 27 * IN, blindPanel: 9 * IN });
      for (const x of [s, custom]) expect(unpack(pack(x, metric), metric)).toEqual(normalize(x as never, metric));
    }
  });
  it("a document with a bad blind end or width reads back as the defaults", () => {
    const s = normalize({ blind: "up", blindWidth: "wide", blindPanel: NaN } as never, false);
    expect(s).toMatchObject({ blind: "none", blindWidth: 26.25 * IN, blindPanel: 8 * IN });
  });
});

/** A cabinet as the row sees it. */
function cab(id: number, name: string, s: Sizes, world = IDENTITY): Cab & { sizes: Sizes; name: string } {
  return { id, name, width: s.width, depth: s.depth, height: s.height, world, ends: trimEnds(s), sizes: s };
}

describe("the filler strip round the corner", () => {
  /** The cabinet's parts with its end panels and fillers. */
  const planned = (s: Sizes) => {
    const p = planCabinet(s, false);
    expect(p.error).toBeNull();
    return p.parts;
  };
  const filler = 3 * IN;
  const base = (metric = false) => applyPreset(defaults(metric), "base", metric);
  it("right turn: the side is exactly the corner filler in front of the carcass, the strip from there to the panel's face", () => {
    const anchor = cab(1, "Blind base 1", blindBase(false));
    const made = base();
    const r = cornerPlace(anchor, made, "cornerRight", filler, true, false);
    expect(r.error).toBeNull();
    const proud = frontProud(anchor.sizes);
    expect(proud).toBeCloseTo((23 / 32) * IN, 12);
    expect(r.sizes).toMatchObject({ endLeft: "filler" });
    expect(r.sizes.fillerLeft).toBeCloseTo(filler - proud, 12);
    expect(r.frame).toEqual(placeNext(anchor, { ...r.sizes, ends: trimEnds(r.sizes) }, "cornerRight", proud));
    const parts = planned(r.sizes);
    const world = (name: string) => {
      const part = parts.find((x) => x.copies.some((c) => (c.name ?? x.name) === name));
      if (!part) throw new Error(name);
      const at = part.copies.find((c) => (c.name ?? part.name) === name)!.at;
      const pts = [0, part.blank[0]].flatMap((x) => [0, part.blank[1]].flatMap((y) => [0, part.blank[2]].map((z) => apply(r.frame!, [at[0] + x, at[1] + y, at[2] + z]))));
      return [0, 1, 2].map((k) => [Math.min(...pts.map((p) => p[k])), Math.max(...pts.map((p) => p[k]))]);
    };
    // The strip, in the anchor's axes: y from -filler to -proud; x a thickness wide at the new cabinet's front, which is its depth from the anchor's end.
    const strip = world("Left filler");
    expect(strip[1][0]).toBeCloseTo(-filler, 12);
    expect(strip[1][1]).toBeCloseTo(-proud, 12);
    expect(strip[0][0]).toBeCloseTo(anchor.width - made.depth, 12);
    expect(strip[0][1]).toBeCloseTo(anchor.width - made.depth + made.thickness, 12);
    // That is under the blind panel (15.8125 to 23.8125 in), so the strip meets its face.
    const pb = box(boxes(ok(anchor.sizes, false).parts), "Blind panel");
    expect(strip[0][0]).toBeGreaterThanOrEqual(pb[0][0]);
    expect(strip[0][1]).toBeLessThanOrEqual(pb[1][0]);
    // The side's outer face is at exactly -filler; the blind panel's face is at -proud.
    expect(world("Left side")[1][1]).toBeCloseTo(-filler, 12);
    const panel = box(boxes(ok(anchor.sizes, false).parts), "Blind panel");
    expect(panel[0][1]).toBeCloseTo(-proud, 12);
  });
  it("left turn from a blind left cabinet: the same, mirrored", () => {
    const anchor = cab(1, "Blind base 1", blindBase(false, { blind: "left" }));
    const r = cornerPlace(anchor, base(), "cornerLeft", filler, true, false);
    expect(r.error).toBeNull();
    expect(r.sizes).toMatchObject({ endRight: "filler", endLeft: "none" });
    const proud = frontProud(anchor.sizes);
    const parts = planned(r.sizes);
    const part = parts.find((x) => x.name === "Right filler")!;
    const at = part.copies[0].at;
    const ys = [0, part.blank[0]].flatMap((x) => [0, part.blank[1]].map((y) => apply(r.frame!, [at[0] + x, at[1] + y, 0])[1]));
    expect(Math.min(...ys)).toBeCloseTo(-filler, 12);
    expect(Math.max(...ys)).toBeCloseTo(-proud, 12);
  });
  it("off, the cabinet and its place are exactly what they were", () => {
    const anchor = cab(1, "Base 1", base());
    for (const place of ["right", "left", "cornerRight", "cornerLeft", "apart"] as const) {
      const made = base();
      const r = cornerPlace(anchor, made, place, filler, false, false);
      expect(r.sizes).toBe(made);
      expect(r.frame).toEqual(place === "apart" ? null : placeNext(anchor, { ...made, ends: trimEnds(made) }, place, filler));
    }
  });
  it("on by default only when the cabinet is blind at that end", () => {
    expect(stripDefault({ blind: "right" }, "cornerRight")).toBe(true);
    expect(stripDefault({ blind: "left" }, "cornerRight")).toBe(false);
    expect(stripDefault({ blind: "left" }, "cornerLeft")).toBe(true);
    expect(stripDefault({ blind: "none" }, "cornerLeft")).toBe(false);
    expect(stripDefault({ blind: "right" }, "right")).toBe(false);
    expect(stripDefault({ blind: "right" }, "apart")).toBe(false);
  });
  it("refused when the corner filler is not more than what the fronts stand out, or the near side is taken", () => {
    const anchor = cab(1, "Blind base 1", blindBase(false));
    const proud = frontProud(anchor.sizes);
    expect(cornerPlace(anchor, base(), "cornerRight", proud, true, false).error).toMatch(/Blind base 1's fronts stand out.*make the corner filler bigger, or untick Add the filler strip/);
    expect(cornerPlace(anchor, base(), "cornerRight", 0.5 * IN, true, false).error).toMatch(/0\.5 in, is not more than the 0\.719 in/);
    expect(cornerPlace(anchor, { ...base(), endLeft: "panel" }, "cornerRight", filler, true, false).error).toMatch(/takes the new cabinet's left side.*Add the filler strip/);
    expect(cornerPlace(anchor, { ...base(), openLeft: "dw-ge", openLeftWidth: 24 * IN }, "cornerRight", filler, true, false).error).toMatch(/left side/);
    // The other side is free: a filler on the right is kept.
    expect(cornerPlace(anchor, { ...base(), endRight: "panel" }, "cornerRight", filler, true, false).error).toBeNull();
  });
});

describe("a neighbour standing round the corner in front of a cabinet that is not blind enough", () => {
  const base = applyPreset(defaults(false), "base", false);
  const row = (anchorSizes: Sizes) => {
    const a = cab(1, "Base 1", anchorSizes);
    const next = applyPreset(defaults(false), "base", false);
    const o = cab(2, "Base 2", next, placeNext(a, { ...next, ends: trimEnds(next) }, "cornerRight", 3 * IN));
    return { a, o, all: [a, o] };
  };
  it("not blind at that end: a warning that names both and the blind width it needs", () => {
    const { a, o, all } = row(base);
    const w = blindChecks([a], all, false);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatch(/Base 2 stands round the corner in front of Base 1's fronts, and Base 1 is not blind at its right end/);
    // Neighbour depth 23.25 + corner filler 3 = 26.25 in.
    expect(w[0]).toMatch(/blind right with a blind width of at least 26\.25 in/);
    expect(checksAround([a], all, false)).toContain(w[0]);
    void o;
  });
  it("blind on the wrong end, or too narrow: warned; blind enough: not", () => {
    const wide = blindBase(false);
    expect(blindChecks([row({ ...wide, blind: "left" }).a], row({ ...wide, blind: "left" }).all, false)[0]).toMatch(/not blind at its right end/);
    const narrow = row({ ...wide, blindWidth: 23 * IN });
    expect(blindChecks([narrow.a], narrow.all, false)[0]).toMatch(/its blind width is 23 in, less than the 23\.969 in that Base 2's depth and fronts take/);
    // Depth + proud = 23.25 + 23/32 = 23.96875 in: just enough passes.
    const enough = row({ ...wide, blindWidth: 23.25 * IN + (23 / 32) * IN });
    expect(blindChecks([enough.a], enough.all, false)).toEqual([]);
    const full = row(wide);
    expect(blindChecks([full.a], full.all, false)).toEqual([]);
  });
  it("nothing to say for a cabinet in the same row, open shelves, or one not turned a quarter", () => {
    const a = cab(1, "Base 1", base);
    const beside = cab(2, "Base 2", base, placeNext(a, { ...base, ends: trimEnds(base) }, "right"));
    expect(blindChecks([a, beside], [a, beside], false)).toEqual([]);
    const shelves = row({ ...base, layout: "shelves" });
    expect(blindChecks([shelves.a], shelves.all, false)).toEqual([]);
    const opposite = cab(3, "Base 3", base, { linear: [[-1, 0, 0], [0, -1, 0], [0, 0, 1]], translation: [base.width, -1, 0] });
    expect(blindChecks([a], [a, opposite], false)).toEqual([]);
  });
  it("in millimetres, the left end", () => {
    const m = applyPreset(defaults(true), "base", true);
    const a = cab(1, "Base 1", m);
    const o = cab(2, "Base 2", m, placeNext(a, { ...m, ends: trimEnds(m) }, "cornerLeft", 75 * MM));
    const w = blindChecks([a], [a, o], true);
    expect(w[0]).toMatch(/not blind at its left end/);
    expect(w[0]).toMatch(/blind left with a blind width of at least 635 mm/);
  });
});

describe("the fix for a neighbour in front of a cabinet that is not blind enough", () => {
  const base42 = { ...applyPreset(defaults(false), "base", false), width: 42 * IN };
  const wide = blindBase(false);
  const scene = (anchorSizes: Sizes, place: "cornerRight" | "cornerLeft" = "cornerRight") => {
    const a = cab(1, "Base 1", anchorSizes);
    const next = applyPreset(defaults(false), "base", false);
    const o = cab(2, "Base 2", next, placeNext(a, { ...next, ends: trimEnds(next) }, place, 3 * IN));
    return { a, o, all: [a, o] };
  };
  it("not blind: the cabinet, the end and the width the warning names", () => {
    const { a, all } = scene(base42);
    const [fix, ...rest] = blindFixes([a], all);
    expect(rest).toEqual([]);
    expect(fix).toMatchObject({ id: 1, name: "Base 1", side: "right" });
    expect(fix.width).toBeCloseTo(26.25 * IN, 12);
    expect(blindChecks([a], all, false)[0]).toMatch(/blind right with a blind width of at least 26\.25 in/);
  });
  it("blind at the wrong end: the other end", () => {
    const { a, all } = scene({ ...wide, blind: "left" });
    const fixes = blindFixes([a], all);
    expect(fixes).toHaveLength(1);
    expect(fixes[0]).toMatchObject({ id: 1, side: "right" });
    expect(fixes[0].width).toBeCloseTo(26.25 * IN, 12);
  });
  it("blind but too narrow: the same end, a wider blind width", () => {
    const { a, all } = scene({ ...wide, blindWidth: 23 * IN });
    const fixes = blindFixes([a], all);
    expect(fixes).toHaveLength(1);
    expect(fixes[0]).toMatchObject({ id: 1, name: "Base 1", side: "right" });
    expect(fixes[0].width).toBeCloseTo(26.25 * IN, 12);
  });
  it("the left end, and the corner covered: nothing", () => {
    const left = scene(base42, "cornerLeft");
    expect(blindFixes([left.a], left.all)).toMatchObject([{ id: 1, side: "left" }]);
    const covered = scene(wide);
    expect(blindFixes([covered.a], covered.all)).toEqual([]);
    expect(blindChecks([covered.a], covered.all, false)).toEqual([]);
    const shelves = scene({ ...base42, layout: "shelves" });
    expect(blindFixes([shelves.a], shelves.all)).toEqual([]);
  });
  it("the warnings' texts are as they were", () => {
    const { a, all } = scene(base42);
    expect(blindChecks([a], all, false)).toEqual(["Base 2 stands round the corner in front of Base 1's fronts, and Base 1 is not blind at its right end. Make Base 1 blind right with a blind width of at least 26.25 in (Base 2's depth plus the corner filler), in 11 · Ends, fillers and openings."]);
    const narrow = scene({ ...wide, blindWidth: 23 * IN });
    expect(blindChecks([narrow.a], narrow.all, false)).toEqual(["Base 2 stands round the corner in front of Base 1's fronts, and its blind width is 23 in, less than the 23.969 in that Base 2's depth and fronts take. Make Base 1 blind right with a blind width of at least 26.25 in (Base 2's depth plus the corner filler), in 11 · Ends, fillers and openings."]);
  });
  it("written in the document's own way when the caller gives a writer, else as before", () => {
    const frac = (m: number) => withUnit(formatLength(m, "frac-in"), "frac-in", "in");
    expect(frac(26.25 * IN)).toBe("26 1/4 in");
    const { a, all } = scene(base42);
    const [w] = blindChecks([a], all, false, frac);
    expect(w).toContain(`blind right with a blind width of at least ${frac(26.25 * IN)} (Base 2's depth plus the corner filler)`);
    expect(w).toContain("at least 26 1/4 in (");
    expect(w).not.toContain("26.25");
    expect(checksAround([a], all, false, frac)).toContain(w);
    // Not given: the text is what it always was.
    expect(blindChecks([a], all, false, undefined)).toEqual(blindChecks([a], all, false));
    expect(blindChecks([a], all, false)[0]).toContain("at least 26.25 in (");
    const narrow = scene({ ...wide, blindWidth: 23 * IN });
    expect(blindChecks([narrow.a], narrow.all, false, frac)[0]).toContain(`its blind width is ${frac(23 * IN)}, less than the ${frac(23.96875 * IN)} that Base 2's depth`);
    // The strip's refusal too.
    const anchor = cab(1, "Blind base 1", blindBase(false));
    const made = applyPreset(defaults(false), "base", false);
    expect(cornerPlace(anchor, made, "cornerRight", 0.5 * IN, true, false, frac).error).toMatch(/^The corner filler, 1\/2 in, is not more than the ~ 3\/4 in Blind base 1's fronts stand out/);
    expect(cornerPlace(anchor, made, "cornerRight", 0.5 * IN, true, false).error).toMatch(/^The corner filler, 0\.5 in, is not more than the 0\.719 in/);
  });
  it("applying the fix to a 42 in Base: no warning left, and the planner accepts it", () => {
    for (const start of [base42, { ...wide, blind: "left" as const }, { ...wide, blindWidth: 23 * IN }]) {
      const { a, o, all } = scene(start);
      const [fix] = blindFixes([a], all);
      const fixed = { ...start, blind: fix.side, blindWidth: fix.width };
      expect(planCabinet(fixed, false).error).toBeNull();
      const after = cab(1, "Base 1", fixed, a.world);
      expect(blindChecks([after], [after, o], false)).toEqual([]);
      expect(blindFixes([after], [after, o])).toEqual([]);
    }
  });
  it("a drawer base: the planner refuses, and its message is what is shown", () => {
    const drawers = { ...applyPreset(defaults(false), "drawers", false), width: 42 * IN };
    const { a, all } = scene(drawers);
    const [fix] = blindFixes([a], all);
    expect(fix).toMatchObject({ id: 1, side: "right" });
    const planned = planCabinet({ ...drawers, blind: fix.side, blindWidth: fix.width }, false);
    expect(planned.error).toMatch(/A blind corner base takes the Doors layout/);
  });
});

describe("a cabinet across the room is not round the corner of another", () => {
  const base = applyPreset(defaults(false), "base", false);
  /** Base 1, not blind; Base 2 turned at its right end, its box `gap` in front of Base 1's carcass front. */
  const beyond = (gap: number) => {
    const a = cab(1, "Base 1", base);
    const next = applyPreset(defaults(false), "base", false);
    const o = cab(2, "Base 2", next, placeNext(a, { ...next, ends: trimEnds(next) }, "cornerRight", gap));
    return { a, o, all: [a, o] };
  };
  it("33.5 in clear of the fronts: no warning", () => {
    const { a, all } = beyond(33.5 * IN);
    expect(blindChecks([a], all, false)).toEqual([]);
  });
  it("2 in clear still warns", () => {
    const { a, all } = beyond(2 * IN);
    expect(blindChecks([a], all, false)).toHaveLength(1);
    expect(blindChecks([a], all, false)[0]).toMatch(/^Base 2 stands round the corner in front of Base 1's fronts/);
  });
  it("exactly the reach still warns; the reach plus 1 mm does not", () => {
    expect(CORNER_REACH).toBeCloseTo(6 * IN, 12);
    const at = beyond(CORNER_REACH);
    expect(blindChecks([at.a], at.all, false)).toHaveLength(1);
    const past = beyond(CORNER_REACH + 1 * MM);
    expect(blindChecks([past.a], past.all, false)).toEqual([]);
  });
  it("the owner's kitchen (2026-12-11): the trash cabinet across the walkway and Base 65 are not round A1 · Pantry 47's corner", () => {
    type Fixture = { cabinets: { id: number; name: string; stand: { origin: [number, number, number]; turnDegrees: number }; settings: Sizes }[] };
    const all = (fixture as unknown as Fixture).cabinets.map((c) => {
      const t = (c.stand.turnDegrees * Math.PI) / 180;
      const [cs, sn] = [Math.cos(t), Math.sin(t)].map((v) => Math.round(v));
      return cab(c.id, c.name, c.settings, { linear: [[cs, -sn, 0], [sn, cs, 0], [0, 0, 1]], translation: c.stand.origin });
    });
    const pantry = all.find((c) => c.name === "A1 · Pantry 47");
    if (!pantry) throw new Error("no A1 · Pantry 47");
    const warnings = all.flatMap((c) => blindChecks([c], all, false));
    expect(warnings.filter((w) => w.startsWith("B1 · Trash 55 stands round the corner in front of A1 · Pantry 47") || w.startsWith("Base 65 stands round the corner in front of A1 · Pantry 47"))).toEqual([]);
    expect(warnings).toEqual([]);
  });
});

describe("the blind width a corner needs is read from where the neighbour stands", () => {
  const base = applyPreset(defaults(false), "base", false);
  const base42 = { ...base, width: 42 * IN };
  /** Base 1 at the origin; Base 2 round its right (or left) end, its box `gap` in front of Base 1's carcass front, moved `shift` along Base 1's width. */
  const corner = (end: "cornerRight" | "cornerLeft", anchor: Sizes, gap = 3 * IN, shift = 0) => {
    const a = cab(1, "Base 1", anchor);
    const next = applyPreset(defaults(false), "base", false);
    const placed = placeNext(a, { ...next, ends: trimEnds(next) }, end, gap);
    const world = shift ? { ...placed, translation: placed.translation.map((v, k) => (k === 0 ? v + shift : v)) as V3 } : placed;
    const o = cab(2, "Base 2", next, world);
    return { a, o, all: [a, o] };
  };
  it("flush with the corner: the need and the give are the old formula's", () => {
    const { a, o, all } = corner("cornerRight", base);
    const oldNeed = o.depth + frontProud(o.sizes); // the old blindGaps: depth plus the fronts' proud
    const oldGive = o.depth + 3 * IN; // the old blindGaps: depth minus the front's y (the 3 in filler)
    expect(oldNeed).toBeCloseTo(23.96875 * IN, 12);
    const [fix] = blindFixes([a], all);
    expect(fix.width).toBeCloseTo(oldGive, 12);
    expect(fix.width).toBeCloseTo(26.25 * IN, 12);
    // The need itself: a blind width of exactly the old need is fine, a hair less is not.
    expect(blindChecks([cab(1, "Base 1", { ...base, blind: "right", blindWidth: oldNeed })], all, false)).toEqual([]);
    const short = blindChecks([cab(1, "Base 1", { ...base, blind: "right", blindWidth: oldNeed - 0.001 * IN })], all, false);
    expect(short[0]).toMatch(/less than the 23\.969 in that Base 2's depth and fronts take/);
  });
  it("flush on the left: the same numbers at the left end", () => {
    const { a, o, all } = corner("cornerLeft", base);
    const oldNeed = o.depth + frontProud(o.sizes);
    const [fix] = blindFixes([a], all);
    expect(fix).toMatchObject({ side: "left" });
    expect(fix.width).toBeCloseTo(o.depth + 3 * IN, 12);
    expect(blindChecks([cab(1, "Base 1", { ...base, blind: "left", blindWidth: oldNeed })], all, false)).toEqual([]);
    expect(blindChecks([cab(1, "Base 1", { ...base, blind: "left", blindWidth: oldNeed - 0.001 * IN })], all, false)[0]).toMatch(/less than the 23\.969 in/);
  });
  it("pulled 5 in off the corner wall: the need and the give are 5 in more (the box covers more of the door)", () => {
    const flush = corner("cornerRight", base42);
    const pulled = corner("cornerRight", base42, 3 * IN, -5 * IN);
    const [fixFlush] = blindFixes([flush.a], flush.all);
    const [fix] = blindFixes([pulled.a], pulled.all);
    expect(fix.width - fixFlush.width).toBeCloseTo(5 * IN, 12);
    expect(fix.width).toBeCloseTo(31.25 * IN, 12);
    const w = blindChecks([cab(1, "Base 1", { ...base42, blind: "right", blindWidth: 26.25 * IN })], pulled.all, false);
    expect(w[0]).toMatch(/less than the 28\.969 in that Base 2's depth and fronts take/);
    expect(w[0]).toMatch(/at least 31\.25 in \(/);
  });
  it("standing 2 in past the end: the need and the give are 2 in less, so a 23 in blind width is enough", () => {
    const flush = corner("cornerRight", base42);
    const past = corner("cornerRight", base42, 3 * IN, 2 * IN);
    const [fixFlush] = blindFixes([flush.a], flush.all);
    const [fix] = blindFixes([past.a], past.all);
    expect(fixFlush.width - fix.width).toBeCloseTo(2 * IN, 12);
    expect(fix.width).toBeCloseTo(24.25 * IN, 12);
    expect(blindChecks([cab(1, "Base 1", { ...base42, blind: "right", blindWidth: 23 * IN })], past.all, false)).toEqual([]);
  });
  it("the end is the one the neighbour's back points to: 24 in base, pulled 5 in off the right wall is right, its mirror left", () => {
    const pulledRight = corner("cornerRight", base, 3 * IN, -5 * IN);
    const [r] = blindFixes([pulledRight.a], pulledRight.all);
    expect(r.side).toBe("right");
    expect(r.width).toBeCloseTo(31.25 * IN, 12);
    const pulledLeft = corner("cornerLeft", base, 3 * IN, 5 * IN);
    const [l] = blindFixes([pulledLeft.a], pulledLeft.all);
    expect(l.side).toBe("left");
    expect(l.width).toBeCloseTo(31.25 * IN, 12);
  });
  it("the owner's kitchen (2026-12-11): D1 · Blind base 60 and the sink 2 in clear of its fronts need 24 in, give 26 in, and are fine at 26 1/4 in", () => {
    type Fixture = { cabinets: { id: number; name: string; stand: { origin: [number, number, number]; turnDegrees: number }; settings: Sizes }[] };
    const all = (fixture as unknown as Fixture).cabinets.map((c) => {
      const t = (c.stand.turnDegrees * Math.PI) / 180;
      const [cs, sn] = [Math.cos(t), Math.sin(t)].map((v) => Math.round(v));
      return cab(c.id, c.name, c.settings, { linear: [[cs, -sn, 0], [sn, cs, 0], [0, 0, 1]], translation: c.stand.origin });
    });
    const d1 = all.find((c) => c.name === "D1 · Blind base 60");
    if (!d1) throw new Error("no D1 · Blind base 60");
    expect(d1.sizes).toMatchObject({ blind: "right" });
    expect(d1.sizes.blindWidth).toBeCloseTo(26.25 * IN, 9);
    expect(blindChecks([d1], all, false)).toEqual([]);
    expect(blindFixes([d1], all)).toEqual([]);
    // The same kitchen with D1's blind width at 23 1/2 in: the sink's need and give show.
    const narrow = blindChecks([{ ...d1, sizes: { ...d1.sizes, blindWidth: 23.5 * IN } }], all, false);
    expect(narrow).toHaveLength(1);
    expect(narrow[0]).toMatch(/^Sink base 59 stands round the corner in front of D1 · Blind base 60's fronts/);
    expect(narrow[0]).toMatch(/less than the 24\.002 in that Sink base 59's depth and fronts take/);
    expect(narrow[0]).toMatch(/at least 26 in \(/);
  });
});

describe("geometry helper", () => {
  it("left is the exact mirror of right about W/2", () => {
    const s = blindBase(false);
    const r = blindLayout(s, false);
    const l = blindLayout({ ...s, blind: "left" }, false);
    expect(l.door).toBeCloseTo(s.width - r.door, 12);
    expect(l.panel[0]).toBeCloseTo(s.width - r.panel[1], 12);
    expect(l.panel[1]).toBeCloseTo(s.width - r.panel[0], 12);
    expect(l.stile[0]).toBeCloseTo(s.width - r.stile[1], 12);
    expect([r.hinge, l.hinge]).toEqual(["left", "right"]);
    expect(Math.abs(TOL)).toBeGreaterThan(0);
  });
});

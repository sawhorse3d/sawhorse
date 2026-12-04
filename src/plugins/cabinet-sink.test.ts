import { describe, expect, it } from "vitest";
import { applyPreset, defaults, normalize, plan, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { APRONS, apronPull, sinkShown } from "../../plugins/cabinet-generator/sinkbase.js";
import { pack, unpack } from "../../plugins/cabinet-generator/keep.js";

const IN = 0.0254;
const make = (o: Partial<Sizes> = {}, metric = false) => normalize({ ...applyPreset(defaults(metric), "farmhouse", metric), ...o }, metric);
type Box = { name: string; a: number[]; b: number[] };
const boxes = (s: Sizes, metric = false): Box[] => {
  const p = plan(s, metric);
  expect(p.error).toBeNull();
  return p.parts.flatMap((q) => q.copies.map((c) => ({ name: c.name ?? q.name, a: [...c.at], b: c.at.map((v, k) => v + q.blank[k]) })));
};
const meet = (p: Box, q: Box) => Math.min(...[0, 1, 2].map((k) => Math.min(p.b[k], q.b[k]) - Math.max(p.a[k], q.a[k])));

describe("a farmhouse sink's base", () => {
  // Worked out again from the maker's sheets, not from sinkbase.js: the sink as two boxes, its rim on the rails.
  for (const metric of [false, true])
    for (const [apron, k] of Object.entries({ k6489: { w: 36, body: 34, apronH: 8.8125, doors: 9, rail: 0.625 }, k6488: { w: 36, body: 34, apronH: 6.6875, doors: 6.875, rail: 0.5 }, k6487: { w: 30, body: 28, apronH: 8.8125, doors: 9, rail: 0.625 } }))
      it(`${apron} (${metric ? "mm" : "in"}): nothing stands where the sink goes, its rim lies on both rails, and the doors clear its apron`, () => {
        const width = metric ? Math.ceil(k.w * 25.4) / 1000 + 0.002 : k.w * IN;
        const s = make({ apron: apron as Sizes["apron"], width, doorPullEnd: apronPull({ apron }) * IN }, metric);
        const all = boxes(s, metric);
        // The rim is 7/16 thick and lies on the rails; the bowl's inside is 30 3/4 (24 3/4) long and 9 5/8 is the whole height.
        const rimTop = s.height - k.rail * IN + (7 / 16) * IN;
        expect(rimTop).toBeLessThanOrEqual(s.height + 1e-9);
        const mid = s.width / 2;
        const bowl: Box = { name: "bowl", a: [mid - ((k.body - 2) / 2) * IN, 0, rimTop - 9.625 * IN], b: [mid + ((k.body - 2) / 2) * IN, 19.3125 * IN, rimTop] };
        const rim: Box = { name: "rim", a: [mid - (k.body / 2) * IN, 0, s.height - k.rail * IN], b: [mid + (k.body / 2) * IN, 19.3125 * IN, rimTop] };
        for (const b of all) for (const sink of [bowl, rim]) expect(meet(b, sink), `${b.name} and the ${sink.name}`).toBeLessThanOrEqual(1e-9);
        const rails = all.filter((b) => /sink rail$/.test(b.name));
        expect(rails).toHaveLength(2);
        for (const r of rails) {
          expect(r.b[2]).toBeCloseTo(rim.a[2], 6);
          expect(Math.min(r.b[0], rim.b[0]) - Math.max(r.a[0], rim.a[0])).toBeGreaterThan(5e-3);
          // Two posts under each, down to the cabinet's bottom.
          const posts = all.filter((b) => /sink post/.test(b.name) && Math.abs(b.a[0] - r.a[0]) < 1e-9);
          expect(posts).toHaveLength(2);
          for (const p of posts) {
            expect(p.b[2]).toBeCloseTo(r.a[2], 6);
            expect(p.a[2]).toBeCloseTo(s.toeKick + s.thickness, 6);
            // Behind an open hinge (66.5 mm).
            expect(p.a[1]).toBeGreaterThan(0.0665);
          }
        }
        const doors = all.filter((b) => /door$/.test(b.name));
        expect(doors).toHaveLength(2);
        for (const d of doors) {
          expect(s.height - d.b[2]).toBeGreaterThanOrEqual(k.doors * IN);
          expect(rimTop - k.apronH * IN - d.b[2]).toBeGreaterThan(1e-3);
        }
      });

  it("no two parts share wood but at their joints", () => {
    const all = boxes(make({ dados: false, fastener: "none" }));
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (![all[i].name, all[j].name].includes("Back")) expect(meet(all[i], all[j]), `${all[i].name} and ${all[j].name}`).toBeLessThanOrEqual(1e-9);
  });

  it("the sink is drawn where it stands, its apron over the doors, and is no part to cut", () => {
    for (const apron of ["k6489", "k6488", "k6487"] as const) {
      const s = make({ apron, width: APRONS[apron].base * IN, doorPullEnd: apronPull({ apron }) * IN });
      const [sink] = sinkShown(s);
      const at = sink.copies[0].at;
      expect(at[1] + sink.blank[1]).toBeCloseTo(19.3125 * IN, 6);
      expect(at[2] + sink.blank[2]).toBeLessThanOrEqual(s.height);
      expect(at[0]).toBeGreaterThan(0);
      // Every corner of the apron is above the doors.
      const apronLow = Math.min(...sink.mesh.positions.filter((p) => p[1] < 1e-9).map((p) => p[2])) + at[2];
      for (const d of boxes(s).filter((b) => /door$/.test(b.name))) expect(apronLow - d.b[2]).toBeGreaterThan(1e-3);
      expect(plan(s, false).parts.some((p) => p.bought)).toBe(false);
    }
    expect(sinkShown(make({ apron: "none" }))).toEqual([]);
    expect(sinkShown(make({ apron: "other" }))).toEqual([]);
  });

  it("what cannot be built says what to change", () => {
    const why = (o: Partial<Sizes>) => plan(make(o), false).error;
    expect(why({ width: 33 * IN })).toMatch(/at least .*36.* wide/);
    expect(why({ width: 42 * IN })).toMatch(/miss its support rails.*at most/);
    expect(why({ shelves: 1 })).toMatch(/Shelves to 0/);
    expect(why({ top: "full" })).toMatch(/Two stretchers/);
    expect(why({ layout: "drawers" })).toMatch(/Doors and shelves/);
    expect(why({ depth: 20.5 * IN })).toMatch(/deeper/);
    expect(why({ height: 20 * IN })).toMatch(/taller/);
    expect(why({ apron: "other" })).toMatch(/Type the farmhouse sink's five sizes/);
  });

  it("another sink, typed, is built as the listed one with its sizes", () => {
    const k = APRONS.k6489;
    const typed = make({ apron: "other", apronBody: k.body * IN, apronDeep: k.deep * IN, apronHigh: k.high * IN, apronDoors: k.doors * IN, apronRail: k.rail * IN });
    expect(boxes(typed)).toEqual(boxes(make()));
    expect(unpack(pack(typed, false), false)).toEqual(typed);
  });

  it("dowels and Confirmat screws do not fit the stretcher behind the sink: it says to use dados", () => {
    for (const fastener of ["dowels", "confirmat"] as const) {
      expect(plan(make({ dados: false, fastener }), false).error).toMatch(/use blind dados/);
      expect(plan(make({ dados: true, fastener: "none" }), false).error).toBeNull();
    }
  });

  it("a cabinet without one stores nothing for it, and another starting point takes it off", () => {
    const plain = pack(applyPreset(defaults(false), "sink", false), false);
    expect(Object.keys(plain.d).filter((x) => x.startsWith("apron"))).toEqual([]);
    expect(applyPreset(make(), "base", false).apron).toBe("none");
  });
});

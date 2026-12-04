import { describe, expect, it } from "vitest";
import { applyPreset, defaults, normalize, plan, type Part, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { fitSections } from "../../plugins/cabinet-generator/sections.js";
import { pack, unpack } from "../../plugins/cabinet-generator/keep.js";

const IN = 0.0254;
const MM = 0.001;
const make = (o: Partial<Sizes> = {}, metric = false) => normalize({ ...applyPreset(defaults(metric), "pantry", metric), ...o }, metric);
type Box = { name: string; part: Part; a: number[]; b: number[] };
const boxes = (s: Sizes, metric = false): Box[] => {
  const p = plan(s, metric);
  expect(p.error).toBeNull();
  return p.parts.flatMap((q) => q.copies.map((c) => ({ name: c.name ?? q.name, part: q, a: [...c.at], b: c.at.map((v, k) => v + q.blank[k]) })));
};
const meet = (p: Box, q: Box) => Math.min(...[0, 1, 2].map((k) => Math.min(p.b[k], q.b[k]) - Math.max(p.a[k], q.a[k])));
const of = (all: Box[], re: RegExp) => all.filter((b) => re.test(b.name));
/** Every drilled place: a ring's centre, from the planner's own mesh rows would be its word; the rows are read instead. */
const hingeHeights = (s: Sizes, metric = false) => plan(s, metric).rows.filter((r) => /^Hinge plate/.test(r[1])).map((r) => ({ side: r[0], z: parseFloat(/centred ([\d.]+) mm/.exec(r[1])![1]) * MM }));

describe("a cabinet in sections", () => {
  for (const metric of [false, true])
    it(`a pull-out pantry (${metric ? "mm" : "in"}): four trays behind a door, two shelves over them behind another`, () => {
      const s = make({}, metric);
      const all = boxes(s, metric);
      expect(of(all, /^Tray \d front$/)).toHaveLength(4);
      expect(of(all, /^Shelf \d$/)).toHaveLength(2);
      expect(of(all, /^Divider/)).toHaveLength(1);
      expect(of(all, /door|Door/)).toHaveLength(2);
      expect(of(all, /face|Drawer/)).toHaveLength(0);
      const [divider] = of(all, /^Divider/);
      for (const t of of(all, /^Tray/)) expect(t.b[2]).toBeLessThan(divider.a[2]);
      for (const t of of(all, /^Shelf/)) expect(t.a[2]).toBeGreaterThan(divider.b[2]);
      // Blum: the box is 42 mm less inside than the space between its runners; 21 mm less high than its space.
      const strip = s.thickness;
      for (const t of of(all, /^Tray \d front$/)) expect(t.b[0] - t.a[0]).toBeCloseTo(s.width - 2 * s.thickness - 2 * strip - 42 * MM, 6);
      // The doors meet at the divider's middle, a gap apart.
      const [low, high] = of(all, /Door/).sort((p, q) => p.a[2] - q.a[2]);
      expect(high.a[2] - low.b[2]).toBeCloseTo(s.gap, 6);
      expect((high.a[2] + low.b[2]) / 2).toBeCloseTo((divider.a[2] + divider.b[2]) / 2, 6);
    });

  it("a tray slides out past the open hinges and clears their cups, and no strip is where a hinge is", () => {
    for (const metric of [false, true])
      for (const count of [1, 2, 3, 4, 5]) {
        const s = make({ sec1Count: count }, metric);
        const all = boxes(s, metric);
        const inner = [s.thickness, s.width - s.thickness];
        for (const t of of(all, /^Tray \d+ (left|right|front|back|bottom)$/)) {
          // An open 71B3550 stands 21.5 mm into the opening, and its cup 6.4 mm off the door (Blum).
          expect(t.a[0] - inner[0]).toBeGreaterThan(21.5 * MM);
          expect(inner[1] - t.b[0]).toBeGreaterThan(21.5 * MM);
          expect(t.a[1]).toBeGreaterThan(6.4 * MM);
        }
        const hinges = hingeHeights(s, metric);
        expect(hinges.length).toBeGreaterThanOrEqual(4);
        // A plate is 52 mm tall at most: 26 each way.
        for (const h of hinges) for (const p of of(all, /strip$/)) expect(Math.max(p.a[2] - h.z, h.z - p.b[2]), `${count} trays, hinge at ${h.z}`).toBeGreaterThan(25.9 * MM);
      }
  });

  it("no two parts share wood but at their joints, whatever the sections hold", () => {
    const cases: Partial<Sizes>[] = [
      {},
      { sec1Front: "open" },
      { sec2Front: "open" },
      { sec1In: "drawers", sec1Count: 3 },
      { sec2Front: "shared" },
      { sections: 3, sec1In: "drawers", sec1Count: 2, sec1High: 20 * IN, sec2In: "trays", sec2Count: 2, sec2High: 24 * IN, sec2Front: "open", sec3In: "shelves", sec3Count: 2 },
      { sections: 4, sec1High: 20 * IN, sec1Count: 2, sec2High: 14 * IN, sec2Count: 0, sec3In: "trays", sec3Count: 1, sec3High: 12 * IN, sec3Front: "shared" },
    ];
    for (const o of cases) {
      const all = boxes(make({ ...o, dados: false, fastener: "none" })).filter((b) => b.name !== "Back");
      // A box's bottom sits in grooves in its sides and front.
      const own = (n: string) => /^(Tray|Drawer) \d+/.exec(n)?.[0];
      for (let i = 0; i < all.length; i++)
        for (let j = i + 1; j < all.length; j++) if (!own(all[i].name) || own(all[i].name) !== own(all[j].name)) expect(meet(all[i], all[j]), `${JSON.stringify(o)}: ${all[i].name} and ${all[j].name}`).toBeLessThanOrEqual(1e-9);
    }
  });

  it("the fronts tile the closed sections, and an open one shows what is in it", () => {
    const s = make({ sections: 3, sec1In: "drawers", sec1Count: 2, sec1High: 20 * IN, sec2In: "trays", sec2Count: 2, sec2High: 24 * IN, sec2Front: "open", sec3In: "shelves", sec3Count: 1 });
    const all = boxes(s);
    const fronts = all.filter((b) => b.b[1] <= 1e-9).sort((p, q) => p.a[2] - q.a[2]);
    expect(fronts.map((f) => f.name)).toEqual(["Drawer 1 front", "Drawer 2 front", "Door"]);
    const [d1, d2] = of(all, /^Divider/);
    expect(fronts[1].b[2]).toBeCloseTo(d1.b[2] - s.gap / 2, 6);
    expect(fronts[2].a[2]).toBeCloseTo(d2.a[2] + s.gap / 2, 6);
    expect(fronts[0].b[2] - fronts[0].a[2]).toBeCloseTo(fronts[1].b[2] - fronts[1].a[2], 6);
    // With no door there is no hinge to clear: the trays run on the sides, flush with the front.
    expect(of(all, /strip$/)).toHaveLength(0);
    for (const t of of(all, /^Tray \d front$/)) expect(t.a[1]).toBe(0);
  });

  it("what cannot be built says what to change", () => {
    const why = (o: Partial<Sizes>) => plan(make(o), false).error;
    expect(why({ sec1High: 90 * IN })).toMatch(/do not fit in the cabinet's height/);
    expect(why({ sec1Count: 12 })).toMatch(/use fewer, or make that section taller/);
    expect(why({ sec1Front: "shared" })).toMatch(/no door under it to share/);
    expect(why({ front: "inset" })).toMatch(/Full overlay/);
    expect(why({ sections: 1 })).toMatch(/2 to 4/);
    expect(why({ width: 9 * IN })).toMatch(/wider/);
    expect(why({ depth: 10 * IN })).toMatch(/shallow|deeper/i);
  });

  it("any base cabinet can be put in sections: they share its height", () => {
    for (const metric of [false, true])
      for (const sections of [2, 3]) {
        const s = fitSections(normalize({ ...applyPreset(defaults(metric), "base", metric), layout: "sections", sections }, metric));
        expect(plan(s, metric).error, `${metric} ${sections}`).toBeNull();
      }
    expect(fitSections(make())).toEqual(make());
  });

  it("is kept and read back, and every other cabinet stores nothing for it", () => {
    const s = make({ sections: 3, sec2In: "drawers", sec2Count: 1 });
    expect(unpack(pack(s, false), false)).toEqual(s);
    for (const metric of [false, true]) expect(Object.keys(pack(applyPreset(defaults(metric), "base", metric), metric).d).filter((k) => /^sec|^trayHigh/.test(k))).toEqual([]);
  });
});

// A cabinet in sections built as stacked boxes (sections.js `stack: "boxes"`): one box a section, so no side or back is
// taller than its box. The builder's own tests; the same numbers are worked out again, from the settings alone, in
// cabinet-stacked-rederive.test.ts.
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, normalize, plan, PRESETS, type Part, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { pack, unpack } from "../../plugins/cabinet-generator/keep.js";
import { planCabinet } from "../../plugins/cabinet-generator/trim.js";
import { kindFromParts } from "../../plugins/room-layout/room.js";
import { fitReport } from "../fit/report";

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
/** Hinge plates from the floor: a row gives the height on its side piece, from that piece's bottom edge. */
const hinges = (s: Sizes) => {
  const all = boxes(s);
  return plan(s, false).rows.filter((r) => /^Hinge plate/.test(r[1])).map((r) => of(all, new RegExp(`^${r[0]}$`))[0].a[2] + parseFloat(/centred ([\d.]+) mm/.exec(r[1])![1]) * MM);
};

/** A tall cabinet on a separate base: drawers, shelves behind a door, and shelves over them behind the same door. */
const T = 0.75 * IN;
const three: Partial<Sizes> = {
  width: 24 * IN, height: 90 * IN, depth: 24 * IN, base: "none", thickness: T, frontThickness: T, nailers: "top", band: false,
  sections: 3, sec1In: "drawers", sec1Count: 3, sec1High: 30 * IN, sec2In: "shelves", sec2Count: 2, sec2High: 34 * IN, sec2Front: "door", sec3In: "shelves", sec3Count: 1, sec3Front: "shared",
};
const seam1 = 30 * IN + 2 * T;
const seam2 = seam1 + 34 * IN + 2 * T;

describe("a cabinet in sections, stacked as boxes", () => {
  it("is three boxes, each with its own sides, top, bottom, back and nailer, and one door over the upper two", () => {
    const s = make({ ...three, stack: "boxes" });
    const all = boxes(s);
    for (const n of [1, 2, 3]) for (const what of ["left side", "right side", "top", "bottom", "back", "top nailer"]) expect(of(all, new RegExp(`^Box ${n} ${what}$`)), `Box ${n} ${what}`).toHaveLength(1);
    expect(of(all, /^(Left side|Right side|Top|Bottom|Back|Top nailer)$|^Divider/)).toHaveLength(0);
    const side = (n: number) => of(all, new RegExp(`^Box ${n} left side$`))[0];
    expect([side(1).a[2], side(1).b[2]]).toEqual([0, expect.closeTo(seam1, 9)]);
    expect([side(2).a[2], side(2).b[2]]).toEqual([expect.closeTo(seam1, 9), expect.closeTo(seam2, 9)]);
    expect([side(3).a[2], side(3).b[2]]).toEqual([expect.closeTo(seam2, 9), expect.closeTo(90 * IN, 9)]);
    // Two panels meet at a seam: the lower box's top under it, the upper box's bottom on it.
    expect(of(all, /^Box 1 top$/)[0].b[2]).toBeCloseTo(seam1, 9);
    expect(of(all, /^Box 2 bottom$/)[0].a[2]).toBeCloseTo(seam1, 9);
    // One door, from the first seam to the top, a gap over the drawers' fronts.
    const doors = of(all, /door/i);
    expect(doors).toHaveLength(1);
    expect(doors[0].a[2]).toBeCloseTo(seam1 + s.gap / 2, 9);
    expect(doors[0].b[2]).toBeCloseTo(90 * IN - s.gap / 2, 9);
    const fronts = of(all, /^Drawer \d front$/).sort((p, q) => p.a[2] - q.a[2]);
    expect(fronts).toHaveLength(3);
    expect(fronts[2].b[2]).toBeCloseTo(seam1 - s.gap / 2, 9);
  });

  it("no carcass part is taller than its box: a 90 in cabinet in three has nothing over 36 in but its door", () => {
    const all = boxes(make({ ...three, stack: "boxes" }));
    const long = all.filter((b) => Math.max(...b.part.blank) > 36 * IN + 1e-9).map((b) => b.name);
    expect(long).toEqual(["Door"]);
    // In one box the sides and the back are the cabinet's height.
    const one = boxes(make({ ...three, stack: "one" }));
    expect(one.filter((b) => Math.max(...b.part.blank) > 48 * IN).map((b) => b.name).sort()).toEqual(["Back", "Door", "Left side", "Right side"]);
  });

  it("no hinge plate is on a seam, and every plate's holes are in the box it is on", () => {
    const s = make({ ...three, stack: "boxes" });
    const zs = hinges(s);
    expect(zs.length).toBeGreaterThanOrEqual(3);
    // A plate is 52 mm tall; two panels meet at a seam, one each way.
    for (const z of zs) for (const seam of [seam1, seam2]) expect(Math.abs(z - seam), `plate at ${z}`).toBeGreaterThan(T + 26 * MM - 1e-6);
    // The door hangs on boxes 2 and 3, never on the drawers' box.
    expect(zs.every((z) => z > seam1)).toBe(true);
    expect(zs.some((z) => z > seam2)).toBe(true);
  });

  it("no two parts share wood but at their joints, whatever the boxes hold", () => {
    const cases: Partial<Sizes>[] = [
      three,
      { ...three, sec3Front: "door" },
      { ...three, sec3Front: "open" },
      { ...three, sec2Front: "open", sec3Front: "door" },
      { ...three, nailers: "both" },
      { ...three, base: "toekick" },
      { sections: 2, sec1In: "trays", sec1Count: 3, sec1High: 40 * IN, sec1Front: "door", sec2In: "shelves", sec2Count: 2, sec2Front: "shared" },
      { sections: 4, height: 96 * IN, sec1In: "drawers", sec1Count: 2, sec1High: 20 * IN, sec2In: "shelves", sec2Count: 1, sec2High: 20 * IN, sec3In: "trays", sec3Count: 1, sec3High: 18 * IN, sec4In: "shelves", sec4Count: 1 },
    ];
    for (const o of cases) {
      const all = boxes(make({ ...o, stack: "boxes", dados: false, fastener: "none" })).filter((b) => !/back$/i.test(b.name));
      const own = (n: string) => /^(Tray|Drawer) \d+/.exec(n)?.[0];
      for (let i = 0; i < all.length; i++)
        for (let j = i + 1; j < all.length; j++) if (!own(all[i].name) || own(all[i].name) !== own(all[j].name)) expect(meet(all[i], all[j]), `${JSON.stringify(o)}: ${all[i].name} and ${all[j].name}`).toBeLessThanOrEqual(1e-9);
    }
  });

  it("a box is the cabinet it would be alone: its side has the dados, the groove and the holes of that stretch of the whole side", () => {
    // The whole side's cuts and holes, and the three pieces': every hole of the one-box layout at the same seam spacing is in a piece.
    const s = make({ ...three, stack: "boxes" });
    const p = plan(s, false);
    const pieces = p.parts.filter((q) => q.name === "Left side");
    expect(pieces).toHaveLength(3);
    // Each piece is its box's height, and they add up to the cabinet's.
    expect(pieces.map((q) => q.blank[2]).reduce((a, b) => a + b, 0)).toBeCloseTo(90 * IN, 9);
    // The fit report measures every joint from the pieces themselves and finds each as the settings give it.
    const planned = planCabinet(s as never, false);
    const r = fitReport("stacked", planned, s);
    expect(r.error).toBeNull();
    expect(r.rows.filter((x) => x.level === "error").map((x) => `${x.id} ${x.a} / ${x.b}: ${x.text}`)).toEqual([]);
    expect(r.order.locked).toEqual([]);
  });

  it("what cannot be built says what to change", () => {
    expect(plan(make({ ...three, stack: "boxes", top: "stretchers" }), false).error).toBe("Stacked boxes each have a full top: set Top to Full panel.");
    expect(plan(make({ ...three, stack: "boxes", sec1In: "shelves", sec1Count: 0, sec1Front: "open", sec1High: 2.5 * IN }), false).error).toMatch(/^Box 1 is .* tall inside, too short for its nailer: make its section taller, or the nailers shorter\.$/);
  });

  it("the room reads a stacked cabinet as it reads any other", () => {
    const names = boxes(make({ ...three, stack: "boxes" })).map((b) => b.name);
    expect(kindFromParts(names, 90 * IN)).toBe("tall");
    expect(kindFromParts(boxes(make({ ...three, stack: "boxes", nailers: "both" })).map((b) => b.name), 90 * IN)).toBe(kindFromParts(boxes(make({ ...three, nailers: "both" })).map((b) => b.name), 90 * IN));
  });

  it("is kept and read back, and a cabinet that is one box stores nothing for it and has no box in a part's name", () => {
    const s = make({ ...three, stack: "boxes" });
    expect(unpack(pack(s, false), false)).toEqual(s);
    for (const metric of [false, true])
      for (const p of PRESETS) {
        const one = applyPreset(defaults(metric), p.id, metric);
        expect(Object.keys(pack(one, metric).d), p.id).not.toContain("stack");
        const planned = plan(normalize({ ...one }, metric), metric);
        expect(planned.parts.flatMap((q) => q.copies.map((c) => c.name ?? q.name)).filter((n) => /^Box \d/.test(n)), p.id).toEqual([]);
        expect(planned.rows.filter((r) => r[0] === "Boxes"), p.id).toEqual([]);
      }
  });
});

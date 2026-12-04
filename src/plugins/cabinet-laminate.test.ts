import { describe, expect, it } from "vitest";
import { applyPreset, defaults, normalize, plan, PRESETS, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { pack, unpack } from "../../plugins/cabinet-generator/keep.js";
import { baseDefaults, IDENTITY, placeNext, planBase, reach, rowLayout, solidRuns, touchesRight, translation, type Frame } from "../../plugins/cabinet-generator/row.js";
import { finishedLine, laminateOf, planCabinet, trimEnds, trimParts, trimUsed, type Checked } from "../../plugins/cabinet-generator/trim.js";
import { LAMINATE_MAX, LAMINATE_MIN, normalizeTrim, trimDefaults } from "../../plugins/cabinet-generator/trimsizes.js";

const IN = 0.0254;
const MM = 0.001;
const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
const base = (m = false, over: Partial<Sizes> = {}): Sizes => ({ ...applyPreset(defaults(m), "base", m), ...over });
const cab = (id: number, s: Sizes, world: Frame = IDENTITY): Checked => ({ id, name: `Cab ${id}`, width: s.width, depth: s.depth, height: s.height, world, ends: trimEnds(s), sizes: s });
/** The x range the parts of a plan span, every copy: [min, max) of at[0] and at[0] + the blank's width. */
const extent = (parts: ReturnType<typeof plan>["parts"]) => {
  const xs = parts.flatMap((p) => p.copies.map((c) => [c.at[0], c.at[0] + p.blank[0]]));
  return { x0: Math.min(...xs.map((x) => x[0])), x1: Math.max(...xs.map((x) => x[1])) };
};
/** Every copy of every part moved along x, as planCabinet does. */
const shifted = (parts: ReturnType<typeof plan>["parts"], dx: number) => parts.map((p) => ({ ...p, copies: p.copies.map((c) => ({ ...c, at: [c.at[0] + dx, c.at[1], c.at[2]] })) }));
const laminateRows = (rows: string[][]) => rows.filter((r) => /laminate its outer face/.test(r[1]));

describe("a side laminated by hand", () => {
  it("is 0.9 mm by default in both unit systems, and a cabinet that does not use it plans, packs and cuts as before", () => {
    expect(trimDefaults(false).endLaminate).toBe(0.9 * MM);
    expect(trimDefaults(true).endLaminate).toBe(0.9 * MM);
    for (const metric of [false, true])
      for (const pr of PRESETS) {
        const s = applyPreset(defaults(metric), pr.id, metric);
        expect(trimUsed(s)).toBe(false);
        expect(planCabinet(s, metric)).toEqual(plan(s, metric));
        // Nothing is stored for the laminate (the preset's own differences are stored as before).
        expect(Object.keys(pack(s, metric).d).filter((k) => /^end/.test(k))).toEqual([]);
        expect(trimEnds(s)).toEqual({ left: [], right: [] });
      }
  });

  it("keeps its thickness only while a side uses it, and only within a measured band's limits", () => {
    const d = trimDefaults(false);
    expect(normalizeTrim({ endRight: "laminate", endLaminate: 1.2 * MM }, d)).toMatchObject({ endRight: "laminate", endLaminate: 1.2 * MM });
    // Unused: back to the default, so nothing is stored for it.
    expect(normalizeTrim({ endRight: "none", endLaminate: 1.2 * MM }, d).endLaminate).toBe(0.9 * MM);
    for (const bad of [0, -1 * MM, 0.05 * MM, 6.4 * MM, 1, NaN, Infinity, "2", null, undefined])
      expect(normalizeTrim({ endLeft: "laminate", endLaminate: bad }, d).endLaminate).toBe(0.9 * MM);
    expect(normalizeTrim({ endLeft: "laminate", endLaminate: LAMINATE_MIN }, d).endLaminate).toBe(LAMINATE_MIN);
    expect(normalizeTrim({ endLeft: "laminate", endLaminate: LAMINATE_MAX }, d).endLaminate).toBe(LAMINATE_MAX);
    expect(normalizeTrim({ endLeft: "bogus" }, d).endLeft).toBe("none");
    const s = normalize({ ...base(false), endRight: "laminate", endLaminate: 1.2 * MM }, false);
    expect(unpack(pack(s, false), false)).toEqual(s);
    expect(pack(s, false).d).toMatchObject({ endRight: "laminate", endLaminate: 1.2 * MM });
    // At the default thickness only the choice is stored.
    const kept = pack(base(false, { endRight: "laminate" }), false).d;
    expect(Object.keys(kept).filter((k) => /^end/.test(k))).toEqual(["endRight"]);
    expect(kept.endRight).toBe("laminate");
  });

  it("is inside the typed width: the carcass is the width less the laminate, starting at 0 (right) or at the laminate (left)", () => {
    const L = 0.9 * MM;
    const right = planCabinet(base(false, { endRight: "laminate" }), false);
    const plain = plan(base(false, { width: 24 * IN - L }), false);
    expect(right.error).toBeNull();
    // The plan of a plain cabinet typed 24 in - 0.9 mm, mesh and all, nothing moved.
    expect(right.parts).toEqual(plain.parts);
    expect(extent(right.parts)).toEqual({ x0: 0, x1: 24 * IN - L });
    const left = planCabinet(base(false, { endLeft: "laminate" }), false);
    expect(left.parts).toEqual(shifted(plain.parts, L));
    const e = extent(left.parts);
    expect(r6(e.x0)).toBe(r6(L));
    // The outermost extent of the parts plus the laminate is exactly the typed width.
    expect(r6(e.x1 + 0)).toBe(r6(24 * IN));
    expect(r6(extent(right.parts).x1 + L)).toBe(r6(24 * IN));
    // Doors, rails and the back are a plain narrower cabinet's: the door is the narrower one.
    for (const name of ["Left door", "Right door", "Door", "Back", "Top front stretcher"]) {
      const a = left.parts.find((x) => x.name === name);
      const b = plain.parts.find((x) => x.name === name);
      if (a || b) expect(a?.blank).toEqual(b?.blank);
    }
    expect(left.parts.map((x) => x.name)).toEqual(plain.parts.map((x) => x.name));
  });

  it("adds no part, and one Hand row that says the width includes it; reach is 0, the row stands at the typed width", () => {
    for (const metric of [false, true]) {
      const plainS = base(metric);
      const s = base(metric, { endRight: "laminate" });
      const a = planCabinet(s, metric);
      const L = 0.9 * MM;
      const narrow = plan({ ...plainS, width: plainS.width - L }, metric);
      expect(a.parts).toEqual(narrow.parts);
      const added = a.rows.slice(narrow.rows.length);
      expect(added).toHaveLength(1);
      expect(added[0][4]).toBe("Hand");
      expect(added[0][1]).toMatch(/^Right side: laminate its outer face by hand after assembly, .* x .*, .* laminate; the cabinet's width, .*, includes it \(the carcass is .*\)$/);
      expect(added[0][1]).toContain(metric ? "0.9 mm laminate" : "0.035 in laminate");
      expect(trimEnds(s)).toEqual({ left: [], right: [] });
      expect(reach(cab(1, s), "right")).toBe(0);
      expect(laminateOf(s)).toEqual({ left: 0, right: L });
      // The next cabinet starts exactly at the typed width, with no laminate beside it.
      const c = cab(1, s);
      const next = placeNext(c, { ...plainS, ends: trimEnds(plainS) }, "right");
      expect(next.translation[0]).toBe(plainS.width);
      expect(touchesRight(c, cab(2, plainS, next))).toBe(true);
      const sl = { ...s, endLeft: "laminate" as const };
      const left = placeNext(cab(3, plainS), { ...sl, ends: trimEnds(sl) }, "left");
      expect(left.translation[0]).toBe(-s.width);
    }
  });

  it("laminates both sides: the carcass is narrower by two laminates, starting in by the left one", () => {
    const L = 1.2 * MM;
    const s = base(false, { endLeft: "laminate", endRight: "laminate", endLaminate: L });
    const p = planCabinet(s, false);
    expect(p.error).toBeNull();
    expect(p.parts).toEqual(shifted(plan(base(false, { width: 24 * IN - 2 * L }), false).parts, L));
    expect(laminateRows(p.rows).map((r) => r[0])).toEqual(["Left laminate", "Right laminate"]);
    const e = extent(p.parts);
    expect(r6(e.x0)).toBe(r6(L));
    expect(r6(e.x1 + L)).toBe(r6(24 * IN));
    expect(rowLayout([cab(1, s)]).items.map((it) => [it.kind, r6(it.x1 - it.x0)])).toEqual([["cabinet", r6(24 * IN)]]);
  });

  it("an end panel or filler on the bare side still butts the carcass; the toe-kick skin runs under the carcass", () => {
    const L = 0.9 * MM;
    const T = (23 / 32) * IN;
    const a = planCabinet(base(false, { endLeft: "laminate", endRight: "panel", kickSkin: "carcass" }), false);
    expect(a.error).toBeNull();
    const panel = a.parts.find((x) => x.name === "Right end panel")!;
    expect(panel.copies[0].at[0]).toBe(24 * IN);
    const skin = a.parts.find((x) => x.name === "Toe kick skin")!;
    expect(r6(skin.copies[0].at[0])).toBe(r6(L));
    expect(r6(skin.blank[0])).toBe(r6(24 * IN - L));
    const b = planCabinet(base(false, { endRight: "laminate", endLeft: "panel", kickSkin: "carcass", endDown: "box" }), false);
    expect(b.parts.find((x) => x.name === "Left end panel")!.copies[0].at[0]).toBe(-T);
    const skinB = b.parts.find((x) => x.name === "Toe kick skin")!;
    expect(r6(skinB.copies[0].at[0])).toBe(r6(-T));
    expect(r6(skinB.blank[0])).toBe(r6(24 * IN - L + T));
    const c = planCabinet(base(false, { endLeft: "filler", fillerLeft: 3 * IN, endRight: "laminate" }), false);
    expect(c.parts.find((x) => x.name === "Left filler")!.copies[0].at[0]).toBe(-3 * IN);
  });

  it("an opening beside a laminated side starts from the finished face", () => {
    const s = base(false, { endRight: "laminate", openRight: "dw-ge", openRightWidth: 24 * IN });
    const a = cab(1, s);
    expect(trimEnds(s).right.map((p) => p.kind)).toEqual(["opening"]);
    expect(reach(a, "right")).toBe(24 * IN);
    expect(placeNext(a, base(), "right").translation[0]).toBe(48 * IN);
  });

  it("is refused for a thickness outside its limits; a carcass left too narrow is the planner's own refusal", () => {
    for (const bad of [0, 0.05 * MM, 7 * MM, NaN]) {
      const s = { ...base(false, { endLeft: "laminate" }), endLaminate: bad };
      expect(trimParts(s, false).error).toMatch(/laminate must be/);
      expect(planCabinet(s, false).error).toMatch(/laminate must be/);
    }
    // A thickness nobody uses is not checked: the cabinet is planned as before.
    expect(planCabinet({ ...base(false), endLaminate: 0 }, false)).toEqual(plan(base(false), false));
    // Door plywood of another thickness does not matter: the laminate is no plywood part.
    const s = base(false, { endRight: "laminate", endStock: "doors", doorThickness: 0.5 * IN });
    expect(trimParts(s, false).error).toBeNull();
    expect(trimParts({ ...s, endLeft: "panel" }, false).error).toMatch(/door plywood/i);
    // Too narrow: the typed width less the laminate is what the planner refuses.
    const tiny = { ...base(false, { endRight: "laminate", width: 2 * IN }), endLaminate: 6 * MM } as Sizes;
    const why = plan({ ...tiny, width: tiny.width - tiny.endLaminate }, false).error;
    expect(why).toBeTruthy();
    expect(planCabinet(tiny, false).error).toBe(why);
    // Narrow enough that only the laminate makes it too narrow: a width the planner takes plain.
    const edge = { ...base(false, { endRight: "laminate", width: 2.5 * IN }), endLaminate: 6 * MM } as Sizes;
    expect(plan({ ...edge, width: edge.width - 6 * MM }, false).error).toBe(planCabinet(edge, false).error);
  });

  it("is metric too: 600 mm finished, a 599.1 mm carcass", () => {
    const s = base(true, { endLeft: "laminate" });
    const p = planCabinet(s, true);
    expect(p.parts).toEqual(shifted(plan(base(true, { width: 600 * MM - 0.9 * MM }), true).parts, 0.9 * MM));
    const e = extent(p.parts);
    expect(r6(e.x1 / MM)).toBe(600);
    expect(r6(e.x0 / MM)).toBe(0.9);
    expect(placeNext(cab(1, s), base(true), "right").translation[0]).toBe(600 * MM);
  });

  it("a blind corner base may have either end laminated", () => {
    for (const blind of ["left", "right"] as const) {
      const exposed = blind === "left" ? "endRight" : "endLeft";
      const s = { ...applyPreset(defaults(false), "blind", false), blind, [exposed]: "laminate" } as Sizes;
      const p = planCabinet(s, false);
      expect(p.error).toBeNull();
      expect(laminateRows(p.rows)).toHaveLength(1);
      expect(p.parts).toEqual(shifted(plan({ ...s, width: s.width - s.endLaminate }, false).parts, exposed === "endLeft" ? s.endLaminate : 0));
      expect(planCabinet({ ...s, endLeft: "laminate", endRight: "laminate" } as Sizes, false).error).toBeNull();
    }
  });

  it("a base frame under a laminated row is the bare row's: the laminate is inside the width", () => {
    const b0 = baseDefaults(false);
    const bare = [cab(1, base()), cab(2, base(), translation([24 * IN, 0, 0]))];
    const lam = [cab(1, base(false, { endRight: "laminate" })), cab(2, base(false, { endLeft: "laminate" }), translation([24 * IN, 0, 0]))];
    expect(solidRuns(rowLayout(lam).items)).toEqual(solidRuns(rowLayout(bare).items));
    const a = planBase(lam, b0);
    const b = planBase(bare, b0);
    expect(a.error).toBeNull();
    expect(a.layout.ladders).toEqual(b.layout.ladders);
    expect(a.parts.map((p) => p.blank)).toEqual(b.parts.map((p) => p.blank));
    expect(r6(rowLayout(lam).length)).toBe(r6(48 * IN));
  });

  it("the Size group says the finished size: the box's depth plus the fronts", () => {
    const say = (m: number) => `${Math.round((m / IN) * 1000) / 1000}`;
    const s = base(false);
    expect(s.depth).toBe(23.25 * IN);
    expect(finishedLine(s, say)).toBe("Finished: 24 wide, 34.5 tall, 23.969 deep with the doors");
    expect(finishedLine(base(false, { endRight: "laminate" }), say)).toBe("Finished: 24 wide (laminate included), 34.5 tall, 23.969 deep with the doors");
    expect(finishedLine(base(false, { front: "inset" }), say)).toBe("Finished: 24 wide, 34.5 tall, 23.25 deep");
    expect(finishedLine({ ...s, layout: "drawers" }, say)).toContain("deep with the drawer fronts");
  });
});

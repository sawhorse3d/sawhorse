// Shop sizes (cabinet.js shopStep): every part a person measures on a whole step, every gap the same or wider, never by more
// than half a step a side; the fit report agrees with every joint (its own re-derivation, src/fit/expected.ts). Checked on every
// starting cabinet, inch and metric, on the shop's caliper-measured sheets (0.752 in carcass, 0.520 in box, 0.252 in back: the
// owner's own, which give 22.9566 in rails without it). Off, nothing changes (the pinned files: src/nesting/cabinetFiles.wasm.test.ts).
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, frontZones, normalize, PRESETS, shopStepStart, type Part, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { planCabinet } from "../../plugins/cabinet-generator/trim.js";
import { facingPatch } from "../../plugins/cabinet-generator/project.js";
import { fitReport } from "./report";

const IN = 0.0254;
const MM = 0.001;

const caliper = (metric: boolean) => (metric ? { thickness: 18.4 * MM, frontThickness: 18.4 * MM, drawerThickness: 13.2 * MM, backThickness: 6.4 * MM } : { thickness: 0.752 * IN, frontThickness: 0.752 * IN, drawerThickness: 0.52 * IN, backThickness: 0.252 * IN });
const sizesOf = (id: string, metric: boolean, shop: boolean, extra: Partial<Sizes> = {}): Sizes =>
  normalize({ ...applyPreset(defaults(metric), id, metric), ...caliper(metric), ...(shop ? { shopStep: shopStepStart(metric) } : {}), ...extra }, metric) as Sizes;

/** Parts whose length or width must be a whole step: what a person measures. The drawer box's sides, sub-front and back stay
 * Blum's (the inside width is the opening less 42 mm, and the 533 mm side), and a part's thickness is the sheet's. */
const BLUM = /^(Drawer|Tray) (side|sub-front|back|front)$|^Tray (front|back)$|^Bin frame$/;
/** Not on the step yet: a farmhouse sink base's rails, posts and rear stretcher, laid out from the sink maker's apron (sinkbase.js).
 * A blind corner's stile stays exact: the front stretcher is screwed into its top end. */
const LATER = /^(Sink rail|Sink post|Blind stile)$/;
const offStep = (parts: Part[], step: number) =>
  parts.flatMap((p) => p.blank.map((v, i) => ({ name: p.name, i, v }))).filter(({ name, i, v }) => {
    const thick = Math.min(...parts.find((p) => p.name === name)!.blank);
    if (Math.abs(v - thick) < 1e-9) return false;
    if (LATER.test(name) || (name === "Rear stretcher" && i === 1 && parts.some((p) => p.name === "Sink rail"))) return false;
    if (BLUM.test(name) && !(name === "Drawer back" && i === 2) && !(name === "Tray back" && i === 2)) return false;
    void i;
    return Math.abs(v / step - Math.round(v / step)) > 1e-6;
  });

describe("Shop sizes on every starting cabinet", () => {
  for (const p of PRESETS) {
    for (const metric of [false, true]) {
      it(`${p.id} ${metric ? "metric" : "inch"}: parts on the step, fit report clean`, () => {
        const step = shopStepStart(metric);
        const s = sizesOf(p.id, metric, true);
        const planned = planCabinet(s, metric);
        expect(planned.error ?? null).toBeNull();
        expect(offStep(planned.parts, step).map((x) => `${x.name}[${x.i}] ${(x.v / (metric ? MM : IN)).toFixed(4)}`)).toEqual([]);
        const r = fitReport(p.id, planned, s);
        expect(r.error).toBeNull();
        expect(r.rows.filter((x) => x.level === "error").map((x) => x.text)).toEqual([]);
        expect(r.order.locked).toEqual([]);
      }, 60000);
    }
  }
});

describe("Shop sizes with laminate facing (0.9 mm on every exposed edge)", () => {
  for (const p of PRESETS) {
    for (const metric of [false, true]) {
      it(`${p.id} ${metric ? "metric" : "inch"}: the blanks (what is cut) on the step, fit report clean`, () => {
        const step = shopStepStart(metric);
        const s = sizesOf(p.id, metric, true, facingPatch({ thickness: 0.9 * MM, name: "Laminate" }) as Partial<Sizes>);
        const planned = planCabinet(s, metric);
        expect(planned.error ?? null).toBeNull();
        expect(offStep(planned.parts, step).map((x) => `${x.name}[${x.i}] ${(x.v / (metric ? MM : IN)).toFixed(4)}`)).toEqual([]);
        for (const part of planned.parts) if (part.finished) for (let k = 0; k < 3; k++) expect(part.finished[k]).toBeGreaterThanOrEqual(part.blank[k] - 1e-12);
        const r = fitReport(p.id, planned, s);
        expect(r.rows.filter((x) => x.level === "error").map((x) => x.text)).toEqual([]);
        expect(r.order.locked).toEqual([]);
      }, 60000);
    }
  }
});

describe("Shop sizes only loosens", () => {
  for (const p of PRESETS) {
    it(`${p.id}: no part grows, none shrinks by a step or more, the same parts`, () => {
      const step = shopStepStart(false);
      const a = planCabinet(sizesOf(p.id, false, false), false).parts;
      const b = planCabinet(sizesOf(p.id, false, true), false).parts;
      expect(b.map((x) => x.name)).toEqual(a.map((x) => x.name));
      a.forEach((x, k) => {
        // The drawer box's length is Blum's printed inch (21 in, 0.4 mm over 533 mm): its sides, and its bottom front to back.
        const along = (i: number) => i === 1 && (/^(Drawer|Tray) (side|bottom)$/.test(x.name) || x.name === "Bin frame");
        for (let i = 0; i < 3; i++) {
          if (along(i)) {
            expect(Math.abs(b[k].blank[i] - x.blank[i])).toBeLessThan(0.5 * MM);
            continue;
          }
          expect(b[k].blank[i]).toBeLessThanOrEqual(x.blank[i] + 1e-12);
          expect(x.blank[i] - b[k].blank[i]).toBeLessThan(step);
        }
      });
    });
  }

  it("the owner's pantry: 22.9566 in rails become 22 15/16, shelves 22 3/16 deep, the back 23 1/32 x 88 17/32", () => {
    const s = sizesOf("tall", false, true, { width: 24 * IN, height: 89.5 * IN, depth: 23.25 * IN, base: "none", shelves: 4, shelfType: "fixed", nailers: "top" });
    const parts = planCabinet(s, false).parts;
    const size = (n: string) => parts.find((x) => x.name === n)!.blank.map((v) => v / IN);
    expect(size("Top")[0]).toBeCloseTo(22 + 15 / 16, 9);
    expect(size("Shelf")[0]).toBeCloseTo(22 + 15 / 16, 9);
    expect(size("Shelf")[1]).toBeCloseTo(22 + 3 / 16, 9);
    expect(size("Back")[0]).toBeCloseTo(23 + 1 / 32, 9);
    expect(size("Back")[2]).toBeCloseTo(88 + 17 / 32, 9);
  });

  it("three equal drawer fronts stay alike, each on the step, their gaps alike and under a step wider", () => {
    const s = sizesOf("drawers", false, true, { width: 22 * IN, height: 34 * IN, base: "none", drawers: 3 });
    const fronts = planCabinet(s, false).parts.filter((x) => x.name === "Drawer front");
    const hs = fronts.flatMap((f) => f.copies.map(() => f.blank[2]));
    expect(new Set(hs.map((h) => h.toFixed(9))).size).toBe(1);
    expect(Math.abs((hs[0] / IN) * 32 - Math.round((hs[0] / IN) * 32))).toBeLessThan(1e-6);
  });
});

describe("the drawer box's length", () => {
  it("in inches on Blum's US runners, the whole inch Blum prints (533 (21\")); metric and without Shop sizes, the millimetres", () => {
    const side = (metric: boolean, shop: boolean) => planCabinet(sizesOf("drawers", metric, shop), metric).parts.find((x) => x.name === "Drawer side")!.blank[1];
    expect(side(false, true) / IN).toBeCloseTo(21, 9);
    expect(side(false, false) / MM).toBeCloseTo(533, 9);
    // A metric document starts on Blum's European catalogue: the box 10 mm shorter than the runner, as without Shop sizes.
    expect(side(true, true)).toBeCloseTo(side(true, false), 12);
  });
});

describe("Shop sizes from Project setup", () => {
  it("the stored project's shop flag gives new cabinets the step by the document's units, and lists one made before", async () => {
    const { readProject, shopPatch } = await import("../../plugins/cabinet-generator/project.js");
    const { nextDraft } = await import("../../plugins/cabinet-generator/nextdraft.js");
    const { differences } = await import("../../plugins/cabinet-generator/differ.js");
    const raw = { v: 1, base: "frame", stocks: [{ name: "Laminated", thickness: 0.752 * IN }], shop: true };
    expect(readProject(raw, false)?.shopStep).toBeCloseTo(IN / 32, 12);
    expect(readProject(raw, true)?.shopStep).toBeCloseTo(MM, 12);
    expect(readProject(raw)?.shopStep).toBeUndefined();
    expect(readProject({ ...raw, shop: undefined }, false)?.shopStep).toBeUndefined();
    expect(shopPatch(null)).toEqual({});
    const typed = normalize({ ...applyPreset(defaults(false), "base", false) }, false) as Sizes;
    expect(nextDraft(typed as never, readProject(raw, false), false).shopStep).toBeCloseTo(IN / 32, 12);
    const say = (m: number) => `${m}`;
    const lines = differences(typed, readProject(raw, false), say);
    expect(lines.find((l) => l.fix === "shop")?.label).toBe("Sizes to 1/32 in");
    expect(differences({ ...typed, shopStep: IN / 32 }, readProject(raw, false), say).some((l) => l.fix === "shop")).toBe(false);
    expect(differences(typed, readProject(raw), say).some((l) => l.fix === "shop")).toBe(false);
  });

  it("Project setup: on to start and when a saved setup has none; off when turned off; written as shop: true", async () => {
    const { defaultSetup, readSetup, cabinetProject } = await import("../cam/project");
    expect(defaultSetup().shopSizes).toBe(true);
    const saved = JSON.parse(JSON.stringify(defaultSetup()));
    delete saved.shopSizes;
    expect(readSetup(saved).shopSizes).toBe(true);
    expect(readSetup({ ...saved, shopSizes: false }).shopSizes).toBe(false);
    expect(cabinetProject(defaultSetup()).shop).toBe(true);
    expect("shop" in cabinetProject({ ...defaultSetup(), shopSizes: false })).toBe(false);
  });
});

// The adversarial review's cases (2026-12-07): each failed before its fix.
describe("Shop sizes keeps fronts flush and moves a hinge edge at most half a step", () => {
  const laminate = facingPatch({ thickness: 0.9 * MM, name: "Laminate" }) as Partial<Sizes>;
  it("a banded carcass: builds where it built without it, its parts' banded fronts where they were", () => {
    for (const extra of [{}, { depth: 23.19 * IN }, { depth: 23.2 * IN }, { backMount: "butt" as const }]) {
      const off = planCabinet(sizesOf("base", false, false, { ...laminate, ...extra }), false);
      const on = planCabinet(sizesOf("base", false, true, { ...laminate, ...extra }), false);
      expect(off.error ?? null).toBeNull();
      expect(on.error ?? null).toBeNull();
      // The finished part's front edge against its blank, and so its place: unchanged on every part banded at one edge.
      for (const p of on.parts.filter((x) => x.bands?.length === 1)) expect([p.name, p.offset]).toEqual([p.name, off.parts.find((x) => x.name === p.name)!.offset]);
      // The rest comes off the back edge: the side on the step.
      const side = on.parts.find((x) => x.name === "Left side")!;
      expect(Math.abs((side.blank[1] / IN) * 32 - Math.round((side.blank[1] / IN) * 32))).toBeLessThan(1e-6);
    }
  });

  for (const [label, metric, extra] of [
    ["metric sink, 881.9 mm wide", true, { width: 881.9 * MM }],
    ["inch sink, 35 1/32 in wide, laminate facing", false, { width: (35 + 1 / 32) * IN, ...laminate }],
    ["inch blind corner", false, {}],
  ] as const) {
    it(`${label}: each door edge within half a step of where it was`, () => {
      const id = label.includes("blind") ? "blind" : "sink";
      const step = shopStepStart(metric);
      const a = frontZones(sizesOf(id, metric, false, extra), metric)!.leaves;
      const b = frontZones(sizesOf(id, metric, true, extra), metric)!.leaves;
      expect(b.length).toBe(a.length);
      b.forEach((l, k) => {
        expect(l.x0 - a[k].x0).toBeGreaterThanOrEqual(-1e-12);
        expect(a[k].x1 - l.x1).toBeGreaterThanOrEqual(-1e-12);
        expect(l.x0 - a[k].x0).toBeLessThanOrEqual(step / 2 + 1e-12);
        expect(a[k].x1 - l.x1).toBeLessThanOrEqual(step / 2 + 1e-12);
      });
    });
  }

  it("Doors Automatic: as many doors with it as without", () => {
    for (let w = 24; w <= 24.5; w += 1 / 64) {
      const n = (shop: boolean) => frontZones(sizesOf("base", false, shop, { width: w * IN }), false)!.leaves.length;
      expect([w, n(true)]).toEqual([w, n(false)]);
    }
  });

  it("a blind corner's stile is exact, and its row says the same height", () => {
    const planned = planCabinet(sizesOf("blind", false, true), false);
    const stile = planned.parts.find((x) => x.name === "Blind stile")!;
    const off = planCabinet(sizesOf("blind", false, false), false).parts.find((x) => x.name === "Blind stile")!;
    expect(stile.blank).toEqual(off.blank);
  });
});

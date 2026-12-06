// A cabinet's sheet, by name: `stock` empty is exactly what was cut before; set, it changes the
// three carcass-class materials' names and nothing else. A preset picked under a ladder-base project
// starts with no toe kick.
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, MATERIALS, materialsFor, normalize, plan, PRESETS, stockMaterial, type Part, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { testCut } from "../../plugins/cabinet-generator/testcuts.js";
import { withoutKick } from "../../plugins/cabinet-generator/project.js";
import { planCabinet } from "../../plugins/cabinet-generator/trim.js";

const IN = 0.0254;
const STOCK = "Laminated birch";
const CARCASS = `Cabinet plywood · ${STOCK}`;
const DOORS = `Door plywood · ${STOCK}`;
const FRONTS = `Drawer front plywood · ${STOCK}`;

/** Everything about a part but its material. */
const shape = (p: Part) => JSON.stringify({ ...p, material: undefined });
const named = (parts: Part[]) => Object.fromEntries(parts.map((p) => [p.name, p.material]));
const cases = () => [false, true].flatMap((metric) => PRESETS.map((p) => ({ id: `${p.id} ${metric ? "mm" : "in"}`, metric, s: { ...applyPreset(defaults(metric), p.id, metric), name: p.name } as Sizes })));

describe("stockMaterial", () => {
  it("is MATERIALS' own while no sheet is named, and carries the sheet in the name when one is", () => {
    for (const k of ["carcass", "doors", "drawerFronts"] as const) {
      expect(stockMaterial(k, "")).toBe(MATERIALS[k]);
      expect(stockMaterial(k, undefined)).toBe(MATERIALS[k]);
      expect(stockMaterial(k, STOCK)).toEqual({ name: `${MATERIALS[k].name} · ${STOCK}`, color: MATERIALS[k].color });
    }
  });

  it("materialsFor: the five of MATERIALS when empty, in order; the three renamed when set", () => {
    expect(materialsFor("")).toEqual(Object.values(MATERIALS));
    expect(materialsFor(STOCK).map((m) => m.name)).toEqual([CARCASS, "Back plywood", "Drawer box plywood", DOORS, FRONTS]);
  });
});

describe("a cabinet with no stock", () => {
  it("is planned exactly as one made without the key, for every preset in both units", () => {
    for (const { id, metric, s } of cases()) {
      const without = { ...s } as Partial<Sizes>;
      delete without.stock;
      expect(s.stock, id).toBe("");
      expect(JSON.stringify(plan(s, metric)), id).toBe(JSON.stringify(plan(without as Sizes, metric)));
      expect(JSON.stringify(planCabinet(s, metric)), id).toBe(JSON.stringify(planCabinet(without as Sizes, metric)));
      const names = new Set(plan(s, metric).parts.map((p) => p.material));
      for (const n of names) expect(Object.values(MATERIALS).map((m) => m.name), `${id} ${n}`).toContain(n);
    }
  });
});

describe("a cabinet with a stock", () => {
  it("changes only the three materials' names: every blank, cut and hole is the same", () => {
    for (const { id, metric, s } of cases()) {
      const a = plan(s, metric);
      const b = plan({ ...s, stock: STOCK }, metric);
      expect(a.error, id).toBeNull();
      expect(b.parts.map(shape), id).toEqual(a.parts.map(shape));
      expect(b.rows, id).toEqual(a.rows);
      expect(b.holes, id).toBe(a.holes);
      const rename: Record<string, string> = { "Cabinet plywood": CARCASS, "Door plywood": DOORS, "Drawer front plywood": FRONTS };
      expect(b.parts.map((p) => p.material), id).toEqual(a.parts.map((p) => rename[p.material] ?? p.material));
    }
  });

  it("names the sides, shelves, doors, drawer fronts and toe kick with it; boxes and backs are unchanged", () => {
    const base = named(plan({ ...applyPreset(defaults(false), "base", false), stock: STOCK }, false).parts);
    expect(base["Left side"]).toBe(CARCASS);
    expect(base["Shelf"]).toBe(CARCASS);
    expect(base["Toe kick"]).toBe(CARCASS);
    expect(base["Door"]).toBe(DOORS);
    expect(base["Back"]).toBe("Back plywood");
    const drawers = named(plan({ ...applyPreset(defaults(false), "drawers", false), stock: STOCK }, false).parts);
    expect(drawers["Drawer front"]).toBe(FRONTS);
    expect(drawers["Drawer side"]).toBe("Drawer box plywood");
    expect(drawers["Drawer bottom"]).toBe("Back plywood");
  });

  it("names the blind panel (door stock) and the blind stile (carcass stock) with it", () => {
    const m = named(plan({ ...applyPreset(defaults(false), "blind", false), stock: STOCK }, false).parts);
    expect(m["Blind panel"]).toBe(DOORS);
    expect(m["Blind stile"]).toBe(CARCASS);
  });

  it("names end panels and fillers, in the stock they ask for, and the toe-kick skin", () => {
    const s = { ...applyPreset(defaults(false), "base", false), stock: STOCK, endLeft: "panel", endRight: "filler", fillerRight: 3 * IN, kickSkin: "carcass" } as Sizes;
    const carcass = planCabinet(s, false);
    expect(carcass.error).toBeNull();
    expect(named(carcass.parts)["Left end panel"]).toBe(CARCASS);
    expect(named(carcass.parts)["Right filler"]).toBe(CARCASS);
    expect(named(carcass.parts)["Toe kick skin"]).toBe(CARCASS);
    const doors = planCabinet({ ...s, endStock: "doors", kickSkin: "doors" } as Sizes, false);
    expect(doors.error).toBeNull();
    expect(named(doors.parts)["Left end panel"]).toBe(DOORS);
    expect(named(doors.parts)["Right filler"]).toBe(DOORS);
    expect(named(doors.parts)["Toe kick skin"]).toBe(DOORS);
    const back = planCabinet({ ...s, kickSkin: "back" } as Sizes, false);
    expect(named(back.parts)["Toe kick skin"]).toBe("Back plywood");
    // With none named, they are the plain names.
    expect(named(planCabinet({ ...s, stock: "" }, false).parts)["Left end panel"]).toBe("Cabinet plywood");
  });

  it("names the test cuts' carcass coupons with it", () => {
    const s = { ...applyPreset(defaults(false), "base", false), stock: STOCK } as Sizes;
    const machine = testCut("machine", s, false);
    expect(machine.error).toBeNull();
    expect(machine.parts[0].material).toBe(CARCASS);
    expect(testCut("machine", { ...s, stock: "" }, false).parts[0].material).toBe("Cabinet plywood");
    const ladders = testCut("ladders", s, false);
    expect(ladders.parts.some((p) => p.material === CARCASS)).toBe(true);
  });
});

describe("a preset under a ladder-base project", () => {
  // main.js: sizes = project.base === "frame" ? withoutKick(applyPreset(...)) : applyPreset(...)
  it("starts with no toe kick and its box the kick shorter, and still plans", () => {
    for (const metric of [false, true])
      for (const p of PRESETS) {
        const started = applyPreset(defaults(metric), p.id, metric);
        const framed = withoutKick(started);
        if (started.base === "toekick") {
          expect(framed.base, p.id).toBe("none");
          expect(framed.height, p.id).toBeCloseTo(started.height - started.toeKick, 12);
        } else expect(framed, p.id).toBe(started);
        expect(planCabinet(normalize({ ...framed }, metric), metric).error, p.id).toBeNull();
      }
  });

  it("a toe-kick project or none leaves presets as they were (the same object)", () => {
    const s = applyPreset(defaults(false), "base", false);
    expect(s.base).toBe("toekick");
    expect(s.height).toBeCloseTo(34.5 * IN, 12);
  });
});

describe("a wide shelf", () => {
  const wide = (rows: string[][]) => rows.filter((r) => /^Shelf spans /.test(r[1]));

  it("is advised past 36 in between the sides, never refused, and changes no part", () => {
    const base = applyPreset(defaults(false), "base", false);
    const ok = (width: number) => plan({ ...base, width: width * IN }, false);
    expect(wide(ok(30).rows)).toEqual([]);
    // 36 in between the sides is at the limit; one more inch over is not.
    const t = base.thickness;
    expect(wide(plan({ ...base, width: 36 * IN + 2 * t }, false).rows)).toEqual([]);
    const w = plan({ ...base, width: 38 * IN + 2 * t }, false);
    expect(w.error).toBeNull();
    const row = wide(w.rows)[0];
    expect(row[4]).toBe("Check");
    // The row names the standards in words: the woodwork standards' L/144 and the trade magazine's span table, with the guide that says what they are.
    expect(row[1]).toContain("the Architectural Woodwork Standards allow a sag of the length over 144 (1/4 in in 36 in), and the Journal of Light Construction puts");
    expect(row[1]).toContain("a 3/4 in plywood shelf at 26 in (22 in for canned goods) before it sags visibly");
    expect(row[1]).toContain("A centre support or a front edge strip is the usual answer (docs/DESIGN-TIPS.md).");
    expect(row[1]).not.toMatch(/AWS|JLC/);
    expect(row[1]).not.toContain("cabinetmakers put");
    // No shelves, no advice.
    expect(wide(plan({ ...base, width: 38 * IN + 2 * t, shelves: 0 }, false).rows)).toEqual([]);
    // Fixed shelves too.
    expect(wide(plan({ ...base, width: 38 * IN + 2 * t, shelfType: "fixed" }, false).rows)).toHaveLength(1);
  });
});

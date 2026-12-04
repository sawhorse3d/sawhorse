import { describe, expect, it } from "vitest";
import { defaultSetup } from "../cam/project";
import { defaultShop } from "../cam/store";
import { IN, kitchen, room12x10, run, base, library } from "./kitchen.testkit";
import { reviewPacket } from "./packet";
import { cutListSection, nestingSection, projectSection, README } from "./sections";

const cutList = {
  rows: [
    { name: "Left side", qty: 3, size: [0.018, 0.5, 0.8], material: "Cabinet plywood", grain: "length", included: true },
    { name: "Dropped", qty: 1, size: [0.018, 0.1, 0.1], material: null, grain: "none", included: false },
  ],
  totals: { sheet_count: 2 },
} as never;
const nesting = {
  totals: { sheets: 2, boards: 0, efficiency: 0.61, groups: [{ stock: "4 x 4 sheet 0", kind: "sheet", material: "Cabinet plywood", thickness: 0.018, count: 2, parts: 9, efficiency: 0.61, length: 1, width: 1 }] },
  unplaced: [{ name: "Back", size: [0.006, 0.5, 0.5], material: "Back plywood", stock: null, reason: "thickness" }],
} as never;

describe("the plain sections", () => {
  it("readme is 10 to 20 lines and names the checker, fitCheck and the owner's wish", () => {
    expect(README.length).toBeGreaterThanOrEqual(10);
    expect(README.length).toBeLessThanOrEqual(20);
    const text = README.join("\n");
    for (const w of ["metres", "fitCheck", "scripts/review-check.mjs", "errors first", "label"]) expect(text).toContain(w);
  });

  it("cut list: the counted rows, size as thickness, width, length", () => {
    expect(cutListSection(null)).toBeNull();
    expect(cutListSection(cutList)).toEqual({ rows: [{ name: "Left side", quantity: 3, size: { thickness: 0.018, width: 0.5, length: 0.8 }, material: "Cabinet plywood", grain: "length" }], sheets: 2 });
  });

  it("nesting: sheets and yield per stock, and what is unplaced with a reason in words", () => {
    expect(nestingSection(null)).toBeNull();
    const n = nestingSection(nesting)!;
    expect(n.stocks).toEqual([{ stock: "4 x 4 sheet 0", kind: "sheet", material: "Cabinet plywood", thickness: 0.018, count: 2, parts: 9, yield: 0.61 }]);
    expect(n.unplaced).toEqual([{ name: "Back", size: [0.006, 0.5, 0.5], material: "Back plywood", stock: null, reason: "thickness", why: "no sheet of its thickness" }]);
  });

  it("project: setup, bits by name, stock sheets; null when not given", () => {
    expect(projectSection(null, null, null)).toEqual({ cabinetDefaults: null, setup: null, bits: null, shop: null, stock: null });
    const shop = defaultShop();
    const setup = { ...defaultSetup(), thickness: { carcass: 0.018, box: null, back: null } };
    const p = projectSection(setup, shop, library());
    expect(p.setup).toMatchObject({ head: "router", measuredThickness: { carcass: 0.018, box: null, back: null }, sheet: { width: 48 * IN, length: 48 * IN } });
    expect(p.bits?.profile).toMatchObject({ id: setup.profile });
    expect(p.stock?.stocks).toHaveLength(3);
    expect(p.stock?.stocks[0]).toMatchObject({ kind: "sheet", thickness: (23 / 32) * IN });
  });

  it("all of it reaches the packet", () => {
    const rm = room12x10();
    rm.runs = [run("A", 0, 0, 120)];
    const p = reviewPacket(kitchen(rm, [{ sizes: base({ name: "Base 1" }), run: rm.runs[0], t: 0 }], { cutList, nesting, setup: defaultSetup(), shop: defaultShop() }));
    expect(p.cutList?.rows).toHaveLength(1);
    expect(p.nesting?.sheets).toBe(2);
    expect(p.project.setup?.cnc).toBe(true);
    expect(p.project.stock?.stocks).toHaveLength(3);
  });
});

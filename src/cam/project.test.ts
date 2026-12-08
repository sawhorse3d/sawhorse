import { describe, expect, it } from "vitest";
import type { KernelOp, Nesting, StockDef, StockLibrary } from "../kernel/types";
import { applyPreset, bandList, defaults, issue, normalize, plan } from "../../plugins/cabinet-generator/cabinet.js";
import { readPulls, startPulls, shopSetup, applyToShop, cabinetDraft, cabinetProject, defaultBits, defaultSetup, drawnCheck, heightsOf, orderedRunner, readSetup, startHeights, setupProblem, starterShop, stockPlan, withProjectBits, type ProjectSetup } from "./project";
import { pastUpcut } from "./tools";
import { COMPACT_ROUTER, SHAPEOKO_5_PRO_4X4 } from "./data";
import { CUSTOM_ROUTER, defaultShop } from "./store";

const IN = 0.0254;
const sheet = (name: string, w: number, l: number, t: number, nominal: string | null): StockDef => ({ name, kind: "sheet", width: w * IN, length: l * IN, thickness: t, nominal, grain: "length" });
const lib = (): StockLibrary => ({
  stocks: [sheet("4 x 4 sheet, 3/4", 48, 48, (23 / 32) * IN, "3/4"), sheet("4 x 4 sheet, 1/4", 48, 48, (7 / 32) * IN, "1/4"), sheet("4 x 8 sheet, 3/4", 48, 96, (23 / 32) * IN, "3/4")],
  defaults: {},
  settings: { kerf: IN / 8, trim: 0, algorithm: "guillotine" },
});
const measured = (patch: Partial<ProjectSetup> = {}): ProjectSetup => ({ ...defaultSetup(), thickness: { carcass: 0.752 * IN, box: null, back: null }, ...patch });
const opsOf = (op: KernelOp) => (op as { op: "batch"; ops: KernelOp[] }).ops;

describe("stockPlan", () => {
  it("sets the 23/32 sheet to the caliper thickness, keeps its name, and spaces for the 1/4 in bit", () => {
    const plan = stockPlan(lib(), measured(), false, IN / 4);
    const ops = opsOf(plan.op);
    expect(ops[0]).toEqual({ op: "define_stock", stock: { ...lib().stocks[0], thickness: 0.752 * IN }, replace: "4 x 4 sheet, 3/4" });
    expect(plan.lines).toEqual([{ name: "4 x 4 sheet, 3/4", from: (23 / 32) * IN, to: 0.752 * IN }]);
    expect(plan.measured).toEqual([{ stock: "4 x 4 sheet, 3/4", thickness: 0.752 * IN }]);
    const last = ops[ops.length - 1];
    if (last.op !== "set_nest_settings") throw new Error("no settings");
    expect(last.settings.sheetSize).toEqual({ width: 48 * IN, length: 48 * IN });
    expect(last.settings.algorithm).toBe("maxrects");
    expect(last.settings.kerf).toBeCloseTo((5 / 16) * IN, 9);
    expect(last.settings.trim).toBeCloseTo(IN / 2, 9);
    expect(last.settings.overflow).toBeNull();
    expect(last.settings.finishSaw).toBeUndefined();
    // The 4 x 8 is not touched without the track saw.
    expect(ops.filter((o) => o.op === "define_stock")).toHaveLength(1);
  });

  it("sets a metric document's Trim to 13 mm at least (never under 1/2 in), keeps a wider one, and leaves an inch one at 1/2 in", () => {
    const withTrim = (trim: number): StockLibrary => ({ ...lib(), settings: { ...lib().settings, trim } });
    const trimOf = (l: StockLibrary, metric: boolean) => {
      const last = opsOf(stockPlan(l, measured(), metric, metric ? 0.006 : IN / 4).op).at(-1);
      if (!last || last.op !== "set_nest_settings") throw new Error("no settings");
      return last.settings.trim;
    };
    expect(trimOf(withTrim(0), true)).toBe(0.013);
    expect(trimOf(withTrim(0.012), true)).toBe(0.013);
    expect(trimOf(withTrim(0.02), true)).toBe(0.02);
    expect(0.013).toBeGreaterThanOrEqual(IN / 2);
    expect(trimOf(withTrim(0), false)).toBe(IN / 2);
    expect(trimOf(withTrim(IN), false)).toBe(IN);
  });

  it("adds a sheet when none of the footprint is near the thickness", () => {
    const plan = stockPlan(lib(), measured({ thickness: { carcass: 0.752 * IN, box: 0.5 * IN, back: null } }), false, IN / 4);
    const added = opsOf(plan.op).find((o) => o.op === "define_stock" && o.replace === null);
    expect(added).toMatchObject({ stock: { name: "4 x 4 sheet, 1/2", thickness: 0.5 * IN, nominal: "1/2" } });
  });

  it("with the track saw, measures the 4 x 8 too and turns the saw on; the saw finishes outlines when asked", () => {
    const plan = stockPlan(lib(), measured({ trackSaw: true, tableSaw: true, finishOnSaw: true }), false, IN / 4);
    const ops = opsOf(plan.op);
    expect(ops.some((o) => o.op === "define_stock" && o.replace === "4 x 8 sheet, 3/4" && Math.abs(o.stock.thickness - 0.752 * IN) < 1e-12)).toBe(true);
    // Only the router's sheets go to the caliper check.
    expect(plan.measured.map((m) => m.stock)).toEqual(["4 x 4 sheet, 3/4"]);
    const last = ops[ops.length - 1];
    if (last.op !== "set_nest_settings") throw new Error("no settings");
    expect(last.settings.overflow?.sheetSize).toEqual({ width: 48 * IN, length: 96 * IN });
    expect(last.settings.finishSaw).toBe(true);
  });

  it("changes nothing on a sheet already at the thickness", () => {
    const l = lib();
    l.stocks[0].thickness = 0.752 * IN;
    expect(stockPlan(l, measured(), false, IN / 4).lines).toEqual([]);
  });
});

describe("applyToShop", () => {
  it("router: Shapeoko, Compact Router, the Sharpro bits in hand, compression on outlines and the dados it can cut, down-cut for the rest", () => {
    const shop = applyToShop(defaultShop(), measured());
    expect(shop.machine).toBe(SHAPEOKO_5_PRO_4X4.id);
    expect(shop.router).toBe(COMPACT_ROUTER.id);
    expect(shop.profileTool).toBe("sharpro-compression-14");
    expect(shop.jobs.tools).toEqual({ cutout: null, pocket: "sharpro-compression-14", narrow: "sharpro-downcut-18", hole: "sharpro-downcut-18" });
    const owned = shop.tools.filter((t) => t.confirmedOwned).map((t) => t.id);
    expect([...owned].sort()).toEqual(["c3d-201-endmill-14", "sharpro-compression-14", "sharpro-downcut-18"]);
    // The #201 is in hand and on no job: an up-cut bit is chosen, never assumed.
    expect(Object.values(shop.jobs.tools)).not.toContain("c3d-201-endmill-14");
    expect(shop.tools.find((t) => t.id === "c3d-201-endmill-14")).toMatchObject({ type: "upcut", flutes: 3, shank: IN / 4, cuttingLength: 0.75 * IN });
    // The spindle bits are in the library, not in hand.
    expect(shop.tools.some((t) => t.id === "c3d-214-compression-8" && !t.confirmedOwned)).toBe(true);
  });

  it("spindle: a typed RPM, the #214 on outlines", () => {
    const s = measured({ head: "spindle", spindleRpm: 18000, profile: "c3d-214-compression-8", owned: ["c3d-214-compression-8", "sharpro-downcut-18"] });
    const shop = applyToShop(defaultShop(), s);
    expect(shop.router).toBe(CUSTOM_ROUTER);
    expect(shop.rpm).toBe(18000);
    expect(shop.profileTool).toBe("c3d-214-compression-8");
  });
});

describe("cabinetDraft", () => {
  it("gives new cabinets the measured thicknesses and the dado bit", () => {
    const s = measured({ thickness: { carcass: 0.752 * IN, box: 0.5 * IN, back: 0.236 * IN } });
    expect(cabinetDraft(s, withProjectBits([]))).toEqual({ thickness: 0.752 * IN, frontThickness: 0.752 * IN, drawerThickness: 0.5 * IN, backThickness: 0.236 * IN, bit: IN / 4 });
  });
  it("names the main sheet on the materials when it has a name, and not otherwise", () => {
    const named = measured({ thickness: { carcass: 0.752 * IN, box: null, back: null }, carcassName: "Laminated birch" });
    expect(cabinetDraft(named, withProjectBits([]))).toMatchObject({ thickness: 0.752 * IN, stock: "Laminated birch" });
    expect(cabinetDraft(measured({ thickness: { carcass: 0.752 * IN, box: null, back: null } }), withProjectBits([]))).not.toHaveProperty("stock");
  });
});

describe("setupProblem", () => {
  const tools = withProjectBits([]);
  it("will not apply until the carcass is measured", () => {
    expect(setupProblem(defaultSetup(), tools)).toMatch(/calipers/);
    expect(setupProblem(measured(), tools)).toBeNull();
  });
  it("refuses a back as thick as the carcass and an outline bit not in hand", () => {
    expect(setupProblem(measured({ thickness: { carcass: 0.5 * IN, box: null, back: 0.5 * IN } }), tools)).toMatch(/thinner/);
    expect(setupProblem(measured({ owned: ["sharpro-downcut-18"] }), tools)).toMatch(/outlines/);
  });
});

describe("drawnCheck", () => {
  it("names parts drawn at 23/32 against a 0.752 sheet", () => {
    const place = (name: string, t: number) => ({ name, size: [t, 0.3, 0.5] });
    const n = {
      pieces: [{ kind: "sheet", placements: [place("Side", (23 / 32) * IN), place("Door", 0.752 * IN)] }],
      unplaced: [{ name: "Back", size: [0.4 * IN, 1, 1], sheet: true }],
    } as unknown as Nesting;
    const out = drawnCheck(n, measured());
    expect(out.map((d) => [d.parts, d.status])).toEqual([
      [["Door"], "ok"],
      [["Side"], "off"],
      [["Back"], "none"],
    ]);
  });
});

describe("readSetup", () => {
  it("falls back to the defaults for anything that does not make sense", () => {
    expect(readSetup(null)).toEqual(defaultSetup());
    const r = readSetup({ version: 1, head: "laser", thickness: { carcass: -1 }, sheet: { width: "x" } });
    expect(r.head).toBe("router");
    expect(r.thickness.carcass).toBeNull();
    expect(r.sheet).toEqual(defaultSetup().sheet);
  });
});

describe("the bits as measured", () => {
  const tool = (id: string) => withProjectBits([]).find((t) => t.id === id)!;

  it("the Sharpro bits come with their flutes, shank and lengths: nothing is left to type", () => {
    expect(tool("sharpro-compression-14")).toMatchObject({ flutes: 2, shank: IN / 4, upcut: 5 * 0.001, upcutTol: 0.5 * 0.001, cuttingLength: 25 * 0.001 });
    expect(tool("sharpro-downcut-18")).toMatchObject({ flutes: 2, shank: IN / 4, cuttingLength: 15 * 0.001, upcut: null });
    // 5 mm, perhaps 5.5: the first pass is 5.55 mm, under the bit's diameter.
    expect(pastUpcut(tool("sharpro-compression-14"))).toBeCloseTo(0.00555, 9);
    expect(pastUpcut(tool("sharpro-downcut-18"))).toBeNull();
  });

  it("the spindle bits have Carbide Create's sizes, and the #214's up-cut length is still asked for", () => {
    for (const [id, flutes] of [["c3d-213-rougher-8", 3], ["c3d-214-compression-8", 2]] as const) {
      expect(tool(id).flutes).toBe(flutes);
      expect(tool(id).shank).toBeCloseTo(0.008, 9);
      expect(tool(id).cuttingLength).toBeCloseTo(0.026, 9);
    }
    expect(tool("c3d-214-compression-8").upcut).toBeNull();
    expect(pastUpcut(tool("c3d-214-compression-8"))).toBeNull();
  });

  it("a bit kept from before gains what is measured and keeps what was typed", () => {
    const old = withProjectBits([]).map((t) => (t.id === "sharpro-compression-14" ? { ...t, flutes: null, shank: null, cuttingLength: 0.03, upcut: null, upcutTol: null } : t));
    const now = withProjectBits(old).find((t) => t.id === "sharpro-compression-14")!;
    expect(now).toMatchObject({ flutes: 2, shank: IN / 4, cuttingLength: 0.03, upcut: 5 * 0.001, upcutTol: 0.5 * 0.001 });
  });
});

describe("starterShop: a device with no CNC setup kept", () => {
  const s = starterShop(defaultShop());

  it("has the Sharpro bits in hand and on their jobs, the router's collets, and the score on the outline bit", () => {
    expect(s.router).toBe(COMPACT_ROUTER.id);
    expect(s.profileTool).toBe("sharpro-compression-14");
    expect(s.jobs.tools).toEqual({ cutout: null, pocket: "sharpro-compression-14", narrow: "sharpro-downcut-18", hole: "sharpro-downcut-18" });
    expect(s.tools.filter((t) => t.confirmedOwned).map((t) => t.id).sort()).toEqual(["c3d-201-endmill-14", "sharpro-compression-14", "sharpro-downcut-18"]);
    expect(s.collets).toEqual([IN / 8, IN / 4]);
    expect(s.jobs.scoreWithProfile).toBe(true);
  });

  it("the spindle has its ER-16 collets and the 8 mm one, and no score with a #214 whose up-cut length is not measured", () => {
    const sp = applyToShop(defaultShop(), measured({ head: "spindle", spindleRpm: 18000, ...defaultBits("spindle") }));
    expect(sp.collets!.map((c) => Number((c * 1000).toFixed(3)))).toEqual([3.175, 6.35, 9.525, 8]);
    expect(sp.jobs.scoreWithProfile).toBe(false);
  });
});

describe("more than one carcass sheet", () => {
  const MM = 0.001;
  const two = (name: string, t: number, main = "") => measured({ thickness: { carcass: 19.8 * MM, box: null, back: null }, carcassName: main, moreCarcass: [{ name, thickness: t }] });
  const defines = (ops: KernelOp[]) => ops.filter((o): o is Extract<KernelOp, { op: "define_stock" }> => o.op === "define_stock");
  const empty = (stocks: StockDef[] = []): StockLibrary => ({ stocks, defaults: {}, settings: { kerf: IN / 8, trim: 0, algorithm: "guillotine" } });

  it("one sheet and nothing named: the output is today's, byte for byte", () => {
    const plan = stockPlan(lib(), measured({ thickness: { carcass: 0.752 * IN, box: 0.5 * IN, back: null } }), false, IN / 4);
    const stock = lib().stocks[0];
    expect(JSON.stringify(plan.lines)).toBe(JSON.stringify([{ name: "4 x 4 sheet, 3/4", from: stock.thickness, to: 0.752 * IN }, { name: "4 x 4 sheet, 1/2", from: null, to: 0.5 * IN }]));
    expect(JSON.stringify(defines(opsOf(plan.op))[0])).toBe(JSON.stringify({ op: "define_stock", stock: { ...stock, thickness: 0.752 * IN }, replace: "4 x 4 sheet, 3/4" }));
    expect(plan.measured).toEqual([{ stock: "4 x 4 sheet, 3/4", thickness: 0.752 * IN }, { stock: "4 x 4 sheet, 1/2", thickness: 0.5 * IN }]);
  });

  it("two 3/4 sheets, 18.0 and 19.8 mm, are two sheets named by their kind", () => {
    const s = measured({ thickness: { carcass: 19.8 * MM, box: null, back: null }, carcassName: "Laminated birch", moreCarcass: [{ name: "Baltic birch", thickness: 18 * MM }] });
    const plan = stockPlan(empty(), s, false, IN / 4);
    expect(defines(opsOf(plan.op)).map((o) => [o.stock.name, o.stock.thickness, o.stock.nominal, o.replace])).toEqual([
      ["4 x 4 sheet, 3/4 (Laminated birch)", 19.8 * MM, "3/4", null],
      ["4 x 4 sheet, 3/4 (Baltic birch)", 18 * MM, "3/4", null],
    ]);
    expect(plan.measured.map((m) => m.stock)).toEqual(["4 x 4 sheet, 3/4 (Laminated birch)", "4 x 4 sheet, 3/4 (Baltic birch)"]);
  });

  it("metric names: footprint, nominal, name", () => {
    const plan = stockPlan(empty(), { ...two("Baltic birch", 18 * MM), sheet: { width: 1.22, length: 1.22 } }, true, 0.00635);
    expect(plan.measured.map((m) => m.stock)).toEqual(["1220 x 1220 sheet, 18 mm", "1220 x 1220 sheet, 18 mm (Baltic birch)"]);
  });

  it("with the track saw each footprint gets both sheets, and only the router's are checked", () => {
    const plan = stockPlan(empty(), { ...two("Baltic birch", 18 * MM), trackSaw: true }, false, IN / 4);
    expect(defines(opsOf(plan.op)).map((o) => o.stock.name)).toEqual(["4 x 4 sheet, 3/4", "4 x 4 sheet, 3/4 (Baltic birch)", "4 x 8 sheet, 3/4", "4 x 8 sheet, 3/4 (Baltic birch)"]);
    expect(plan.measured).toHaveLength(2);
  });

  it("two sheets 0.3 mm apart each keep their own, and never claim the same one", () => {
    const a = sheet("A", 48, 48, 18 * MM, "3/4");
    const b = sheet("B", 48, 48, 18.3 * MM, "3/4");
    // Main 18.3, extra 18.0: each takes the sheet nearest it, whatever the library's order.
    const s = measured({ thickness: { carcass: 18.3 * MM, box: null, back: null }, carcassName: "Laminated", moreCarcass: [{ name: "Plain", thickness: 18 * MM }] });
    const both = defines(opsOf(stockPlan(empty([a, b]), s, false, IN / 4).op));
    expect(both.map((o) => [o.replace, o.stock.name, o.stock.thickness])).toEqual([
      ["B", "4 x 4 sheet, 3/4 (Laminated)", 18.3 * MM],
      ["A", "4 x 4 sheet, 3/4 (Plain)", 18 * MM],
    ]);
    // One sheet in the library: the nearer claims it, the other is added.
    const one = defines(opsOf(stockPlan(empty([a]), s, false, IN / 4).op));
    expect(one.map((o) => [o.replace, o.stock.name])).toEqual([[null, "4 x 4 sheet, 3/4 (Laminated)"], ["A", "4 x 4 sheet, 3/4 (Plain)"]]);
  });

  it("applying the same setup again emits no sheet ops", () => {
    const s = two("Baltic birch", 18 * MM, "Laminated birch");
    const first = stockPlan(empty(), s, false, IN / 4);
    const stocks = defines(opsOf(first.op)).map((o) => o.stock);
    const again = stockPlan(empty(stocks), s, false, IN / 4);
    expect(defines(opsOf(again.op))).toEqual([]);
    expect(again.lines).toEqual([]);
    expect(again.measured).toEqual(first.measured);
  });

  it("a named sheet renames the unnamed one it was, and says so; a sheet already of the name is retuned, not duplicated", () => {
    const s = measured({ carcassName: "Laminated birch" });
    const plan = stockPlan(lib(), s, false, IN / 4);
    expect(plan.lines).toEqual([{ name: "4 x 4 sheet, 3/4 (Laminated birch)", from: (23 / 32) * IN, to: 0.752 * IN, was: "4 x 4 sheet, 3/4" }]);
    const named = sheet("4 x 4 sheet, 3/4 (Laminated birch)", 48, 48, 0.7 * IN, "3/4");
    const retuned = defines(opsOf(stockPlan(empty([named]), s, false, IN / 4).op));
    expect(retuned.map((o) => [o.replace, o.stock.name, o.stock.thickness])).toEqual([["4 x 4 sheet, 3/4 (Laminated birch)", "4 x 4 sheet, 3/4 (Laminated birch)", 0.752 * IN]]);
  });

  it("the caliper check and the drawn-parts check count every carcass sheet", () => {
    const s = two("Baltic birch", 18 * MM);
    const place = (name: string, t: number) => ({ name, size: [t, 0.3, 0.5] });
    const n = { pieces: [{ kind: "sheet", placements: [place("Side", 18 * MM), place("Door", 19.8 * MM)] }], unplaced: [] } as unknown as Nesting;
    expect(drawnCheck(n, s).map((d) => [d.parts, d.status])).toEqual([[["Door"], "ok"], [["Side"], "ok"]]);
  });
});

describe("project answers: reading and refusing", () => {
  const MM = 0.001;
  const ok = (p: Partial<ProjectSetup>) => measured(p);
  const tools = withProjectBits([]);

  it("stored answers from before still load, with the new fields at their defaults", () => {
    const old = JSON.parse(JSON.stringify(measured()));
    for (const k of ["carcassName", "moreCarcass", "base", "facing"]) delete old[k];
    const r = readSetup(old);
    expect([r.carcassName, r.moreCarcass, r.base, r.facing]).toEqual(["", [], "toekick", null]);
    expect(r.thickness.carcass).toBe(0.752 * IN);
  });

  it("wrong shapes fall back; the sheets are cut to three and names are bounded", () => {
    const r = readSetup({ version: 1, carcassName: 5, moreCarcass: "x", base: "ladder", facing: 3 });
    expect([r.carcassName, r.moreCarcass, r.base, r.facing]).toEqual(["", [], "toekick", null]);
    const many = readSetup({ version: 1, carcassName: "x".repeat(31), moreCarcass: [1, null, { name: " A ", thickness: 0.018 }, { name: "B", thickness: -1 }, { name: "C" }, { name: "D", thickness: 0.01 }, { name: "E", thickness: 0.01 }] });
    expect(many.carcassName).toBe("");
    expect(many.moreCarcass).toEqual([{ name: "A", thickness: 0.018 }, { name: "B", thickness: null }, { name: "C", thickness: null }]);
    expect(readSetup({ version: 1, facing: { thickness: 0.0009, name: "  " } }).facing).toEqual({ thickness: 0.0009, name: "Laminate" });
    expect(readSetup({ version: 1, facing: { thickness: 0.0001 - 1e-6, name: "x" } }).facing).toEqual({ thickness: null, name: "x" });
    expect(readSetup({ version: 1, facing: { thickness: 0.007 } }).facing?.thickness).toBeNull();
  });

  it("refuses a second sheet with no name or no thickness, the same name twice, and a facing outside its limits", () => {
    expect(setupProblem(ok({ moreCarcass: [{ name: "", thickness: 18 * MM }] }), tools)).toMatch(/Name/);
    expect(setupProblem(ok({ moreCarcass: [{ name: "Baltic", thickness: null }] }), tools)).toMatch(/Baltic/);
    expect(setupProblem(ok({ moreCarcass: [{ name: "Baltic", thickness: 18 * MM }, { name: " baltic ", thickness: 17 * MM }] }), tools)).toMatch(/same name/);
    expect(setupProblem(ok({ carcassName: "Baltic", moreCarcass: [{ name: "BALTIC", thickness: 18 * MM }] }), tools)).toMatch(/same name/);
    expect(setupProblem(ok({ moreCarcass: [{ name: "Baltic", thickness: 18 * MM }] }), tools)).toBeNull();
    for (const thickness of [null, 0.05 * MM, 7 * MM]) expect(setupProblem(ok({ facing: { thickness, name: "Laminate" } }), tools)).toMatch(/Facing/);
    for (const thickness of [0.1 * MM, 0.9 * MM, 6.35 * MM]) expect(setupProblem(ok({ facing: { thickness, name: "Laminate" } }), tools)).toBeNull();
  });
});

describe("cabinetProject", () => {
  const MM = 0.001;
  it("is empty of sheets until the carcass is typed, and carries what the plugin reads", () => {
    expect(cabinetProject(defaultSetup())).toEqual({ v: 1, stocks: [], base: "toekick", facing: null, box: null, back: null, heights: null, pulls: null, shop: true });
    const s = measured({ thickness: { carcass: 19.8 * MM, box: 12 * MM, back: 6 * MM }, carcassName: "Laminated birch", moreCarcass: [{ name: "Baltic birch", thickness: 18 * MM }], base: "frame", facing: { thickness: 0.9 * MM, name: "Laminate" } });
    expect(cabinetProject(s)).toEqual({ v: 1, stocks: [{ name: "Laminated birch", thickness: 19.8 * MM }, { name: "Baltic birch", thickness: 18 * MM }], base: "frame", facing: { thickness: 0.9 * MM, name: "Laminate" }, box: 12 * MM, back: 6 * MM, heights: null, pulls: null, shop: true });
    expect(JSON.parse(JSON.stringify(cabinetProject(s)))).toEqual(cabinetProject(s));
  });
  it("leaves out a facing not yet measured and a sheet with no name or thickness; an unnamed main sheet has name \"\"", () => {
    const s = measured({ facing: { thickness: null, name: "Laminate" }, moreCarcass: [{ name: "", thickness: 18 * MM }, { name: "Plain", thickness: null }] });
    expect(cabinetProject(s)).toMatchObject({ stocks: [{ name: "", thickness: 0.752 * IN }], facing: null });
  });
});

describe("cabinetDraft with a laminate facing, through the plugin's own normalize", () => {
  const MM = 0.001;
  const facing = { thickness: 0.9 * MM, name: "White laminate" };
  for (const metric of [false, true]) {
    it(`${metric ? "metric" : "inch"}: banding is on at exactly that thickness`, () => {
      const draft = cabinetDraft(measured({ facing }), withProjectBits([]));
      const n = normalize({ ...defaults(metric), ...draft }, metric);
      expect(n.band).toBe(true);
      expect(n.bandCount).toBe(1);
      expect(n.band1Size).toBe("custom");
      expect(n.band1Thick).toBe(0.9 * MM);
      expect(n.band1Name).toBe("White laminate");
      expect([n.bandFronts, n.bandCarcass, n.bandShelves]).toEqual(["1", "1", "1"]);
      expect(bandList(n, metric)[0].thickness).toBe(0.9 * MM);
      expect(issue(n, metric)).toBe(issue(normalize({ ...defaults(metric) }, metric), metric));
    });
  }
  it("replaces a band kept from before and picks band 1 for every kind of part", () => {
    const draft = cabinetDraft(measured({ facing }), withProjectBits([]));
    const n = normalize({ ...defaults(false), band: false, bandCount: 3, band1Size: "2", bandCarcass: "none", bandFronts: "3", ...draft }, false);
    expect([n.band, n.bandCount, n.band1Size, n.bandCarcass, n.bandFronts]).toEqual([true, 1, "custom", "1", "1"]);
  });
  it("does not touch banding without a facing or before it is measured", () => {
    for (const f of [null, { thickness: null, name: "Laminate" }]) {
      const d = cabinetDraft(measured({ facing: f }), withProjectBits([]));
      expect(Object.keys(d).filter((k) => k.startsWith("band") && k !== "backThickness")).toEqual([]);
    }
  });
});

describe("the fork's own starting answers", () => {
  it("are the plain start with the track saw on and a ladder base: a Shapeoko 5 Pro on 4 x 4 sheets, the saw for what does not fit, no toe kicks", () => {
    expect(shopSetup()).toEqual({ ...defaultSetup(), trackSaw: true, base: "frame" });
    expect(shopSetup().base).toBe("frame");
    expect(shopSetup().heights).toBeNull();
    expect(shopSetup().cnc).toBe(true);
    expect(shopSetup().sheet).toEqual({ width: 48 * 0.0254, length: 48 * 0.0254 });
  });
});

describe("the fork's start leaves what is kept alone", () => {
  it("keeps the plain start on toe kicks, as upstream", () => {
    expect(defaultSetup().base).toBe("toekick");
  });
  it("reads a kept toe-kick setup back as it was saved, whatever the shop starts from", () => {
    const kept = { ...defaultSetup(), base: "toekick" as const, trackSaw: true };
    const raw = JSON.stringify(kept);
    expect(JSON.stringify(readSetup(JSON.parse(raw)))).toBe(raw);
    expect(readSetup(JSON.parse(raw)).base).toBe("toekick");
    expect(readSetup(JSON.parse(raw))).toEqual(kept);
    expect(readSetup({ ...kept, base: "frame" }).base).toBe("frame");
  });
  it("reads a setup saved with no base as toe kicks, not as the shop's frame", () => {
    const { base: _b, ...old } = defaultSetup();
    expect(readSetup(old).base).toBe("toekick");
  });
});

describe("project heights", () => {
  const MM = 0.001;
  const tools = withProjectBits([]);
  const h = startHeights(false);
  const withH = (patch: Partial<typeof h>, base: "toekick" | "frame" = "frame") => measured({ base, heights: { ...h, ...patch } });
  it("starts at 96 in, 3 in, 36 in, 30 mm, 3 1/2 in lumber, 54 in; metric 2440, 75, 915, 30, 89, 1370 mm", () => {
    expect(h).toEqual({ ceiling: 96 * IN, ceilingGap: 3 * IN, counter: 36 * IN, counterThickness: 30 * MM, ladder: 3.5 * IN, ladderStock: "lumber", upperBottom: 54 * IN });
    expect(startHeights(true)).toEqual({ ceiling: 2.44, ceilingGap: 0.075, counter: 0.915, counterThickness: 0.03, ladder: 0.089, ladderStock: "lumber", upperBottom: 1.37 });
  });
  it("heightsOf: the worked numbers, on a ladder and with toe kicks", () => {
    const f = heightsOf(h, "frame");
    expect(f.cabinetTop / IN).toBeCloseTo(34.8189, 4);
    expect(f.baseBox / IN).toBeCloseTo(31.3189, 4);
    expect(f.upperTop / IN).toBeCloseTo(93, 9);
    expect(f.upperHeight / IN).toBeCloseTo(39, 9);
    expect(f.tallBox / IN).toBeCloseTo(89.5, 9);
    const k = heightsOf(h, "toekick");
    expect([k.baseBox, k.tallBox]).toEqual([k.cabinetTop, k.upperTop]);
    const m = heightsOf(startHeights(true), "frame");
    expect([m.cabinetTop, m.baseBox, m.upperTop, m.upperHeight, m.tallBox].map((x) => Math.round(x * 1e6))).toEqual([885000, 796000, 2365000, 995000, 2276000]);
  });
  it("readSetup: old answers load with heights null, bad shapes are null, good ones are kept", () => {
    expect(readSetup({ version: 1 }).heights).toBeNull();
    expect(readSetup({ ...defaultSetup(), heights: undefined }).heights).toBeNull();
    for (const bad of ["x", 5, [], { ...h, ceiling: -1 }, { ...h, ladderStock: "steel" }, { ...h, counter: "36" }, { ...h, upperBottom: undefined }, { ...h, ceiling: 99 }])
      expect(readSetup({ ...defaultSetup(), heights: bad }).heights).toBeNull();
    expect(readSetup(JSON.parse(JSON.stringify({ ...defaultSetup(), heights: h }))).heights).toEqual(h);
  });
  it("setupProblem: each refusal, and the worked numbers pass", () => {
    expect(setupProblem(withH({}), tools)).toBeNull();
    expect(setupProblem(measured(), tools)).toBeNull();
    expect(setupProblem(withH({ ladder: 0 }), tools)).toMatch(/more than 0/);
    expect(setupProblem(withH({ ceilingGap: 96 * IN }), tools)).toMatch(/Below the ceiling/);
    expect(setupProblem(withH({ upperBottom: 36 * IN }), tools)).toMatch(/above the counter/);
    expect(setupProblem(withH({ upperBottom: 94 * IN }), tools)).toMatch(/below the cabinet tops/);
    expect(setupProblem(withH({ counter: 15 * IN }), tools)).toMatch(/12 in/);
    expect(setupProblem(withH({ counterThickness: 4.1 * IN }), tools)).toMatch(/Countertop/);
    // With toe kicks the ladder does not count against the base box.
    expect(setupProblem(withH({ counter: 16 * IN }, "toekick"), tools)).toBeNull();
    expect(setupProblem(withH({ counter: 16 * IN }, "frame"), tools)).toMatch(/12 in/);
  });
  it("cabinetProject carries the heights or null, as plain JSON", () => {
    expect(cabinetProject(measured()).heights).toBeNull();
    const p = cabinetProject(withH({}));
    expect(p.heights).toEqual(h);
    expect(JSON.parse(JSON.stringify(p))).toEqual(p);
  });
});

describe("orderedRunner", () => {
  const made = (id: string, over = {}) => plan(normalize({ ...applyPreset(defaults(false), id, false), ...over }, false), false);
  it("cuts nothing differently where the 21 in runner fits: every preset is what Automatic plans", () => {
    for (const id of ["base", "drawers", "sink", "mixed", "trash", "trash-kit", "wall", "tall", "open", "blind"]) expect(made(id, orderedRunner(null, false)), id).toEqual(made(id));
  });
  it("refuses a drawer cabinet too shallow for it, where Automatic takes a shorter one", () => {
    const depth = 20 * IN;
    expect(made("drawers", { depth }).runner!.part).toBe("563H4570B");
    expect(made("drawers", { depth, ...orderedRunner(null, false) }).error).toMatch(/533 mm .* runner needs 557 mm.*Make the cabinet deeper/);
  });
  it("leaves a metric document, and a runner chosen in the panel, alone", () => {
    expect(orderedRunner(null, true)).toEqual({});
    for (const k of [{ catalog: "eu" }, { slides: "movento" }, { runner: 457 }]) expect(orderedRunner(k, false)).toEqual({});
  });
});

describe("project pulls", () => {
  const MM = 0.001;
  it("start at the cabinet panel's own starting values, labelled as such, with no drawer's two pulls", () => {
    const i = startPulls(false);
    expect(i.base).toEqual({ type: "vertical", spacing: 3 * IN, end: 2.5 * IN, edge: 1.5 * IN });
    expect(i.drawer).toEqual({ type: "center", spacing: 3 * IN, fromTop: 1.5 * IN, twoAt: 0 });
    expect(i.hole).toBeCloseTo((3 / 16) * IN, 12);
    const m = startPulls(true);
    expect(m.base).toEqual({ type: "vertical", spacing: 96 * MM, end: 64 * MM, edge: 38 * MM });
    expect(m.hole).toBe(5 * MM);
    expect(m.saved).toEqual([]);
    // A tall door is pulled 30 in (760 mm) up from its bottom, as the tall pantry preset has it: 2 1/2 in is at the floor.
    expect(i.tall).toEqual({ ...i.base, end: 30 * IN });
    expect(m.tall.end).toBe(760 * MM);
  });

  it("reads back what was stored, and drops what is not usable: a bad hole or type refuses the set, bad saved pulls go", () => {
    const p = startPulls(true);
    expect(readPulls(p)).toEqual(p);
    expect(readPulls({ ...p, hole: 0.02 })).toBeNull();
    expect(readPulls({ ...p, base: { ...p.base, type: "diagonal" } })).toBeNull();
    expect(readPulls({ ...p, drawer: { ...p.drawer, spacing: 0 } })).toBeNull();
    const saved = [{ name: "Amerock 128", spacing: 128 * MM }, { name: "", spacing: 96 * MM }, { name: "Amerock 128", spacing: 64 * MM }, { name: "Bad", spacing: -1 }];
    expect(readPulls({ ...p, saved })?.saved).toEqual([{ name: "Amerock 128", spacing: 128 * MM }]);
  });

  it("readSetup keeps the pulls; none stored is null, and Apply refuses a hole spacing of 0", () => {
    expect(readSetup({ version: 1 }).pulls).toBeNull();
    const s = readSetup({ version: 1, pulls: startPulls(false) });
    expect(s.pulls).toEqual(startPulls(false));
    const bad = { ...measured(), pulls: { ...startPulls(false), base: { ...startPulls(false).base, spacing: 0 } } } as ProjectSetup;
    expect(setupProblem(bad, [])).toMatch(/Pulls/);
  });

  it("a project saved without pulls is the same as one with pulls null, for the cabinets and the draft", () => {
    const none = { ...measured(), pulls: null };
    expect(readSetup({ version: 1, pulls: null })).toEqual(readSetup({ version: 1 }));
    expect(cabinetDraft(none, withProjectBits([]))).toEqual(cabinetDraft(measured(), withProjectBits([])));
    expect(cabinetProject(none)).toEqual({ ...cabinetProject(measured()), pulls: null });
  });

  it("cabinetProject carries the pulls as a copy", () => {
    const s = measured({ pulls: startPulls(true) });
    const p = cabinetProject(s);
    expect(p.pulls).toEqual(startPulls(true));
    expect(p.pulls).not.toBe(s.pulls);
  });
});

describe("cabinetDraft with pulls", () => {
  const MM = 0.001;
  it("sets the base door rule, the drawer rule and the hole; nothing about pulls without them", () => {
    const pulls = startPulls(true);
    const d = cabinetDraft(measured({ pulls }), withProjectBits([]));
    expect(d).toMatchObject({ pullHole: 5 * MM, doorPull: "vertical", doorPullFrom: "top", doorPullEnd: 64 * MM, doorPullEdge: 38 * MM, doorPullSpacing: 96 * MM, drawerPull: "center", drawerPullFromTop: 38 * MM, pullSpacing: 96 * MM, drawerTwoAt: 0 });
    for (const k of ["pullHole", "doorPull", "drawerPull", "drawerTwoAt"]) expect(cabinetDraft(measured(), withProjectBits([]))).not.toHaveProperty(k);
  });
});

describe("a carcass sheet with no grain (laminate both sides)", () => {
  const MM = 0.001;
  const defines = (ops: KernelOp[]) => ops.filter((o): o is Extract<KernelOp, { op: "define_stock" }> => o.op === "define_stock");

  it("a ticked main sheet that exists is set to no grain, and the summary says so", () => {
    const plan = stockPlan(lib(), measured({ carcassNoGrain: true }), false, IN / 4);
    expect(defines(opsOf(plan.op))).toEqual([{ op: "define_stock", stock: { ...lib().stocks[0], thickness: 0.752 * IN, grain: "none" }, replace: "4 x 4 sheet, 3/4" }]);
    expect(plan.lines).toEqual([{ name: "4 x 4 sheet, 3/4", from: (23 / 32) * IN, to: 0.752 * IN, grain: "none" }]);
  });

  it("a ticked sheet added new has no grain; one not ticked is added along its length, as before", () => {
    const empty: StockLibrary = { stocks: [], defaults: {}, settings: { kerf: IN / 8, trim: 0, algorithm: "guillotine" } };
    const ticked = stockPlan(empty, measured({ carcassNoGrain: true }), false, IN / 4);
    expect(defines(opsOf(ticked.op))[0].stock.grain).toBe("none");
    expect(ticked.lines).toEqual([{ name: "4 x 4 sheet, 3/4", from: null, to: 0.752 * IN, grain: "none" }]);
    const plain = stockPlan(empty, measured(), false, IN / 4);
    expect(defines(opsOf(plain.op))[0].stock.grain).toBe("length");
    expect(plain.lines).toEqual([{ name: "4 x 4 sheet, 3/4", from: null, to: 0.752 * IN }]);
  });

  it("an extra sheet ticked is set to no grain, and one not ticked keeps the grain it has", () => {
    const s = (noGrain: boolean | undefined): ProjectSetup => ({ ...measured({ carcassName: "Laminated birch", moreCarcass: [{ name: "Baltic birch", thickness: 18 * MM, noGrain }] }), thickness: { carcass: 19.8 * MM, box: null, back: null } });
    const baltic = sheet("4 x 4 sheet, 3/4 (Baltic birch)", 48, 48, 18.3 * MM, "3/4");
    const on = defines(opsOf(stockPlan(lib2(baltic), s(true), false, IN / 4).op));
    expect(on.map((o) => [o.stock.name, o.stock.grain])).toEqual([
      ["4 x 4 sheet, 3/4 (Laminated birch)", "length"],
      ["4 x 4 sheet, 3/4 (Baltic birch)", "none"],
    ]);
    const off = defines(opsOf(stockPlan(lib2(baltic), s(undefined), false, IN / 4).op));
    expect(off.map((o) => o.stock.grain)).toEqual(["length", "length"]);
  });

  it("a sheet set to no grain by hand in the Stock dialog stays so when the box is not ticked", () => {
    const byHand = { ...sheet("4 x 4 sheet, 3/4", 48, 48, 0.752 * IN, "3/4"), grain: "none" as const };
    const plan = stockPlan({ stocks: [byHand], defaults: {}, settings: { kerf: IN / 8, trim: 0, algorithm: "guillotine" } }, measured(), false, IN / 4);
    expect(defines(opsOf(plan.op))).toEqual([]);
    expect(plan.lines).toEqual([]);
  });

  it("with the track saw, the no-grain sheet is set on both footprints", () => {
    const plan = stockPlan(lib(), measured({ carcassNoGrain: true, trackSaw: true }), false, IN / 4);
    const grains = defines(opsOf(plan.op)).map((o) => [o.stock.name, o.stock.grain]);
    expect(grains).toEqual([
      ["4 x 4 sheet, 3/4", "none"],
      ["4 x 8 sheet, 3/4", "none"],
    ]);
  });

  it("a project that does not tick it: the same ops, lines and sheets as the setup from before it existed", () => {
    const before = { version: 1, sheet: { width: 48 * IN, length: 48 * IN }, thickness: { carcass: 0.752 * IN, box: null, back: null }, cnc: true, tableSaw: false, trackSaw: true, head: "router", moreCarcass: [{ name: "", thickness: null }] };
    const stored = readSetup(before);
    expect(stored.carcassNoGrain).toBe(false);
    expect(JSON.stringify(stockPlan(lib(), stored, false, IN / 4))).toBe(JSON.stringify(stockPlan(lib(), { ...stored, carcassNoGrain: false }, false, IN / 4)));
    expect(cabinetProject(readSetup(before)).stocks).toEqual([{ name: "", thickness: 0.752 * IN }]);
  });

  it("the cabinet plugin's stocks carry no grain, and the answers read back: a bad flag is off", () => {
    const s = measured({ carcassNoGrain: true, moreCarcass: [{ name: "Baltic birch", thickness: 18 * MM, noGrain: true }] });
    expect(cabinetProject(s).stocks).toEqual([{ name: "", thickness: 0.752 * IN }, { name: "Baltic birch", thickness: 18 * MM }]);
    const back = readSetup(JSON.parse(JSON.stringify({ version: 1, carcassNoGrain: true, moreCarcass: [{ name: "Plain", thickness: 0.018, noGrain: true }, { name: "Other", thickness: 0.018, noGrain: "yes" }] })));
    expect(back.carcassNoGrain).toBe(true);
    expect(back.moreCarcass).toEqual([{ name: "Plain", thickness: 0.018, noGrain: true }, { name: "Other", thickness: 0.018 }]);
    expect(readSetup({ version: 1, carcassNoGrain: "yes" }).carcassNoGrain).toBe(false);
  });
});

/** A library of the three sheets from `lib()` plus `extra`. */
function lib2(extra: StockDef): StockLibrary {
  return { ...lib(), stocks: [...lib().stocks, extra] };
}

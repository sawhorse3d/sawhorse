import { describe, expect, it } from "vitest";
import type { KernelOp, Nesting, StockDef, StockLibrary } from "../kernel/types";
import { applyToShop, cabinetDraft, defaultBits, defaultSetup, drawnCheck, readSetup, setupProblem, starterShop, stockPlan, withProjectBits, type ProjectSetup } from "./project";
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

// F2b (too deep) and F1b (profile stock to leave): exact text, changed keys, the rebuilt file has
// no such problem, and the cases that must be left alone.
import { describe, expect, it } from "vitest";
import { checkModel } from "./check";
import { contourJson, cutoutJson, PROFILE, pocketJson, POCKET, sourceOf } from "./fix-source";
import { planFixes } from "./fix";
import { buildModel, type C2dSource } from "./model";

type Json = Record<string, unknown>;

function run(rows: [number, Json][]) {
  const src = sourceOf(rows);
  const plan = planFixes(src);
  const after = plan.apply();
  const changed = (id: number) => {
    const a = after.get(id) ?? {};
    const b = rows.find((r) => r[0] === id)![1];
    return Object.keys({ ...a, ...b }).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).sort();
  };
  const fixed: C2dSource = { ...src, items: src.items.map((i) => (after.has(i.rowid) ? { ...i, json: after.get(i.rowid)! } : i)) };
  const problems = (s: C2dSource) => checkModel(buildModel(s)).problems.map((p) => p.text);
  return { plan, after, texts: plan.fixes.map((f) => f.text), changed, before: problems(src), now: problems(fixed) };
}
const TABLE = /into the table/;
const STOCK = /Stock to Leave is/;

describe("F2b too deep", () => {
  it("a contour 5 mm too deep goes to thickness + 0.5", () => {
    const r = run([[3, contourJson("Contour 1", [PROFILE], { end_depth: "25.000" })]]);
    expect(r.texts).toEqual(["Depth 25 mm → 19.575 mm, no deeper than through the sheet"]);
    expect(r.changed(3)).toEqual(["end_depth"]);
    expect(r.after.get(3)!.end_depth).toBe("19.575");
    expect(r.before.some((t) => TABLE.test(t))).toBe(true);
    expect(r.now.some((t) => TABLE.test(t))).toBe(false);
  });
  it("a cutout 5 mm too deep gets cut_depth = thickness and break_through = 0.5", () => {
    const r = run([[3, cutoutJson("Cutout 1", [PROFILE], { cut_depth: 24, break_through: "0.500" })]]);
    expect(r.texts).toEqual(["Depth 24.5 mm → 19.575 mm, no deeper than through the sheet"]);
    expect(r.changed(3)).toEqual(["cut_depth"]);
    expect(r.after.get(3)!.cut_depth).toBe(19.075);
    expect(r.now.some((t) => TABLE.test(t))).toBe(false);
  });
  it("exactly thickness + through + 2 is left alone, a hair over is fixed", () => {
    expect(run([[3, contourJson("Contour 1", [PROFILE], { end_depth: "21.575" })]]).texts).toEqual([]);
    expect(run([[3, contourJson("Contour 1", [PROFILE], { end_depth: "21.576" })]]).texts).toEqual(["Depth 21.576 mm → 19.575 mm, no deeper than through the sheet"]);
  });
  it("a pocket layer cut deep is not a through cut, so it is not touched by this fix", () => {
    expect(run([[2, pocketJson("Pocket 1", [POCKET], { end_depth: "25.000" })]]).texts.some((t) => /no deeper/.test(t))).toBe(false);
  });
});

describe("F1b profile stock to leave", () => {
  it("a contour on the outline that leaves 0.5 mm leaves none", () => {
    const r = run([[3, contourJson("Contour 1", [PROFILE], { end_depth: "19.575", stock_to_leave: 0.5 })]]);
    expect(r.plan.fixes.map((f) => f.text)).toEqual(["Stock to Leave 0.5 mm → 0"]);
    expect(r.changed(3)).toEqual(["stock_to_leave"]);
    expect(r.after.get(3)!.stock_to_leave).toBe(0);
    expect(r.before.some((t) => STOCK.test(t))).toBe(true);
    expect(r.now.some((t) => STOCK.test(t))).toBe(false);
  });
  it("stock 0 is left alone", () => {
    expect(run([[3, contourJson("Contour 1", [PROFILE], { end_depth: "19.575" })]]).texts).toEqual([]);
  });
  it("a cutout with stock to leave is left alone (fix.test.ts pins this), though the rule flags it", () => {
    expect(run([[3, cutoutJson("Cutout 1", [PROFILE], { stock_to_leave: 0.5, break_through: "0.500" })]]).texts).toEqual([]);
  });
  it("a toolpath that also cuts a pocket layer is left alone: the rules flag the outline, but the fix needs every layer to be an outline", () => {
    const r = run([[2, pocketJson("Pocket 1", [PROFILE, POCKET], { end_depth: "19.575", stock_to_leave: 0.5 })]]);
    expect(r.texts.some((t) => /^Stock to Leave/.test(t))).toBe(false);
  });
});

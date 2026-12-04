import { afterEach, describe, expect, it } from "vitest";
import { defaults, normalize, plan, applyPreset } from "../../plugins/cabinet-generator/cabinet.js";
import { inFinish } from "../../plugins/cabinet-generator/project.js";
import type { MaterialInfo } from "../kernel/types";
import { cabinetFinish, DEFAULT_FINISHES, finishOps, loadFinishes, pullCost, pullDraft, PULLS, readFinishes, saveFinishes, TOP_TEXTURE } from "./finishes";

afterEach(() => localStorage.clear());
const mat = (name: string, over: Partial<MaterialInfo> = {}): MaterialInfo => ({ name, color: [1, 2, 3, 255], texture: null, ...over });

describe("finishes", () => {
  it("are kept on this device, and anything malformed is the default", () => {
    expect(loadFinishes()).toEqual(DEFAULT_FINISHES);
    const f = { ...DEFAULT_FINISHES, top: "luccia", pull: "zh0041", cabinet: { name: "Blue", color: "#102030" } };
    saveFinishes(f);
    expect(loadFinishes()).toEqual(f);
    expect(readFinishes({ top: "nope", pull: 4, cabinet: { color: "red" } })).toEqual(DEFAULT_FINISHES);
  });

  it("color only the fronts and the countertop, and change nothing the second time", () => {
    const ms = [mat("Cabinet plywood"), mat("Door plywood · Laminated birch"), mat("Drawer front plywood"), mat("Door plywood scraps"), mat("Countertop")];
    const ops = finishOps(DEFAULT_FINISHES, ms, []);
    expect(ops.map((o) => ("name" in o ? o.name : o.op))).toEqual(["Door plywood · Laminated birch", "Drawer front plywood", "add_texture", "Countertop"]);
    const blue = cabinetFinish(DEFAULT_FINISHES).fronts;
    const done = [mat("Door plywood", { color: blue }), mat("Countertop", { texture: TOP_TEXTURE.path })];
    expect(finishOps(DEFAULT_FINISHES, done, [TOP_TEXTURE.path])).toEqual([]);
  });

  it("new cabinets' fronts take the color, and nothing else does", () => {
    const list = [mat("Cabinet plywood"), mat("Door plywood")];
    expect(inFinish(list, cabinetFinish(DEFAULT_FINISHES)).map((m) => m.color)).toEqual([[1, 2, 3, 255], [52, 80, 111, 255]]);
    expect(inFinish(list, null)).toBe(list);
  });

  it("a pull sets the holes only when its listing states millimetres, and the cabinet plans with them", () => {
    expect(pullDraft("zh0041")).toEqual({ pullSpacing: 0.128, doorPullSpacing: 0.128 });
    expect(pullDraft("cabdm")).toEqual({});
    expect(pullDraft(null)).toEqual({});
    for (const id of ["base", "drawers", "mixed", "wall", "trash-kit"]) expect(plan(normalize({ ...applyPreset(defaults(false), id, false), ...pullDraft("zh0041") }, false), false).error, id).toBeNull();
  });

  it("costs whole packs", () => {
    expect(pullCost(PULLS.find((p) => p.id === "zh0041")!, 34)).toEqual({ packs: 4, cost: 151.96 });
    expect(pullCost(PULLS.find((p) => p.id === "monument")!, 34)).toEqual({ packs: 34, cost: 128.86 });
  });
});

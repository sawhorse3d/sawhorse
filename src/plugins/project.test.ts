// The project the cabinet plugin reads (docs/PROJECT-DEFAULTS.md): checked on the way in, as a
// document can come from anyone; the pure helpers the base and the list of differences share.
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, normalize, plan, PRESETS, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { differences } from "../../plugins/cabinet-generator/differ.js";
import { pack } from "../../plugins/cabinet-generator/keep.js";
import { cleanName, facingPatch, readProject, withoutKick } from "../../plugins/cabinet-generator/project.js";

const IN = 0.0254;
const MM = 0.001;
const good = {
  v: 1,
  stocks: [{ name: "", thickness: 0.709 * IN }, { name: "Laminated birch", thickness: 0.78 * IN }],
  base: "frame",
  facing: { thickness: 0.5 * MM, name: "Laminate" },
  box: 0.5 * IN,
  back: 0.25 * IN,
};

describe("readProject", () => {
  it("reads a good project as it is", () => {
    expect(readProject(good)).toEqual(good);
  });

  it("is null for anything that is not a version 1 object", () => {
    for (const bad of [null, undefined, 3, "x", [], { v: 2 }, { stocks: [] }, { ...good, v: "1" }]) expect(readProject(bad)).toBeNull();
  });

  it("drops a sheet with a bad name or thickness, a repeat, and any fifth", () => {
    const stocks = [
      { name: "ok", thickness: 0.7 * IN },
      { name: "x".repeat(31), thickness: 0.7 * IN },
      { name: "bad\nname", thickness: 0.7 * IN },
      { name: " padded", thickness: 0.7 * IN },
      { name: "nan", thickness: Number.NaN },
      { name: "inf", thickness: Infinity },
      { name: "zero", thickness: 0 },
      { name: "neg", thickness: -0.01 },
      { name: "thick", thickness: 3 * IN },
      { name: "str", thickness: "0.7" },
      { name: 5, thickness: 0.7 * IN },
      null,
      { name: "ok", thickness: 0.8 * IN },
      { name: "b", thickness: 0.6 * IN },
      { name: "c", thickness: 0.5 * IN },
      { name: "d", thickness: 0.4 * IN },
      { name: "e", thickness: 0.3 * IN },
    ];
    expect(readProject({ ...good, stocks })?.stocks.map((s) => s.name)).toEqual(["ok", "b", "c", "d"]);
    expect(readProject({ ...good, stocks: "nope" })?.stocks).toEqual([]);
  });

  it("drops a facing outside 0.1 mm to 1/4 in or with a bad name, and a box or back out of range", () => {
    for (const facing of [{ thickness: 0.05 * MM, name: "L" }, { thickness: 7 * MM, name: "L" }, { thickness: Number.NaN, name: "L" }, { thickness: 1 * MM, name: "" }, { thickness: 1 * MM, name: "a\u0007" }, { thickness: 1 * MM, name: "y".repeat(31) }, "x", 5])
      expect(readProject({ ...good, facing })?.facing).toBeNull();
    expect(readProject({ ...good, facing: { thickness: 6.35 * MM, name: "L" } })?.facing).not.toBeNull();
    expect(readProject({ ...good, box: 9, back: -1 }) && [readProject({ ...good, box: 9, back: -1 })?.box, readProject({ ...good, box: 9, back: -1 })?.back]).toEqual([null, null]);
  });

  it("reads the pulls when they are good, and leaves them out when not", () => {
    const pulls = { hole: 5 * MM, base: { type: "vertical", spacing: 0.096, end: 0.064, edge: 0.038 }, wall: { type: "none", spacing: 0.096, end: 0.064, edge: 0.038 }, tall: { type: "horizontal", spacing: 0.096, end: 0.064, edge: 0.038 }, drawer: { type: "top", spacing: 0.096, fromTop: 0.038, twoAt: 0.9 }, saved: [{ name: "Amerock", spacing: 0.128 }, { name: "Amerock", spacing: 0.064 }] };
    expect(readProject({ ...good, pulls })?.pulls).toEqual({ ...pulls, saved: [{ name: "Amerock", spacing: 0.128 }] });
    expect(readProject(good)).not.toHaveProperty("pulls");
    expect(readProject({ ...good, pulls: { ...pulls, hole: 0.02 } })).not.toHaveProperty("pulls");
    expect(readProject({ ...good, pulls: { ...pulls, drawer: { ...pulls.drawer, type: "notch" } } })).not.toHaveProperty("pulls");
  });

  it("takes any base but frame as a toe kick", () => {
    expect(readProject({ ...good, base: "none" })?.base).toBe("toekick");
    expect(readProject({ ...good, base: 1 })?.base).toBe("toekick");
  });

  it("a name is at most 30 characters, no control characters, not padded", () => {
    expect(cleanName("a".repeat(30))).toBe("a".repeat(30));
    expect(cleanName("")).toBe("");
    for (const bad of ["a".repeat(31), "\u0000", "a\tb", "a\u007fb", " a", "a ", 4, null]) expect(cleanName(bad)).toBeNull();
  });
});

describe("normalize's stock", () => {
  it("is empty unless a clean name is given", () => {
    expect(normalize(null, false).stock).toBe("");
    expect(normalize({ stock: "Laminated birch" } as Partial<Sizes>, false).stock).toBe("Laminated birch");
    for (const bad of ["x".repeat(31), "a\nb", 5, null, " "]) expect(normalize({ stock: bad } as unknown as Partial<Sizes>, false).stock).toBe("");
  });

  it("is stored only when not empty", () => {
    for (const metric of [false, true]) {
      expect("stock" in pack(defaults(metric), metric).d).toBe(false);
      expect(pack({ ...defaults(metric), stock: "Baltic" }, metric).d.stock).toBe("Baltic");
    }
    for (const p of PRESETS) expect("stock" in pack(applyPreset(defaults(false), p.id, false), false).d, p.id).toBe(false);
  });
});

describe("withoutKick", () => {
  it("is a base cabinet's box the kick shorter, no kick; others come back as they are", () => {
    const s = applyPreset(defaults(false), "base", false);
    const k = withoutKick(s);
    expect(k.base).toBe("none");
    expect(k.height).toBeCloseTo(s.height - s.toeKick, 12);
    expect(plan(k, false).error).toBeNull();
    const wall = applyPreset(defaults(false), "wall", false);
    expect(withoutKick(wall)).toBe(wall);
  });
});

describe("differences", () => {
  const project = readProject(good)!;
  const say = (m: number) => `${(m / IN).toFixed(3)} in`;
  const matching = (over: Partial<Sizes> = {}): Sizes => ({ ...applyPreset(defaults(false), "wall", false), thickness: 0.709 * IN, frontThickness: 0.709 * IN, ...facingPatch(project.facing!), ...over }) as Sizes;

  it("lists nothing without a project, and nothing for a cabinet that matches", () => {
    expect(differences(applyPreset(defaults(false), "base", false), null, say)).toEqual([]);
    expect(differences(matching(), project, say)).toEqual([]);
  });

  it("a toe kick under a frame base has the remove-kick fix; no fix under a toe-kick project", () => {
    const base = matching({ base: "toekick" });
    expect(differences(base, project, say)).toEqual([{ text: "has a toe kick", fix: "kick" }]);
    expect(differences(base, { ...project, base: "toekick" }, say)).toEqual([]);
  });

  it("a thickness that is not a project sheet has no fix and says where to choose", () => {
    const d = differences(matching({ thickness: 0.75 * IN }), project, say);
    expect(d).toHaveLength(1);
    expect(d[0].fix).toBeNull();
    expect(d[0].text).toBe("0.750 in is not a project sheet: choose its sheet in 4 · Materials");
    expect(differences(matching({ thickness: 0.78 * IN, frontThickness: 0.78 * IN, stock: "Laminated birch" }), project, say)).toEqual([]);
    expect(differences(matching({ stock: "Other" }), project, say)[0].fix).toBeNull();
    // No sheets in the project: thickness is nobody's business.
    expect(differences(matching({ thickness: 0.75 * IN }), { ...project, stocks: [] }, say)).toEqual([]);
  });

  it("drawer faces are checked only where a cabinet has drawers", () => {
    const wall = matching({ frontThickness: 0.6 * IN });
    expect(differences(wall, project, say)).toEqual([]);
    expect(differences({ ...wall, layout: "drawers" }, project, say)[0].text).toMatch(/^drawer faces 0\.600 in are not a project sheet/);
  });

  it("edges that are not the facing have the facing fix, and applying it settles the line", () => {
    const plain = matching({ band: false });
    const d = differences(plain, project, say);
    expect(d).toEqual([{ text: "edges are not the laminate facing", fix: "facing" }]);
    expect(differences({ ...plain, ...facingPatch(project.facing!) } as Sizes, project, say)).toEqual([]);
    expect(differences(matching({ band1Thick: 1 * MM }), project, say)[0].fix).toBe("facing");
    expect(differences(matching({ bandShelves: "none" }), project, say)[0].fix).toBe("facing");
    expect(differences(matching({ band1Name: "Other" }), project, say)[0].fix).toBe("facing");
    expect(differences(plain, { ...project, facing: null }, say)).toEqual([]);
  });

  it("the facing patch is the app's draft: custom band 1, all three picks on it", () => {
    expect(facingPatch({ thickness: 0.5 * MM, name: "Laminate" })).toEqual({ band: true, bandCount: 1, band1Size: "custom", band1Thick: 0.5 * MM, band1Name: "Laminate", bandFronts: "1", bandCarcass: "1", bandShelves: "1" });
  });
});

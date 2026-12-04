// A cabinet's doors and fronts cut from another sheet than its box (`doorThickness`, `doorStock`):
// unused, every cabinet is planned and kept as before; used, only what is the door's own changes.
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, doorThick, normalize, plan, PRESETS, stockMaterial, type Part, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { differences } from "../../plugins/cabinet-generator/differ.js";
import { readProject } from "../../plugins/cabinet-generator/project.js";
import { pack } from "../../plugins/cabinet-generator/keep.js";
import { frontProud, planCabinet } from "../../plugins/cabinet-generator/trim.js";

const IN = 0.0254;
const MM = 0.001;
const BOX = 0.709 * IN;
const DOOR = 0.78 * IN;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

const make = (preset: string, over: Partial<Sizes> = {}, metric = false): Sizes => ({ ...applyPreset(defaults(metric), preset, metric), thickness: BOX, frontThickness: BOX, backThickness: 0.25 * IN, ...over }) as Sizes;
const parts = (s: Sizes, metric = false) => {
  const r = plan(s, metric);
  expect(r.error).toBeNull();
  return r.parts;
};
const get = (ps: Part[], name: string) => ps.find((p) => p.name === name || p.copies.some((c) => c.name === name)) as Part;
const DOORS = ["Door", "Left door", "Right door", "Blind panel", "Drawer front"];
const carcass = (ps: Part[]) => ps.filter((p) => !DOORS.includes(p.name));

describe("doorThickness unused", () => {
  it("is planned and kept exactly as a cabinet without the setting, for every preset in both units", () => {
    for (const metric of [false, true]) {
      for (const p of PRESETS) {
        const s = { ...applyPreset(defaults(metric), p.id, metric), name: p.name } as Sizes;
        const without = { ...s } as Partial<Sizes>;
        delete without.doorThickness;
        delete without.doorStock;
        const id = `${p.id} ${metric ? "mm" : "in"}`;
        expect(s.doorThickness, id).toBe(0);
        expect(JSON.stringify(plan({ ...s, doorThickness: 0 }, metric)), id).toBe(JSON.stringify(plan(without as Sizes, metric)));
        expect(JSON.stringify(planCabinet(s, metric)), id).toBe(JSON.stringify(planCabinet(without as Sizes, metric)));
        const d = pack(s, metric).d;
        expect("doorThickness" in d || "doorStock" in d, id).toBe(false);
      }
    }
  });

  it("normalize: a bad value is 0, a good one is kept, and only a used one is stored", () => {
    for (const bad of [-1, NaN, Infinity, 3 * IN, "x", null, undefined]) expect(normalize({ doorThickness: bad } as never, false).doorThickness).toBe(0);
    expect(normalize({ doorThickness: DOOR }, false).doorThickness).toBe(DOOR);
    expect(normalize({ doorStock: "Lam birch" }, false).doorStock).toBe("Lam birch");
    for (const bad of [" Lam", "x".repeat(31), "a\nb", 5, null]) expect(normalize({ doorStock: bad } as never, false).doorStock).toBe("");
    expect(pack({ ...make("base"), doorThickness: DOOR }, false).d.doorThickness).toBe(DOOR);
    expect(doorThick({ thickness: BOX })).toBe(BOX);
    expect(doorThick({ thickness: BOX, doorThickness: DOOR })).toBe(DOOR);
  });
});

describe("doors thicker or thinner than the box, overlay", () => {
  for (const [what, box, door] of [["thicker", BOX, DOOR], ["thinner", DOOR, BOX]] as const) {
    it(`${what}: the door is its own thickness; its size and every carcass part are as with one sheet`, () => {
      const base = parts(make("base", { thickness: box, frontThickness: box }));
      const used = parts(make("base", { thickness: box, frontThickness: box, doorThickness: door }));
      const d0 = get(base, "Door");
      const d = get(used, "Door");
      expect(near(d.blank[1], door)).toBe(true);
      expect(near(d.copies[0].at[1], -door)).toBe(true);
      expect(near(d.blank[0], d0.blank[0]) && near(d.blank[2], d0.blank[2])).toBe(true);
      expect(d.copies[0].at[0]).toBe(d0.copies[0].at[0]);
      expect(d.copies[0].at[2]).toBe(d0.copies[0].at[2]);
      expect(JSON.stringify(carcass(used))).toBe(JSON.stringify(carcass(base)));
      // The cups are in the back face (y = door), 13 mm deep: the mesh has levels 0, door - 13 mm and door.
      const levels = [...new Set(d.mesh.positions.map((p) => Math.round(p[1] * 1e7)))].sort((a, b) => a - b);
      expect(levels).toEqual([0, Math.round((door - 13 * MM) * 1e7), Math.round(door * 1e7)]);
    });
  }

  it("the weight text and the pull screw follow the door's thickness", () => {
    const r = plan(make("base", { doorThickness: DOOR }), false);
    const pull = get(r.parts, "Door").bom?.find((b) => /Pull screw/.test(b.item));
    expect(pull?.item).toContain("0.780 in");
  });

  it("the end panel flush with the door faces stands out the door's thickness; frontProud is it", () => {
    const s = make("base", { doorThickness: DOOR, endLeft: "panel", endFront: "doors" });
    expect(near(frontProud(s), DOOR)).toBe(true);
    expect(near(frontProud({ ...s, doorThickness: 0 }), BOX)).toBe(true);
    const r = planCabinet(s, false);
    expect(r.error).toBeNull();
    const panel = get(r.parts, "Left end panel");
    expect(near(panel.blank[1], DOOR + s.depth + s.endScribe)).toBe(true);
    expect(near(panel.copies[0].at[1], -DOOR)).toBe(true);
    expect(near(panel.blank[0], BOX)).toBe(true);
  });

  it("an end panel cut from door plywood of another thickness is refused", () => {
    const r = planCabinet(make("base", { doorThickness: DOOR, endLeft: "panel", endStock: "doors" }), false);
    expect(r.error).toMatch(/End stock/);
  });
});

describe("inset doors", () => {
  it("stand from the carcass front back a door's thickness, and the shelf starts that and 3 mm back", () => {
    const base = parts(make("base", { front: "inset", gap: 3 * MM }));
    const used = parts(make("base", { front: "inset", gap: 3 * MM, doorThickness: DOOR }));
    const d = get(used, "Door");
    expect(d.copies[0].at[1]).toBe(0);
    expect(near(d.blank[1], DOOR)).toBe(true);
    expect(near(get(used, "Shelf").copies[0].at[1], DOOR + 3 * MM)).toBe(true);
    expect(near(get(base, "Shelf").copies[0].at[1], BOX + 3 * MM)).toBe(true);
    expect(near(d.blank[0], get(base, "Door").blank[0])).toBe(true);
  });
});

describe("blind corner base", () => {
  it("the panel is the door's thickness, the stile the box's, the shelves set back by the stile", () => {
    const ps = parts(make("blind", { doorThickness: DOOR, shelves: 1 }));
    const panel = get(ps, "Blind panel");
    const stile = get(ps, "Blind stile");
    expect(near(panel.blank[1], DOOR)).toBe(true);
    expect(near(stile.blank[1], BOX)).toBe(true);
    expect(near(panel.copies[0].at[1], -DOOR)).toBe(true);
    expect(near(get(ps, "Door").blank[1], DOOR)).toBe(true);
    expect(near(get(ps, "Shelf").copies[0].at[1], BOX + 3 * MM)).toBe(true);
    expect(JSON.stringify(get(ps, "Blind stile"))).toBe(JSON.stringify(get(parts(make("blind", { shelves: 1 })), "Blind stile")));
  });
});

describe("drawer over door", () => {
  it("the door is doorThickness, the drawer front frontThickness, each as set", () => {
    const ps = parts(make("mixed", { doorThickness: DOOR, frontThickness: 0.5 * IN, doors: "one" }));
    expect(near(get(ps, "Door").blank[1], DOOR)).toBe(true);
    expect(near(get(ps, "Drawer front").blank[1], 0.5 * IN)).toBe(true);
    expect(near(frontProud(make("mixed", { doorThickness: DOOR, frontThickness: 0.5 * IN, doors: "one" })), DOOR)).toBe(true);
  });
});

describe("grain-matched fronts with a door", () => {
  it("are refused while the door and the drawer faces differ, accepted when set alike", () => {
    const s = make("mixed", { grainMatch: true, doorThickness: DOOR, shelves: 0, doors: "one", grainDoors: "horizontal" });
    expect(plan(s, false).error).toMatch(/one thickness.*0\.780 in/);
    expect(plan({ ...s, frontThickness: DOOR }, false).error).toBeNull();
    expect(plan({ ...s, doorThickness: 0 }, false).error).toBeNull();
  });
});

describe("edge banding with a door of its own", () => {
  it("the blank is short by the band each edge as before, and the band fits", () => {
    const band = { band: true, bandCount: 1, band1Size: "1", bandFronts: "1", bandCarcass: "1", bandShelves: "1", band1Width: 0.5 * 0 + 23 * MM } as Partial<Sizes>;
    const a = plan(make("base", band), false);
    const b = plan(make("base", { ...band, doorThickness: DOOR }), false);
    expect(a.error).toBeNull();
    expect(b.error).toBeNull();
    const da = get(a.parts, "Door");
    const db = get(b.parts, "Door");
    expect(db.blank[0]).toBe(da.blank[0]);
    expect(db.blank[2]).toBe(da.blank[2]);
    expect(near(db.blank[1], DOOR)).toBe(true);
    expect(db.bands?.length).toBe(da.bands?.length);
    // A band narrower than the door's stock is refused, by the door's thickness.
    const narrow = plan(make("base", { ...band, band1Width: 0.75 * IN, doorThickness: 0.9 * IN }), false);
    expect(narrow.error).toMatch(/too narrow/);
  });
});

describe("a door too thin for its hinge cup", () => {
  it("is refused by the door's thickness, not the box's", () => {
    expect(plan(make("base", { doorThickness: 0.5 * IN }), false).error).toMatch(/hinge cup/);
    expect(plan(make("base", { thickness: 0.5 * IN, doorThickness: DOOR, backThickness: 0.2 * IN }), false).error).not.toMatch(/hinge cup/);
  });
});

describe("doorStock", () => {
  it("names the doors, the blind panel and the drawer fronts, and nothing else", () => {
    expect(stockMaterial("doors", "Birch", "Lam").name).toBe("Door plywood · Lam");
    expect(stockMaterial("drawerFronts", "Birch", "Lam").name).toBe("Drawer front plywood · Lam");
    expect(stockMaterial("carcass", "Birch", "Lam").name).toBe("Cabinet plywood · Birch");
    expect(stockMaterial("doors", "Birch", "").name).toBe("Door plywood · Birch");
    const ps = parts(make("blind", { stock: "Birch", doorStock: "Lam", doorThickness: DOOR }));
    const m = Object.fromEntries(ps.map((p) => [p.name, p.material]));
    expect(m["Door"]).toBe("Door plywood · Lam");
    expect(m["Blind panel"]).toBe("Door plywood · Lam");
    expect(m["Blind stile"]).toBe("Cabinet plywood · Birch");
    expect(m["Left side"]).toBe("Cabinet plywood · Birch");
    const mixed = Object.fromEntries(parts(make("mixed", { doorStock: "Lam", doors: "one" })).map((p) => [p.name, p.material]));
    expect(mixed["Drawer front"]).toBe("Drawer front plywood · Lam");
    expect(mixed["Left side"]).toBe("Cabinet plywood");
  });
});

describe("differences (Project setup)", () => {
  const project = readProject({ v: 1, stocks: [{ name: "", thickness: BOX }, { name: "Lam", thickness: DOOR }], base: "toekick", facing: null, box: null, back: null });
  const say = (m: number) => `${Math.round(m / MM * 100) / 100} mm`;
  it("lists a door thickness that is no project sheet, with no button, and nothing for a sheet or none", () => {
    const base = make("base");
    expect(differences({ ...base, doorThickness: DOOR }, project, say)).toEqual([]);
    expect(differences(base, project, say)).toEqual([]);
    const odd = differences({ ...base, doorThickness: 0.8 * IN }, project, say);
    expect(odd).toHaveLength(1);
    expect(odd[0].fix).toBeNull();
    expect(odd[0].text).toMatch(/^doors .* are not a project sheet/);
  });
});

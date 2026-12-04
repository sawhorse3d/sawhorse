// A bought trash pull-out (cabinet.js TRASH_KITS): the cabinet is a box with one full-height
// front; no drawer box, no runners, nothing drilled in the sides for it. The kit's least opening
// (frameless, inside the box) is refused short, by width, depth and height.
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, normalize, plan, TRASH_KITS, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";

const IN = 0.0254;
const kit = (over: Partial<Sizes> = {}, m = false): Sizes => normalize({ ...applyPreset(defaults(m), "trash-kit", m), ...over }, m);
const names = (s: Sizes, m = false) => plan(s, m).parts.flatMap((p) => p.copies.map((c) => c.name ?? p.name));

describe("Rev-A-Shelf 4VLWCSC-1550DM-1", () => {
  const K = TRASH_KITS["rv-4vlwcsc"];

  it("the sizes are the retailers' (11-3/4 x 21-3/4 x 24 in inside, frameless)", () => {
    expect(K.open).toEqual({ width: 11.75, depth: 21.75, height: 24 });
    expect(K.sku).toBe("4VLWCSC-1550DM-1");
  });

  it("the preset builds: a 15 in box, one front carrying the kit, no drawer box and no runner holes", () => {
    const s = kit();
    expect(s.width).toBeCloseTo(15 * IN, 12);
    const p = plan(s, false);
    expect(p.error).toBeNull();
    const n = names(s);
    expect(n).toContain("Drawer 1 front");
    expect(n.some((x) => /Drawer 1 (left|right|sub-front|back|bottom)/.test(x))).toBe(false);
    expect(p.runner).toBeNull();
    expect(p.rows.some((r) => /runner screw/i.test(r[1]))).toBe(false);
    const front = p.parts.find((x) => x.name === "Drawer front")!;
    expect(front.bom).toEqual(expect.arrayContaining([expect.objectContaining({ sku: K.sku, qty: 1 })]));
    expect(front.bom!.some((b) => /runner|locking/i.test(b.item))).toBe(false);
    // The front is the full height, as a built pull-out's.
    const built = plan(normalize({ ...s, trashUnit: "built" }, false), false);
    const bf = built.parts.find((x) => x.name === "Drawer front")!;
    expect(front.blank).toEqual(bf.blank);
  });

  it("refuses a box too narrow inside, and builds one just wide enough", () => {
    const t = (23 / 32) * IN;
    const at = (w: number) => plan(kit({ width: w }), false).error;
    expect(at(11.75 * IN + 2 * t)).toBeNull();
    expect(at(11.75 * IN + 2 * t - 0.001 * IN)).toMatch(/needs 298\.5 mm \(11\.750 in\) inside a frameless box; this one is 298\.4 mm/);
    expect(at(13 * IN)).toMatch(/at least 335 mm \(13\.188 in\) wide/);
  });

  it("refuses too little depth or height inside", () => {
    expect(plan(kit({ depth: 22 * IN }), false).error).toMatch(/of depth inside/);
    // 24 in inside: 34 1/2 tall less a 4 in kick and two 23/32 rails is 29.06; a 9 in kick leaves 24.06.
    expect(plan(kit({ toeKick: 9 * IN }), false).error).toBeNull();
    expect(plan(kit({ toeKick: 9.1 * IN }), false).error).toMatch(/of height inside/);
  });

  it("an opening wider than the 15 in it is listed for builds, with a Check row", () => {
    const p = plan(kit({ width: 18 * IN }), false);
    expect(p.error).toBeNull();
    expect(p.rows.some((r) => r[4] === "Check" && /listed for openings up to 15 in/.test(r[1]))).toBe(true);
    expect(plan(kit(), false).rows.some((r) => /listed for openings/.test(r[1]))).toBe(false);
  });

  it("metric: the preset is 590 deep, enough with an inset front", () => {
    expect(plan(kit({}, true), true).error).toBeNull();
    expect(plan(kit({ front: "inset" }, true), true).error).toBeNull();
    expect(plan(kit({ depth: 0.56 }, true), true).error).toMatch(/of depth inside/);
  });

  it("an old document with no trashUnit is a built pull-out", () => {
    const s = normalize({ ...defaults(false), layout: "trash" } as unknown as Record<string, unknown>, false);
    expect(s.trashUnit).toBe("built");
  });
});

describe("the kit on a project sheet", () => {
  it("cuts its front from the sheet the cabinet names, or the doors' own", () => {
    const front = (over: Partial<Sizes>) => plan(kit(over), false).parts.find((p) => p.name === "Drawer front")!.material;
    expect(front({})).toBe("Drawer front plywood");
    expect(front({ stock: "Laminated birch" })).toBe("Drawer front plywood · Laminated birch");
    expect(front({ stock: "Baltic birch", doorStock: "Laminated birch" })).toBe("Drawer front plywood · Laminated birch");
  });
});

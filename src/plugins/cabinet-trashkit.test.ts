// A bought trash pull-out (cabinet.js TRASH_KITS): the cabinet is a box with one full-height
// front; no drawer box, no runners, nothing drilled in the sides for it. The kit's least opening
// (frameless, inside the box) is refused short, by width, depth and height.
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, normalize, plan, TRASH_KITS, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";

const IN = 0.0254;
// The 4VLWCSC cabinet as the preset made it before the preset moved to the 4WCSC: 15 in (400 mm), 23 1/4 in (590 mm) deep.
const kit = (over: Partial<Sizes> = {}, m = false): Sizes =>
  normalize({ ...applyPreset(defaults(m), "trash-kit", m), trashUnit: "rv-4vlwcsc", width: m ? 0.4 : 15 * IN, depth: m ? 0.59 : 23.25 * IN, ...over }, m);
const names = (s: Sizes, m = false) => plan(s, m).parts.flatMap((p) => p.copies.map((c) => c.name ?? p.name));

describe("Rev-A-Shelf 4VLWCSC-1550DM-1", () => {
  const K = TRASH_KITS["rv-4vlwcsc"];

  it("the sizes are the retailers' (11-3/4 x 21-3/4 x 24 in inside, frameless)", () => {
    expect(K.open).toEqual({ width: 11.75, depth: 21.75, height: 24 });
    expect(K.sku).toBe("4VLWCSC-1550DM-1");
  });

  it("a 15 in box builds: one front carrying the kit, no drawer box and no runner holes", () => {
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

  it("metric: 590 deep is enough with an inset front", () => {
    expect(plan(kit({}, true), true).error).toBeNull();
    expect(plan(kit({ front: "inset" }, true), true).error).toBeNull();
    expect(plan(kit({ depth: 0.56 }, true), true).error).toMatch(/of depth inside/);
  });

  it("an old document with no trashUnit is a built pull-out", () => {
    const s = normalize({ ...defaults(false), layout: "trash" } as unknown as Record<string, unknown>, false);
    expect(s.trashUnit).toBe("built");
  });
});

describe("Rev-A-Shelf 4WCSC-1550DM-1", () => {
  const K = TRASH_KITS["rv-4wcsc"];
  // The owner's carcass sheet, as measured: 0.752 in.
  const t = 0.752 * IN;
  const slim = (over: Partial<Sizes> = {}) => normalize({ ...applyPreset(defaults(false), "trash", false), trashUnit: "rv-4wcsc", thickness: t, frontThickness: t, width: 13.5625 * IN, ...over }, false);

  it("the sizes are BeyondStyle's (12 x 22-1/8 x 23-5/8 in inside, face frame or frameless)", () => {
    expect(K.open).toEqual({ width: 12, depth: 22.125, height: 23.625 });
    expect(K.sku).toBe("4WCSC-1550DM-1");
    expect(K.widest).toBeNull();
  });

  it("13 1/2 in on 0.752 in sides is 11.996 in inside: refused, with the width that works", () => {
    // 13.5 - 2 x 0.752 = 11.996 < 12. Least: 12 + 1.504 = 13.504 in (343.0 mm).
    expect(plan(slim({ width: 13.5 * IN }), false).error).toMatch(/needs 304\.8 mm \(12\.000 in\) inside a frameless box; this one is 304\.7 mm \(11\.996 in\) inside\. Make the cabinet at least 343 mm \(13\.504 in\) wide/);
    expect(plan(slim({ width: 13.504 * IN }), false).error).toBeNull();
  });

  it("13 9/16 in by 23 1/4 in deep builds: one front carrying the kit, no runners, no widest-opening check", () => {
    const s = slim();
    const p = plan(s, false);
    expect(p.error).toBeNull();
    expect(p.runner).toBeNull();
    const front = p.parts.find((x) => x.name === "Drawer front")!;
    expect(front.bom).toEqual(expect.arrayContaining([expect.objectContaining({ sku: "4WCSC-1550DM-1", qty: 1 })]));
    expect(p.rows.some((r) => /listed for openings/.test(r[1]))).toBe(false);
    // Inside 13.5625 - 1.504 = 12.0585 in wide.
    expect(p.rows.find((r) => r[0] === "Trash pull-out")![1]).toMatch(/Needs 12 x 22\.125 x 23\.625 in inside .* this box is 306\.3 mm \(12\.059 in\) x/);
  });

  it("needs 22-1/8 in of depth and 23-5/8 in of height inside", () => {
    expect(plan(slim({ depth: 22.5 * IN }), false).error).toMatch(/needs 562 mm \(22\.125 in\) of depth inside/);
    // 34 1/2 tall less two 0.752 rails is 32.996; a 9.371 in kick leaves 23.625.
    expect(plan(slim({ toeKick: 9.37 * IN }), false).error).toBeNull();
    expect(plan(slim({ toeKick: 9.4 * IN }), false).error).toMatch(/of height inside/);
  });

  it("the slim preset is 13 3/4 x 24 in (350 x 610 mm), and builds with an overlay or an inset front", () => {
    const pre = (m: boolean, over: Partial<Sizes> = {}) => normalize({ ...applyPreset(defaults(m), "trash-kit", m), ...over }, m);
    const s = pre(false);
    expect(s.trashUnit).toBe("rv-4wcsc");
    expect(s.width).toBeCloseTo(13.75 * IN, 12);
    expect(s.depth).toBeCloseTo(24 * IN, 12);
    for (const m of [false, true]) {
      expect(plan(pre(m), m).error).toBeNull();
      expect(plan(pre(m, { front: "inset" }), m).error).toBeNull();
    }
    // On the owner's sheet: 13.75 - 1.504 = 12.246 in inside.
    expect(plan(pre(false, { thickness: t, frontThickness: t }), false).rows.find((r) => r[0] === "Trash pull-out")![1]).toMatch(/this box is 311 mm \(12\.246 in\) x/);
  });

  it("the 4VLWCSC cabinet already saved is the same with the 4WCSC beside it", () => {
    const old = normalize({ ...slim(), trashUnit: "rv-4vlwcsc", width: 15 * IN }, false);
    expect(old.trashUnit).toBe("rv-4vlwcsc");
    expect(plan(old, false).rows.find((r) => r[0] === "Trash pull-out")![1]).toMatch(/^Rev-A-Shelf 4VLWCSC-1550DM-1: .* Needs 11\.75 x 21\.75 x 24 in inside/);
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

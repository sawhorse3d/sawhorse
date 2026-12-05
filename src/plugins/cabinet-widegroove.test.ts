// Wide back groove (Wide back groove, for the bit): off, a cabinet is planned exactly as it was;
// on, the back's groove is the bit's width plus 1/64 in, so a 1/4 in bit cuts it, and the fit
// stays on the dados and the drawer bottoms. Refused where the back has no groove, nailers, or
// no inset. The numbers are worked out here by hand as well: 1/4 in is 0.25 in, the 7/32 in back
// is 0.21875 in, so a 1/4 in bit wants a groove over 0.25 in; with 1/64 in over it, the groove is
// 0.265625 in and the play 0.0234375 in each side.
import { describe, expect, it } from "vitest";
import { applyPreset, backClearance, defaults, normalize, plan, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";

const IN = 0.0254;
const preset = (id: string, over: Partial<Sizes> = {}, m = false): Sizes => normalize({ ...applyPreset(defaults(m), id, m), ...over }, m);
const notesOf = (s: Sizes, m = false) => plan(s, m).rows;

describe("the wide back groove is off unless asked for", () => {
  it("a cabinet without the option, or with it off, is planned exactly as before, and keeps no key", () => {
    for (const id of ["base", "drawers", "sink", "wall", "pantry"]) {
      const s = preset(id);
      expect(s).not.toHaveProperty("wideGroove");
      expect(plan(normalize({ ...s, wideGroove: false }, false), false)).toEqual(plan(s, false));
    }
  });
});

describe("the back's groove when on", () => {
  it("is the bit's width plus 1/64 in, with the play each side named", () => {
    const s = preset("base", { wideGroove: true });
    expect(s.backThickness + backClearance(s)).toBeCloseTo((0.25 + 1 / 64) * IN, 12);
    expect(backClearance(s) / 2).toBeCloseTo(0.0234375 * IN, 12);
    const p = plan(s, false);
    expect(p.error).toBeNull();
    expect(p.rows.some((n) => /^Back groove .* wide, .* play each side/.test(n[1]))).toBe(true);
  });

  it("is wide enough for the bit: no Grooves note saying the back's groove needs a smaller bit", () => {
    expect(notesOf(preset("base")).some((n) => n[0] === "Grooves")).toBe(true);
    expect(notesOf(preset("base", { wideGroove: true })).some((n) => n[0] === "Grooves")).toBe(false);
  });

  it("keeps the fit on the drawer bottoms, and says so", () => {
    const p = plan(preset("drawers", { wideGroove: true }), false);
    expect(p.error).toBeNull();
    expect(p.rows.some((n) => n[0] === "Drawer box" && n[1].includes("keeps the fit's groove"))).toBe(true);
    // The drawer bottoms' grooves are still narrower than the bit, so the Grooves note stays.
    expect(p.rows.some((n) => n[0] === "Grooves")).toBe(true);
  });

  it("is refused for a back that is not in a groove, has no inset, or has rear nailers", () => {
    expect(plan(preset("base", { wideGroove: true, backMount: "butt" }), false).error).toMatch(/wide back groove needs/i);
    expect(plan(preset("base", { wideGroove: true, backInset: 0 }), false).error).toMatch(/wide back groove needs/i);
    expect(plan(preset("wall", { wideGroove: true }), false).error).toMatch(/wide back groove needs/i);
    expect(plan(preset("pantry", { wideGroove: true }), false).error).toMatch(/wide back groove needs/i);
  });
});

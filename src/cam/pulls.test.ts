import { describe, expect, it } from "vitest";
import { startPulls, readPulls } from "./project";
import { KNOWN_PULLS, knownPull } from "./pulls";

describe("known pulls", () => {
  it("lists the Goldenwarm 128 mm edge pull first, with its sourced numbers", () => {
    const k = KNOWN_PULLS[0];
    expect(k.name).toBe("Goldenwarm edge pull 128 mm, champagne bronze (LS7030)");
    expect(k.maker).toBe("Goldenwarm");
    expect(Math.round(k.spacing * 1e6)).toBe(128000); // 5'' (128 mm) hole centers
    expect(Math.round((k.hole ?? 0) * 1e6)).toBe(4500); // ISO 273 medium clearance for M4
    expect(k.mount).toBe("edge");
    expect(k.note.length).toBeLessThan(220);
    expect(k.note).toContain("M4");
  });
  it("has unique ids and names, and sane numbers", () => {
    expect(new Set(KNOWN_PULLS.map((k) => k.id)).size).toBe(KNOWN_PULLS.length);
    expect(new Set(KNOWN_PULLS.map((k) => k.name)).size).toBe(KNOWN_PULLS.length);
    for (const k of KNOWN_PULLS) {
      expect(k.spacing).toBeGreaterThan(0);
      if (k.hole !== undefined) {
        expect(k.hole).toBeGreaterThan(0);
        expect(k.hole).toBeLessThanOrEqual(0.012); // the setup's pull-hole limit (12 mm)
      }
    }
  });
  it("finds a pull by id", () => {
    expect(knownPull(KNOWN_PULLS[0].id)).toBe(KNOWN_PULLS[0]);
    expect(knownPull("nope")).toBeUndefined();
  });
  it("adds nothing to a project: the starting pulls read back the same, saved pulls stay the project's own", () => {
    for (const metric of [false, true]) {
      const before = JSON.stringify(startPulls(metric));
      expect(JSON.stringify(readPulls(JSON.parse(before)))).toBe(before);
      expect(startPulls(metric).saved).toEqual([]);
    }
  });
});

// The project's heights rounded down to a grid a person builds to (1/16 in, 1 mm metric), in the three places the
// arithmetic lives: the app (src/cam/project.ts), the cabinet panel (cabinet-generator/project.js) and the room
// (room-layout/room.js). Read without the document's units, nothing is rounded: saved kitchens read as before.
import { describe, expect, it } from "vitest";
import { heightGrid as appGrid, heightsOf as appHeights, type ProjectHeights } from "../cam/project";
import { heightGrid, heightsOf, projectHeight, readProject } from "../../plugins/cabinet-generator/project.js";
import { readHeights, withGrid, withProject, defaults, downTo } from "../../plugins/room-layout/room.js";

const IN = 0.0254;
const MM = 0.001;
const inch = (m: number) => Math.round((m / IN) * 1e4) / 1e4;
const sixteenths = (m: number) => (m / IN) * 16;

// The owner's kitchen (2026-12-06): a 36 1/2 in counter, a 3 cm slab, a 3 1/2 in ladder, an 8 ft ceiling, 3 in under it, uppers from 55 in.
const owner: ProjectHeights = { ceiling: 96 * IN, ceilingGap: 3 * IN, counter: 36.5 * IN, counterThickness: 30 * MM, ladder: 3.5 * IN, ladderStock: "lumber", upperBottom: 55 * IN };
const stored = { v: 1, base: "frame", stocks: [], heights: owner };

describe("heights on the grid", () => {
  it("the owner's base box: 31.8189 in exact, 31 13/16 in on the grid (the counter 1/128 in low, shimmed up)", () => {
    expect(inch(appHeights(owner, "frame").baseBox)).toBe(31.8189);
    const r = appHeights(owner, "frame", appGrid(false));
    expect(inch(r.baseBox)).toBe(31.8125);
    expect(inch(r.cabinetTop)).toBe(35.3125);
    expect(r.cabinetTop).toBeLessThanOrEqual(owner.counter - owner.counterThickness);
    expect(inch(r.tallBox)).toBe(89.5);
    expect(inch(r.upperHeight)).toBe(38);
  });

  it("every box is a whole number of sixteenths and never over the line", () => {
    for (const counter of [34.5, 35, 36, 36.5, 37]) for (const slab of [20 * MM, 30 * MM, 1.25 * IN, 1.5 * IN]) for (const base of ["frame", "toekick"] as const) {
      const h = { ...owner, counter: counter * IN, counterThickness: slab };
      const r = appHeights(h, base, appGrid(false));
      for (const v of [r.baseBox, r.tallBox, r.upperHeight]) expect(Math.abs(sixteenths(v) - Math.round(sixteenths(v)))).toBeLessThan(1e-6);
      const exact = appHeights(h, base);
      expect(r.baseBox).toBeLessThanOrEqual(exact.baseBox + 1e-12);
      expect(exact.baseBox - r.baseBox).toBeLessThan(IN / 16);
    }
  });

  it("a metric document: whole millimetres", () => {
    const h: ProjectHeights = { ceiling: 2440 * MM, ceilingGap: 75 * MM, counter: 914.4 * MM, counterThickness: 30 * MM, ladder: 89 * MM, ladderStock: "lumber", upperBottom: 1370 * MM };
    const r = appHeights(h, "frame", appGrid(true));
    expect(Math.round(r.baseBox / MM * 1e6) / 1e6).toBe(795);
  });

  it("the cabinet panel rounds the same way, and only when it reads the project with the document's units", () => {
    expect(heightGrid(false)).toBe(appGrid(false));
    expect(heightGrid(true)).toBe(appGrid(true));
    expect(inch(projectHeight(readProject(stored, false), "base")!)).toBe(31.8125);
    expect(inch(projectHeight(readProject(stored, false), "tall")!)).toBe(89.5);
    expect(inch(projectHeight(readProject(stored), "base")!)).toBe(31.8189);
    expect(heightsOf(owner, "frame", heightGrid(false))).toEqual(appHeights(owner, "frame", appGrid(false)));
  });

  it("the room's base run stops at the ladder plus the rounded box; its tall run likewise", () => {
    const h = readHeights(withGrid(stored, false))!;
    expect(inch(h.cabinetTop)).toBe(35.3125);
    expect(inch(h.tallTop)).toBe(93);
    expect(inch(h.upperHeight)).toBe(38);
    const d = withProject(defaults(false), withGrid(stored, false));
    expect(inch(d.base.height)).toBe(35.3125);
    // Without the grid: as before.
    const raw = readHeights(stored)!;
    expect(inch(raw.cabinetTop)).toBe(35.3189);
    expect(raw.tallTop).toBe(raw.upperTop);
  });

  it("downTo: a height over an appliance rounded down, none without a grid", () => {
    expect(inch(downTo({ grid: IN / 16 }, 20.03 * IN))).toBe(20);
    expect(downTo({ grid: 0 }, 0.5)).toBe(0.5);
    // Already on the grid stays (no float slip a step down).
    expect(inch(downTo({ grid: IN / 16 }, 31.8125 * IN))).toBe(31.8125);
  });
});

describe("the project check with the grid", () => {
  it("a 31.8189 in box made before is listed, with the one-click height on the grid; without units it is not", async () => {
    const { differences } = await import("../../plugins/cabinet-generator/differ.js");
    const { applyPreset, defaults, normalize } = await import("../../plugins/cabinet-generator/cabinet.js");
    const s = normalize({ ...applyPreset(defaults(false), "base", false), base: "none", height: 31.8189 * IN }, false);
    const say = (m: number) => `${(m / IN).toFixed(4)} in`;
    const on = differences(s, readProject(stored, false), say).find((d) => d.fix === "height");
    expect(on?.text).toContain("31.8125");
    expect(differences(s, readProject(stored), say).some((d) => d.fix === "height")).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { featureLayers } from "./dxf";
import type { BlankFeatures } from "./machine";

const pocketAt = (depthMm: number): BlankFeatures => ({ profile: null, cutouts: [], pockets: [{ loop: [[0, 0], [1, 0], [1, 1]], depth: depthMm / 1000 }], drills: [], flip: { pockets: [], drills: [] }, skipped: false });
const name = (mm: number, r12 = false) => featureLayers(pocketAt(mm), r12).pockets[0];

describe("layer names for depths", () => {
  it("a depth on a 0.005 mm boundary gives one name, whichever side of it the float is on", () => {
    for (const mm of [3.175, 9.525]) {
      const names = new Set([mm - 1e-12, mm, mm + 1e-12, mm - 1e-9, mm + 1e-9].map((x) => name(x)));
      expect(names.size).toBe(1);
    }
    expect(name(3.175)).toBe("POCKET_3.18MM");
    expect(name(9.525)).toBe("POCKET_9.53MM");
    expect(name(9.525, true)).toBe("POCKET_9P53MM");
  });

  it("keeps the usual names", () => {
    expect(name(6.35)).toBe("POCKET_6.35MM");
    expect(name(6)).toBe("POCKET_6MM");
    expect(name(12.7, true)).toBe("POCKET_12P7MM");
    expect(name(0.004)).toBe("POCKET_0MM");
  });
});

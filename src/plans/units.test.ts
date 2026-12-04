import { describe, expect, it } from "vitest";
import { dateText, lengths } from "./units";

describe("lengths", () => {
  it("writes the document's units with the app's formatter, and exact where asked", () => {
    const L = lengths({ units: "frac-in" });
    expect(L.len(0.0254 * 23.25)).toBe("23 1/4");
    expect(L.len(0.0254 * (23 / 32))).toBe("~ 3/4");
    expect(L.exact(0.0254 * (23 / 32))).toBe("23/32");
    expect(L.short).toBe("in");
    expect(lengths({ units: "mm" }).len(0.6096)).toBe("609.6");
    expect(lengths({ units: "mm" }).unit).toBe("millimetres");
  });
  it("uses the app's own formatter when it passes one, and survives a unit it does not know", () => {
    expect(lengths({ units: "mm", format: (m) => `${m} m` }).len(2)).toBe("2 m");
    expect(lengths({ units: "cubits" }).len(0.0254)).toBe("1");
  });
  it("writes a date as year-month-day", () => {
    expect(dateText(new Date(2026, 0, 9))).toBe("2026-01-09");
  });
});

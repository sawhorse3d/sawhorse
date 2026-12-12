import { describe, expect, it } from "vitest";
import { clampSideWidth, maxSideWidth, SIDE_MIN, SIDE_PANE_KEY, SIDE_WIDE, SIDE_WIDTH, storedPane } from "./SidePanel";

// Lane 20: the side panel's width (the Cut list's long part names and reasons need room).
// Lane 20b: 360 px by default, 300 (the mock's) at the narrowest.
describe("the side panel's width", () => {
  it("is 360 px by default, the mock's 300 px at least, and leaves the model room beside the rail", () => {
    expect(SIDE_WIDTH).toBe(360);
    expect(SIDE_MIN).toBe(300);
    expect(clampSideWidth(120, 1440)).toBe(300);
    expect(clampSideWidth(300, 1440)).toBe(300);
    expect(clampSideWidth(Number.NaN, 1440)).toBe(360);
    expect(clampSideWidth(SIDE_WIDE, 1440)).toBe(600);
    // 1440 - 56 rail - 420 for the model.
    expect(maxSideWidth(1440)).toBe(964);
    expect(clampSideWidth(5000, 1440)).toBe(964);
    expect(maxSideWidth(4000)).toBe(1000);
    expect(clampSideWidth(612.6, 1440)).toBe(613);
  });

  it("keeps 360 px in any window wide enough to have the panel beside the model (861 px and up)", () => {
    // Under 861 px the panel sits under the model at the window's full width (the CSS
    // breakpoint), so its own width does not apply there.
    expect(clampSideWidth(SIDE_WIDTH, 861)).toBe(360);
    expect(861 - 56 - clampSideWidth(SIDE_WIDTH, 861)).toBeGreaterThanOrEqual(420);
  });

  it("stays 300 in a window too narrow to widen it (the Wide button is not offered then)", () => {
    expect(maxSideWidth(700)).toBe(300);
    expect(clampSideWidth(SIDE_WIDE, 700)).toBe(300);
    expect(clampSideWidth(SIDE_WIDE, 1000)).toBe(524);
  });
});

describe("the side panel's tab at start", () => {
  it("is the tab picked last, kept on this device; the Outliner when none is kept or what is kept is not a tab", () => {
    try {
      localStorage.removeItem(SIDE_PANE_KEY);
      expect(storedPane()).toBe("outliner");
      localStorage.setItem(SIDE_PANE_KEY, "plugins");
      expect(storedPane()).toBe("plugins");
      localStorage.setItem(SIDE_PANE_KEY, "cutlist");
      expect(storedPane()).toBe("cutlist");
      for (const bad of ["", "constructor", "__proto__", "kitchen", "<script>"]) {
        localStorage.setItem(SIDE_PANE_KEY, bad);
        expect(storedPane()).toBe("outliner");
      }
    } finally {
      localStorage.removeItem(SIDE_PANE_KEY);
    }
  });
});

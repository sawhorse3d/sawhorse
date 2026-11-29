// About how long a toolpath cuts: worked by hand for a contour, a pocket and drilled holes.
import { describe, expect, it } from "vitest";
import type { WriteShape } from "../c2d/write";
import { minutesText, passesOf, toolpathMinutes } from "./cutTime";

const square = (side: number): WriteShape => ({ layer: "L", kind: "poly", points: [[0, 0], [side, 0], [side, side], [0, side]] });
const bit = { diameter: 6.35 };

describe("cutting time", () => {
  it("passes: as many as reach the depth, at least one", () => {
    expect(passesOf(19.55, 6.35)).toBe(4);
    expect(passesOf(6.35, 6.35)).toBe(1);
    expect(passesOf(1.5, 6.35)).toBe(1);
  });

  it("an outside cutout: the outline plus the bit's circumference, a pass at a time, and a plunge each pass", () => {
    // 400 mm round, 4 passes of 5 mm to 19 mm, at 2000 mm/min, plunging at 400 mm/min.
    const m = toolpathMinutes({ kind: "cutout", depth: 19, passDepth: 5, feed: 2000, plunge: 400, tool: bit }, [square(100)]);
    expect(m).toBeCloseTo((4 * (400 + Math.PI * 6.35)) / 2000 + (4 * 5) / 400, 9);
  });

  it("an inside contour is the outline alone", () => {
    const m = toolpathMinutes({ kind: "contour", side: "inside", depth: 5, passDepth: 5, feed: 1000, plunge: 200, tool: bit }, [square(100)]);
    expect(m).toBeCloseTo(400 / 1000 + 5 / 200, 9);
  });

  it("a pocket: its area over half the bit, each pass", () => {
    // A dado 300 x 19 mm, 6.35 mm deep in one pass: 5700 mm² / 3.175 mm.
    const dado: WriteShape = { layer: "L", kind: "poly", points: [[0, 0], [300, 0], [300, 19], [0, 19]] };
    const m = toolpathMinutes({ kind: "pocket", depth: 6.35, passDepth: 6.35, feed: 1500, plunge: 300, tool: bit }, [dado]);
    expect(m).toBeCloseTo(5700 / 3.175 / 1500 + 6.35 / 300, 9);
  });

  it("drilled holes: a plunge to the depth at each", () => {
    const holes: WriteShape[] = [0, 1, 2].map((k) => ({ layer: "L", kind: "circle", center: [k * 32, 0], radius: 2.5 }));
    expect(toolpathMinutes({ kind: "drill", depth: 13, passDepth: 3, feed: 1000, plunge: 260, tool: { diameter: 5 } }, holes)).toBeCloseTo((3 * 13) / 260, 9);
  });

  it("nothing to cut, or no feed: no time", () => {
    expect(toolpathMinutes({ kind: "pocket", depth: 6, passDepth: 6, feed: 1000, plunge: 200, tool: bit }, [])).toBe(0);
    expect(toolpathMinutes({ kind: "pocket", depth: 6, passDepth: 6, feed: 0, plunge: 200, tool: bit }, [square(10)])).toBe(0);
  });

  it("said plainly", () => {
    expect(minutesText(0.4)).toBe("under a minute");
    expect(minutesText(41.6)).toBe("about 42 min");
    expect(minutesText(65)).toBe("about 1 h 05 min");
  });
});

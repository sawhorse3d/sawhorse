import { describe, expect, it } from "vitest";
import { labelIn } from "./labels";

const texts = (s: ReturnType<typeof labelIn>) => s.filter((x): x is Extract<(typeof s)[number], { k: "text" }> => x.k === "text");

describe("labelIn", () => {
  it("writes across a wide box, centred", () => {
    const [t] = texts(labelIn({ x: 10, y: 10, w: 100, h: 40 }, "A1 · Base 1"));
    expect(t.angle).toBeUndefined();
    expect(t.x).toBe(60);
    expect(t.y).toBeGreaterThan(10);
    expect(t.y).toBeLessThan(50);
  });
  it("turns the text to read upward in a tall, narrow box", () => {
    const t = texts(labelIn({ x: 10, y: 10, w: 12, h: 120 }, "A3 · Drawer base 3"));
    expect(t).toHaveLength(1);
    expect(t[0].angle).toBe(90);
  });
  it("wraps to lines in a box that is wide enough for words, never under 7 pt, and gives none where nothing fits", () => {
    const t = texts(labelIn({ x: 0, y: 0, w: 50, h: 40 }, "A1 · Blind base 1"));
    expect(t.length).toBeGreaterThan(1);
    for (const x of t) expect(x.size).toBeGreaterThanOrEqual(7);
    expect(labelIn({ x: 0, y: 0, w: 4, h: 4 }, "A1")).toEqual([]);
  });
});

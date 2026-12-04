import { describe, expect, it } from "vitest";
import { layoutTable, rowLines, SIZE, type Col } from "./tables";

const cols: Col[] = [{ head: "Part", w: 60 }, { head: "Qty", w: 30, align: "right" }];
const text = (shapes: { k: string; s?: string }[]) => shapes.filter((s) => s.k === "text").map((s) => s.s);

describe("layoutTable", () => {
  const rows = Array.from({ length: 20 }, (_, i) => [`Part ${i}`, String(i)]);

  it("puts the head and every row that fits, and hands back the rest in order", () => {
    const t = layoutTable(cols, rows, 0, 0, 100);
    expect(text(t.shapes).slice(0, 2)).toEqual(["Part", "Qty"]);
    expect(t.height).toBeLessThanOrEqual(100);
    expect(t.rest.length).toBeGreaterThan(0);
    expect(t.rest.length).toBeLessThan(20);
    expect([...text(t.shapes).slice(2).filter((_, i) => i % 2 === 0), ...t.rest.map((r) => r[0])]).toEqual(rows.map((r) => r[0]));
  });

  it("puts all of them with room, and the first row alone when forced into no room", () => {
    expect(layoutTable(cols, rows, 0, 0, 1e6).rest).toEqual([]);
    expect(layoutTable(cols, rows, 0, 0, 5).rest).toHaveLength(20);
    expect(layoutTable(cols, rows, 0, 0, 5, true).rest).toHaveLength(19);
  });

  it("wraps a long cell and makes its row taller, in text of at least 7 pt", () => {
    const long = ["A very long part name that cannot fit one line", "1"];
    expect(rowLines(cols, long)).toBeGreaterThan(2);
    const t = layoutTable(cols, [long], 0, 0, 1e6);
    for (const s of t.shapes) if (s.k === "text") expect(s.size).toBeGreaterThanOrEqual(7);
    expect(SIZE).toBeGreaterThanOrEqual(7);
  });
});

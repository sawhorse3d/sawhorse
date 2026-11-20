import { describe, expect, it } from "vitest";
import { buildIndexTree, splitRuns } from "./sqlite-index-tree";
import { readIndexEntries } from "./sqlite-index-read";
import { PageSink } from "./sqlite-pages";
import { SqliteError } from "./sqlite-record";

describe("splitRuns", () => {
  it("fits everything in one run when it can", () => {
    expect(splitRuns([10, 10, 10], 100)).toEqual({ runs: [[0, 3]], seps: [] });
    expect(splitRuns([], 100)).toEqual({ runs: [[0, 0]], seps: [] });
  });
  it("sets one unit aside between runs, and never leaves an empty run", () => {
    // Room for two units per run: runs of 2, a separator, a run of 2, a separator, a run of 1.
    expect(splitRuns([10, 10, 10, 10, 10, 10, 10], 20)).toEqual({ runs: [[0, 2], [3, 5], [6, 7]], seps: [2, 5] });
    // Six units: the greedy cut would leave nothing after the last separator, so it backs off one.
    const r = splitRuns([10, 10, 10, 10, 10, 10], 20);
    expect(r).toEqual({ runs: [[0, 2], [3, 4], [5, 6]], seps: [2, 4] });
  });
  it("every unit is in exactly one run or is a separator", () => {
    for (let n = 1; n < 60; n++) {
      const { runs, seps } = splitRuns(Array.from({ length: n }, () => 10), 30);
      const used = runs.reduce((sum, [a, b]) => sum + (b - a), 0) + seps.length;
      expect(used).toBe(n);
      expect(runs.every(([a, b]) => b > a)).toBe(true);
      expect(seps.length).toBe(runs.length - 1);
    }
  });
  it("throws when a unit alone does not fit", () => {
    expect(() => splitRuns([50], 20)).toThrow(SqliteError);
  });
});

describe("buildIndexTree", () => {
  const entry = (i: number) => Uint8Array.of(4, 19, 8, ...new TextEncoder().encode(`k${String(i).padStart(5, "0")}`), i & 255);

  it("reads back in order, interior entries included, across several levels", () => {
    for (const n of [0, 1, 2, 3, 50, 700, 5000]) {
      const sink = new PageSink(512, 512);
      const entries = Array.from({ length: n }, (_, i) => entry(i));
      const root = buildIndexTree(sink, entries);
      const file = new Uint8Array(sink.pages.length * 512);
      sink.pages.forEach((p, i) => file.set(p, i * 512));
      expect(readIndexEntries(file, 512, root), `n=${n}`).toEqual(entries);
    }
  });
  it("refuses an entry that would need overflow", () => {
    expect(() => buildIndexTree(new PageSink(4096, 4096), [new Uint8Array(2000)])).toThrow(SqliteError);
  });
});

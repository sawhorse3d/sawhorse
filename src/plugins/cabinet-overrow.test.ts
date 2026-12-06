// Uppers over a row (plugins/cabinet-generator/overrow.js): which spans of a row get a cabinet, and where
// each goes. Worked by hand in inches, then checked again in the test's own arithmetic.
import { describe, expect, it } from "vitest";
import { framesOverRow, MIN_UPPER, spansOverRow, type RowCab } from "../../plugins/cabinet-generator/overrow.js";
import { apply, IDENTITY, type Frame } from "../../plugins/cabinet-generator/row.js";

const IN = 0.0254;
const inch = (m: number) => Math.round((m / IN) * 1e6) / 1e6;
/** A cabinet of a row along red from `x` inches, its back at y = depth, on the floor (or hung at `z`). */
const cab = (id: number, name: string, kind: RowCab["kind"], x: number, w: number, d = 23.25, h = 34.5, z = 0): RowCab => ({ id, name, kind, width: w * IN, depth: d * IN, height: h * IN, world: { linear: IDENTITY.linear, translation: [x * IN, 0, z * IN] } });

describe("spansOverRow: one upper per base cabinet", () => {
  it("three bases get three spans, the same widths and places", () => {
    const row = [cab(1, "Base 1", "base", 0, 24), cab(2, "Drawer base 2", "base", 24, 18), cab(3, "Sink base 3", "base", 42, 30)];
    const r = spansOverRow(row, "base");
    expect(r.spans.map((s) => [inch(s.x0), inch(s.x1), s.over])).toEqual([[0, 24, ["Base 1"]], [24, 42, ["Drawer base 2"]], [42, 72, ["Sink base 3"]]]);
    expect(r.skipped).toEqual([]);
    expect(r.open).toEqual([]);
  });

  it("a base narrower than 9 in shares an upper with the one on its right; the last shares with its left", () => {
    const mid = [cab(1, "Base 1", "base", 0, 24), cab(2, "Tray base 2", "base", 24, 6), cab(3, "Base 3", "base", 30, 24)];
    expect(spansOverRow(mid, "base").spans.map((s) => [inch(s.x0), inch(s.x1), s.over])).toEqual([[0, 24, ["Base 1"]], [24, 54, ["Tray base 2", "Base 3"]]]);
    const last = [cab(1, "Base 1", "base", 0, 24), cab(2, "Tray base 2", "base", 24, 6)];
    expect(spansOverRow(last, "base").spans.map((s) => [inch(s.x0), inch(s.x1), s.over])).toEqual([[0, 30, ["Base 1", "Tray base 2"]]]);
    // An 8 in base in the middle does the same: its width is joined to the one on its right.
    const eight = [cab(1, "Base 1", "base", 0, 24), cab(2, "Tray base 2", "base", 24, 8), cab(3, "Base 3", "base", 32, 24)];
    expect(spansOverRow(eight, "base").spans.map((s) => [inch(s.x0), inch(s.x1), s.over])).toEqual([[0, 24, ["Base 1"]], [24, 56, ["Tray base 2", "Base 3"]]]);
    // Exactly 9 in is wide enough.
    expect(MIN_UPPER).toBeCloseTo(9 * IN, 12);
    expect(spansOverRow([cab(1, "Base 1", "base", 0, 9)], "base").spans).toHaveLength(1);
    // Alone and narrow: nothing is made, and it is named.
    const alone = spansOverRow([cab(1, "Tray base 1", "base", 0, 6)], "base");
    expect(alone.spans).toEqual([]);
    expect(alone.skipped).toEqual([{ name: "Tray base 1", why: "is narrower than 9 in" }]);
  });

  it("a tall cabinet in the row gets nothing over it and is named; the bases either side are not merged across it", () => {
    const row = [cab(1, "Base 1", "base", 0, 6), cab(2, "Pantry 2", "tall", 6, 24, 23.25, 84), cab(3, "Base 3", "base", 30, 24)];
    const r = spansOverRow(row, "base");
    expect(r.skipped).toEqual([{ name: "Pantry 2", why: "reaches the uppers" }, { name: "Base 1", why: "is narrower than 9 in" }]);
    expect(r.spans.map((s) => [inch(s.x0), inch(s.x1)])).toEqual([[30, 54]]);
  });

  it("a filler beside a cabinet stays open: the next span starts past it", () => {
    const row: RowCab[] = [{ ...cab(1, "Base 1", "base", 0, 24), ends: { left: [], right: [{ kind: "filler", width: 3 * IN, label: "Filler" }] } }, cab(2, "Base 2", "base", 27, 24)];
    const r = spansOverRow(row, "base");
    expect(r.spans.map((s) => [inch(s.x0), inch(s.x1)])).toEqual([[0, 24], [27, 51]]);
    expect(r.open.map((o) => [o.label, inch(o.width)])).toEqual([["Filler", 3]]);
  });

  it("the other way: base cabinets under a row of uppers, the uppers' widths", () => {
    const row = [cab(1, "Wall 1", "wall", 0, 30, 12, 39, 54), cab(2, "Wall 2", "wall", 30, 24, 12, 39, 54), cab(3, "Base 3", "base", 54, 24)];
    const r = spansOverRow(row, "wall");
    expect(r.spans.map((s) => [inch(s.x0), inch(s.x1)])).toEqual([[0, 30], [30, 54]]);
    expect(r.skipped).toEqual([{ name: "Base 3", why: "is a base cabinet" }]);
  });
});

describe("framesOverRow: each new cabinet's frame", () => {
  it("along the row, its back on the row's back line, its bottom at the height given", () => {
    const row = [cab(1, "Base 1", "base", 10, 24), cab(2, "Base 2", "base", 34, 18)];
    const { spans } = spansOverRow(row, "base");
    const frames = framesOverRow(row, spans, 12 * IN, 54 * IN);
    // Hand: backs at y = 23 1/4; a 12 in deep upper's front is at 23 1/4 - 12 = 11 1/4; its bottom 54 in up.
    expect(frames.map((f) => f.translation.map(inch))).toEqual([[10, 11.25, 54], [34, 11.25, 54]]);
    for (const f of frames) expect(f.linear).toEqual(IDENTITY.linear);
    // Its own arithmetic: the upper's back, through its frame, lands on the base's back.
    const back = apply(frames[0], [0, 12 * IN, 0]);
    const baseBack = apply(row[0].world, [0, row[0].depth, 0]);
    expect(inch(back[1])).toBe(inch(baseBack[1]));
  });

  it("a row turned a quarter (its back on a wall along green) keeps its turn; the bottom is still a height", () => {
    // x along -green, y along +red (the back at +red), z up: a row on a wall at red = 100, facing -red.
    const turned: Frame = { linear: [[0, 1, 0], [-1, 0, 0], [0, 0, 1]], translation: [(100 - 23.25) * IN, 60 * IN, 0] };
    const row: RowCab[] = [{ ...cab(1, "Base 1", "base", 0, 24), world: turned }, { ...cab(2, "Base 2", "base", 0, 24), world: { ...turned, translation: [(100 - 23.25) * IN, 36 * IN, 0] } }];
    const { spans } = spansOverRow(row, "base");
    expect(spans.map((s) => [inch(s.x0), inch(s.x1)])).toEqual([[0, 24], [24, 48]]);
    const frames = framesOverRow(row, spans, 12 * IN, 54 * IN);
    // Hand: the back line is red = 100; a 12 in deep upper's origin is at red = 88, 54 in up, its x along the row.
    expect(frames.map((f) => f.translation.map(inch))).toEqual([[88, 60, 54], [88, 36, 54]]);
    expect(frames[1].linear).toEqual(turned.linear);
  });
});

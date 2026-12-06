// Tests for a cabinet's parts as pieces in groups (src/fit/pieces.ts): every preset gives its pieces
// and letters, `mixed` falls into the right groups, and a banded cabinet's pieces are the finished size.
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, PRESETS, type Part } from "../../plugins/cabinet-generator/cabinet.js";
import { planCabinet } from "../../plugins/cabinet-generator/trim.js";
import { letterOf } from "../plans/assembly";
import { groupsOf, pieceBounds, pieceRuns, piecesOf } from "./pieces";

const plan = (id: string, metric: boolean, band: boolean) => {
  const planned = planCabinet({ ...applyPreset(defaults(metric), id, metric), band }, metric);
  expect(planned.error, `${id} ${metric ? "metric" : "inch"} band=${band} is built`).toBeFalsy();
  return planned.parts as Part[];
};
const mixed = (band: boolean) => piecesOf(plan("mixed", false, band));

describe("piecesOf for every preset", () => {
  for (const preset of PRESETS) {
    for (const metric of [false, true]) {
      for (const band of [false, true]) {
        it(`${preset.id} ${metric ? "metric" : "inch"} band=${band}: a piece for each cut copy, in one group, with its letter`, () => {
          const parts = plan(preset.id, metric, band);
          const pieces = piecesOf(parts);
          const want: { name: string; letter: string }[] = [];
          parts.forEach((p, i) => {
            if (!p.bought) for (const c of p.copies) want.push({ name: c.name ?? p.name, letter: letterOf(i) });
          });
          expect(want.length).toBeGreaterThan(0);
          expect(pieces.map((p) => ({ name: p.name, letter: p.letter }))).toEqual(want);
          const groups = groupsOf(pieces);
          expect(groups.length).toBeGreaterThan(0);
          const grouped = groups.flatMap((g) => g.pieces);
          expect(grouped.length).toBe(pieces.length);
          expect(new Set(grouped).size).toBe(pieces.length);
          for (const g of groups) {
            expect(g.pieces.length).toBeGreaterThan(0);
            for (const p of g.pieces) expect(p.group).toBe(g.id);
          }
          for (const p of pieces) expect(p.solids.length).toBeGreaterThanOrEqual(1);
        });
      }
    }
  }
});

describe("groups of mixed", () => {
  it("falls into the box, drawer 1 and the doors, in that order", () => {
    const groups = groupsOf(mixed(false));
    expect(groups.map((g) => g.id)).toEqual(["box", "drawer-1", "doors"]);
    const names = (id: string) => groups.find((g) => g.id === id)!.pieces.map((p) => p.name).sort();
    expect(names("box")).toEqual(["Back", "Bottom", "Front stretcher", "Left side", "Rear stretcher", "Right side", "Shelf 1", "Toe kick"].sort());
    expect(names("drawer-1")).toEqual(["Drawer 1 back", "Drawer 1 bottom", "Drawer 1 front", "Drawer 1 left", "Drawer 1 right", "Drawer 1 sub-front"].sort());
    expect(names("doors")).toEqual(["Left door", "Right door"]);
    expect(groups.map((g) => g.title)).toEqual(["Box", "Drawer 1", "Doors"]);
  });
});

describe("a banded cabinet's pieces", () => {
  const pieces = mixed(true);
  const get = (name: string) => pieces.find((p) => p.name === name)!;

  it("the left door is its finished width: the blank and its bands, one run", () => {
    const door = get("Left door");
    expect(door.solids.length).toBe(5);
    const runs = pieceRuns(door, 0, -0.009, 0.4);
    expect(runs.length).toBe(1);
    // The plan's ends are written to a micrometre (the true ends are 1.5875 and 303.2125 mm): within 1e-6 m.
    expect(Math.abs(runs[0][0] - 0.001587)).toBeLessThan(1e-6);
    expect(Math.abs(runs[0][1] - 0.303212)).toBeLessThan(1e-6);
    expect(runs[0][1] - runs[0][0]).toBeCloseTo(0.301625, 9);
  });

  it("the bottom's front band is a box on its front edge", () => {
    const bottom = get("Bottom");
    expect(bottom.solids.length).toBe(2);
    const { lo, hi } = pieceBounds({ ...bottom, solids: [bottom.solids[1]] });
    const want = { lo: [0.018256, 0, 0.1016], hi: [0.591344, 0.001, 0.119856] };
    for (let k = 0; k < 3; k++) {
      expect(Math.abs(lo[k] - want.lo[k])).toBeLessThan(1e-6);
      expect(Math.abs(hi[k] - want.hi[k])).toBeLessThan(1e-6);
    }
  });

  it("the whole piece is its finished size", () => {
    const { lo, hi } = pieceBounds(get("Bottom"));
    const fin = get("Bottom").finished;
    expect(fin.every((v) => v > 0)).toBe(true);
    // The bottom is banded on its front only: x and z are the blank's, y is the blank plus the band.
    expect(hi[1] - lo[1]).toBeCloseTo(fin[1], 6);
  });
});

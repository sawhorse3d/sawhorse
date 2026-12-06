// Shelf slots: dados open at the front, stopped short of the back, a row up each side, and loose
// shelves that slide into any of them. Every number is re-derived here from the cabinet's own parts.
import { describe, expect, it } from "vitest";
import { audit } from "../../plugins/cabinet-generator/mesh.js";
import { applyPreset, backClearance, defaults, normalize, plan, PRESETS, slotStepStart, WEB, type Part, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { pack, unpack } from "../../plugins/cabinet-generator/keep.js";

const MM = 0.001;
const RELIEF = 0.5 * MM;
const PLATE_HALF = 26 * MM;
const pantry = (o: Partial<Sizes> = {}, metric = false) => normalize({ ...applyPreset(defaults(metric), "pantry", metric), shelfType: "slots", ...o }, metric);
type Box = { name: string; part: Part; a: number[]; b: number[] };
const ok = (s: Sizes, metric = false) => {
  const p = plan(s, metric);
  expect(p.error).toBeNull();
  for (const part of p.parts) expect(audit(part.mesh).problems, part.name).toEqual([]);
  return p;
};
const boxes = (p: ReturnType<typeof plan>): Box[] => p.parts.flatMap((q) => q.copies.map((c) => ({ name: c.name ?? q.name, part: q, a: [...c.at], b: c.at.map((v, k) => v + q.blank[k]) })));
const one = (all: Box[], name: string) => all.find((b) => b.name === name)!;
/** The slots in a side: floors at x (a left side's, inner face at t, unless given) that start at the front edge. */
const slotsOf = (side: Part, s: Sizes, x = s.thickness - s.dadoDepth) => {
  const pos = side.mesh.positions;
  const floors = side.mesh.faces
    .filter((f) => f[0].every((i) => Math.abs(pos[i][0] - x) < 1e-6))
    .map((f) => f[0].map((i) => pos[i]))
    .map((pts) => ({ y0: Math.min(...pts.map((p) => p[1])), y1: Math.max(...pts.map((p) => p[1])), z0: Math.min(...pts.map((p) => p[2])), z1: Math.max(...pts.map((p) => p[2])) }));
  // A floor may be split in pieces along its length: one slot is the touching pieces of one height, from the front
  // (another cut at the same height further back, past wood, is not the slot).
  const key = (f: { z0: number; z1: number }) => `${f.z0.toFixed(7)} ${f.z1.toFixed(7)}`;
  return [...new Set(floors.filter((f) => f.y0 < 1e-6).map(key))]
    .map((k) => {
      const mine = floors.filter((f) => key(f) === k).sort((p, q) => p.y0 - q.y0);
      let y1 = 0;
      for (const f of mine) if (f.y0 <= y1 + 1e-9) y1 = Math.max(y1, f.y1);
      return { y1, z0: mine[0].z0, z1: mine[0].z1 };
    })
    .sort((p, q) => p.z0 - q.z0);
};
const hinges = (s: Sizes, metric: boolean) => plan(s, metric).rows.filter((r) => /^Hinge plate/.test(r[1])).map((r) => parseFloat(/centred ([\d.]+) mm/.exec(r[1])![1]) * MM);

describe("shelf slots", () => {
  it("a cabinet without slots stores nothing new, and one with them keeps its spacing", () => {
    for (const metric of [false, true]) {
      for (const p of PRESETS) {
        for (const shelfType of ["fixed", "adjustable"] as const) {
          const s = normalize({ ...applyPreset(defaults(metric), p.id, metric), shelfType }, metric);
          expect("slotStep" in s, p.id).toBe(false);
          expect("slotStep" in pack(s, metric), p.id).toBe(false);
        }
      }
      const s = pantry({ slotStep: 3 * 25.4 * MM }, metric);
      expect(unpack(pack(s, metric), metric)?.slotStep).toBeCloseTo(3 * 25.4 * MM, 12);
      expect(pantry({}, metric).slotStep).toBe(slotStepStart(metric));
      // Leaving slots drops the spacing again.
      expect("slotStep" in normalize({ ...s, shelfType: "fixed" }, metric)).toBe(false);
    }
  });

  for (const metric of [false, true])
    it(`a pull-out pantry with slots (${metric ? "mm" : "in"}): open at the front, stopped before the back, none under a hinge plate`, () => {
      const s = pantry({}, metric);
      const t = s.thickness;
      const p = ok(s, metric);
      const all = boxes(p);
      const side = one(all, "Left side").part;
      const slots = slotsOf(side, s);
      // The shelves' space: from the divider's top to the top rail's underside.
      const z0 = one(all, "Divider 1").b[2];
      const z1 = one(all, "Top").a[2];
      const back = one(all, "Back");
      const groove = back.a[1] - backClearance(s) / 2;
      const end = Math.min(s.depth - s.dadoStop, groove - WEB);
      // Re-derived: every step up from the floor that keeps 3 mm of wood to the joints and to every plate.
      const plates = hinges(s, metric);
      const want: number[] = [];
      for (let k = 1; z0 + k * s.slotStep! + t + s.fit / 2 <= z1 - s.fit / 2 - WEB + 1e-9; k++) {
        const z = z0 + k * s.slotStep!;
        const [lo, hi] = [z - s.fit / 2, z + t + s.fit / 2];
        if (lo < z0 + s.fit / 2 + WEB - 1e-9) continue;
        if (plates.some((h) => lo < h + PLATE_HALF + WEB && hi > h - PLATE_HALF - WEB)) continue;
        want.push(z);
      }
      expect(want.length).toBeGreaterThan(4);
      expect(slots.map((x) => x.z0)).toEqual(want.map((z) => expect.closeTo(z - s.fit / 2, 9)));
      for (const x of slots) {
        expect(x.z1 - x.z0).toBeCloseTo(t + s.fit, 9);
        expect(x.y1).toBeCloseTo(end, 9);
        expect(x.y1).toBeLessThan(groove - WEB + 1e-9);
        for (const h of plates) expect(Math.max(x.z0 - h, h - x.z1)).toBeGreaterThan(PLATE_HALF + WEB - 1e-9);
      }
      // The right side has the same slots, mirrored: its inner face is at x = 0.
      expect(slotsOf(one(all, "Right side").part, s, s.dadoDepth)).toEqual(slots);
      // Each loose shelf: in a slot, a tongue in each side short of its floor, square ends, short of the round stop.
      const innerW = s.width - 2 * t;
      const shelves = all.filter((b) => /^Shelf \d$/.test(b.name));
      expect(shelves).toHaveLength(2);
      for (const sh of shelves) {
        expect(slots.some((x) => Math.abs(x.z0 + s.fit / 2 - sh.a[2]) < 1e-9), sh.name).toBe(true);
        expect(sh.b[0] - sh.a[0]).toBeCloseTo(innerW + 2 * (s.dadoDepth - RELIEF), 9);
        expect(sh.a[0]).toBeCloseTo(t - (s.dadoDepth - RELIEF), 9);
        expect(sh.b[1]).toBeLessThan(end - s.bit / 2 + 1e-9);
        expect(sh.b[2] - sh.a[2]).toBeCloseTo(t, 9);
        expect(audit(sh.part.mesh).volume).toBeCloseTo(sh.part.blank[0] * sh.part.blank[1] * sh.part.blank[2], 12);
      }
      expect(p.rows.some((r) => /shelf slots/.test(r[1]) && r[4] === "CNC (pocket)")).toBe(true);
      // No pin holes when the shelves are in slots.
      expect(p.rows.some((r) => /\bpins?\b|shelf-pin/i.test(r[1]))).toBe(false);
    });

  it("more shelves take more slots; one more than the slots is refused with what to change", () => {
    for (const metric of [false, true]) {
      // Slots 4 in (100 mm) apart: fewer slots than the section's twelve shelves at most.
      const slotStep = (metric ? 100 : 101.6) * MM;
      const s = pantry({ slotStep }, metric);
      const count = slotsOf(one(boxes(ok(s, metric)), "Left side").part, s).length;
      expect(count).toBeLessThan(12);
      const full = boxes(ok(pantry({ slotStep, sec2Count: count }, metric), metric)).filter((b) => /^Shelf \d+$/.test(b.name));
      expect(new Set(full.map((b) => b.a[2].toFixed(9))).size).toBe(count);
      expect(plan(pantry({ slotStep, sec2Count: count + 1 }, metric), metric).error).toMatch(/no slot left for it\. Use fewer shelves, or set the slots closer\.$/);
    }
  });

  it("a banded front edge goes over the slots' mouths, to be routed out by a flush-trim bit", () => {
    for (const metric of [false, true]) {
      const p = ok(pantry({ band: true, bandCarcass: "1", bandShelves: "1" }, metric), metric);
      expect(p.rows.some((r) => /flush-trim bit/.test(r[1]) && r[4] === "Hand")).toBe(true);
      const side = p.parts.find((q) => q.name === "Left side")!;
      // The blank is the band short at the front, and the slots still start at its front edge.
      expect(side.copies[0].at[1]).toBeCloseTo(1 * MM, 12);
      const s = pantry({ band: true, bandCarcass: "1" }, metric);
      expect(slotsOf(side, s).length).toBeGreaterThan(4);
    }
  });

  it("slots that cannot be cut are refused, each with one line", () => {
    const s = pantry();
    expect(plan({ ...s, dados: false, dadoDepth: 0.4 * MM }, false).error).toMatch(/^Shelf slots are dados: .*Set Dado depth\.$/);
    expect(plan({ ...s, slotStep: 10 * MM }, false).error).toMatch(/^Shelf slots must be at least .* apart: /);
  });
});

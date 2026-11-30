// @vitest-environment node
// Dowels and Confirmat screws in place of blind dados, and full-height line boring: where each
// hole goes and why (docs/research/joinery-sources.md), what the router drills and what a jig
// must, the 3 mm of wood the planner keeps, the shopping list, edge banding, and that a cabinet
// made with the defaults is what it was before any of this came.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { audit } from "../../plugins/cabinet-generator/mesh.js";
import { applyPreset, CONFIRMAT, CONFIRMAT_LAYOUT, defaults, DOWEL, dowelLayout, LINE_BORE, normalize, plan, PRESETS, type Part, type Sizes, validate } from "../../plugins/cabinet-generator/cabinet.js";
import { pack, unpack } from "../../plugins/cabinet-generator/keep.js";
import { ladderCoupons } from "../../plugins/cabinet-generator/testcuts.js";

const IN = 0.0254;
const MM = 0.001;
const WEB = 3 * MM;

const ok = (s: Sizes, metric: boolean) => {
  const p = plan(s, metric);
  expect(p.error).toBeNull();
  for (const part of p.parts) expect(audit(part.mesh).problems, part.name).toEqual([]);
  return p;
};
const named = (parts: Part[], name: string) => parts.filter((x) => x.name === name);
/** The round holes whose mouths lie in a plane of a part: centre (the two other axes) and radius. */
const holesAt = (part: Part, axis: number, v: number) => {
  const others = [0, 1, 2].filter((k) => k !== axis);
  const out: { c: [number, number]; r: number }[] = [];
  for (const f of part.mesh.faces) {
    for (const ring of f.slice(1)) {
      const pts = ring.map((i) => part.mesh.positions[i]);
      if (!pts.every((q) => Math.abs(q[axis] - v) < 1e-6)) continue;
      const c = others.map((k) => pts.reduce((sum, q) => sum + q[k], 0) / pts.length) as [number, number];
      // A regular polygon's circumradius: the distance to a corner.
      out.push({ c, r: Math.hypot(pts[0][others[0]] - c[0], pts[0][others[1]] - c[1]) });
    }
  }
  return out;
};
const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) < tol;
/** A left side's holes in its inner face (x = t), by radius in mm. */
const leftHoles = (p: ReturnType<typeof plan>, t: number, rMm: number) =>
  holesAt(named(p.parts, "Left side")[0], 0, t).filter((h) => near(h.r, rMm * MM, 1e-5));

/** The wall cabinet (12 in or 300 mm deep, a full top, doors, two adjustable shelves) with these settings. */
const wall = (metric: boolean, o: Partial<Sizes> = {}) => normalize({ ...applyPreset(defaults(metric), "wall", metric), ...o }, metric);

describe("full-height line boring (Blum Process 32's rule, generalised)", () => {
  it("a 775 mm side with no toe kick is Blum's: 22 holes a row, the first 56.5 mm below the top, the last 46.5 mm above the bottom", () => {
    expect(LINE_BORE).toEqual({ bottom: 46.5, top: 56.5 });
    // Open shelves (no hardware in the way), no toe kick, so the box's bottom is the side's end.
    const s = normalize({ ...defaults(true), layout: "shelves", shelves: 1, base: "none", height: 775 * MM, depth: 560 * MM, lineBoring: "full" }, true);
    const p = ok(s, true);
    const t = s.thickness;
    const front = leftHoles(p, t, 2.5).filter((h) => near(h.c[0], 37 * MM)).map((h) => h.c[1]).sort((a, b) => a - b);
    expect(front).toHaveLength(22);
    expect(front[0]).toBeCloseTo(46.5 * MM, 9);
    expect(s.height - front[21]).toBeCloseTo(56.5 * MM, 9);
    expect(front[21] - front[0]).toBeCloseTo(672 * MM, 9);
    front.forEach((z, k) => expect(z).toBeCloseTo((46.5 + 32 * k) * MM, 9));
    // The rear row matches it, hole for hole.
    const rear = leftHoles(p, t, 2.5).filter((h) => !near(h.c[0], 37 * MM));
    expect(rear).toHaveLength(22);
    expect(p.rows.find((r) => /^Shelf pin holes/.test(r[1]))![1]).toMatch(/the full height, the lowest 46\.5 mm above the bottom of the box and none nearer the top than 56\.5 mm \(Blum Process 32's rule\), 32 mm apart: 88$/);
  });

  it("other heights: from 46.5 mm above the bottom of the box (the toe kick's top) up the 32 mm grid, the last at least 56.5 mm below the top", () => {
    for (const metric of [false, true]) {
      for (const height of metric ? [720, 870, 900, 2100].map((v) => v * MM) : [30, 34.5, 42, 84].map((v) => v * IN)) {
        const s = normalize({ ...defaults(metric), layout: "shelves", shelves: 2, height, lineBoring: "full" }, metric);
        const p = ok(s, metric);
        const kick = s.base === "toekick" ? s.toeKick : 0;
        const zs = leftHoles(p, s.thickness, 2.5).filter((h) => near(h.c[0], 37 * MM)).map((h) => h.c[1]).sort((a, b) => a - b);
        expect(zs[0]).toBeCloseTo(kick + 46.5 * MM, 9);
        const top = s.height - zs[zs.length - 1];
        expect(top).toBeGreaterThanOrEqual(56.5 * MM - 1e-9);
        expect(top).toBeLessThan(88.5 * MM);
        zs.forEach((z, k) => expect(z).toBeCloseTo(zs[0] + 32 * MM * k, 9));
      }
    }
  });

  it("skips the hinge plates, the joints and the runner screws, as the pins around a shelf do; every shelf still rests on four pins", () => {
    for (const metric of [false, true]) {
      for (const fastener of ["none", "dowels", "confirmat"] as const) {
        const s = wall(metric, { lineBoring: "full", fastener, height: metric ? 900 * MM : 36 * IN });
        const p = ok(s, metric);
        const t = s.thickness;
        const row = p.rows.find((r) => /^Shelf pin holes/.test(r[1]))![1];
        // Some were left out for the plates (both doors' hinges are on the 37 mm line).
        expect(row).toMatch(/\(\d+ left out where a hinge plate, runner or joint is\)/);
        for (const [side, x] of [["Left side", t], ["Right side", 0]] as const) {
          const all = holesAt(named(p.parts, side)[0], 0, x);
          const pins = all.filter((h) => near(h.r, 2.5 * MM, 1e-5) && near(h.c[0], 37 * MM));
          // Every hole keeps 3 mm of wood to every other.
          for (let i = 0; i < all.length; i++)
            for (let j = i + 1; j < all.length; j++) expect(Math.hypot(all[i].c[0] - all[j].c[0], all[i].c[1] - all[j].c[1]), `${side} holes ${i}, ${j}`).toBeGreaterThanOrEqual(all[i].r + all[j].r + WEB - 1e-6);
          expect(pins.length).toBeGreaterThan(20);
        }
      }
    }
    // A drawer over a door: the pins stay in the door's space, clear of the drawer's runner screws.
    for (const metric of [false, true]) {
      const s = normalize({ ...applyPreset(defaults(metric), "mixed", metric), lineBoring: "full" }, metric);
      const p = ok(s, metric);
      const all = holesAt(named(p.parts, "Left side")[0], 0, s.thickness);
      const door = p.parts.find((x) => /door$/i.test(x.name))!;
      const top = door.copies[0].at[2] + door.blank[2];
      // The holes full height adds to the pins around the shelf are all pins below the door's
      // top: none in the drawer's space, where its runner screws are.
      const key = (h: { c: [number, number] }) => h.c.map((v) => Math.round(v * 1e6)).join(",");
      const before = new Set(holesAt(named(ok({ ...s, lineBoring: "shelves" }, metric).parts, "Left side")[0], 0, s.thickness).map(key));
      const added = all.filter((h) => !before.has(key(h)));
      expect(added.length).toBeGreaterThan(0);
      for (const h of added) {
        expect(h.r).toBeCloseTo(2.5 * MM, 9);
        expect(h.c[1] + h.r + WEB).toBeLessThanOrEqual(top + 1e-9);
      }
      for (let i = 0; i < all.length; i++)
        for (let j = i + 1; j < all.length; j++) expect(Math.hypot(all[i].c[0] - all[j].c[0], all[i].c[1] - all[j].c[1])).toBeGreaterThanOrEqual(all[i].r + all[j].r + WEB - 1e-6);
    }
  });

  it("is off to start, and Around each shelf is the five holes it always was", () => {
    for (const metric of [false, true]) {
      expect(defaults(metric).lineBoring).toBe("shelves");
      const p = ok(wall(metric), metric);
      expect(p.rows.find((r) => /^Shelf pin holes/.test(r[1]))![1]).toMatch(/5 around each shelf/);
    }
  });
});

describe("dowel and Confirmat layout (Häfele's case dowelling)", () => {
  it("37 mm from the front and back edges; 3 up to 18 in, 4 up to 24 in; those between on the 32 mm grid; refused past 24 in", () => {
    expect(DOWEL).toMatchObject({ dia: 8, face: 11, edge: 25, setback: 37, pitch: 32 });
    const at = (d: number) => {
      const r = dowelLayout(d);
      if (typeof r === "string") throw new Error(r);
      return r;
    };
    const check = (d: number, n: number) => {
      const r = at(d);
      expect(r, `${d}`).toHaveLength(n);
      expect(r[0]).toBeCloseTo(37 * MM, 12);
      expect(d - r[n - 1]).toBeCloseTo(37 * MM, 12);
      for (const y of r.slice(1, -1)) expect(Math.abs(((y - 37 * MM) / (32 * MM)) % 1) < 1e-9 || Math.abs(((y - 37 * MM) / (32 * MM)) % 1) > 1 - 1e-9, `${y} on the grid`).toBe(true);
      for (let i = 1; i < n; i++) expect(r[i] - r[i - 1]).toBeGreaterThanOrEqual(11 * MM - 1e-9);
      return r;
    };
    // The boundaries, exactly and just past.
    check(18 * IN, 3);
    check(18 * IN + 0.01 * MM, 4);
    check(24 * IN, 4);
    expect(dowelLayout(24 * IN + 0.01 * MM)).toMatch(/up to 24 in \(609\.6 mm\) deep, and nothing deeper/);
    // The frameless 23 1/4 in box: 37, 197, 389 and 553.55 mm, the middle two the grid points
    // nearest a third and two thirds of the way.
    expect(check(23.25 * IN, 4).map((y) => Math.round(y / MM * 100) / 100)).toEqual([37, 197, 389, 553.55]);
    // A 12 in wall cabinet: 37, 165, 267.8.
    expect(check(12 * IN, 3).map((y) => Math.round(y / MM * 100) / 100)).toEqual([37, 165, 267.8]);
    // The least depth for three: 37 + 32 + 11 (3 mm of wood to the back one's 8 mm) + 37.
    check(117 * MM, 3);
    expect(dowelLayout(116.9 * MM)).toMatch(/at least 3 dowels up to 18 in.*at least 117 mm \(4\.607 in\) deep/);
  });

  it("in a cabinet: the top and bottom of an 18 in deep cabinet take 3 each, 18 in and a millimetre 4, 24 in 4, deeper is refused", () => {
    for (const fastener of ["dowels", "confirmat"] as const) {
      const r = fastener === "dowels" ? 4 : 3.5;
      for (const [depth, n] of [[18 * IN, 3], [18 * IN + 1 * MM, 4], [24 * IN, 4]] as const) {
        const s = normalize({ ...defaults(false), layout: "shelves", depth, fastener }, false);
        const p = ok(s, false);
        // With the back in a groove the top and bottom run to the rear edge: the joint is the depth.
        const holes = leftHoles(p, s.thickness, r);
        expect(holes, `${fastener} ${depth}`).toHaveLength(2 * n);
        const ys = [...new Set(holes.map((h) => Math.round(h.c[0] * 1e6)))].sort((a, b) => a - b).map((v) => v / 1e6);
        expect(ys[0]).toBeCloseTo(37 * MM, 9);
        expect(depth - ys[ys.length - 1]).toBeCloseTo(37 * MM, 9);
        for (const row of p.rows.filter((x) => x[4] === "Jig")) expect(row[1]).toMatch(new RegExp(`: ${n} at `));
      }
      const deep = plan(normalize({ ...defaults(false), layout: "shelves", depth: 24 * IN + 1 * MM, fastener }, false), false);
      expect(deep.error).toMatch(/^The bottom is 610\.6 mm \(24\.039 in\) deep: Häfele's dowel chart gives counts for joints up to 24 in .*Make the cabinet shallower, or use blind dados\.$/);
    }
  });

  it("narrow stretchers are widened to the least that takes three", () => {
    const base = (metric: boolean) => applyPreset(defaults(metric), "base", metric);
    const sideNote = (p: ReturnType<typeof plan>) => p.rows.filter((r) => r[0] === "Stretchers" && /^Widened from/.test(r[1])).map((r) => r[1]);
    for (const fastener of ["dowels", "confirmat"] as const) {
      const p = ok(normalize({ ...base(true), fastener }, true), true);
      expect(named(p.parts, "Front stretcher")[0].blank[1]).toBeCloseTo(117 * MM, 9);
      expect(named(p.parts, "Rear stretcher")[0].blank[1]).toBeCloseTo(117 * MM, 9);
      expect(sideNote(p)).toHaveLength(1);
      expect(sideNote(p)[0]).toMatch(/^Widened from 100 mm .* to 117 mm .*Häfele's 3 /);
      expect(p.rows.find((r) => r[0] === "Front stretcher" && r[4] === "Jig")![1]).toMatch(/3 at 37, 69 and 80 mm from its front edge/);
    }
    // Inches: 4-5/8 in is 117.475 mm; the holes are at 37, 69 and 80.475 mm from the front.
    const ip = ok(normalize({ ...base(false), fastener: "confirmat" }, false), false);
    expect(named(ip.parts, "Front stretcher")[0].blank[1]).toBeCloseTo(4.625 * IN, 9);
    expect(named(ip.parts, "Rear stretcher")[0].blank[1]).toBeCloseTo(4.625 * IN, 9);
    const at = dowelLayout(4.625 * IN);
    expect(Array.isArray(at)).toBe(true);
    (at as number[]).forEach((y, i) => expect(y).toBeCloseTo([0.037, 0.069, 0.080475][i], 9));
    expect(ip.rows.find((r) => r[0] === "Front stretcher" && r[4] === "Jig")![1]).toMatch(/3 at 37, 69 and 80\.5 mm \(1\.457, 2\.717 and 3\.168 in\) from its front edge/);
    // A stretcher already wide enough stays as set, with no note.
    const wide = ok(normalize({ ...base(true), fastener: "dowels", stretcher: 150 * MM }, true), true);
    expect(named(wide.parts, "Front stretcher")[0].blank[1]).toBeCloseTo(150 * MM, 9);
    expect(sideNote(wide)).toEqual([]);
    // Butt joints (no dowels or screws) keep the width as set.
    const butt = ok(normalize({ ...base(true), fastener: "none", dados: false }, true), true);
    expect(named(butt.parts, "Front stretcher")[0].blank[1]).toBeCloseTo(100 * MM, 9);
    expect(sideNote(butt)).toEqual([]);
  });

  it("fixed shelves are joined too, from the shelf's own front and back edges (behind an inset door, too)", () => {
    for (const front of ["overlay", "inset"] as const) {
      const s = wall(false, { fastener: "dowels", shelfType: "fixed", shelves: 1, front, hardware: false });
      const p = ok(s, false);
      const shelf = named(p.parts, "Shelf")[0];
      const ya = shelf.copies[0].at[1];
      const yb = ya + shelf.blank[1];
      const z = shelf.copies[0].at[2] + s.thickness / 2;
      const ys = leftHoles(p, s.thickness, 4).filter((h) => near(h.c[1], z)).map((h) => h.c[0]).sort((a, b) => a - b);
      expect(ys).toHaveLength(3);
      expect(ys[0] - ya).toBeCloseTo(37 * MM, 9);
      expect(yb - ys[2]).toBeCloseTo(37 * MM, 9);
      if (front === "inset") expect(ya).toBeGreaterThan(s.thickness);
      expect(p.rows.some((r) => r[0] === "Shelf 1" && r[4] === "Jig")).toBe(true);
    }
  });
});

describe("dowels and Confirmat screws: what the router drills, what a jig does", () => {
  it("dowels: 8 x 11 mm holes in both sides by CNC, 8 x 25 mm in each rail's ends for a doweling jig; no dados, notches or tongues", () => {
    for (const metric of [false, true]) {
      const s = wall(metric, { fastener: "dowels" });
      expect(s.dados).toBe(false);
      const p = ok(s, metric);
      const t = s.thickness;
      const cnc = p.rows.filter((r) => /^Dowel holes for the/.test(r[1]));
      expect(cnc.map((r) => [r[0], r[2], r[3], r[4]])).toEqual([
        ["Left and right sides", "8 mm", "11 mm", "CNC"],
        ["Left and right sides", "8 mm", "11 mm", "CNC"],
      ]);
      const jig = p.rows.filter((r) => r[4] === "Jig");
      expect(jig.map((r) => [r[0], r[2], r[3]])).toEqual([
        ["Bottom", "8 mm", "25 mm"],
        ["Top", "8 mm", "25 mm"],
      ]);
      const want = metric ? ": 3 at 37, 165 and 263 mm from its front edge" : ": 3 at 37, 165 and 267.8 mm (1.457, 6.496 and 10.543 in) from its front edge";
      for (const r of jig) {
        expect(r[1]).toContain(want);
        expect(r[1]).toMatch(/^Dowel holes in both ends \(the edges against the sides\), for a doweling jig: .*, centred in its thickness \(Häfele's depth for its 8 mm assembly dowel\)$/);
      }
      expect(p.rows.some((r) => r[0] === "Dowels" && r[4] === "Hardware" && /Häfele's case-dowelling drawing/.test(r[1]) && /AWS/.test(r[1]) && /assembly dowel/.test(r[1]))).toBe(true);
      // Holes in both sides, 6 each (3 at the top, 3 at the bottom), in the inner faces only.
      expect(leftHoles(p, t, 4)).toHaveLength(6);
      expect(holesAt(named(p.parts, "Left side")[0], 0, 0).filter((h) => near(h.r, 4 * MM, 1e-5))).toHaveLength(0);
      expect(holesAt(named(p.parts, "Right side")[0], 0, 0).filter((h) => near(h.r, 4 * MM, 1e-5))).toHaveLength(6);
      // The rails carry no holes of their own (the jig's are listed) and no notches: plain boxes the inside width long.
      for (const rail of ["Top", "Bottom"]) {
        const r = named(p.parts, rail)[0];
        expect(r.blank[0]).toBeCloseTo(s.width - 2 * t, 9);
        expect(r.mesh.faces.every((f) => f.length === 1)).toBe(true);
      }
      expect(p.rows.some((r) => /Blind dados|Tongues/.test(r[1]))).toBe(false);
    }
  });

  it("Confirmat: a 7 mm hole through each side by CNC, no countersink; a 5 mm pilot in each rail's ends for a jig, depth left to the screw maker", () => {
    for (const metric of [false, true]) {
      const s = wall(metric, { fastener: "confirmat" });
      const p = ok(s, metric);
      const t = s.thickness;
      // Through: the same holes in both faces of each side, 7 mm.
      const inner = leftHoles(p, t, 3.5);
      const outer = holesAt(named(p.parts, "Left side")[0], 0, 0).filter((h) => near(h.r, 3.5 * MM, 1e-5));
      expect(inner).toHaveLength(6);
      expect(outer.map((h) => h.c.map((v) => Math.round(v * 1e6)))).toEqual(expect.arrayContaining(inner.map((h) => h.c.map((v) => Math.round(v * 1e6)))));
      // No countersink: nothing 10 mm.
      expect(holesAt(named(p.parts, "Left side")[0], 0, 0).filter((h) => near(h.r, 5 * MM, 1e-5))).toEqual([]);
      const cnc = p.rows.filter((r) => /^Confirmat through holes for the/.test(r[1]));
      expect(cnc.map((r) => [r[2], r[3], r[4]])).toEqual([["7 mm", "through", "CNC"], ["7 mm", "through", "CNC"]]);
      const jig = p.rows.filter((r) => r[4] === "Jig");
      expect(jig.map((r) => [r[0], r[2], r[3]])).toEqual([["Bottom", "5 mm", "per the screw maker"], ["Top", "5 mm", "per the screw maker"]]);
      for (const r of jig) expect(r[1]).toMatch(/deep as the screw maker's instructions give \(no maker's pilot depth was found\)$/);
      const hw = p.rows.find((r) => r[0] === "Confirmat screws")!;
      expect(hw[1]).toContain(CONFIRMAT_LAYOUT);
      expect(CONFIRMAT_LAYOUT).toBe("Häfele's dowel layout; no confirmat spacing was found in a maker's document");
      expect(hw[1]).toMatch(/264\.44\.190/);
      expect(hw[1]).toMatch(/none is cut/);
    }
  });

  it("every joint hole keeps 3 mm of wood to the side's edges, its cuts (the back's groove, the toe kick) and every other hole", () => {
    for (const metric of [false, true]) {
      for (const id of ["wall", "tall", "open"]) {
        for (const fastener of ["dowels", "confirmat"] as const) {
          for (const backInset of [undefined, 0]) {
            const s = normalize({ ...applyPreset(defaults(metric), id, metric), fastener, ...(backInset === 0 ? { backInset: 0, nailers: "none" } : {}) }, metric);
            const p = ok(s, metric);
            const t = s.thickness;
            const r = fastener === "dowels" ? 4 * MM : 3.5 * MM;
            const all = holesAt(named(p.parts, "Left side")[0], 0, t);
            const joint = all.filter((h) => near(h.r, r, 1e-5));
            expect(joint.length).toBeGreaterThan(0);
            for (const h of joint) {
              expect(h.c[0] - r).toBeGreaterThanOrEqual(WEB - 1e-9);
              expect(s.depth - h.c[0] - r).toBeGreaterThanOrEqual(WEB - 1e-9);
              // The back's groove (or rabbet) at the rear.
              const groove = s.depth - (backInset === 0 ? 0 : s.nailers !== "none" ? Math.max(s.backInset, t + s.fit) : s.backInset) - s.backThickness - s.fit / 2;
              expect(groove - (h.c[0] + r)).toBeGreaterThanOrEqual(WEB - 1e-9);
              // The toe kick notch.
              if (s.base === "toekick" && h.c[0] - r < s.toeSetback) expect(h.c[1] - r - s.toeKick).toBeGreaterThanOrEqual(WEB - 1e-9);
            }
            for (let i = 0; i < all.length; i++)
              for (let j = i + 1; j < all.length; j++) expect(Math.hypot(all[i].c[0] - all[j].c[0], all[i].c[1] - all[j].c[1])).toBeGreaterThanOrEqual(all[i].r + all[j].r + WEB - 1e-6);
          }
        }
      }
    }
  });

  it("thin stock is refused with the least that keeps 3 mm of wood: 14 mm for dowels, 13 mm for Confirmat holes", () => {
    expect(plan(wall(true, { fastener: "dowels", thickness: 13.9 * MM, backThickness: 6 * MM, backGrooveDepth: 6 * MM }), true).error).toMatch(/^Dowel holes are 8 mm across and 11 mm deep .* at least 14 mm thick/);
    ok(wall(true, { fastener: "dowels", thickness: 14 * MM, backThickness: 6 * MM, backGrooveDepth: 6 * MM, shelfType: "fixed", hardware: false }), true);
    const cf = (thickness: number) => wall(true, { fastener: "confirmat", thickness: thickness * MM, backThickness: 6 * MM, backGrooveDepth: 5 * MM, shelfType: "fixed", hardware: false });
    expect(plan(cf(10.9), true).error).toMatch(/^A Confirmat's 7 mm through hole in the side and 5 mm pilot in the rail are centred in the rail's thickness: .* at least 13 mm thick, for 3 mm of wood each side\. /);
    // 1/2 in (12.7 mm) is one millimetre short: the through hole's wood runs out flush with the side's end.
    const half = validate(cf(12.7), true);
    expect(half).toBe(`A Confirmat's 7 mm through hole in the side and 5 mm pilot in the rail are centred in the rail's thickness: the cabinet stock must be at least 13 mm thick, for 3 mm of wood each side. Use blind dados, or thicker stock.`);
    expect(validate(cf(13), true)).toBeNull();
    ok(cf(13), true);
    // Under Häfele's 18 mm for its assembly dowel: built, with a Check row that says so.
    const p = ok(wall(true, { fastener: "dowels", thickness: 16 * MM, backThickness: 6 * MM, shelfType: "fixed", hardware: false }), true);
    expect(p.rows.find((r) => r[4] === "Check" && r[0] === "Dowels")![1]).toMatch(/"for minimum wood thickness 18 mm"; this stock is 16 mm$/);
    expect(ok(wall(true, { fastener: "dowels" }), true).rows.some((r) => r[0] === "Dowels" && r[4] === "Check")).toBe(false);
  });

  it("with a grooved back, a dowel's rear hole that meets the groove says so: the back's inset is the fix; 12 and 45 mm build", () => {
    expect(plan(wall(true, { fastener: "dowels", backInset: 30 * MM }), true).error).toMatch(/back's inset/);
    ok(wall(true, { fastener: "dowels", backInset: 12 * MM }), true);
    ok(wall(true, { fastener: "dowels", backInset: 45 * MM }), true);
  });

  it("nailers butted between the sides with dowels or Confirmat screws say they are not fastened; with dados or butt joints the note is as it was", () => {
    const nailerNote = (s: Sizes) => ok(s, true).rows.find((r) => r[0] === "Top nailer" || r[0] === "Nailers")![1];
    expect(nailerNote(wall(true, { fastener: "dowels" }))).toMatch(/, butted between the sides: no dowels or Confirmat screws are drilled for them, so fasten them yourself: screw the cabinet/);
    expect(nailerNote(wall(true, { fastener: "confirmat" }))).toMatch(/fasten them yourself: screw the cabinet/);
    expect(nailerNote(wall(true, { fastener: "none", dados: false }))).toMatch(/behind the back: screw the cabinet/);
    expect(nailerNote(wall(true, { fastener: "none", dados: false }))).not.toMatch(/fasten them yourself/);
    expect(nailerNote(wall(true, { fastener: "none", dados: true }))).toMatch(/behind the back, in dados in the sides: screw the cabinet/);
  });

  it("drawers: the runner screws on the 37 mm line, the front dowels' line, keep 3 mm of wood to the joint holes", () => {
    // The runner screws are drilled after the joint holes and checked against them (sideHole);
    // in the starting cabinets they never come that near (a hinge plate cannot: it never sits
    // across a rail), so this pins the outcome: every side hole keeps 3 mm to every other.
    for (const metric of [false, true]) {
      const s = normalize({ ...applyPreset(defaults(metric), "drawers", metric), top: "full", fastener: "dowels" }, metric);
      const p = ok(s, metric);
      const all = holesAt(named(p.parts, "Left side")[0], 0, s.thickness);
      expect(all.filter((h) => near(h.r, 4 * MM, 1e-5))).toHaveLength(8);
      for (let i = 0; i < all.length; i++)
        for (let j = i + 1; j < all.length; j++) expect(Math.hypot(all[i].c[0] - all[j].c[0], all[i].c[1] - all[j].c[1])).toBeGreaterThanOrEqual(all[i].r + all[j].r + WEB - 1e-6);
    }
  });
});

describe("dowels and Confirmat screws: the shopping list, banding, storage, test cuts", () => {
  it("each rail carries its two joints' dowels or Confirmat screws (Häfele's part number for the length)", () => {
    const d = ok(wall(false, { fastener: "dowels" }), false);
    for (const rail of ["Top", "Bottom"]) expect(named(d.parts, rail)[0].bom).toEqual([{ item: "Dowel, 8 x 35 mm or shorter (the holes are 11 mm in the side and 25 mm in the edge, 36 mm together)", qty: 6, unit: "each" }]);
    expect(named(d.parts, "Left side")[0].bom).toBeUndefined();
    for (const [len, sku] of [[50, "264.44.190"], [70, "264.44.194"]] as const) {
      expect(CONFIRMAT.lengths[String(len)].sku).toBe(sku);
      const c = ok(wall(false, { fastener: "confirmat", confirmatLength: len }), false);
      for (const rail of ["Top", "Bottom"]) expect(named(c.parts, rail)[0].bom).toEqual([{ item: `Häfele self-countersinking Confirmat connector, 7 x ${len} mm, pointed tip, Pozi drive size 3, zinc-plated`, sku, qty: 6, unit: "each" }]);
    }
    // 40 mm is not a self-countersinking length: it falls back to 50 when read, and is refused when planned.
    expect(normalize({ ...defaults(false), confirmatLength: 40 }, false).confirmatLength).toBe(50);
    expect(plan({ ...wall(false, { fastener: "confirmat" }), confirmatLength: 40 }, false).error).toMatch(/50 or 70 mm/);
    // A 23 1/4 in base with a full top: 4 a joint, 8 per rail; stretchers widened to take 3.
    const b = ok(normalize({ ...applyPreset(defaults(false), "base", false), fastener: "dowels", stretcher: 5 * IN }, false), false);
    expect(named(b.parts, "Bottom")[0].bom![0].qty).toBe(8);
    expect(named(b.parts, "Front stretcher")[0].bom![0].qty).toBe(6);
    expect(named(b.parts, "Rear stretcher")[0].bom![0].qty).toBe(6);
  });

  it("edge banding: bandPart moves the joint holes with the side's front edge, and the jig rows give the blank's own distances", () => {
    for (const fastener of ["dowels", "confirmat"] as const) {
      for (const premill of [0, 0.5 * MM]) {
        const s = wall(true, { fastener, band: true, bandPremill: premill });
        const p = ok(s, true);
        const side = named(p.parts, "Left side")[0];
        expect(side.offset![1]).toBeCloseTo(1 * MM - premill, 12);
        const r = fastener === "dowels" ? 4 : 3.5;
        const ys = [...new Set(holesAt(side, 0, s.thickness).filter((h) => near(h.r, r * MM, 1e-5)).map((h) => Math.round(h.c[0] * 1e7)))].sort((a, b) => a - b).map((v) => v / 1e7);
        // 37 mm from the finished (banded) edge is 1 mm less, plus any pre-mill, from the blank's.
        expect(ys[0]).toBeCloseTo(37 * MM - (1 * MM - premill), 9);
        // Where it stands in the cabinet is where it was: the copy moved in by the same.
        expect(side.copies[0].at[1] + ys[0]).toBeCloseTo(37 * MM, 9);
        for (const row of p.rows.filter((x) => x[4] === "Jig")) expect(row[1]).toContain(`before banding, from the blank's front edge as cut: ${premill ? "36.5, 164.5 and 262.5" : "36, 164 and 262"} mm`);
      }
    }
    // Unbanded: no such note.
    expect(ok(wall(true, { fastener: "dowels" }), true).rows.filter((x) => x[4] === "Jig").every((r) => !/before banding/.test(r[1]))).toBe(true);
  });

  it("kept in the document: the new settings come back as they went in, and a cabinet that leaves them alone stores nothing for them", () => {
    for (const metric of [false, true]) {
      for (const o of [{ fastener: "dowels" }, { fastener: "confirmat", confirmatLength: 70 }, { lineBoring: "full" }, { fastener: "confirmat", lineBoring: "full" }] as Partial<Sizes>[]) {
        const s = normalize({ ...applyPreset(defaults(metric), "wall", metric), ...o }, metric);
        const packed = pack(s, metric);
        expect(unpack(packed, metric)).toEqual(s);
        for (const [k, v] of Object.entries(o)) expect(packed.d[k]).toEqual(v);
        // Dowels turn the dados off, and that is kept too.
        if (o.fastener) expect(packed.d.dados).toBe(false);
      }
      const plain = pack(applyPreset(defaults(metric), "wall", metric), metric);
      for (const k of ["fastener", "confirmatLength", "lineBoring"]) expect(k in plain.d).toBe(false);
    }
    // Never both: a document that says dados and dowels is read as dowels.
    expect(normalize({ ...defaults(false), dados: true, fastener: "dowels" }, false).dados).toBe(false);
    expect(normalize({ ...defaults(false), fastener: "glue" as never }, false).fastener).toBe("none");
    expect(normalize({ ...defaults(false), lineBoring: "x" as never }, false).lineBoring).toBe("shelves");
  });

  it("test cuts: no dado ladder with dowels or Confirmat, and it says ladders do not apply", () => {
    for (const fastener of ["dowels", "confirmat"] as const) {
      const lad = ladderCoupons(wall(false, { fastener }), false);
      expect(lad.error).toBeNull();
      expect(lad.coupons.map((c) => c.kind)).not.toContain("dado");
      expect(lad.skipped[0]).toBe(`Dado ladder: the carcass is joined with ${fastener === "dowels" ? "dowels" : "Confirmat screws"}, not dados. A ladder proves a dado's clearance; it does not apply to ${fastener === "dowels" ? "dowel holes" : "Confirmat holes"}.`);
    }
  });
});

describe("the defaults are unchanged", () => {
  // Every starting cabinet, in both units, and with each setting the joinery work touches (butt
  // joints, fixed shelves, inset, banding, hardware off), planned as before joinery came: the
  // hash of plan()'s whole result, parts, meshes and rows. Pinned from the commit before.
  const PINNED: Record<string, string> = {
    "in/base/plain": "be480876aff8fbd4",
    "in/base/butt": "b395e0ad281e7c19",
    "in/base/fixed": "bbbdfbc9953c60d6",
    "in/base/inset": "200b4da7d2de74a9",
    "in/base/band": "c2a71c52053db805",
    "in/base/nohw": "6e026a22793e3b6f",
    "in/drawers/plain": "502873ec68884137",
    "in/drawers/butt": "0b901864d2d668e3",
    "in/drawers/fixed": "502873ec68884137",
    "in/drawers/inset": "f9a3b6c6c58a679c",
    "in/drawers/band": "04d9bb798647ee76",
    "in/drawers/nohw": "53f05b315e920a0a",
    "in/sink/plain": "601d8cbf011c2e30",
    "in/sink/butt": "f6f8c1f657176fb9",
    "in/sink/fixed": "601d8cbf011c2e30",
    "in/sink/inset": "64422a9293c76a22",
    "in/sink/band": "267a2ba2b729c9a1",
    "in/sink/nohw": "dc4bf3007c0c5bd2",
    "in/mixed/plain": "b11ca1670ea9fd30",
    "in/mixed/butt": "760fe83781c44c9e",
    "in/mixed/fixed": "38befa165c5a129d",
    "in/mixed/inset": "714bc5ec823ceb56",
    "in/mixed/band": "070b5d114d371a4e",
    "in/mixed/nohw": "5093f19784d4dc28",
    "in/trash/plain": "e04987a9758d873a",
    "in/trash/butt": "6caee4294089eefd",
    "in/trash/fixed": "e04987a9758d873a",
    "in/trash/inset": "3dee8eddc9593574",
    "in/trash/band": "aaaac9c6cf0fa3ba",
    "in/trash/nohw": "5047c9c4b8060801",
    "in/trash-kit/plain": "576491defeff57a4",
    "in/trash-kit/butt": "4b6b6cf4e15dffc0",
    "in/trash-kit/fixed": "576491defeff57a4",
    "in/trash-kit/inset": "a83f81a8f101329a",
    "in/trash-kit/band": "555659854b2e51c8",
    "in/trash-kit/nohw": "fb6b9a2f36acf372",
    "in/wall/plain": "c0459d2ef2d182c1",
    "in/wall/butt": "13cc8412f87444ae",
    "in/wall/fixed": "7678c8f201107cc1",
    "in/wall/inset": "e951a9e7906e92a4",
    "in/wall/band": "ca3fd485b8b7c68e",
    "in/wall/nohw": "7ad36aedeee436c8",
    "in/tall/plain": "0a38339fdbf1690b",
    "in/tall/butt": "b3ab5a5c3f844bfd",
    "in/tall/fixed": "9c2e7975e1dceebc",
    "in/tall/inset": "736a3aff6dedba2d",
    "in/tall/band": "9bf430dd604638ca",
    "in/tall/nohw": "2eefcd41f1de91b9",
    "in/open/plain": "f5b3c56af2387c75",
    "in/open/butt": "2028855ac2fad9ed",
    "in/open/fixed": "97cd55b6d5c7b270",
    "in/open/inset": "f5b3c56af2387c75",
    "in/open/band": "909aeffad3ec3a21",
    "in/open/nohw": "f5b3c56af2387c75",
    "mm/base/plain": "51e7889116063154",
    "mm/base/butt": "f4b823008b87a599",
    "mm/base/fixed": "73328386dd97a94f",
    "mm/base/inset": "f38d263ac6048c84",
    "mm/base/band": "3ed3aa5442dfdcc6",
    "mm/base/nohw": "42b78c1258752c03",
    "mm/drawers/plain": "4281e4c825a98b54",
    "mm/drawers/butt": "34f6af466da1984d",
    "mm/drawers/fixed": "4281e4c825a98b54",
    "mm/drawers/inset": "5f8e33108802b036",
    "mm/drawers/band": "243224427d72c409",
    "mm/drawers/nohw": "4b0f1b83328ee05e",
    "mm/sink/plain": "288d0d664ba5f310",
    "mm/sink/butt": "31b54cdcf80c83ef",
    "mm/sink/fixed": "288d0d664ba5f310",
    "mm/sink/inset": "2fa1f9dbc4aa55ca",
    "mm/sink/band": "a8a3bf2937f9590a",
    "mm/sink/nohw": "ee2535d425514b4b",
    "mm/mixed/plain": "e332217a11d1c621",
    "mm/mixed/butt": "769033dcb0d57290",
    "mm/mixed/fixed": "12809fc34eb44303",
    "mm/mixed/inset": "7a32f753d6ca7f43",
    "mm/mixed/band": "eadcb1b17f1c27e0",
    "mm/mixed/nohw": "4bde28a9eef93e67",
    "mm/trash/plain": "bc4287a625ceee6d",
    "mm/trash/butt": "e842b77f74267f0c",
    "mm/trash/fixed": "bc4287a625ceee6d",
    "mm/trash/inset": "27fe92b124927b97",
    "mm/trash/band": "248818c378f7b779",
    "mm/trash/nohw": "22a4a554f4d12b3f",
    "mm/trash-kit/plain": "c9a489817b412ce6",
    "mm/trash-kit/butt": "d13d02ed80283c77",
    "mm/trash-kit/fixed": "c9a489817b412ce6",
    "mm/trash-kit/inset": "9c2e3b5d5aabf884",
    "mm/trash-kit/band": "b07f5522ace28a39",
    "mm/trash-kit/nohw": "79065dd8ce372b53",
    "mm/wall/plain": "545264db98ffa66e",
    "mm/wall/butt": "a955122fbcc5c145",
    "mm/wall/fixed": "491a0010996adeb0",
    "mm/wall/inset": "2ef79288dd0334e9",
    "mm/wall/band": "4709ce7e000550a1",
    "mm/wall/nohw": "695f25a5a84076bf",
    "mm/tall/plain": "bae72da17f2daf6c",
    "mm/tall/butt": "0ffcdb4f0195b602",
    "mm/tall/fixed": "239867ef836c70df",
    "mm/tall/inset": "d8cd04a1bdcd366f",
    "mm/tall/band": "31bdc7d2651a367d",
    "mm/tall/nohw": "500275ed7eb1ddfd",
    "mm/open/plain": "8d3f40c45b960c71",
    "mm/open/butt": "320b762642da37a1",
    "mm/open/fixed": "f4ad47098984f345",
    "mm/open/inset": "8d3f40c45b960c71",
    "mm/open/band": "c0f36441f3ddb2c0",
    "mm/open/nohw": "8d3f40c45b960c71",
  };
  it("every plan is byte-for-byte what it was", () => {
    const variants: Record<string, Partial<Sizes>> = { plain: {}, butt: { dados: false }, fixed: { shelfType: "fixed" }, inset: { front: "inset" }, band: { band: true }, nohw: { hardware: false } };
    const got: Record<string, string> = {};
    for (const metric of [false, true])
      for (const p of PRESETS.filter((x) => x.id !== "blind")) // the blind corner base is pinned in cabinet-blind.test.ts
        for (const [v, o] of Object.entries(variants)) {
          const s = normalize({ ...applyPreset(defaults(metric), p.id, metric), ...o }, metric);
          got[`${metric ? "mm" : "in"}/${p.id}/${v}`] = createHash("sha256").update(JSON.stringify(plan(s, metric))).digest("hex").slice(0, 16);
        }
    // Re-pinned: the joint clearance default moved (0.015 in / 0.4 mm), the back's groove ends, the
    // nailers' dados and the rail notch moved with it, and the shop sheet gained its outline rows.
    // The nailers' dados and the groove ends (clamped to 3 mm of wood) and the Hand rows moved with the audit fixes.
    // What the cabinets' geometry is now is checked by cabinet-assembly-verify.test.ts.
    // trash-kit (Rev-A-Shelf's bought pull-out) was added with every other plan unchanged.
    expect(got).toEqual(PINNED);
    for (const metric of [false, true]) expect(defaults(metric)).toMatchObject({ dados: true, fastener: "none", lineBoring: "shelves", confirmatLength: 50 });
  });
});

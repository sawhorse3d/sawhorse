import { describe, expect, it } from "vitest";
import { audit } from "../../plugins/cabinet-generator/mesh.js";
import { apply, bareName, BASE_LUMBER, baseDefaults, boxesOf, cncLength, compose, cutRows, edgesOf, floorRow, freeName, IDENTITY, invert, ladderPicture, lineUp, nextName, normalizeBase, placeNext, planBase, rightOf, rigid, rowOf, sawStripDefaults, sections, sleepers, touchesRight, translation, type Cab, type Frame } from "../../plugins/cabinet-generator/row.js";

const IN = 0.0254;
const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
const inches = (v: number) => Math.round((v / IN) * 1000) / 1000;
const cab = (id: number, width: number, world: Frame = IDENTITY, depth = 23.25 * IN, height = 30.5 * IN): Cab => ({ id, name: `Cab ${id}`, width: width * IN, depth, height, world });
/** A cabinet's carcass corners in the model. */
const box = (c: Cab) => {
  const pts = [0, 1].flatMap((i) => [0, 1].flatMap((j) => [0, 1].map((k) => apply(c.world, [i * c.width, j * c.depth, k * c.height]))));
  return [0, 1, 2].map((a) => [r6(Math.min(...pts.map((p) => p[a]))), r6(Math.max(...pts.map((p) => p[a])))]);
};
const turned = (deg: number, at: [number, number, number]): Frame => {
  const c = Math.cos((deg * Math.PI) / 180);
  const s = Math.sin((deg * Math.PI) / 180);
  return { linear: [[c, -s, 0], [s, c, 0], [0, 0, 1]], translation: at };
};

describe("frames", () => {
  it("inverts a turned, moved frame", () => {
    const m = turned(30, [1, 2, 3]);
    const back = compose(invert(m), m);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) expect(back.linear[i][j]).toBeCloseTo(i === j ? 1 : 0, 12);
    for (const v of back.translation) expect(v).toBeCloseTo(0, 12);
  });
});

describe("rows", () => {
  it("places a cabinet against the right and left of another, backs in line, on its floor", () => {
    const a = cab(1, 24, turned(90, [1, 1, 0.1]));
    const r = { ...cab(2, 18), world: placeNext(a, { width: 18 * IN, depth: 23.25 * IN }, "right") };
    expect(touchesRight(a, r)).toBe(true);
    const l = { ...cab(3, 15, IDENTITY, 12 * IN), world: placeNext(a, { width: 15 * IN, depth: 12 * IN }, "left") };
    // A shallower cabinet: its back on the same wall.
    expect(touchesRight(l, a)).toBe(true);
    expect(rowOf([r, a, l], 1).map((c) => c.id)).toEqual([3, 1, 2]);
    expect(rightOf([r, a, l], 3).map((c) => c.id)).toEqual([1, 2]);
  });

  it("turns an inside corner: back on the next wall, side a filler in front of the corner cabinet", () => {
    const a = cab(1, 36);
    const d = 23.25 * IN;
    const right = { ...cab(2, 24), world: placeNext(a, { width: 24 * IN, depth: d }, "cornerRight", 3 * IN) };
    // Back at the row's right end (x = 36), its front facing -x, spanning y from -3 in forward.
    expect(box(right)).toEqual([[r6(36 * IN - d), r6(36 * IN)], [r6(-27 * IN), r6(-3 * IN)], [0, r6(30.5 * IN)]]);
    expect(apply(right.world, [0, -1, 0])[0]).toBeLessThan(36 * IN - d);
    const left = { ...cab(3, 24), world: placeNext(a, { width: 24 * IN, depth: d }, "cornerLeft", 3 * IN) };
    expect(box(left)).toEqual([[0, r6(d)], [r6(-27 * IN), r6(-3 * IN)], [0, r6(30.5 * IN)]]);
    // Going on down the new wall: right of the right corner, left of the left one.
    const next = { ...cab(4, 18), world: placeNext(right, { width: 18 * IN, depth: d }, "right") };
    expect(box(next)[1]).toEqual([r6(-45 * IN), r6(-27 * IN)]);
    expect(rowOf([a, right, next], 2).map((c) => c.id)).toEqual([2, 4]);
  });

  it("a corner counts the new cabinet's own end piece on the side that faces the anchor", () => {
    const a = cab(1, 36);
    const d = 23.25 * IN;
    const piece = (width: number) => ({ kind: "filler" as const, width, label: "Filler" });
    const size = (ends: { left: { kind: "filler"; width: number; label: string }[]; right: { kind: "filler"; width: number; label: string }[] }) => ({ width: 24 * IN, depth: d, ends });
    const none = { left: [], right: [] };
    // The left side faces the anchor (cornerRight): a 3 in left filler stands the cabinet 3 in further out.
    const right = placeNext(a, size(none), "cornerRight", 3 * IN);
    const rightFilled = placeNext(a, size({ left: [piece(3 * IN)], right: [] }), "cornerRight", 3 * IN);
    expect(r6((right.translation[1] - rightFilled.translation[1]) / IN)).toBe(3);
    // The right side faces the anchor (cornerLeft): likewise for a right filler.
    const left = placeNext(a, size(none), "cornerLeft", 3 * IN);
    const leftFilled = placeNext(a, size({ left: [], right: [piece(3 * IN)] }), "cornerLeft", 3 * IN);
    expect(r6((left.translation[1] - leftFilled.translation[1]) / IN)).toBe(3);
    // Nothing on the side that faces the anchor, or no ends at all: the same place as before.
    expect(placeNext(a, size({ left: [piece(3 * IN)], right: [] }), "cornerLeft", 3 * IN).translation).toEqual(left.translation);
    expect(placeNext(a, { width: 24 * IN, depth: d, ends: none }, "cornerRight", 3 * IN).translation).toEqual(right.translation);
  });

  it("does not take cabinets apart, turned, or at another height for a row", () => {
    const a = cab(1, 24);
    expect(touchesRight(a, cab(2, 24, translation([24.1 * IN, 0, 0])))).toBe(false);
    expect(touchesRight(a, cab(2, 24, translation([24 * IN, 0, 0.01])))).toBe(false);
    expect(touchesRight(a, cab(2, 24, turned(1, [24 * IN, 0, 0])))).toBe(false);
    // Wall cabinets of two heights, tops level: a row.
    expect(touchesRight(cab(1, 30, IDENTITY, 12 * IN, 30 * IN), cab(2, 30, translation([30 * IN, 0, 6 * IN]), 12 * IN, 24 * IN))).toBe(true);
  });

  it("lines cabinets up: the longest row stays, the others join it in order", () => {
    const a = cab(1, 24);
    const b = { ...cab(2, 18), world: placeNext(a, { width: 18 * IN, depth: 23.25 * IN }, "right") };
    // Dropped roughly: one past the right end, a little turned; one off to the left, forward.
    const c = cab(3, 36, turned(3, [45 * IN, 1 * IN, 0.02]));
    const d = cab(4, 15, translation([-20 * IN, -2 * IN, 0]));
    const moved = lineUp([c, a, d, b]);
    expect([...moved.keys()].sort()).toEqual([3, 4]);
    const all = [a, b, { ...c, world: moved.get(3)! }, { ...d, world: moved.get(4)! }];
    expect(rowOf(all, 1).map((x) => x.id)).toEqual([4, 1, 2, 3]);
    expect(box(all[2])).toEqual([[r6(42 * IN), r6(78 * IN)], [0, r6(23.25 * IN)], [0, r6(30.5 * IN)]]);
    expect(box(all[3])[0]).toEqual([r6(-15 * IN), 0]);
  });

  it("lines up a selection that is part of a longer row: the whole row stays, the stray joins its end", () => {
    const a = cab(1, 30);
    const b = { ...cab(2, 18), world: placeNext(a, { width: 18 * IN, depth: 23.25 * IN }, "right") };
    // Two inches off the row's end.
    const c = cab(3, 15, translation([50 * IN, 0, 0]));
    // Only the last of the row and the stray are selected; the row is still the one that stays.
    for (const sel of [[b, c], [c, b]]) {
      const moved = lineUp(sel, [a, b, c]);
      expect([...moved.keys()]).toEqual([3]);
      expect(box({ ...c, world: moved.get(3)! })[0]).toEqual([r6(48 * IN), r6(63 * IN)]);
    }
  });
});

describe("base frame", () => {
  const row = (...widths: number[]) => {
    const out: Cab[] = [];
    for (const w of widths) out.push({ ...cab(out.length + 1, w), world: out.length ? placeNext(out[out.length - 1], { width: w * IN, depth: 23.25 * IN }, "right") : IDENTITY });
    return out;
  };
  const b = (o = {}) => normalizeBase({ ...baseDefaults(false), ...o }, false);

  it("breaks ladders at cabinet joints, each no longer than the longest piece", () => {
    expect(sections(0, 78, [24, 42], 47).map((s) => s.map(r6))).toEqual([[0, 42], [42, 78]]);
    // A 60 in cabinet alone is halved.
    expect(sections(0, 60, [], 47)).toEqual([[0, 30], [30, 60]]);
    expect(sections(0, 40, [24], 47)).toEqual([[0, 40]]);
  });

  it("puts sleepers at the ends, under each joint, and no further apart than the spacing", () => {
    const T = 0.75;
    // 0..42 with a joint at 24: ends at 0 and 41.25, joint sleeper at 23.625, one between 0 and 23.625.
    expect(sleepers(0, 42, [24], T, 16).map(r6)).toEqual([0, 11.8125, 23.625, 32.4375, 41.25]);
  });

  it("plans a ladder for each run that fits a 4 x 4 sheet, with dados, and lists its cuts", () => {
    const p = planBase(row(24, 18, 36), b());
    expect(p.error).toBeNull();
    expect(inches(p.length)).toBe(78);
    expect(p.ladders).toBe(2);
    for (const part of p.parts) {
      const a = audit(part.mesh);
      expect(a.problems, part.name).toEqual([]);
    }
    const cuts = cutRows(p.parts).map((r) => [r.name, r.qty, inches(r.length), inches(r.width), inches(r.thickness)]);
    const T = 23 / 32;
    // Sleepers: rails 3 in back from the front, flush at the back, tongues in 1/4 in dados less 0.5 mm.
    const sleeper = inches(23.25 * IN - 3 * IN - 2 * T * IN + 2 * (0.25 * IN - 0.0005));
    expect(cuts).toEqual([
      ["Base back rail", 1, 42, 4, inches(T * IN)],
      ["Base front rail", 1, 42, 4, inches(T * IN)],
      ["Base back rail", 1, 36, 4, inches(T * IN)],
      ["Base front rail", 1, 36, 4, inches(T * IN)],
      ["Base sleeper", p.sleepers, sleeper, 4, inches(T * IN)],
    ]);
    // Every piece fits the 47 in a 4 x 4 sheet leaves inside the trim.
    expect(Math.max(...cuts.map((c) => c[2] as number))).toBeLessThanOrEqual(47);
    // The front rail stands 3 in back from the carcass front; the back rail at the back.
    const front = p.parts.find((x) => x.name === "Base front rail")!;
    expect(front.copies[0].at.map(inches)).toEqual([0, 3, 0]);
    const back = p.parts.find((x) => x.name === "Base back rail")!;
    expect(back.copies[0].at.map(inches)).toEqual([0, inches(23.25 * IN - T * IN), 0]);
  });

  it("sets the frame back at an exposed end, and follows the shallowest cabinet", () => {
    const r = row(24, 24);
    r[1] = { ...r[1], depth: 12 * IN, world: placeNext(r[0], { width: 24 * IN, depth: 12 * IN }, "right") };
    const p = planBase(r, b({ ends: "both", joints: "butt" }));
    expect(p.error).toBeNull();
    expect(inches(p.depth)).toBe(12);
    // In the first cabinet's axes the frame starts at its back less 12 in.
    expect(p.at.map(inches)).toEqual([0, 11.25, 0]);
    const front = p.parts.find((x) => x.name === "Base front rail")!;
    expect(front.copies[0].at.map(inches)[0]).toBe(3);
    expect(inches(front.blank[0])).toBe(42);
    expect(p.notes.some((n) => n[0] === "Depth")).toBe(true);
  });

  it("refuses a frame with no room for sleepers", () => {
    expect(planBase(row(24), b({ setback: 20 * IN })).error).toMatch(/no room/);
  });

  it("lays out each ladder: its extent, its sleepers, the rails' faces", () => {
    const p = planBase(row(24, 18, 36), b());
    const T = (23 / 32) * IN;
    // A (24 + 18): both ends, one centred under the joint at 24, one in each 18-ish gap: 5.
    // B (36, no joint): both ends and two between, at most 16 apart: 4.
    expect(p.layout.ladders.map((l) => [l.tag, inches(l.x0), inches(l.x1), l.sleepers.length])).toEqual([
      ["A", 0, 42, 5],
      ["B", 42, 78, 4],
    ]);
    // Each ladder's end sleepers sit flush with its ends; none further apart than 16 in.
    for (const l of p.layout.ladders) {
      expect(inches(l.sleepers[0] - l.x0)).toBe(0);
      expect(r6((l.x1 - l.sleepers[l.sleepers.length - 1] - T) / IN)).toBe(0);
      for (let i = 1; i < l.sleepers.length; i++) expect(l.sleepers[i] - l.sleepers[i - 1]).toBeLessThanOrEqual(16 * IN + 1e-9);
    }
    expect(p.layout.ladders.reduce((n, l) => n + l.sleepers.length, 0)).toBe(p.sleepers);
    expect(inches(p.layout.front)).toBe(3);
    expect(inches(p.layout.back)).toBe(23.25);
    expect(p.layout.thickness).toBe(T);
    // A sleeper sits centred under the joint between the 24 and the 18.
    expect(p.layout.ladders[0].sleepers.some((x) => Math.abs(x + T / 2 - 24 * IN) < 1e-9)).toBe(true);
  });

  it("gives every part's box for the preview, and a box's 12 edges", () => {
    const p = planBase(row(24), b());
    const boxes = boxesOf(p.parts);
    expect(boxes).toHaveLength(p.parts.reduce((n, x) => n + x.copies.length, 0));
    const front = p.parts.find((x) => x.name === "Base front rail")!;
    expect(boxes[0].min).toEqual(front.copies[0].at);
    expect(boxes[0].max.map((v, k) => r6(v - boxes[0].min[k]))).toEqual(front.blank.map(r6));
    const e = edgesOf({ min: [0, 0, 0], max: [1, 2, 3] });
    expect(e).toHaveLength(12);
    // Each edge runs along one axis, the box's full size on it.
    for (const [a, c] of e) {
      const d = [0, 1, 2].map((k) => Math.abs(c[k] - a[k]));
      expect(d.filter((v) => v > 0)).toHaveLength(1);
      expect([1, 2, 3]).toContain(Math.max(...d));
    }
  });

  it("draws the ladders from above with their lengths, depth and sleeper centres", () => {
    const p = planBase(row(24, 18, 36), b());
    const fmt = (m: number) => String(inches(m));
    const pic = ladderPicture(p.layout, p.length, fmt, 640);
    expect(pic.width).toBe(640);
    expect(pic.height).toBeGreaterThan(100);
    expect(pic.rects.filter((r) => r.kind === "rail")).toHaveLength(4);
    expect(pic.rects.filter((r) => r.kind === "sleeper")).toHaveLength(p.sleepers);
    const texts = pic.texts.map((t) => t.text);
    expect(texts).toContain("A: 42");
    expect(texts).toContain("B: 36");
    // Rail to rail: 23 1/4 less the 3 in setback.
    expect(texts).toContain("20.25");
    // The first sleeper's centre is half a thickness from its ladder's end.
    expect(texts).toContain(String(inches((23 / 32) * IN / 2)));
    // Everything inside the picture.
    for (const r of pic.rects) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(640 + 1e-9);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.y + r.h).toBeLessThanOrEqual(pic.height + 1e-9);
    }
  });

  it("long rails on the track saw: a ladder up to 95 in, sleepers butted", () => {
    expect(normalizeBase({ stock: "saw" }, false).stock).toBe("saw");
    expect(normalizeBase({ stock: "nonsense" as never }, false).stock).toBe("plywood");
    expect(inches(sawStripDefaults(false).maxLength)).toBe(95);
    expect(inches(cncLength(false))).toBe(47);
    expect(sawStripDefaults(true).maxLength).toBeCloseTo(2.42, 9);
    const p = planBase(row(24, 18, 36), b({ stock: "saw", ...sawStripDefaults(false) }));
    expect(p.error).toBeNull();
    // 78 in: one ladder, two 78 in rails, on cabinet plywood (it nests with the carcass).
    expect(p.ladders).toBe(1);
    const rails = cutRows(p.parts).filter((r) => r.name.endsWith("rail"));
    expect(rails.map((r) => [r.qty, inches(r.length)])).toEqual([
      [1, 78],
      [1, 78],
    ]);
    expect(rails.every((r) => r.material === "Cabinet plywood")).toBe(true);
    expect(p.notes.some((n) => n[1].startsWith("Sleepers butt"))).toBe(true);
  });

  it("metric: a 100 mm plinth, 75 mm toe space, 18 mm strips, ladders up to 1190 mm", () => {
    const m = baseDefaults(true);
    expect([m.height, m.setback, m.thickness, m.dadoDepth, m.spacing, m.maxLength].map((v) => Math.round(v * 1e4) / 10)).toEqual([100, 75, 18, 6, 400, 1190]);
    const mm = (w: number): Cab => ({ id: 0, name: "", width: w / 1000, depth: 0.56, height: 0.72, world: IDENTITY });
    const r: Cab[] = [];
    for (const w of [600, 600, 900]) r.push({ ...mm(w), id: r.length + 1, world: r.length ? placeNext(r[r.length - 1], { width: w / 1000, depth: 0.56 }, "right") : IDENTITY });
    const p = planBase(r, normalizeBase(m, true));
    expect(p.error).toBeNull();
    // 2100 mm: broken at the joints into 1200 (two cabinets) would be over 1190: 600, 600, 900.
    expect(p.layout.ladders.map((l) => Math.round((l.x1 - l.x0) * 1000))).toEqual([600, 600, 900]);
    expect(Math.max(...cutRows(p.parts).map((x) => x.length))).toBeLessThanOrEqual(1.19);
  });

  it("lumber: its own material (counted in board feet), sleepers butted", () => {
    const p = planBase(row(24, 18), b({ stock: "lumber", thickness: 1.5 * IN, joints: "butt", maxLength: 96 * IN }));
    expect(p.error).toBeNull();
    expect(p.parts.every((x) => x.material === BASE_LUMBER.name)).toBe(true);
    expect(BASE_LUMBER.name.toLowerCase()).not.toMatch(/ply|mdf|osb/);
    const sleeper = p.parts.find((x) => x.name === "Base sleeper")!;
    // Butted: rail face to rail face, no tongues.
    expect(inches(sleeper.blank[1])).toBe(inches(23.25 * IN - 3 * IN - 2 * 1.5 * IN));
    expect(p.ladders).toBe(1);
  });

  it("a short row with its ends showing: an error, never a throw or sleepers on top of each other", () => {
    // A 6.69 in cabinet with both ends showing planned a ladder 0.69 in long, its two sleepers overlapping.
    const short = planBase(row(6.69), b({ ends: "both" }));
    expect(short.error).toMatch(/setback leaves too short a ladder/);
    expect(short.parts).toEqual([]);
    // A 24 in cabinet set back 12 in at both ends threw ("every size must be positive").
    expect(planBase(row(24), b({ ends: "both", setback: 12 * IN })).error).toMatch(/too short a ladder/);
    // Every narrow single cabinet, every end, every setback: planned properly or refused.
    const B = b();
    for (const w of [3, 4, 5, 6, 6.69, 7, 8, 9, 12])
      for (const sb of [0, 1, 2, 3, 4, 5, 6])
        for (const ends of ["none", "left", "right", "both"] as const) {
          const p = planBase(row(w), b({ ends, setback: sb * IN }));
          if (p.error) continue;
          for (const l of p.layout.ladders) {
            expect(l.x1 - l.x0, `${w} ${sb} ${ends}`).toBeGreaterThanOrEqual(2 * B.thickness + B.fit);
            for (let i = 1; i < l.sleepers.length; i++) expect(l.sleepers[i] - l.sleepers[i - 1]).toBeGreaterThanOrEqual(B.thickness);
          }
        }
  });

  it("a row too long to be a kitchen (a damaged or hostile document) is refused, not planned", () => {
    const t0 = Date.now();
    // 1e300 m planned ladder by ladder ran out of memory.
    expect(planBase([{ ...cab(1, 24), width: 1e300 }], b()).error).toMatch(/too long to plan/);
    expect(planBase([{ ...cab(1, 24), width: 1e4 }], b()).error).toMatch(/too long to plan/);
    // Sleepers a hair apart along an ordinary row: refused too.
    expect(planBase(row(24, 24), b({ thickness: 1e-6, spacing: 3e-6, maxLength: 1, joints: "butt" })).error).toMatch(/too long to plan/);
    expect(Date.now() - t0).toBeLessThan(1000);
    // A long kitchen is not: 40 cabinets, 80 ft.
    const long = planBase(row(...Array.from({ length: 40 }, () => 24)), b());
    expect(long.error).toBeNull();
    expect(long.ladders).toBeGreaterThan(20);
  });
});

describe("names and frames", () => {
  it("the next cabinet's name skips the names in use", () => {
    expect(nextName("Base 1")).toBe("Base 2");
    expect(nextName("Cabinet 1", new Set(["Cabinet 1", "Cabinet 2", "Cabinet 3"]))).toBe("Cabinet 4");
    expect(nextName("Sink base")).toBe("Sink base");
    expect(nextName("Sink base", new Set(["Sink base", "Sink base 2"]))).toBe("Sink base 3");
    expect(nextName("Base 007")).toBe("Base 8");
    // A number past what a double holds still counts up (as a Number it would loop for ever).
    expect(nextName("Cabinet 9007199254740993", new Set(["Cabinet 9007199254740994"]))).toBe("Cabinet 9007199254740995");
    expect(freeName("Base frame 2", new Set(["Base frame 1"]))).toBe("Base frame 2");
    expect(freeName("Base frame 2", new Set(["Base frame 2"]))).toBe("Base frame 3");
  });

  it("a new cabinet's name never starts with another cabinet's run label", () => {
    expect(nextName("A1 · Pantry 29", new Set(["A1 · Pantry 29"]))).toBe("Pantry 30");
    expect(nextName("A1 · Pantry 29", new Set(["A1 · Pantry 29", "B2 · Pantry 30"]))).toBe("Pantry 31");
    expect(nextName("Base 1")).toBe("Base 2");
    const free = freeName("A1 · Pantry 29", new Set(["A1 · Pantry 29"]));
    expect(free).not.toBe("A1 · Pantry 29");
    expect(free.startsWith("A1 · ")).toBe(false);
    expect(bareName("AB12 · Sink base")).toBe("Sink base");
    expect(bareName("Base 1")).toBe("Base 1");
  });

  it("a frame that only turns and moves is rigid; one scaled or mirrored is not", () => {
    expect(rigid(IDENTITY)).toBe(true);
    expect(rigid({ linear: [[0, -1, 0], [1, 0, 0], [0, 0, 1]], translation: [3, 4, 5] })).toBe(true);
    const c = Math.cos(0.3);
    const sn = Math.sin(0.3);
    expect(rigid({ linear: [[c, -sn, 0], [sn, c, 0], [0, 0, 1]], translation: [0, 0, 0] })).toBe(true);
    expect(rigid({ linear: [[2, 0, 0], [0, 2, 0], [0, 0, 2]], translation: [0, 0, 0] })).toBe(false);
    expect(rigid({ linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1.01]], translation: [0, 0, 0] })).toBe(false);
    expect(rigid({ linear: [[-1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 0] })).toBe(false);
  });
});

describe("the part of a row that stands on the floor", () => {
  const SIZE = { base: { top: "stretchers", nailers: "none", height: 0.9 }, upper: { top: "full", nailers: "both", height: 0.762 }, tall: { top: "full", nailers: "both", height: 2.27 } };
  const item = (id: number, sizes: { top: string; nailers: string; height: number }) => ({ id, sizes });

  it("a row of base cabinets is all on the floor, in order", () => {
    const row = [item(1, SIZE.base), item(2, SIZE.base), item(3, SIZE.base)];
    expect(floorRow(row, 2)).toEqual(row);
    expect(floorRow(row, 2)[0]).toBe(row[0]);
    expect(floorRow(row, 2)[2]).toBe(row[2]);
    expect(floorRow(row, 1)).toEqual(row);
  });

  it("the floor part stops at the first upper", () => {
    const row = [item(1, SIZE.base), item(2, SIZE.base), item(3, SIZE.upper), item(4, SIZE.base)];
    expect(floorRow(row, 1).map((c) => c.id)).toEqual([1, 2]);
    expect(floorRow(row, 2).map((c) => c.id)).toEqual([1, 2]);
    expect(floorRow(row, 4).map((c) => c.id)).toEqual([4]);
    expect(floorRow(row, 3)).toEqual([]);
  });

  it("a tall cabinet is not an upper", () => {
    const row = [item(1, SIZE.tall), item(2, SIZE.tall)];
    expect(floorRow(row, 1).map((c) => c.id)).toEqual([1, 2]);
    expect(floorRow(row, 2).map((c) => c.id)).toEqual([1, 2]);
  });

  it("an id that is not in the row gives nothing", () => {
    const row = [item(1, SIZE.base), item(2, SIZE.base)];
    expect(floorRow(row, 9)).toEqual([]);
  });
});

describe("a base frame faced with the project's laminate", () => {
  const MM = 0.001;
  const row = (...widths: number[]) => {
    const out: Cab[] = [];
    for (const w of widths) out.push({ ...cab(out.length + 1, w), world: out.length ? placeNext(out[out.length - 1], { width: w * IN, depth: 23.25 * IN }, "right") : IDENTITY });
    return out;
  };
  const b = (o = {}) => normalizeBase({ ...baseDefaults(false), ...o }, false);
  const facing = { thickness: 0.5 * MM, name: "White" };

  it("is a kept skin choice", () => {
    expect(b({ skin: "facing" }).skin).toBe("facing");
    expect(b({ skin: "marble" }).skin).toBe("none");
  });

  it("makes no plywood part, one note, and the laminate by the metre on each front rail", () => {
    const plain = planBase(row(24, 18, 36), b());
    const p = planBase(row(24, 18, 36), b({ skin: "facing" }), undefined, undefined, facing);
    expect(p.error).toBeNull();
    // The same parts as no skin at all, but for the laminate on the front rails.
    expect(p.parts.map((x) => x.name)).toEqual(plain.parts.map((x) => x.name));
    expect(p.parts.some((x) => x.name === "Toe kick skin")).toBe(false);
    const front = p.parts.filter((x) => x.name === "Base front rail");
    const lengths = p.layout.ladders.map((l) => l.x1 - l.x0);
    const total = lengths.reduce((n, v) => n + v, 0);
    for (const part of front) expect(part.bom).toEqual([{ item: "Edge banding, 0.5 mm, White", qty: Math.ceil(part.blank[0] * 1000 - 1e-6) / 1000, unit: "m" }]);
    expect(front.reduce((n, x) => n + x.copies.length * x.bom![0].qty, 0)).toBeCloseTo(total, 2);
    expect(p.parts.filter((x) => x.name !== "Base front rail").every((x) => !x.bom)).toBe(true);
    const note = p.notes.find((n) => n[0] === "Facing")!;
    expect(note[1]).toMatch(/^Face each front rail with White laminate, 0\.5 mm: \d+ mm x 102 mm\./);
    expect(note[1]).toContain(`${Math.round(total / MM)} mm`);
  });

  it("writes the note in the caller's units", () => {
    const say = (m: number) => `${(m / IN).toFixed(1)} in`;
    const p = planBase(row(24), b({ skin: "facing" }), undefined, undefined, { ...facing, say, thick: () => "0.020 in" });
    expect(p.notes.find((n) => n[0] === "Facing")![1]).toMatch(/^Face each front rail with White laminate, 0\.020 in: 24\.0 in x 4\.0 in\./);
  });

  it("refuses a setback that is not more than the facing, and a facing that is not there", () => {
    expect(planBase(row(24), b({ skin: "facing", setback: 0.4 * MM }), undefined, undefined, facing).error).toMatch(/toe setback must be more than the skin's thickness/);
    expect(planBase(row(24), b({ skin: "facing", setback: 0.5 * MM }), undefined, undefined, facing).error).toMatch(/toe setback must be more than/);
    expect(planBase(row(24), b({ skin: "facing" })).error).toMatch(/no laminate facing/);
    expect(planBase(row(24), b({ skin: "facing" }), undefined, undefined, facing).error).toBeNull();
  });

  it("leaves a frame with another skin or none as before", () => {
    const withSkin = planBase(row(24, 18), b({ skin: "carcass" }), undefined, undefined, facing);
    expect(withSkin.parts.some((x) => x.name === "Toe kick skin")).toBe(true);
    expect(withSkin.parts.every((x) => !x.bom)).toBe(true);
    expect(withSkin.notes.some((n) => n[0] === "Facing")).toBe(false);
  });
});

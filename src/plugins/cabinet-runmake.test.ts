// What fills a run of a kind and a length ("run-offers"), and the cabinets made on it ("make-on-run"): the planning in
// plugins/cabinet-generator/runmake.js. Widths are worked by hand in inches (57 in: one 57, two 28 1/2, three 19; a base cabinet
// takes two doors, the planner's limit being 36 in a door) and heights from the project's own arithmetic (96 in ceiling less a 3 in
// gap is 93 in for a pantry; less a 3.5 in ladder 89.5 in; a 36 in counter less 30 mm less the ladder 31.3189 in).
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, plan, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { projectHeight, readProject, withoutKick } from "../../plugins/cabinet-generator/project.js";
import { pullPatch } from "../../plugins/cabinet-generator/pulls.js";
import { planMake, readMake, readOffers, runOffers } from "../../plugins/cabinet-generator/runmake.js";
import { IDENTITY, type Frame } from "../../plugins/cabinet-generator/row.js";
import { planCabinet } from "../../plugins/cabinet-generator/trim.js";

const IN = 0.0254;
const MM = 0.001;
const inch = (m: number) => Math.round((m / IN) * 1e6) / 1e6;
const HEIGHTS = { ceiling: 96 * IN, ceilingGap: 3 * IN, counter: 36 * IN, counterThickness: 30 * MM, ladder: 3.5 * IN, ladderStock: "plywood", upperBottom: 54 * IN };
const project = (base: "toekick" | "frame" = "toekick") => readProject({ v: 1, stocks: [], base, facing: null, box: null, back: null, heights: HEIGHTS })!;
const draft = defaults(false);
const at = (extra: object = {}) => ({ draft, project: project(), metric: false, others: [], taken: new Set<string>(), ...extra });
const frame = (x: number, z = 0): Frame => ({ linear: IDENTITY.linear.map((r) => [...r]), translation: [x * IN, 0, z * IN] });
const ask = (kind = "base", count = 2, width = 28.5 * IN, extra: object = {}) => ({ kind, count, width, frames: Array.from({ length: count }, (_, i) => frame(i * 28.5)), labels: ["B1", "B2", "B3"].slice(0, count), ...extra });
const thrown = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return (e as Error).message;
  }
  return null;
};

describe("run-offers", () => {
  it("a 57 in base run: one 57 in, two 28 1/2 in and three 19 in cabinets, each the preset's depth and the project's box", () => {
    const o = runOffers({ kind: "base", length: 57 * IN, counts: [1, 2, 3] }, at());
    expect(o.offers.map((x) => x.count)).toEqual([1, 2, 3]);
    expect(o.offers.map((x) => inch(x.width))).toEqual([57, 28.5, 19]);
    expect(o.offers.every((x) => inch(x.depth) === 23.25)).toBe(true);
    // Hand: 36 in - 30 mm = 34.8189 in on a toe-kick project.
    expect(o.offers.every((x) => Math.abs(inch(x.height) - 34.8189) < 1e-4)).toBe(true);
    expect(o.why).toBeUndefined();
  });

  it("a 30 in run takes one, two and three: 30, 15, 10 in", () => {
    const o = runOffers({ kind: "base", length: 30 * IN, counts: [1, 2, 3] }, at());
    expect(o.offers.map((x) => [x.count, inch(x.width)])).toEqual([[1, 30], [2, 15], [3, 10]]);
  });

  it("each kind starts as the panel starts it: wall 12 in deep, tall 93 in on a toe kick and 89.5 in on a ladder", () => {
    const wall = runOffers({ kind: "wall", length: 60 * IN, counts: [2] }, at()).offers[0];
    expect([inch(wall.width), inch(wall.depth)]).toEqual([30, 12]);
    // Hand: ceiling 96 in less the 3 in gap = 93 in, less the 54 in bottom = 39 in.
    expect(inch(wall.height)).toBeCloseTo(39, 6);
    const tall = runOffers({ kind: "tall", length: 24 * IN, counts: [1] }, at()).offers[0];
    expect([inch(tall.width), inch(tall.depth)]).toEqual([24, 23.25]);
    expect(inch(tall.height)).toBeCloseTo(93, 6);
    expect(inch(runOffers({ kind: "tall", length: 24 * IN, counts: [1] }, at({ project: project("frame") })).offers[0].height)).toBeCloseTo(89.5, 6);
    expect(inch(runOffers({ kind: "base", length: 24 * IN, counts: [1] }, at({ project: project("frame") })).offers[0].height)).toBeCloseTo(31.3189, 4);
  });

  it("a width the planner refuses is left out; none works: no offers, and the planner's line for the first", () => {
    const o = runOffers({ kind: "base", length: 3 * IN, counts: [1, 2, 3] }, at());
    expect(o.offers).toEqual([]);
    expect(o.why).toBe(planCabinet({ ...applyPreset(draft, "base", false), width: 3 * IN }, false).error);
    expect(o.why).toMatch(/\S/);
    // 400 in over three is 133 1/3 in, two doors of 66 2/3 in: over the 36 in a door may be wide.
    const long = runOffers({ kind: "base", length: 400 * IN, counts: [1, 2, 3] }, at());
    expect(long.offers).toEqual([]);
    expect(long.why).toContain("sags on its hinges");
  });

  it("changes nothing it was handed", () => {
    const p = project();
    const before = JSON.stringify([draft, p]);
    runOffers({ kind: "base", length: 30 * IN, counts: [1, 2, 3] }, { draft, project: p, metric: false });
    expect(JSON.stringify([draft, p])).toBe(before);
  });

  it("refuses data that is not a question, with one line, and plans nothing", () => {
    const bad: unknown[] = [null, 5, "base", [], { kind: "floor", length: 1, counts: [1] }, { kind: "base", length: 0, counts: [1] }, { kind: "base", length: -1, counts: [1] }, { kind: "base", length: Infinity, counts: [1] }, { kind: "base", length: NaN, counts: [1] }, { kind: "base", length: "5", counts: [1] }, { kind: "base", length: 1, counts: [] }, { kind: "base", length: 1, counts: [0] }, { kind: "base", length: 1, counts: [4] }, { kind: "base", length: 1, counts: [1.5] }, { kind: "base", length: 1, counts: [1, 1] }, { kind: "base", length: 1, counts: [1, 2, 3, 3] }, { kind: "base", length: 1, counts: "123" }, { kind: "base", length: 1 }];
    for (const b of bad) {
      const line = thrown(() => runOffers(b, at()));
      expect(line, JSON.stringify(b)).toMatch(/^[A-Z].*\.$/);
      expect(line).not.toContain("\n");
    }
    expect(readOffers({ kind: "wall", length: 2, counts: [3, 1] })).toEqual({ kind: "wall", length: 2, counts: [1, 3] });
  });
});

describe("make-on-run", () => {
  it("two base cabinets: named by label and free bare name, at the frames given, planned again from kind and width", () => {
    const m = planMake(ask("base", 2), at({ taken: new Set(["A1 · Base 1"]) }));
    // A cabinet "Base 1" stands on run A already: the bare name is taken, so these are Base 2 and Base 3.
    expect(m.made.map((x) => x.name)).toEqual(["B1 · Base 2", "B2 · Base 3"]);
    expect(m.made.map((x) => x.sizes.name)).toEqual(["Base 2", "Base 3"]);
    expect(m.made.map((x) => inch(x.sizes.width))).toEqual([28.5, 28.5]);
    expect(m.made.map((x) => x.frame.translation.map(inch))).toEqual([[0, 0, 0], [28.5, 0, 0]]);
    expect(m.title).toBe("Fill run with 2 cabinets");
    expect(m.ladder).toBe(false);
    expect(m.made.every((x) => !x.planned.error && x.planned.parts.length > 0)).toBe(true);
  });

  it("the ladder is for a base or tall kind on a ladder project, never for uppers", () => {
    expect(planMake(ask("base", 1, 24 * IN), at({ project: project("frame") })).ladder).toBe(true);
    expect(planMake(ask("tall", 1, 24 * IN), at({ project: project("frame") })).ladder).toBe(true);
    expect(planMake(ask("wall", 1, 24 * IN), at({ project: project("frame") })).ladder).toBe(false);
    expect(planMake(ask("base", 1, 24 * IN), at()).ladder).toBe(false);
    expect(planMake(ask("base", 1, 24 * IN), at({ project: null })).ladder).toBe(false);
  });

  it("takes the data's title, clipped, and never a control character", () => {
    expect(planMake(ask("base", 1, 24 * IN, { title: "Fill run B with 1 cabinet" }), at()).title).toBe("Fill run B with 1 cabinet");
    const long = planMake(ask("base", 1, 24 * IN, { title: `${"x".repeat(100)}` }), at()).title;
    expect(long).toBe("x".repeat(60));
    expect(planMake(ask("base", 1, 24 * IN, { title: "a\u0000b\nc" }), at()).title).toBe("a b c");
    expect(planMake(ask("base", 1, 24 * IN, { title: 7 }), at()).title).toBe("Fill run with 1 cabinet");
  });

  it("is, part for part, the cabinet the panel's Generate makes at that width from the same start", () => {
    for (const [kind, preset] of [["base", "base"], ["wall", "wall"], ["tall", "tall"]] as const)
      for (const base of ["toekick", "frame"] as const) {
        const proj = project(base);
        const m = planMake(ask(kind, 2, 28.5 * IN), at({ project: proj }));
        // The panel's way (main.js, picking the preset, then typing the width).
        const started = applyPreset({ ...draft, name: "x" }, preset, false);
        let s: Sizes = proj.base === "frame" ? withoutKick(started) : started;
        s = { ...s, height: projectHeight(proj, kind)! };
        s = { ...s, ...pullPatch(s, proj.pulls ?? null), width: 28.5 * IN };
        for (const x of m.made) {
          const want = { ...s, name: x.sizes.name };
          expect(JSON.stringify(x.sizes), `${kind} ${base}`).toBe(JSON.stringify(want));
          expect(JSON.stringify(x.planned)).toBe(JSON.stringify(planCabinet(want, false)));
          expect(JSON.stringify(plan(x.sizes, false))).toBe(JSON.stringify(plan(want, false)));
        }
      }
  });

  it("never trusts a plan: a width the planner refuses is refused, naming the cabinet", () => {
    expect(thrown(() => planMake(ask("base", 1, 80 * IN), at()))).toMatch(/^B1 · Base 1: A door .* sags on its hinges/);
    expect(thrown(() => planMake(ask("base", 1, 3 * IN), at()))).toMatch(/^B1 · Base 1: /);
  });

  it("refuses a cabinet that would stand in one already in the model, and one that stands in another of the batch", () => {
    const stand = { id: 9, name: "A1 · Base 1", width: 30 * IN, depth: 23.25 * IN, height: 34.5 * IN, world: frame(10) };
    expect(thrown(() => planMake(ask("base", 2), at({ others: [stand] })))).toBe("A1 · Base 1 already stands where Base 1 would go: move it, or delete it first.");
    // Touching is not standing in it: this one ends where the first begins.
    expect(planMake(ask("base", 2), at({ others: [{ ...stand, world: frame(57) }] })).made.length).toBe(2);
    // A wall cabinet over a base one is not in it either (another height).
    expect(planMake(ask("wall", 1, 30 * IN, { frames: [frame(0, 54)] }), at({ others: [{ ...stand, world: frame(0) }] })).made.length).toBe(1);
    const two = ask("base", 2, 28.5 * IN, { frames: [frame(0), frame(10)] });
    expect(thrown(() => planMake(two, at()))).toBe("B1 · Base 1 already stands where Base 2 would go: move it, or delete it first.");
  });

  it("refuses bad data of every kind, with one line, and makes nothing", () => {
    const f = ask("base", 2);
    const turned: Frame = { linear: [[0, -1, 0], [1, 0, 0], [0, 0, 1]], translation: [0, 0, 0] };
    const cases: [string, unknown][] = [
      ["not data", null],
      ["a list", []],
      ["a number", 5],
      ["no kind", { ...f, kind: undefined }],
      ["a kind of floor", { ...f, kind: "floor" }],
      ["a kind of prototype", { ...f, kind: "__proto__" }],
      ["count 0", { ...f, count: 0, frames: [], labels: [] }],
      ["count 4", ask("base", 4)],
      ["count 1.5", { ...f, count: 1.5 }],
      ["count a string", { ...f, count: "2" }],
      ["frames fewer", { ...f, frames: [f.frames[0]] }],
      ["labels fewer", { ...f, labels: ["B1"] }],
      ["frames not a list", { ...f, frames: "x" }],
      ["a label with a dot", { ...f, labels: ["B.1", "B2"] }],
      ["a label of lower case", { ...f, labels: ["b1", "b2"] }],
      ["a label with a name after it", { ...f, labels: ["B1 · Base 1", "B2"] }],
      ["a label twice", { ...f, labels: ["B1", "B1"] }],
      ["a label a number", { ...f, labels: [1, 2] }],
      ["a label too long", { ...f, labels: ["ABC1", "B2"] }],
      ["width 0", { ...f, width: 0 }],
      ["width negative", { ...f, width: -1 }],
      ["width NaN", { ...f, width: NaN }],
      ["width Infinity", { ...f, width: Infinity }],
      ["width a string", { ...f, width: "28" }],
      ["a frame null", { ...f, frames: [null, f.frames[1]] }],
      ["a frame with NaN", { ...f, frames: [{ linear: IDENTITY.linear, translation: [NaN, 0, 0] }, f.frames[1]] }],
      ["a frame with Infinity", { ...f, frames: [{ linear: IDENTITY.linear, translation: [0, Infinity, 0] }, f.frames[1]] }],
      ["a frame with a short row", { ...f, frames: [{ linear: [[1, 0, 0], [0, 1, 0]], translation: [0, 0, 0] }, f.frames[1]] }],
      ["a frame of strings", { ...f, frames: [{ linear: [["1", 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 0] }, f.frames[1]] }],
      ["a frame scaled", { ...f, frames: [{ linear: [[2, 0, 0], [0, 2, 0], [0, 0, 2]], translation: [0, 0, 0] }, f.frames[1]] }],
      ["a frame mirrored", { ...f, frames: [{ linear: [[-1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 0] }, f.frames[1]] }],
      ["a frame sheared", { ...f, frames: [{ linear: [[1, 0.2, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 0] }, f.frames[1]] }],
      ["a frame tipped over", { ...f, frames: [{ linear: [[1, 0, 0], [0, 0, -1], [0, 1, 0]], translation: [0, 0, 0] }, f.frames[1]] }],
      ["a frame upside down", { ...f, frames: [{ linear: [[1, 0, 0], [0, -1, 0], [0, 0, -1]], translation: [0, 0, 0] }, f.frames[1]] }],
      ["a frame flat", { ...f, frames: [{ linear: [[0, 0, 0], [0, 0, 0], [0, 0, 0]], translation: [0, 0, 0] }, f.frames[1]] }],
    ];
    for (const [what, data] of cases) {
      const line = thrown(() => planMake(data, at()));
      expect(line, what).toMatch(/^[A-Z].*\.$/);
      expect(line, what).not.toContain("\n");
    }
    // A frame turned a quarter turn is a frame of a run on another wall: fine.
    expect(planMake({ ...f, frames: [{ linear: turned.linear, translation: [0, 0, 0] }, f.frames[1]] }, at()).made.length).toBe(2);
    expect(readMake(f).labels).toEqual(["B1", "B2"]);
  });

  it("changes nothing it was handed, and the frames it returns are copies", () => {
    const data = ask("base", 2);
    const copy = JSON.stringify(data);
    const m = planMake(data, at());
    expect(JSON.stringify(data)).toBe(copy);
    expect(m.made[0].frame).not.toBe(data.frames[0]);
  });
});

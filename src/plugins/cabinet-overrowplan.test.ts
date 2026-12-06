// "Uppers over it" / "Base under it": what the button makes for a row, and the lines that refuse. The numbers are worked by hand
// in inches (a 96 in ceiling with a 3 in gap: uppers to 93 in; from 54 in: 39 in high; a 36 in counter less 30 mm: a base box of
// 34.8189 in, 31.3189 in over a 3.5 in ladder) and again in the test's own arithmetic. main.js cannot run here: it makes what
// overRowOffer returns, in one batch.
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, plan, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { overRowOffer, startedOver, type Offer, type Standing } from "../../plugins/cabinet-generator/overrowplan.js";
import { heightsOf, projectHeight, readProject, withoutKick } from "../../plugins/cabinet-generator/project.js";
import { pullPatch } from "../../plugins/cabinet-generator/pulls.js";
import { IDENTITY, type Frame } from "../../plugins/cabinet-generator/row.js";
import { planCabinet } from "../../plugins/cabinet-generator/trim.js";

const IN = 0.0254;
const MM = 0.001;
const inch = (m: number) => Math.round((m / IN) * 1e6) / 1e6;
const say = (m: number) => `${inch(m)} in`;
// Counter 36 in less 30 mm; a 3.5 in ladder; uppers from 54 in; ceiling 96 in less a 3 in gap.
const HEIGHTS = { ceiling: 96 * IN, ceilingGap: 3 * IN, counter: 36 * IN, counterThickness: 30 * MM, ladder: 3.5 * IN, ladderStock: "plywood", upperBottom: 54 * IN };
const project = (base: "toekick" | "frame" = "toekick", extra: object = {}) => readProject({ v: 1, stocks: [], base, facing: null, box: null, back: null, heights: HEIGHTS, ...extra })!;
const draft = defaults(false);

/** A cabinet of the row standing at `x` inches along red, its back at y = depth, as the row finds it. */
function stand(id: number, name: string, preset: string, x: number, w: number, over: Partial<Sizes> = {}, world?: Frame): Standing {
  const sizes = { ...applyPreset(draft, preset, false), name, width: w * IN, ...over };
  return { id, name, width: sizes.width, depth: sizes.depth, height: sizes.height, sizes, world: world ?? { linear: IDENTITY.linear, translation: [x * IN, 0, 0] } };
}
const row3 = () => [stand(1, "Base 1", "base", 0, 24), stand(2, "Drawer base 2", "drawers", 24, 18), stand(3, "Sink base 3", "sink", 42, 30)];
/** The offer, which must be one that makes cabinets. */
function good(o: Offer | null) {
  if (!o || o.error !== undefined) throw new Error(o?.error ?? "no offer");
  return o;
}
const offer = (row: Standing[], more: object = {}) => overRowOffer({ row, others: row, project: project(), draft, metric: false, taken: new Set(row.map((c) => c.name)), say, ...more });

describe("uppers over a row of base cabinets", () => {
  it("three bases make three wall cabinets of the same widths, 39 in high from 54 in, 12 in deep, backs on the row's back", () => {
    const o = good(offer(row3()));
    expect(o.mode).toBe("uppers");
    expect(o.made.map((m) => inch(m.sizes.width))).toEqual([24, 18, 30]);
    // Hand: upper top 96 - 3 = 93 in; bottom 54 in; so 39 in high. The wall preset is 12 in deep, a starting value.
    for (const m of o.made) {
      expect(inch(m.sizes.height)).toBe(39);
      expect(inch(m.sizes.depth)).toBe(12);
    }
    // Hand: the bases' backs are at y = 23.25 in (their depth); a 12 in upper's front is at 11.25 in; its left at the base's.
    expect(o.made.map((m) => m.frame.translation.map(inch))).toEqual([[0, 11.25, 54], [24, 11.25, 54], [42, 11.25, 54]]);
    // Its own arithmetic from the same inputs.
    const top = HEIGHTS.ceiling - HEIGHTS.ceilingGap;
    expect(o.made[0].sizes.height).toBeCloseTo(top - HEIGHTS.upperBottom, 12);
    expect(o.made[0].sizes.height).toBeCloseTo(heightsOf(HEIGHTS as never, "toekick").upperHeight, 12);
    expect(o.made.map((m) => m.sizes.name)).toEqual(["Wall 1", "Wall 2", "Wall 3"]);
    expect(o.line).toBe("Uppers over this row: 72 in, 12 in deep, 39 in high, from 54 in.");
    expect(o.done).toBe("Made 3 uppers over the row.");
    expect(o.made.every((m) => !m.planned.error)).toBe(true);
  });

  it("takes the next free numbers, and the typed depth", () => {
    const row = row3();
    const o = good(offer(row, { taken: new Set([...row.map((c) => c.name), "Wall 1", "Wall 3"]), depths: { uppers: 15 * IN } }));
    expect(o.made.map((m) => m.sizes.name)).toEqual(["Wall 2", "Wall 4", "Wall 5"]);
    expect(o.made.map((m) => inch(m.sizes.depth))).toEqual([15, 15, 15]);
    expect(o.made[0].frame.translation.map(inch)).toEqual([0, 8.25, 54]);
  });

  it("a pantry in the row is named and left out; its span stays open", () => {
    const row = [stand(1, "Base 1", "base", 0, 24), stand(2, "Pantry 2", "tall", 24, 24), stand(3, "Base 3", "base", 48, 24)];
    const o = good(offer(row, { others: row }));
    expect(o.made.map((m) => [inch(m.frame.translation[0]), inch(m.sizes.width)])).toEqual([[0, 24], [48, 24]]);
    expect(o.line).toContain("Pantry 2 reaches the uppers: it is left out.");
  });

  it("is the same cabinet as the panel makes from the same sizes: the same plan, byte for byte", () => {
    const frame = project("frame");
    for (const proj of [project(), frame]) {
      const o = good(offer([stand(1, "Base 1", "base", 0, 24)], { project: proj }));
      // The panel's way (main.js, picking the preset, then typing the width and depth).
      const started = applyPreset({ ...draft, name: "Wall 1" }, "wall", false);
      let s: Sizes = proj.base === "frame" ? withoutKick(started) : started;
      s = { ...s, height: projectHeight(proj, "wall")! };
      s = { ...s, ...pullPatch(s, proj.pulls ?? null), name: "Wall 1", width: 24 * IN, depth: 12 * IN };
      expect(JSON.stringify(planCabinet(o.made[0].sizes, false))).toBe(JSON.stringify(planCabinet(s, false)));
      expect(JSON.stringify(o.made[0].sizes)).toBe(JSON.stringify(s));
      expect(JSON.stringify(plan(o.made[0].sizes, false))).toBe(JSON.stringify(plan(s, false)));
    }
  });

  it("takes the project's pulls for a wall door, as a new cabinet would", () => {
    const pulls = { hole: 4 * MM, base: { type: "vertical", spacing: 128 * MM, end: 50 * MM, edge: 30 * MM }, wall: { type: "vertical", spacing: 96 * MM, end: 60 * MM, edge: 25 * MM }, tall: { type: "vertical", spacing: 128 * MM, end: 50 * MM, edge: 30 * MM }, drawer: { type: "center", spacing: 128 * MM, fromTop: 30 * MM, twoAt: 0.6 }, saved: [] };
    const o = good(offer([stand(1, "Base 1", "base", 0, 24)], { project: project("toekick", { pulls }) }));
    expect(o.made[0].sizes.doorPullSpacing).toBeCloseTo(96 * MM, 12);
    expect(o.made[0].sizes.doorPullEdge).toBeCloseTo(25 * MM, 12);
  });
});

describe("base cabinets under a row of uppers", () => {
  const walls = () => [stand(1, "Wall 1", "wall", 0, 30, { height: 39 * IN }), stand(2, "Wall 2", "wall", 30, 24, { height: 39 * IN })];
  const hung = (rows: Standing[]) => rows.map((c) => ({ ...c, world: { ...c.world, translation: [c.world.translation[0], 11.25 * IN, 54 * IN] as [number, number, number] } }));

  it("one base cabinet per upper, the same width, on the floor, its back on the uppers' back", () => {
    const row = hung(walls());
    const o = good(overRowOffer({ row, others: row, project: project(), draft, metric: false, taken: new Set(["Wall 1", "Wall 2"]), say }));
    expect(o.mode).toBe("base");
    expect(o.made.map((m) => inch(m.sizes.width))).toEqual([30, 24]);
    // Hand: the counter 36 in less 30 mm is 34.8189 in: a toe-kick project's base box. The uppers' backs are at 11.25 + 12 = 23.25 in;
    // the preset's 23.25 in deep base has its front at 0.
    for (const m of o.made) expect(inch(m.sizes.height)).toBeCloseTo(34.8189, 4);
    expect(o.made.map((m) => m.frame.translation.map((v) => inch(v) + 0))).toEqual([[0, 0, 0], [30, 0, 0]]);
    expect(o.made.map((m) => m.sizes.name)).toEqual(["Base 1", "Base 2"]);
    expect(o.line).toContain("A ladder base is made from the Rows panel as for any row.");
    expect(o.done).toBe("Made 2 base cabinets under the row.");
  });

  it("under a ladder-base project the cabinet has no toe kick and its box is the project's base box", () => {
    const row = hung(walls());
    const o = good(overRowOffer({ row, others: row, project: project("frame"), draft, metric: false, taken: new Set(), say }));
    expect(o.made[0].sizes.base).toBe("none");
    // Hand: 36 in - 30 mm - 3.5 in = 31.3189 in.
    expect(inch(o.made[0].sizes.height)).toBeCloseTo(31.3189, 4);
  });
});

describe("what is refused, in one line, before anything is made", () => {
  it("no project heights", () => {
    const o = offer(row3(), { project: readProject({ v: 1, stocks: [], base: "toekick" }) });
    expect(o).toEqual({ mode: "uppers", error: "Set the heights in Project setup first." });
    expect(offer(row3(), { project: null })).toEqual({ mode: "uppers", error: "Set the heights in Project setup first." });
  });
  it("a row turned off the room's axes", () => {
    const c = Math.SQRT1_2;
    const turned: Frame = { linear: [[c, c, 0], [-c, c, 0], [0, 0, 1]], translation: [0, 0, 0] };
    expect(offer([stand(1, "Base 1", "base", 0, 24, {}, turned)])).toEqual({ mode: "uppers", error: "This row is turned off the room's axes: set it square in Room layout first." });
  });
  it("a row of only tall cabinets has no offer; a mixed row is refused", () => {
    expect(offer([stand(1, "Pantry 1", "tall", 0, 24)])).toBeNull();
    const o = offer([stand(1, "Base 1", "base", 0, 24), stand(2, "Wall 2", "wall", 24, 24, {}, { linear: IDENTITY.linear, translation: [24 * IN, 0, 0] })]);
    expect(o?.error).toBe("This row has base and wall cabinets together: select a row of one kind.");
  });
  it("a depth of nothing, a cabinet the planner refuses, and a cabinet already there", () => {
    expect(offer(row3(), { depths: { uppers: 0 } })?.error).toBe("Type a depth more than 0.");
    // A 300 in wall cabinet the planner will not take: its line names the cabinet and what it says.
    const wide = offer([stand(1, "Base 1", "base", 0, 300)]);
    expect(wide?.error).toMatch(/^Wall 1 \(300 in over Base 1\): /);
    const row = row3();
    const there = stand(9, "Wall 9", "wall", 0, 24, {}, { linear: IDENTITY.linear, translation: [0, 11.25 * IN, 54 * IN] });
    expect(offer(row, { others: [...row, there] })?.error).toBe("Wall 9 already stands where Wall 1 would go: move it, or delete it first.");
    // Not touching: one at the far end of the row's wall, or above the new one.
    const far = stand(9, "Wall 9", "wall", 100, 24, {}, { linear: IDENTITY.linear, translation: [100 * IN, 11.25 * IN, 54 * IN] });
    expect(offer(row, { others: [...row, far] })?.error).toBeUndefined();
  });
});

describe("nothing changes for a cabinet that does not use it", () => {
  it("the offer reads its inputs and changes none; the same inputs give the same offer", () => {
    const row = row3();
    const before = JSON.stringify([row, draft, project()]);
    const a = JSON.stringify(offer(row));
    expect(JSON.stringify([row, draft, project()])).toBe(before);
    expect(JSON.stringify(offer(row))).toBe(a);
  });
  it("a new cabinet from the panel is what it was: startedOver adds no key and takes none", () => {
    const o = startedOver(draft, "wall", project(), false, "Wall 1", 24 * IN, null);
    expect(Object.keys(o).sort()).toEqual(Object.keys({ ...applyPreset(draft, "wall", false), ...pullPatch(applyPreset(draft, "wall", false), null) }).sort());
  });
});

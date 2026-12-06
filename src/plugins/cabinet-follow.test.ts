// A transform the person commits carries the base frames under the cabinets it moves
// (plugins/cabinet-generator/follow.js). The numbers here are worked out by hand, not with the
// plugin's own compose: a rotation of t degrees about z is [[c, -s, 0], [s, c, 0], [0, 0, 1]].
import { describe, expect, it } from "vitest";
import { afterWorld, planFollow, standsOn } from "../../plugins/cabinet-generator/follow.js";
import { baseDefaults, planBase } from "../../plugins/cabinet-generator/row.js";

type V = [number, number, number];
type M = { linear: number[][]; translation: V };
const ID: M = { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 0] };
const move = (t: V): M => ({ linear: ID.linear, translation: t });
/** Rotation about z by `deg` (counter-clockwise seen from +z), then translation `t`. */
const turnZ = (deg: number, t: V): M => {
  const c = Math.cos((deg * Math.PI) / 180);
  const s = Math.sin((deg * Math.PI) / 180);
  return { linear: [[c, -s, 0], [s, c, 0], [0, 0, 1]], translation: t };
};
const W = 0.6; // a cabinet's width
const D = 0.6; // depth (the box)
const H = 0.1; // the frame's height above the floor

/** A cabinet of ours at x, standing on a frame at z = H (parent and frame offset the identity). */
function cab(id: number, x: number, name = `Cab ${id}`, at: V = [x, 0, H]) {
  const node = { id, name, kind: "instance", parent: null, transform: move(at) };
  return { id, name, width: W, depth: D, height: 0.9, world: move(at), parent: ID, frame: ID, node, sizes: {} as { base?: string }, owner: id } as unknown as Parameters<typeof planFollow>[0]["cabs"][number];
}
/** A frame of ours, its box from x 0 to `length`, depth D, height H. */
function frame(id: number, length: number, at: V = [0, 0, 0], name = `Base frame ${id}`) {
  const node = { id, name, kind: "instance", parent: null, transform: move(at) };
  return { id, node, sizes: { height: H }, world: move(at), parent: ID, frame: ID, kept: { length, depth: D } } as unknown as Parameters<typeof planFollow>[0]["bases"][number];
}
const near = (a: readonly number[], b: readonly number[]) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);

describe("a frame under cabinets that all moved goes with them", () => {
  it("turned about z and moved: the frame and each cabinet land where the same transform puts them", () => {
    const X = turnZ(30, [5, -2, 0.3]);
    const f = frame(1, 1.2);
    const c1 = cab(2, 0);
    const c2 = cab(3, W);
    const plan = planFollow({ cabs: [c1, c2], bases: [f], moved: new Set([2, 3]), xform: X });
    expect(plan.refused).toBeNull();
    expect(plan.translate).toEqual([1]);
    expect(plan.rebuild).toEqual([]);
    // The frame's origin: the transform's translation (its origin was at 0).
    const fa = afterWorld(f, X);
    expect(near(fa.translation as number[], [5, -2, 0.3])).toBe(true);
    // Cabinet 2 was at (0, 0, H): R (0, 0, H) + t, with R the z turn of 30 degrees.
    const c = Math.cos(Math.PI / 6);
    const s = Math.sin(Math.PI / 6);
    const expect1 = [5, -2, 0.3 + H];
    expect(near(afterWorld(c1, X).translation as number[], expect1)).toBe(true);
    // Cabinet 3 was at (W, 0, H): (c W, s W, H) + t.
    expect(near(afterWorld(c2, X).translation as number[], [c * W + 5, s * W - 2, 0.3 + H])).toBe(true);
    // The relation holds: each cabinet still stands on the frame it moved with.
    const at = (x: typeof c1) => ({ ...x, world: afterWorld(x, X) }) as typeof x;
    expect(standsOn({ ...f, world: fa } as never, at(c1))).toBe(true);
    expect(standsOn({ ...f, world: fa } as never, at(c2))).toBe(true);
  });

  it("a frame the person moved itself is not followed (nor refit)", () => {
    const f = frame(1, 1.2);
    const c1 = cab(2, 0);
    const plan = planFollow({ cabs: [c1], bases: [f], moved: new Set([1]), xform: move([0, 1, 0]) });
    expect(plan).toEqual({ refused: null, translate: [], rebuild: [] });
  });

  it("nothing moved, nothing to do", () => {
    const plan = planFollow({ cabs: [cab(2, 0)], bases: [frame(1, 0.6)], moved: new Set(), xform: move([1, 0, 0]) });
    expect(plan).toEqual({ refused: null, translate: [], rebuild: [] });
  });
});

describe("a frame under cabinets that did not all move is refit to what is left", () => {
  it("the middle cabinet leaves: the frame splits into two rows, and the cabinet gets a frame of its own", () => {
    const f = frame(1, 1.8);
    const c1 = cab(2, 0);
    const c2 = cab(3, W);
    const c3 = cab(4, 2 * W);
    // The middle one is taken 0.8 m out in y: off the frame.
    const plan = planFollow({ cabs: [c1, c2, c3], bases: [f], moved: new Set([3]), xform: move([0, 0.8, 0]) });
    expect(plan.translate).toEqual([]);
    const rows = plan.rebuild.map((r) => ({ ids: r.cabs.map((c) => c.id), old: r.old?.base.id ?? null }));
    // Sorted: the two survivors' rows (old frame 1) and the moved cabinet's own (no old frame).
    expect(rows.sort((a, b) => a.ids[0] - b.ids[0])).toEqual([
      { ids: [2], old: 1 },
      { ids: [3], old: null },
      { ids: [4], old: 1 },
    ]);
  });

  it("refit lengths: a row is as long as its cabinets (their widths added, with no gap)", () => {
    const f = frame(1, 1.8);
    const c1 = cab(2, 0);
    const c3 = cab(4, 2 * W);
    const plan = planFollow({ cabs: [c1, cab(3, W), c3], bases: [f], moved: new Set([3]), xform: move([0, 0.8, 0]) });
    const b = baseDefaults(true);
    const lengths = plan.rebuild.filter((r) => r.old).map((r) => planBase(r.cabs as never, b).length);
    // Each survivor stands alone: its own width, 0.6 m by hand.
    expect(lengths).toEqual([W, W]);
  });

  it("the cabinet at the end leaves: the frame shortens to the cabinets still on it", () => {
    const f = frame(1, 1.2);
    const c1 = cab(2, 0);
    const c2 = cab(3, W);
    const plan = planFollow({ cabs: [c1, c2], bases: [f], moved: new Set([3]), xform: move([0, 0.8, 0]) });
    const old = plan.rebuild.filter((r) => r.old);
    expect(old.map((r) => r.cabs.map((c) => c.id))).toEqual([[2]]);
    expect(planBase(old[0].cabs as never, baseDefaults(true)).length).toBe(W);
  });

  it("a moved cabinet that slides 0.1 m along the run leaves a gap: the frame is refit, in two rows", () => {
    const f = frame(1, 1.2);
    const c1 = cab(2, 0);
    const c2 = cab(3, W);
    const plan = planFollow({ cabs: [c1, c2], bases: [f], moved: new Set([3]), xform: move([0.1, 0, 0]) });
    expect(plan.rebuild.map((r) => r.cabs.map((c) => c.id)).sort()).toEqual([[2], [3]]);
    expect(plan.rebuild.every((r) => r.old?.base.id === 1)).toBe(true);
  });

  it("a moved cabinet that slides flush against its neighbour stays one row", () => {
    const f = frame(1, 1.2);
    const c1 = cab(2, 0);
    const c2 = cab(3, W);
    const plan = planFollow({ cabs: [c1, c2], bases: [f], moved: new Set([3]), xform: move([0, 0, 0]) });
    expect(plan).toEqual({ refused: null, translate: [], rebuild: [] });
  });

  it("a toe kick the refit would have to cut is refused, with one line", () => {
    const f = frame(1, 1.2);
    const c1 = cab(2, 0);
    const c2 = cab(3, W);
    c2.sizes = { base: "toekick" };
    const plan = planFollow({ cabs: [c1, c2], bases: [f], moved: new Set([3]), xform: move([0, 0.8, 0]) });
    expect(plan.refused).toMatch(/toe kick/);
  });
});

describe("a moved cabinet that lands flush with a frame joins it, else gets its own frame", () => {
  it("landed flush at the frame's right end: the frame is refit to both (the length is the two widths)", () => {
    const f = frame(1, W);
    const c1 = cab(2, 0);
    // The second cabinet starts 3 m away and is moved to x = W: flush with the frame's right end.
    const c2 = cab(3, 3, "Cab 3", [3, 0, H]);
    const plan = planFollow({ cabs: [c1, c2], bases: [f], moved: new Set([3]), xform: move([W - 3, 0, 0]) });
    expect(plan.refused).toBeNull();
    expect(plan.translate).toEqual([]);
    expect(plan.rebuild.map((r) => r.cabs.map((c) => c.id))).toEqual([[2, 3]]);
    expect(plan.rebuild[0].old?.base.id).toBe(1);
    expect(planBase(plan.rebuild[0].cabs as never, baseDefaults(true)).length).toBeCloseTo(2 * W, 9);
  });

  it("landed somewhere else: its own frame, for it alone", () => {
    const f = frame(1, W);
    const c1 = cab(2, 0);
    const c2 = cab(3, 3, "Cab 3", [3, 0, 0]);
    // Moved onto the floor a metre along, not flush with any frame.
    const plan = planFollow({ cabs: [c1, c2], bases: [f], moved: new Set([3]), xform: move([-2, 1, 0]) });
    expect(plan.rebuild).toHaveLength(1);
    expect(plan.rebuild[0].old).toBeNull();
    expect(plan.rebuild[0].cabs.map((c) => c.id)).toEqual([3]);
    expect(planBase(plan.rebuild[0].cabs as never, baseDefaults(true)).length).toBe(W);
  });
});

describe("only a rigid transform is carried", () => {
  it("a scale of a cabinet with its frame is refused, with one line", () => {
    const f = frame(1, 1.2);
    const scale: M = { linear: [[2, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 0] };
    const plan = planFollow({ cabs: [cab(2, 0), cab(3, W)], bases: [f], moved: new Set([2, 3]), xform: scale });
    expect(plan.refused).toMatch(/scaled or mirrored/);
  });
});

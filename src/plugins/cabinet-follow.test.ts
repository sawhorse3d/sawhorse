// A transform the person commits carries the base frames under the cabinets it moves
// (plugins/cabinet-generator/follow.js). The numbers here are worked out by hand, not with the
// plugin's own compose: a rotation of t degrees about z is [[c, -s, 0], [s, c, 0], [0, 0, 1]].
import { describe, expect, it } from "vitest";
import { afterWorld, followXform, offFloor, planFollow, SEAT, SEAT_TURN, standsOn } from "../../plugins/cabinet-generator/follow.js";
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

// Placement tolerances (follow.js SEAT, SEAT_TURN): a cabinet set down by hand is rarely on its frame
// to the half millimetre the cut geometry keeps. The owner's trash cabinet sat 32 mm above its frame's
// record after a Mate had carried a click's height; a frame must still go with its cabinet when the
// cabinet is a little off its seat, and be left behind only when it clearly stands elsewhere.
describe("a cabinet a little off its seat still stands on its frame", () => {
  const f = frame(1, W);
  it("1/8 in is the seat: 2 mm above the top stands, 4 mm does not (3.175 mm by hand)", () => {
    expect(SEAT).toBeCloseTo(0.003175, 12);
    expect(standsOn(f as never, cab(2, 0, "Cab 2", [0, 0, H + 0.002]))).toBe(true);
    expect(standsOn(f as never, cab(2, 0, "Cab 2", [0, 0, H - 0.002]))).toBe(true);
    expect(standsOn(f as never, cab(2, 0, "Cab 2", [0, 0, H + 0.004]))).toBe(false);
    expect(standsOn(f as never, cab(2, 0, "Cab 2", [0, 0, 0]))).toBe(false);
  });
  it("the back line has the same seat: 2 mm off the frame's back stands, 4 mm does not", () => {
    expect(standsOn(f as never, cab(2, 0, "Cab 2", [0, 0.002, H]))).toBe(true);
    expect(standsOn(f as never, cab(2, 0, "Cab 2", [0, 0.004, H]))).toBe(false);
  });
  it("turned 0.3 degrees stands; turned 1 degree does not (half a degree by hand)", () => {
    expect(SEAT_TURN).toBeCloseTo(Math.sin((0.5 * Math.PI) / 180), 12);
    const turned = (deg: number) => ({ ...cab(2, 0), world: turnZ(deg, [0, 0, H]) }) as ReturnType<typeof cab>;
    expect(standsOn(f as never, turned(0.3))).toBe(true);
    expect(standsOn(f as never, turned(1))).toBe(false);
  });
  it("a cabinet 2 mm above its frame is moved: the frame goes with it, not left behind with a new frame made", () => {
    const c = cab(2, 0, "Cab 2", [0, 0, H + 0.002]);
    const plan = planFollow({ cabs: [c], bases: [f], moved: new Set([2]), xform: move([0.5, 0, 0]) });
    expect(plan).toEqual({ refused: null, translate: [1], rebuild: [] });
  });
  it("a cabinet on the floor beside its frame (not on it) moved away: its own frame, and the old one untouched", () => {
    const c = cab(2, 0, "Cab 2", [0, 0, 0]);
    const plan = planFollow({ cabs: [c], bases: [f], moved: new Set([2]), xform: move([0.5, 0, 0]) });
    expect(plan.translate).toEqual([]);
    expect(plan.rebuild.map((r) => ({ ids: r.cabs.map((x) => x.id), old: r.old }))).toEqual([{ ids: [2], old: null }]);
  });
});

// A cabinet in a group and a frame at the top of the model (or the reverse): the transform the
// person commits is in the moved node's parent's axes; the frame's follow is the same motion of
// the model, in its own parent's axes (follow.js followXform).
describe("a frame follows across a group boundary", () => {
  // The group stands turned a quarter turn at (2, 1, 0): a cabinet at the group's origin is at (2, 1, H) in the model.
  const G = turnZ(90, [2, 1, 0]);
  /** A cabinet inside group 9 (its node transform the identity), standing where the group puts it. */
  function grouped(id: number): ReturnType<typeof cab> {
    const node = { id, name: `Cab ${id}`, kind: "instance", parent: 9, transform: ID };
    return { id, name: `Cab ${id}`, width: W, depth: D, height: 0.9, world: compose(G, move([0, 0, H])), parent: G, frame: ID, node, sizes: {}, owner: id } as unknown as ReturnType<typeof cab>;
  }
  const compose = (a: M, b: M): M => ({
    linear: a.linear.map((row) => [0, 1, 2].map((c) => row[0] * b.linear[0][c] + row[1] * b.linear[1][c] + row[2] * b.linear[2][c])),
    translation: [0, 1, 2].map((r) => a.linear[r][0] * b.translation[0] + a.linear[r][1] * b.translation[1] + a.linear[r][2] * b.translation[2] + a.translation[r]) as V,
  });
  it("the group moves (its parent the model): the top-level frame under its cabinet translates by the same motion", () => {
    const c = grouped(2);
    // The frame at the top of the model, under the cabinet: at the group's origin, turned with it.
    const f = { ...frame(1, W), world: G, node: { id: 1, name: "Base frame 1", kind: "instance", parent: null, transform: G } } as ReturnType<typeof frame>;
    expect(standsOn(f as never, c)).toBe(true);
    const X = move([0, 0.7, 0]);
    // The group (node 9) is moved; its cabinet is inside it (main.js puts everything inside a moved node in `moved`).
    const plan = planFollow({ cabs: [c], bases: [f], moved: new Set([9, 2]), xform: X, axes: ID });
    expect(plan).toEqual({ refused: null, translate: [1], rebuild: [] });
    // The frame's own transform (its parent the model): the same move.
    expect(near(followXform(f, X, ID).translation, [0, 0.7, 0])).toBe(true);
    expect(near(followXform(f, X, ID).linear.flat(), ID.linear.flat())).toBe(true);
  });
  it("the cabinet moves inside its open group: the top-level frame follows in the model's axes (the group's x is the model's y)", () => {
    const c = grouped(2);
    const f = { ...frame(1, W), world: G, node: { id: 1, name: "Base frame 1", kind: "instance", parent: null, transform: G } } as ReturnType<typeof frame>;
    // 0.3 along the group's x, which the quarter turn makes the model's +y.
    const X = move([0.3, 0, 0]);
    const plan = planFollow({ cabs: [c], bases: [f], moved: new Set([2]), xform: X, axes: G });
    expect(plan.translate).toEqual([1]);
    const fx = followXform(f, X, G);
    expect(near(fx.translation, [0, 0.3, 0])).toBe(true);
    // And the frame lands under the cabinet still.
    const fa = afterWorld(f, X, G);
    expect(standsOn({ ...f, world: fa } as never, { ...c, world: afterWorld(c, X, G) })).toBe(true);
  });
  it("a frame inside a group under a top-level cabinet (the reverse) is found too: it translates rather than being rebuilt", () => {
    const c = { ...cab(2, 0), world: compose(G, move([0, 0, H])) };
    const f = { ...frame(1, W), world: G, parent: G, node: { id: 1, name: "Base frame 1", kind: "instance", parent: 9, transform: ID } } as ReturnType<typeof frame>;
    const plan = planFollow({ cabs: [c], bases: [f], moved: new Set([2]), xform: move([0, 0.7, 0]), axes: ID });
    expect(plan).toEqual({ refused: null, translate: [1], rebuild: [] });
    // In the group's axes the model's +y is the group's +x.
    expect(near(followXform(f, move([0, 0.7, 0]), ID).translation, [0.7, 0, 0])).toBe(true);
  });
});

// A frame off the floor (follow.js offFloor): the owner's file had every cabinet 0.95 in up with its frame,
// and a frame record 0.3 in below the floor. The panel names each with a one-click fix (main.js floorBase).
describe("a base frame off the floor is found, with the cabinets standing on it", () => {
  it("a frame 24 mm up with its cabinet on it: one finding, the cabinet goes down with it", () => {
    const f = frame(1, W, [0, 0, 0.024]);
    const c = cab(2, 0, "Cab 2", [0, 0, H + 0.024]);
    const loose = cab(3, 3, "Cab 3", [3, 0, 0]);
    const out = offFloor([f as never], [c, loose]);
    expect(out).toHaveLength(1);
    expect(out[0].base.id).toBe(1);
    expect(out[0].drop).toBeCloseTo(0.024, 12);
    expect(out[0].cabs.map((x) => x.id)).toEqual([2]);
  });
  it("a frame 7.7 mm below the floor: a finding with a negative drop", () => {
    const out = offFloor([frame(1, W, [0, 0, -0.0077]) as never], []);
    expect(out.map((o) => o.drop)).toEqual([-0.0077]);
  });
  it("a frame on the floor (within half a millimetre) is not named", () => {
    expect(offFloor([frame(1, W, [0, 0, 0.0004]) as never, frame(2, W) as never], [])).toEqual([]);
  });
});

// An upper (a wall cabinet) hangs on the wall: it never joins a frame, never gets one, and a frame is never
// refit around it. A frame made before that was so, standing only under uppers, still goes with them.
describe("an upper never gets a ladder base", () => {
  const UPPER = { top: "full", nailers: "both", height: 0.762 };
  const BASE = { top: "stretchers", nailers: "none", height: 0.9 };
  /** A cabinet like cab(), with its sizes (the kind of cabinet it is). */
  const kind = (c: ReturnType<typeof cab>, sizes: object) => ((c.sizes = sizes as never), c);

  it("a cabinet with no upper in its row is planned exactly as before", () => {
    const f = frame(1, 1.8);
    const cabs = [kind(cab(2, 0), BASE), kind(cab(3, W), BASE), kind(cab(4, 2 * W), BASE)];
    const plan = planFollow({ cabs, bases: [f], moved: new Set([3]), xform: move([0, 0.8, 0]) });
    expect(plan.rebuild.map((r) => ({ ids: r.cabs.map((c) => c.id), old: r.old?.base.id ?? null })).sort((a, b) => a.ids[0] - b.ids[0])).toEqual([
      { ids: [2], old: 1 },
      { ids: [3], old: null },
      { ids: [4], old: 1 },
    ]);
  });

  it("a moved upper, in a document with a frame elsewhere: no frame is made, joined or refit", () => {
    const f = frame(1, W);
    const c1 = kind(cab(2, 0), BASE);
    // The upper hangs 1.5 m up, somewhere else, and is moved 0.5 m.
    const up = kind(cab(3, 3, "Cab 3", [3, 0, 1.5]), UPPER);
    expect(planFollow({ cabs: [c1, up], bases: [f], moved: new Set([3]), xform: move([0.5, 0, 0]) })).toEqual({ refused: null, translate: [], rebuild: [] });
  });

  it("a moved upper that lands flush with a frame's end, at its top, does not join it", () => {
    const f = frame(1, W);
    const c1 = kind(cab(2, 0), BASE);
    const up = kind(cab(3, 3, "Cab 3", [3, 0, H]), UPPER);
    const plan = planFollow({ cabs: [c1, up], bases: [f], moved: new Set([3]), xform: move([W - 3, 0, 0]) });
    expect(plan).toEqual({ refused: null, translate: [], rebuild: [] });
  });

  it("a moved base cabinet in the same place still joins (the upper is the only difference)", () => {
    const f = frame(1, W);
    const c1 = kind(cab(2, 0), BASE);
    const c2 = kind(cab(3, 3, "Cab 3", [3, 0, H]), BASE);
    const plan = planFollow({ cabs: [c1, c2], bases: [f], moved: new Set([3]), xform: move([W - 3, 0, 0]) });
    expect(plan.rebuild.map((r) => r.cabs.map((c) => c.id))).toEqual([[2, 3]]);
  });

  it("an upper touching the end of a floor row is not in that row's refit", () => {
    // An old frame under three cabinets, the last of them an upper; the first one leaves.
    const f = frame(1, 1.8);
    const cabs = [kind(cab(2, 0), BASE), kind(cab(3, W), BASE), kind(cab(4, 2 * W), UPPER)];
    const plan = planFollow({ cabs, bases: [f], moved: new Set([2]), xform: move([0, 0.8, 0]) });
    const refit = plan.rebuild.filter((r) => r.old);
    expect(refit.map((r) => r.cabs.map((c) => c.id))).toEqual([[3]]);
    expect(plan.rebuild.flatMap((r) => r.cabs.map((c) => c.id))).not.toContain(4);
  });

  it("an old frame under uppers only still carries them when they all move", () => {
    const f = frame(1, 1.2);
    const cabs = [kind(cab(2, 0), UPPER), kind(cab(3, W), UPPER)];
    expect(planFollow({ cabs, bases: [f], moved: new Set([2, 3]), xform: move([1, 0, 0]) })).toEqual({ refused: null, translate: [1], rebuild: [] });
  });

  it("an old frame under uppers only is left alone when one of them moves away (nothing is refit around an upper)", () => {
    const f = frame(1, 1.2);
    const cabs = [kind(cab(2, 0), UPPER), kind(cab(3, W), UPPER)];
    expect(planFollow({ cabs, bases: [f], moved: new Set([3]), xform: move([0, 0.8, 0]) })).toEqual({ refused: null, translate: [], rebuild: [] });
  });
});

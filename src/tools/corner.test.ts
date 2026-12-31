// Issue #231: with nothing selected, a centre click of Rotate on a corner of a sketch turns the
// shape there (or, with no shape, the line or curve that ends there), as a click right beside
// the corner would. Driven through the real kernel (WASM): every click is resolved by the
// app's own resolver, so what is picked and where it snaps are the kernel's answers. Needs
// `npm run wasm`; skipped without the kernel unless REQUIRE_KERNEL is set. In the browser:
// e2e/rotate.spec.ts.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { KernelClient } from "../kernel/client";
import type { DocState, Entity, KernelOp, MeshData, OpOutcome, V3, WasmDoc } from "../kernel/types";
import { curveOf } from "../lib/curves";
import { setNameSource } from "../lib/names";
import type { ViewportEngine } from "../viewport/engine";
import { atCorner, isSketchPoint } from "./corner";
import { add, cross, dist, mul, sub, unit } from "./draw";
import { kernelResolver } from "./driver";
import { fakeHost, type FakeHost } from "./fakeHost";
import { MoveTool } from "./move";
import { RotateTool } from "./rotate";
import { ScaleTool } from "./scale";
import type { Tool, ToolEvent } from "./tool";

const pkg = path.resolve(__dirname, "../wasm/pkg");
const built = existsSync(path.join(pkg, "sawhorse_wasm_bg.wasm"));
const runKernel = built || process.env.REQUIRE_KERNEL ? describe : describe.skip;
const tick = () => new Promise((r) => setTimeout(r, 0));

/** A view: what it looks at (the middle of the canvas), which way, and how much a pixel is (in
 * a perspective view, at the target). */
interface Cam {
  target: V3;
  forward: V3;
  up: V3;
  scale: number;
  /** The eye's distance, in a perspective view. */
  eye?: number;
}
/** Straight down on `target`, `scale` metres to a pixel, red to the right and green up. */
const top = (target: V3, scale = 0.001): Cam => ({ target, forward: [0, 0, -1], up: [0, 1, 0], scale });

function engineOf(c: Cam): ViewportEngine {
  const f = unit(c.forward);
  const right = unit(cross(f, c.up));
  const up = cross(right, f);
  return {
    // Canvas pixels from the middle, y down.
    ray: (x: number, y: number) => {
      const p = add(c.target, add(mul(right, x * c.scale), mul(up, -y * c.scale)));
      if (c.eye === undefined) return { origin: sub(p, mul(f, 50)), dir: f };
      const eye = sub(c.target, mul(f, c.eye));
      return { origin: eye, dir: unit(sub(p, eye)) };
    },
    pixelScale: () => (c.eye === undefined ? { ortho: true, scale: c.scale, eye: sub(c.target, mul(f, 50)), forward: f } : { ortho: false, scale: c.scale / c.eye, eye: sub(c.target, mul(f, c.eye)), forward: f }),
  } as unknown as ViewportEngine;
}

type Bench = Awaited<ReturnType<typeof bench>>;
/** A document made of `ops`, a host that answers from it, and clicks resolved as the app's. */
async function bench(ops: KernelOp[]) {
  const mod = (await import(/* @vite-ignore */ path.join(pkg, "sawhorse_wasm.js"))) as { initSync(o: { module: Buffer }): void; document_new(): WasmDoc };
  mod.initSync({ module: readFileSync(path.join(pkg, "sawhorse_wasm_bg.wasm")) });
  const d = mod.document_new();
  const h: FakeHost = fakeHost({ _units: "mm" });
  const read = () => {
    const m = d.get_scene_mesh();
    h._mesh = { positions: m.positions(), indices: m.indices(), faceIds: m.face_ids(), edges: m.edges(), edgeOwner: m.edge_owner(), edgeOwners: JSON.parse(m.edge_owners_json()), parts: JSON.parse(m.parts_json()), edgeCurve: m.edge_curves(), curves: JSON.parse(m.curves_json()) } as MeshData;
    m.free();
    h._state = JSON.parse(d.state_json()) as DocState;
  };
  const refusals: string[] = [];
  /** The names in the words come from this document, as the app sees to after every edit. */
  const named = () => setNameSource(h._state, h._mesh);
  h.apply = async (op, describe) => {
    h.ops.push(op);
    try {
      const outcome = JSON.parse(op.op === "undo" ? d.undo() : d.apply_op(JSON.stringify(op))) as OpOutcome;
      read();
      named();
      const r = { outcome, scene: { mesh: h._mesh!, state: h._state! } };
      if (describe) h.statuses.push({ text: describe(r), error: false });
      return r;
    } catch (e) {
      refusals.push(e instanceof Error ? e.message : String(e));
      h.statuses.push({ text: "refused", error: true });
      return null;
    }
  };
  h.outline = async (t) => {
    const [owner, index] = t.kind === "face" ? [t.object, t.face] : t.kind === "region" ? [t.sketch, t.region] : t.kind === "curve" ? [t.sketch, t.curve] : [t.object, t.curve];
    return JSON.parse(d.outline(t.kind, owner, index)) as V3[][];
  };
  h.pick = async (q) => JSON.parse(d.pick(JSON.stringify(q)));
  const kernel = { infer: async (q: unknown) => JSON.parse(d.infer(JSON.stringify(q))) } as unknown as KernelClient;
  for (const op of ops) d.apply_op(JSON.stringify(op));
  read();
  const event = async (tool: Tool, type: ToolEvent["type"], c: Cam, x = 0, y = 0): Promise<ToolEvent> => {
    named();
    const r = await kernelResolver(() => kernel, () => engineOf(c), () => [0.001, 0.01])(x, y, tool.inferContext(), { shift: false, ctrl: false, alt: false });
    return { type, x, y, shift: false, ctrl: false, alt: false, ...r! };
  };
  const click = async (tool: Tool, c: Cam, x = 0, y = 0) => {
    const e = await event(tool, "click", c, x, y);
    tool.onEvent(e);
    await tick();
    return e;
  };
  return {
    d,
    h,
    refusals,
    event,
    click,
    hash: () => d.document_hash(),
    /** What a click there picks, as Select takes it (a curve's segment is the curve). */
    under: async (c: Cam, x = 0, y = 0) => curveOf((await event(new RotateTool(h), "click", c, x, y)).picked?.entity ?? null, h._mesh),
    /** Every end of every sketch line in the view, to a tenth of a millimetre. */
    ends: () => [...new Set(Array.from({ length: h._mesh!.edges.length / 3 }, (_, i) => [0, 1, 2].map((k) => (Math.round(h._mesh!.edges[3 * i + k] * 1e4) / 1e4 + 0).toFixed(4)).join(" ")))].sort(),
    regions: () => h._mesh!.parts.filter((p) => p.kind === "region").map((p) => p.index),
  };
}

const ground = { on: "plane" as const, origin: [0, 0, 0] as V3, normal: [0, 0, 1] as V3 };
const rect = (x: number, y: number, w: number, dy: number): KernelOp => ({ op: "add_rectangle", sketch: 1, x, y, w, h: dy });
const draw = (points: V3[], closed = false, target: Extract<KernelOp, { op: "draw" }>["target"] = ground): KernelOp => ({ op: "draw", target, points, closed });
/** A quarter circle of 12 segments from `centre + r u` toward `centre + r v`, one curve. */
const quarter = (centre: V3, r: number): KernelOp => ({
  op: "draw",
  target: ground,
  points: Array.from({ length: 13 }, (_, k) => add(centre, [r * Math.cos((k * Math.PI) / 24), r * Math.sin((k * Math.PI) / 24), 0] as V3)),
  closed: false,
  curve: { kind: "arc", centre },
});
const circle = (centre: V3, r: number): KernelOp => ({
  op: "draw",
  target: ground,
  points: Array.from({ length: 24 }, (_, k) => add(centre, [r * Math.cos((k * Math.PI) / 12), r * Math.sin((k * Math.PI) / 12), 0] as V3)),
  closed: true,
  curve: { kind: "circle", centre },
});

/** Turn by 30 degrees about what is under the pointer, `off` pixels from the corner `at`. */
async function turnAt(b: Bench, c: Cam, off: [number, number], before: (t: RotateTool) => void = () => undefined): Promise<RotateTool> {
  const t = new RotateTool(b.h);
  before(t);
  const e = await b.click(t, c, ...off);
  // The centre is the corner, to the bit.
  expect(e.snap!.point).toEqual((e.picked!.entity as { at: V3 }).at);
  t.onValue("30");
  await tick();
  return t;
}

/**
 * Hold a turn about a corner with nothing selected against the same turn of what is under
 * `inside` (another place in the same view) selected first: the same model, and the same ends
 * of lines. Says what was selected.
 */
async function sameAsSelecting(ops: KernelOp[], c: Cam, off: [number, number], inside: Cam, how?: (t: RotateTool) => void): Promise<Entity> {
  const a = await bench(ops);
  const b = await bench(ops);
  expect(isSketchPoint(await a.under(c, ...off)), "the pointer picks the corner").toBe(true);
  const before = a.hash();
  await turnAt(a, c, off, how);
  const what = (await b.under(inside))!;
  expect(what?.kind).toMatch(/region|edge|curve/);
  b.h.sel = [what];
  await turnAt(b, c, off, how);
  expect(a.refusals).toEqual([]);
  expect(b.refusals).toEqual([]);
  expect(a.hash()).not.toBe(before);
  expect(a.ends()).toEqual(b.ends());
  expect(a.hash()).toBe(b.hash());
  // Nothing was selected, so nothing is afterwards.
  expect(a.h.sel).toEqual([]);
  expect(a.h.statuses.at(-1)).toEqual(b.h.statuses.at(-1));
  a.d.free();
  b.d.free();
  return what;
}

/** Eight ways off a corner, 4 pixels or so. */
const AROUND: [number, number][] = [
  [4, 0],
  [3, -3],
  [0, -4],
  [-3, -3],
  [-4, 0],
  [-3, 3],
  [0, 4],
  [3, 3],
];

runKernel("Rotate's centre on a corner of a sketch, nothing selected (#231)", () => {
  afterAll(() => setNameSource(null, null));

  it("the report: a 1000 x 600 rectangle turned 30 about its corner, the centre staying put", async () => {
    const b = await bench([rect(0, 0, 1, 0.6)]);
    await turnAt(b, top([0, 0, 0]), [2, -2]);
    const [k, s] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
    const want: V3[] = [[0, 0, 0], [k, s, 0], [k - 0.6 * s, s + 0.6 * k, 0], [-0.6 * s, 0.6 * k, 0]];
    const [ring] = await b.h.outline({ kind: "region", sketch: 1, region: b.regions()[0] });
    expect(ring).toHaveLength(4);
    for (const p of want) expect(Math.min(...ring.map((q) => dist(p, q)))).toBeLessThan(1e-12);
    // The centre is the corner to the bit.
    expect(ring).toContainEqual([0, 0, 0]);
    expect(b.h.statuses.map((x) => x.text)).toEqual(["Turning region 1 about the blue axis: click where the angle starts.", "Turned region 1 30° about the blue axis."]);
  });

  it("one shape: every corner of it, the pointer inside or outside", async () => {
    for (const p of [[0, 0, 0], [1, 0, 0], [1, 0.6, 0], [0, 0.6, 0]] as V3[])
      for (const off of AROUND) expect(await sameAsSelecting([rect(0, 0, 1, 0.6)], top(p), off, top([0.5, 0.3, 0]))).toEqual({ kind: "region", sketch: 1, region: 1 });
  });

  it("two shapes side by side: the one the pointer is over, whichever was drawn first", async () => {
    const [left, right] = [rect(0, 0, 1, 0.6), rect(1, 0, 0.8, 0.6)];
    for (const ops of [[left, right], [right, left]])
      for (const y of [0, 0.6]) {
        const into = y ? 3 : -3;
        const [l, r] = [await sameAsSelecting(ops, top([1, y, 0]), [-3, into], top([0.5, 0.3, 0])), await sameAsSelecting(ops, top([1, y, 0]), [3, into], top([1.4, 0.3, 0]))];
        expect(l).not.toEqual(r);
        // Past the corner, outside both: the one on the pointer's side.
        await sameAsSelecting(ops, top([1, y, 0]), [-4, into / -3], top([0.5, 0.3, 0]));
        await sameAsSelecting(ops, top([1, y, 0]), [4, into / -3], top([1.4, 0.3, 0]));
      }
  });

  it("as near to both: the lowest id, on the shared edge and at the corner itself", async () => {
    const ops = [rect(1, 0, 0.8, 0.6), rect(0, 0, 1, 0.6)];
    // Region 1 is the right one, drawn first.
    for (const off of [[0, 0], [0, -4], [0, 4]] as [number, number][]) expect(await sameAsSelecting(ops, top([1, 0, 0]), off, top([1.4, 0.3, 0]))).toMatchObject({ region: 1 });
  });

  it("a shape inside another, at the corner they share and at the inner one's own", async () => {
    const shared = [rect(0, 0, 1, 1), rect(0, 0, 0.4, 0.4)];
    const inner = await sameAsSelecting(shared, top([0, 0, 0]), [3, -3], top([0.2, 0.2, 0]));
    const outer = await sameAsSelecting(shared, top([0.4, 0.4, 0]), [3, -3], top([0.7, 0.7, 0]));
    expect(inner).not.toEqual(outer);
    expect(await sameAsSelecting(shared, top([0.4, 0.4, 0]), [-3, 3], top([0.2, 0.2, 0]))).toEqual(inner);
    // Where the inner one's side meets the outer one's: the outer shape past it.
    expect(await sameAsSelecting(shared, top([0.4, 0, 0]), [3, -3], top([0.7, 0.7, 0]))).toEqual(outer);
    const nested = [rect(0, 0, 1, 1), rect(0.3, 0.3, 0.4, 0.4)];
    // A corner of the hole in the outer shape: the ring outside it, the inner shape inside.
    expect(await sameAsSelecting(nested, top([0.3, 0.3, 0]), [-3, 3], top([0.1, 0.1, 0]))).toEqual({ kind: "region", sketch: 1, region: 1 });
    expect(await sameAsSelecting(nested, top([0.3, 0.3, 0]), [3, -3], top([0.5, 0.5, 0]))).toEqual({ kind: "region", sketch: 1, region: 2 });
  });

  it("a hole left by a solid pushed out of it: the shape round it, and the solid's corner is the solid's", async () => {
    const ops: KernelOp[] = [rect(0, 0, 1, 1), rect(0.3, 0.3, 0.4, 0.4), { op: "extrude", sketch: 1, region: 2, distance: 0.2 }];
    // The solid's corner is picked before the sketch's under it, and the solid turns, as before.
    const b = await bench(ops);
    const e = await b.click(new RotateTool(b.h), top([0.3, 0.3, 0]), -3, 3);
    const p = e.picked!.entity as Extract<Entity, { kind: "vertex" }>;
    expect(p.owner.kind).toBe("object");
    expect(b.h.statuses.at(-1)?.text).toMatch(/^Turning solid 1 /);
    // The solid moved off: the hole alone, the pointer in it and beside it.
    const away: KernelOp = { op: "transform", objects: [1], xform: { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [3, 0, 0] } };
    for (const off of AROUND) expect(await sameAsSelecting([...ops, away], top([0.3, 0.3, 0]), off, top([0.1, 0.1, 0]))).toMatchObject({ region: 1 });
  });

  it("a circle's point turns the circle", async () => {
    const what = await sameAsSelecting([circle([0, 0, 0], 0.3)], top([0.3, 0, 0]), [-3, 0], top([0.1, 0, 0]));
    expect(what.kind).toBe("region");
    await sameAsSelecting([circle([0, 0, 0], 0.3)], top([0.3, 0, 0]), [5, 0], top([0.1, 0, 0]));
  });

  it("a lone line, by either end", async () => {
    const ops = [draw([[0, 0, 0], [0.5, 0.2, 0]])];
    for (const p of [[0, 0, 0], [0.5, 0.2, 0]] as V3[]) for (const off of AROUND) expect((await sameAsSelecting(ops, top(p), off, top([0.25, 0.1, 0]))).kind).toBe("edge");
  });

  it("an open run of lines: its end, and the nearer line at its middle point", async () => {
    const ops = [draw([[0, 0, 0], [0.5, 0, 0], [0.5, 0.4, 0]])];
    const first = await sameAsSelecting(ops, top([0, 0, 0]), [3, -3], top([0.25, 0, 0]));
    expect(await sameAsSelecting(ops, top([0.5, 0, 0]), [-4, -1], top([0.25, 0, 0]))).toEqual(first);
    const second = await sameAsSelecting(ops, top([0.5, 0, 0]), [-1, -4], top([0.5, 0.2, 0]));
    expect(second).not.toEqual(first);
    // Outside the bend both are as far: the one drawn first.
    expect(await sameAsSelecting(ops, top([0.5, 0, 0]), [3, 3], top([0.25, 0, 0]))).toEqual(first);
    expect(await sameAsSelecting(ops, top([0.5, 0.4, 0]), [0, -4], top([0.5, 0.2, 0]))).toEqual(second);
  });

  it("an arc welded to a line: the whole arc or the line, whichever is nearer", async () => {
    // The arc from (0.3, 0) up to (0, 0.3), and a line from its start along red.
    for (const ops of [
      [quarter([0, 0, 0], 0.3), draw([[0.3, 0, 0], [0.8, 0, 0]])],
      [draw([[0.3, 0, 0], [0.8, 0, 0]]), quarter([0, 0, 0], 0.3)],
    ]) {
      const mid: V3 = [0.3 * Math.cos((4.5 * Math.PI) / 24), 0.3 * Math.sin((4.5 * Math.PI) / 24), 0];
      expect((await sameAsSelecting(ops, top([0.3, 0, 0]), [0, -4], top(mid))).kind).toBe("curve");
      expect((await sameAsSelecting(ops, top([0.3, 0, 0]), [4, 0], top([0.6, 0, 0]))).kind).toBe("edge");
      // The arc's free end, and one of its middle points, which alone would be refused.
      expect((await sameAsSelecting(ops, top([0, 0.3, 0]), [3, 3], top(mid))).kind).toBe("curve");
      expect((await sameAsSelecting(ops, top([0.3 * Math.cos(Math.PI / 4), 0.3 * Math.sin(Math.PI / 4), 0]), [3, 3], top(mid))).kind).toBe("curve");
    }
  });

  it("a line beside a shape: the shape wherever it has the point, the line at the line's own end", async () => {
    // From a corner of the square outward, and one from the same corner into it.
    const ops = [rect(0, 0, 1, 1), draw([[1, 1, 0], [1.5, 1.5, 0]]), draw([[0, 0, 0], [0.4, 0.3, 0]])];
    for (const off of [[3, -3], [-3, 3], [4, 0]] as [number, number][]) expect((await sameAsSelecting(ops, top([1, 1, 0]), off, top([0.7, 0.3, 0]))).kind).toBe("region");
    expect((await sameAsSelecting(ops, top([1.5, 1.5, 0]), [3, -3], top([1.25, 1.25, 0]))).kind).toBe("edge");
    // The end inside the shape is not on its boundary: the line.
    for (const off of AROUND) expect((await sameAsSelecting(ops, top([0.4, 0.3, 0]), off, top([0.2, 0.15, 0]))).kind).toBe("edge");
  });

  it("on an upright plane, and on the plane of a solid's face, about that plane's own axis", async () => {
    const wall = { on: "plane" as const, origin: [0, 0, 0] as V3, normal: [0, 1, 0] as V3 };
    const upright = [draw([[0, 0, 0.1], [0.6, 0, 0.1], [0.6, 0, 0.5], [0, 0, 0.5]], true, wall)];
    const front = (target: V3): Cam => ({ target, forward: [0, 1, 0], up: [0, 0, 1], scale: 0.001 });
    for (const off of AROUND) await sameAsSelecting(upright, front([0.6, 0, 0.5]), off, front([0.3, 0, 0.3]));
    // A sketch at the height of a box's top, reaching over its edge.
    const lid = { on: "plane" as const, origin: [0, 0, 0.2] as V3, normal: [0, 0, 1] as V3 };
    const over: KernelOp[] = [rect(0, 0, 1, 1), { op: "extrude", sketch: 1, region: 1, distance: 0.2 }, draw([[0.5, 0.5, 0.2], [1.5, 0.5, 0.2], [1.5, 0.8, 0.2], [0.5, 0.8, 0.2]], true, lid)];
    for (const off of AROUND) await sameAsSelecting(over, top([1.5, 0.8, 0.2]), off, top([1.3, 0.6, 0.2]));
  });

  it("two sketches with a corner at the same place: a shape of the sketch whose corner was picked", async () => {
    const wall = { on: "plane" as const, origin: [0, 0, 0] as V3, normal: [0, 1, 0] as V3 };
    const ops = [rect(0, 0, 1, 0.6), draw([[0, 0, 0], [0.7, 0, 0], [0.7, 0, 0.4], [0, 0, 0.4]], true, wall)];
    const iso: Cam = { target: [0, 0, 0], forward: [1, 1, -1], up: [0, 0, 1], scale: 0.001 };
    for (const off of AROUND) {
      const b = await bench(ops);
      const t = new RotateTool(b.h);
      const e = await b.click(t, iso, ...off);
      const p = e.picked!.entity as Extract<Entity, { kind: "vertex" }>;
      expect(isSketchPoint(p)).toBe(true);
      t.onValue("30");
      await tick();
      expect(b.refusals).toEqual([]);
      expect(b.h.ops).toMatchObject([{ op: "transform_sketch", sketch: p.owner.id }]);
      expect(b.h.ops[0]).toHaveProperty("regions");
      b.d.free();
    }
  });

  it("in an open group; in a closed or locked one, or outside the open one, the answer is as it was", async () => {
    const made: KernelOp[] = [rect(3, 0, 0.2, 0.2), { op: "extrude", sketch: 1, region: 1, distance: 0.1 }, { op: "make_group", items: [{ object: 1 }] } as KernelOp];
    const first = await bench(made);
    const node = first.h._state!.graph.nodes[0].id;
    const inside: KernelOp[] = [...made, { op: "set_context", node }, draw([[0, 0, 0], [1, 0, 0], [1, 0.6, 0], [0, 0.6, 0]], true)];
    for (const off of AROUND) await sameAsSelecting(inside, top([1, 0.6, 0]), off, top([0.5, 0.3, 0]));
    for (const [ops, at] of [
      [[...inside, { op: "set_context", node: null }], [1, 0.6, 0]],
      [[...inside, { op: "set_context", node: null }, { op: "set_locked", items: [{ node }], locked: true } as KernelOp], [1, 0.6, 0]],
      // The model's own shape with the group open.
      [[...made, rect(0, 0, 1, 0.6), { op: "set_context", node }], [1, 0.6, 0]],
    ] as [KernelOp[], V3][]) {
      const b = await bench(ops);
      const t = new RotateTool(b.h);
      const e = await b.click(t, top(at), -3, 3);
      expect(isSketchPoint(e.picked!.entity)).toBe(true);
      expect(b.h.statuses.at(-1)).toEqual({ text: "That is outside the group or component you are editing: press Esc to close it first.", error: true });
      expect(t.busy()).toBe(false);
    }
    // Hidden with its group: nothing is there to pick.
    const hidden = await bench([...inside, { op: "set_context", node: null }, { op: "set_hidden", items: [{ node }], hidden: true } as KernelOp]);
    expect(await hidden.under(top([1, 0.6, 0]), -3, 3)).toBeNull();
  });

  it("the protractor locked to another plane, or held: as a click inside the shape does", async () => {
    for (const key of ["ArrowRight", "ArrowLeft", "ArrowUp"]) {
      const lock = (t: RotateTool) => void t.onKey(new KeyboardEvent("keydown", { key }));
      for (const off of AROUND) await sameAsSelecting([rect(0, 0, 1, 0.6)], top([1, 0, 0]), off, top([0.5, 0.3, 0]), lock);
    }
  });

  it("everything after the click is as if it had picked the shape: preview, words, retyped angle, copies, arrays", async () => {
    const run = async (swap: boolean, copy: boolean) => {
      const b = await bench([rect(0, 0, 1, 0.6), rect(1, 0, 0.8, 0.6)]);
      const t = new RotateTool(b.h);
      if (copy) t.onModifier("ctrl");
      const e = await b.event(t, "click", top([1, 0, 0]), 3, -3);
      const shape = await b.event(t, "click", top([1.4, 0.3, 0]));
      expect(shape.picked!.entity).toMatchObject({ kind: "region", region: 2 });
      t.onEvent(swap ? { ...e, picked: shape.picked } : e);
      await tick();
      const views = [t.view()];
      await b.click(t, top([1.5, 0, 0]));
      t.onEvent(await b.event(t, "move", top([1.4, 0.2, 0])));
      views.push(t.view());
      const typed: string[] = [];
      for (const v of copy ? ["20", "x3", "/4", "25"] : ["20", "35"]) {
        t.onValue(v);
        await tick();
        typed.push(b.hash());
      }
      const last = { ops: b.h.ops, statuses: b.h.statuses, values: b.h.values, sel: b.h.sel, target: b.h._target, remembered: b.h.remembered, refusals: b.refusals };
      // One step of undo takes it back.
      const start = (await bench([rect(0, 0, 1, 0.6), rect(1, 0, 0.8, 0.6)])).hash();
      await b.h.apply({ op: "undo" });
      expect(b.hash()).toBe(start);
      return { views, typed, last };
    };
    for (const copy of [false, true]) {
      const [corner, click] = [await run(false, copy), await run(true, copy)];
      expect(corner).toEqual(click);
      expect(corner.last.refusals).toEqual([]);
      expect(new Set(corner.typed).size).toBe(corner.typed.length);
      expect(corner.views[1].labels).toHaveLength(1);
    }
  });

  it("a point selected still turns on its own, and about itself still goes nowhere", async () => {
    const ops = [rect(0, 0, 1, 0.6)];
    const b = await bench(ops);
    const corner = (await b.under(top([1, 0.6, 0]), 2, -2))!;
    expect(corner.kind).toBe("vertex");
    b.h.sel = [corner];
    await turnAt(b, top([0, 0, 0]), [2, -2]);
    // Only that corner went, turned about the origin's corner.
    const [k, s] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
    const [ring] = await b.h.outline({ kind: "region", sketch: 1, region: 1 });
    for (const p of [[0, 0, 0], [1, 0, 0], [0, 0.6, 0], [k - 0.6 * s, s + 0.6 * k, 0]] as V3[]) expect(Math.min(...ring.map((q) => dist(p, q)))).toBeLessThan(1e-12);
    const c = await bench(ops);
    const was = c.hash();
    c.h.sel = [corner];
    await turnAt(c, top([1, 0.6, 0]), [2, -2]);
    expect(c.refusals.join()).toContain("nothing to move");
    expect(c.hash()).toBe(was);
  });

  it("the middle of a side, the inside, a solid and empty ground pick what they did", async () => {
    const ops: KernelOp[] = [rect(0, 0, 1, 0.6), rect(2, 0, 0.5, 0.5), { op: "extrude", sketch: 1, region: 2, distance: 0.3 }];
    const run = async (c: Cam, off: [number, number]) => {
      const b = await bench(ops);
      const t = new RotateTool(b.h);
      const e = await b.click(t, c, ...off);
      return { kind: e.picked?.entity.kind, snap: e.snap?.kind, says: b.h.statuses.at(-1)?.text };
    };
    expect(await run(top([0.5, 0, 0]), [0, -2])).toEqual({ kind: "edge", snap: "midpoint", says: "Turning a sketch edge about the blue axis: click where the angle starts." });
    expect(await run(top([0.5, 0.3, 0]), [0, 0])).toMatchObject({ kind: "region", says: "Turning region 1 about the blue axis: click where the angle starts." });
    expect(await run(top([2, 0, 0.3]), [2, -2])).toMatchObject({ kind: "vertex", says: "Turning solid 1 about the blue axis: click where the angle starts." });
    expect(await run(top([-1, -1, 0]), [0, 0])).toMatchObject({ kind: undefined, says: "Click a solid or a sketch shape, or select what to move first." });
  });

  it("Move with nothing selected goes on dragging the point", async () => {
    const b = await bench([rect(0, 0, 1, 0.6)]);
    const t = new MoveTool(b.h);
    t.onEvent(await b.event(t, "down", top([1, 0.6, 0]), 2, -2));
    await tick();
    t.onEvent(await b.event(t, "click", top([1, 0.6, 0]), 2, -2));
    expect(b.h.statuses.at(-1)?.text).toMatch(/^Moving a sketch point: /);
    t.onEvent(await b.event(t, "move", top([1.3, 0.9, 0])));
    await b.click(t, top([1.3, 0.9, 0]));
    const [ring] = await b.h.outline({ kind: "region", sketch: 1, region: 1 });
    expect(ring.filter((p) => dist(p, [0, 0, 0]) < 1e-9 || dist(p, [1, 0, 0]) < 1e-9 || dist(p, [0, 0.6, 0]) < 1e-9)).toHaveLength(3);
    expect(b.h.ops).toMatchObject([{ op: "transform_sketch", points: [[1, 0.6, 0]] }]);
  });

  it("far from the origin, where the view mesh is off by more than a sketch's point may be", async () => {
    for (const far of [150, 2000, 9000]) {
      const p = (x: number, y: number): V3 => [far + x, -far + y, 0];
      const cam = (x: number, y: number) => top(p(x, y), 0.0002);
      const two = [rect(far, -far, 1, 0.6), rect(far + 1, -far, 0.8, 0.6)];
      expect(await sameAsSelecting(two, cam(1, 0), [-3, -3], cam(0.5, 0.3))).toMatchObject({ region: 1 });
      expect(await sameAsSelecting(two, cam(1, 0), [3, -3], cam(1.4, 0.3))).toMatchObject({ region: 2 });
      const run = [draw([p(0, 0), p(0.51, 0.013), p(0.53, 0.417)]), draw([p(0.51, 0.013), p(0.9, -0.3)])];
      expect((await sameAsSelecting(run, cam(0, 0), [-3, -3], cam(0.255, 0.0065))).kind).toBe("edge");
      expect((await sameAsSelecting(run, cam(0.51, 0.013), [0, -4], cam(0.52, 0.215))).kind).toBe("edge");
      expect((await sameAsSelecting(run, cam(0.9, -0.3), [3, 3], cam(0.705, -0.1435))).kind).toBe("edge");
    }
  });

  it("in a perspective view, in a steep one, and with the sketch seen edge-on", async () => {
    const ops = [rect(0, 0, 1, 0.6), rect(1, 0, 0.8, 0.6)];
    const views: [string, (target: V3) => Cam][] = [
      ["parallel", (target) => ({ target, forward: [1, 1, -1], up: [0, 0, 1], scale: 0.001 })],
      ["perspective", (target) => ({ target, forward: [0.3, 1, -0.8], up: [0, 0, 1], scale: 0.002, eye: 3 })],
      ["steep", (target) => ({ target, forward: [0, 1, -0.05], up: [0, 0, 1], scale: 0.0005, eye: 4 })],
    ];
    for (const [, cam] of views) {
      await sameAsSelecting(ops, cam([1, 0, 0]), [-5, -2], cam([0.5, 0.3, 0]));
      await sameAsSelecting(ops, cam([1, 0, 0]), [5, -2], cam([1.4, 0.3, 0]));
    }
    // Edge-on: no place on the plane is under the pointer; the side it is on still tells.
    const level: Cam = { target: [1, 0, 0], forward: [0, 1, 0], up: [0, 0, 1], scale: 0.001 };
    for (const y of [-3, 0, 3]) {
      await sameAsSelecting(ops, level, [-4, y], top([0.5, 0.3, 0]));
      await sameAsSelecting(ops, level, [4, y], top([1.4, 0.3, 0]));
    }
    // From just above the ground, the pointer over the horizon.
    const low: Cam = { target: [1, 0, 0], forward: [0, 1, -0.0001], up: [0, 0, 1], scale: 0.001, eye: 4 };
    await sameAsSelecting(ops, low, [-4, -4], top([0.5, 0.3, 0]));
    await sameAsSelecting(ops, low, [4, -4], top([1.4, 0.3, 0]));
  });

  it("a point where an active section plane cuts a side: the shape, as a click inside it", async () => {
    const ops: KernelOp[] = [rect(0, 0, 1, 0.6), { op: "add_section", origin: [0.5, 0, 0], normal: [1, 0, 0], active: true }];
    // Only the half past the plane is drawn; the pointer on either side of the cut.
    for (const off of AROUND) expect(await sameAsSelecting(ops, top([0.5, 0, 0]), off, top([0.75, 0.3, 0]))).toMatchObject({ kind: "region", region: 1 });
  });

  it("random drawings: over a shape with the point on its boundary, the shape the kernel finds under the pointer", async () => {
    let seed = 231;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const seen = { region: 0, edge: 0, over: 0 };
    for (let n = 0; n < 40; n++) {
      const g = () => Math.round(rnd() * 6) / 10;
      const ops: KernelOp[] = [];
      for (let k = 0; k < 4; k++) {
        const [a, b]: V3[] = [[g(), g(), 0], [g(), g(), 0]];
        if (rnd() < 0.5 && Math.abs(a[0] - b[0]) > 0.05 && Math.abs(a[1] - b[1]) > 0.05) ops.push(rect(a[0], a[1], b[0] - a[0], b[1] - a[1]));
        else if (dist(a, b) > 0.05) ops.push(draw([a, b]));
      }
      if (!ops.length) continue;
      const b = await bench(ops);
      const ends = b.ends().map((s) => s.split(" ").map(Number) as unknown as V3);
      const p = ends[Math.floor(rnd() * ends.length)];
      const a = rnd() * 2 * Math.PI;
      const off: [number, number] = [5 * Math.cos(a), 5 * Math.sin(a)];
      const cam = top(p);
      const e = await b.event(new RotateTool(b.h), "click", cam, ...off);
      expect(isSketchPoint(e.picked!.entity)).toBe(true);
      const got = (await atCorner(b.h, e.picked!.entity as Extract<Entity, { kind: "vertex" }>, e.ray))!;
      if (got.entity.kind === "region") seen.region++;
      else seen.edge++;
      // What is under the pointer with no reach for points and lines: the kernel's own answer.
      const px = engineOf(cam).pixelScale() as never;
      const over = (await b.h.pick!({ origin: e.ray.origin, dir: e.ray.dir, px, point_px: -1, edge_px: -1 }))?.entity;
      const corner = (e.picked!.entity as { at: V3 }).at;
      if (over?.kind === "region") {
        const rings = await b.h.outline(over);
        if (rings.some((r) => r.some((q) => dist(q, corner) < 1e-9))) {
          seen.over++;
          expect(got.entity, JSON.stringify(ops)).toEqual(over);
        }
      }
      // With a shape at the point, a shape; and the point on its boundary.
      const at = await Promise.all(b.regions().map((region) => b.h.outline({ kind: "region", sketch: 1, region })));
      const any = at.some((rings) => rings.some((r) => r.some((q) => dist(q, corner) < 1e-9)));
      expect(got.entity.kind === "region", JSON.stringify(ops)).toBe(any);
      // And the turn lands as with that selected.
      const c = await bench(ops);
      c.h.sel = [got.entity];
      await turnAt(b, cam, off);
      await turnAt(c, cam, off);
      expect(b.refusals).toEqual(c.refusals);
      expect(b.hash()).toBe(c.hash());
      b.d.free();
      c.d.free();
    }
    expect(Math.min(seen.region, seen.edge, seen.over)).toBeGreaterThan(4);
  });

  it("asks the kernel everything at once, so a click right after finds the gesture begun", async () => {
    const b = await bench([rect(0, 0, 1, 0.6), rect(1, 0, 0.8, 0.6), draw([[1, 0, 0], [1.2, -0.3, 0]]), quarter([0.7, 0, 0], 0.3)]);
    const asked: string[] = [];
    const { outline, pick } = b.h;
    b.h.outline = (t) => (asked.push(t.kind), outline(t));
    b.h.pick = (q) => (asked.push("pick"), pick!(q));
    const e = await b.event(new RotateTool(b.h), "click", top([1, 0, 0]), 3, -3);
    const t = new RotateTool(b.h);
    t.onEvent(e);
    // Before anything is waited for.
    const first = [...asked].sort();
    expect(first).toContain("region");
    expect(first).toContain("pick");
    expect(first).toContain("curve");
    await tick();
    expect([...asked].sort()).toEqual(first);
    expect(t.busy()).toBe(true);
  });
});

// Issue #232: with nothing selected, Scale's box went away as the pointer reached a corner of a
// sketch shape: the corner itself was what it took to scale, and a point has no box.
runKernel("Scale's grips with nothing selected (#232)", () => {
  const cam = top([0, 0, 0]);
  /** Where a point is in that view, in pixels, and the tool moved or pressed there. */
  const px = (p: V3): [number, number] => [p[0] * 1000, -p[1] * 1000];
  const go = async (b: Bench, t: ScaleTool, type: "move" | "down", p: V3, off: [number, number] = [0, 0]) => {
    const [x, y] = px(p);
    const e = await b.event(t, type, cam, x + off[0], y + off[1]);
    t.onEvent(e);
    await tick();
    return e;
  };
  const scale = async (ops: KernelOp[]) => {
    const b = await bench(ops);
    b.h.toScreen = px;
    const t = new ScaleTool(b.h);
    t.activate();
    await tick();
    return { b, t };
  };
  const shown = (t: ScaleTool) => t.view().labels.filter((l) => l.className?.startsWith("grip")).map((l) => l.at);
  const hot = (t: ScaleTool) => t.view().labels.filter((l) => l.className === "grip hot").map((l) => l.at);
  /** Press the grip the pointer is on and type 2: the same model as with `what` selected first. */
  const asSelected = async (ops: KernelOp[], b: Bench, t: ScaleTool, at: V3, off: [number, number], inside: V3) => {
    await go(b, t, "down", at, off);
    expect(t.busy()).toBe(true);
    t.onValue("2");
    await tick();
    const c = await bench(ops);
    c.h.toScreen = px;
    c.h.sel = [(await c.under(cam, ...px(inside)))!];
    const u = new ScaleTool(c.h);
    u.activate();
    await tick();
    await go(c, u, "down", at, off);
    u.onValue("2");
    await tick();
    expect(b.refusals).toEqual([]);
    expect(c.refusals).toEqual([]);
    expect(b.h.ops).toHaveLength(1);
    expect(b.hash()).toBe(c.hash());
    expect(b.h.statuses.at(-1)).toEqual(c.h.statuses.at(-1));
  };
  const sheet = [rect(0, 0, 0.4, 0.2)];
  const corners: V3[] = [[0, 0, 0], [0.4, 0, 0], [0.4, 0.2, 0], [0, 0.2, 0]];

  it("the pointer straight on a corner, from outside: the shape's box, that grip hot, and a press scales the shape", async () => {
    for (const p of corners) {
      const { b, t } = await scale(sheet);
      const off: [number, number] = [p[0] ? 3 : -3, p[1] ? -3 : 3];
      const e = await go(b, t, "move", p, off);
      expect(isSketchPoint(e.picked!.entity)).toBe(true);
      expect(shown(t)).toHaveLength(8);
      expect(hot(t)).toEqual([p]);
      await asSelected(sheet, b, t, p, off, [0.2, 0.1, 0]);
    }
  });

  it("from inside the shape onto a corner grip or a middle one: the box stays and the grip takes the press", async () => {
    for (const p of [...corners, [0.2, 0, 0], [0.4, 0.1, 0], [0.2, 0.2, 0], [0, 0.1, 0]] as V3[]) {
      const { b, t } = await scale(sheet);
      await go(b, t, "move", [0.2, 0.1, 0]);
      expect(shown(t)).toHaveLength(8);
      await go(b, t, "move", p);
      await go(b, t, "move", p, [1, 1]);
      expect(shown(t)).toHaveLength(8);
      expect(hot(t)).toEqual([p]);
      await asSelected(sheet, b, t, p, [1, 1], [0.2, 0.1, 0]);
    }
  });

  it("along an edge the box is the edge's; at its corner it is the shape's", async () => {
    const { b, t } = await scale(sheet);
    await go(b, t, "move", [0.1, 0, 0]);
    expect(shown(t)).toHaveLength(2);
    await go(b, t, "move", [0, 0, 0]);
    expect(shown(t)).toHaveLength(8);
  });

  it("a corner two shapes share: the one the pointer is on the side of, and it stays while the pointer is there", async () => {
    const two = [rect(0, 0, 0.4, 0.2), rect(0.4, 0, 0.3, 0.2)];
    for (const [dx, lo, hi] of [[-4, 0, 0.4], [4, 0.4, 0.7]]) {
      const { b, t } = await scale(two);
      const xs = () => shown(t).map((p) => p[0]);
      await go(b, t, "move", [0.4, 0, 0], [dx, -4]);
      expect(Math.min(...xs())).toBeCloseTo(lo, 12);
      expect(Math.max(...xs())).toBeCloseTo(hi, 12);
      await go(b, t, "move", [0.4, 0, 0], [-dx, -4]);
      expect(Math.min(...xs())).toBeCloseTo(lo, 12);
      // Past the grip, inside the other shape: that one.
      await go(b, t, "move", [dx < 0 ? 0.55 : 0.2, 0.1, 0]);
      expect(Math.min(...xs())).toBeCloseTo(dx < 0 ? 0.4 : 0, 12);
    }
  });

  it("a line that bounds no shape keeps its box at both ends, where another line meets it too", async () => {
    const { b, t } = await scale([draw([[0, 0, 0], [0.3, 0, 0], [0.3, 0.2, 0]])]);
    await go(b, t, "move", [0.15, 0, 0]);
    const box = shown(t);
    expect(box).toHaveLength(2);
    // On the other line's side of the end they share.
    await go(b, t, "move", [0.3, 0, 0], [0, -4]);
    expect(shown(t)).toEqual(box);
    expect(hot(t)).toEqual([[0.3, 0, 0]]);
    await go(b, t, "move", [0, 0, 0]);
    expect(shown(t)).toEqual(box);
  });

  it("a circle: its middle grips are on points of the curve, and stay", async () => {
    const ring = [circle([0, 0, 0], 0.1)];
    for (const from of [[0, 0, 0], null] as (V3 | null)[]) {
      const { b, t } = await scale(ring);
      if (from) await go(b, t, "move", from);
      const e = await go(b, t, "move", [0.1, 0, 0]);
      expect(isSketchPoint(e.picked!.entity)).toBe(true);
      expect(shown(t)).toHaveLength(8);
      expect(hot(t)).toHaveLength(1);
      expect(dist(hot(t)[0], [0.1, 0, 0])).toBeLessThan(1e-9);
      await asSelected(ring, b, t, [0.1, 0, 0], [0, 0], [0, 0, 0]);
    }
  });

  it("along a curve that is one side of a shape: the box is the curve's, at its points as between them", async () => {
    // A quarter circle closed by three lines to the left of it.
    const { b, t } = await scale([quarter([0, 0, 0], 0.2), draw([[0, 0.2, 0], [-0.2, 0.2, 0], [-0.2, 0, 0], [0.2, 0, 0]])]);
    const on = (k: number): V3 => [0.2 * Math.cos((k * Math.PI) / 24), 0.2 * Math.sin((k * Math.PI) / 24), 0];
    await go(b, t, "move", mul(add(on(4), on(5)), 0.5));
    const box = shown(t);
    expect(box).toHaveLength(8);
    expect(Math.min(...box.map((p) => p[0]))).toBeCloseTo(0, 9);
    const e = await go(b, t, "move", on(5));
    expect(isSketchPoint(e.picked!.entity)).toBe(true);
    expect(shown(t)).toEqual(box);
  });

  it("an answer that comes back late does not take the box off the grip under the pointer", async () => {
    const { b, t } = await scale(sheet);
    await go(b, t, "move", [0.2, 0.1, 0]);
    // The edge is looked at, and before the kernel answers the pointer is on the middle grip.
    const late: (() => void)[] = [];
    const { outline } = b.h;
    b.h.outline = async (q) => {
      await new Promise<void>((r) => late.push(r));
      return outline(q);
    };
    const edge = await b.event(t, "move", cam, ...px([0.1, 0, 0]));
    const grip = await b.event(t, "move", cam, ...px([0.2, 0, 0]));
    t.onEvent(edge);
    t.onEvent(grip);
    late.forEach((r) => r());
    await tick();
    expect(shown(t)).toHaveLength(8);
    expect(hot(t)).toHaveLength(1);
  });
});

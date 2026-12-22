// Issue 201: a region id the app got before the kernel started its op log over never names
// another board after it. Driven through the real client, the real worker module and the real
// kernel (WASM), each "worker" a fresh copy of the module in this thread. Needs `npm run
// wasm`; skipped without the kernel unless REQUIRE_KERNEL is set. In the browser:
// e2e/log-over.spec.ts.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KernelClient, type RestartInfo } from "./client";
import { RegionIds } from "./regionIds";
import type { InferQuery, KernelOp, OpOutcome, PickQuery, SceneData, V3, WorkerRequest, WorkerResponse, Xform } from "./types";

describe("the ranges", () => {
  const scene = (...ids: number[]) => ({ mesh: { parts: [...ids.map((index) => ({ kind: "region", owner: 1, index })), { kind: "face", owner: 1, index: 9 }] } }) as unknown as SceneData;
  const shown = (r: RegionIds, ...ids: number[]) => {
    const s = scene(...ids);
    r.scene(s);
    return s.mesh.parts.map((p) => p.index);
  };
  const sent = (r: RegionIds, op: unknown) => {
    const req = { kind: "apply", op, id: 1 } as unknown as WorkerRequest & { op: unknown };
    r.toKernel(req);
    return req.op;
  };

  it("changes nothing until the log is started over, whatever it is given", () => {
    const r = new RegionIds();
    expect(shown(r, 1, 2)).toEqual([1, 2, 9]);
    expect(r.renumbered(0)).toBe(false);
    for (const region of [2, 7, 0, -3, 1.5, "2", null, { $ref: 0, path: "regions.0" }]) expect(sent(r, { op: "extrude", region })).toEqual({ op: "extrude", region });
  });

  it("puts every new numbering past every id given before, an outcome's too", () => {
    const r = new RegionIds();
    shown(r, 1, 2);
    const outcome: OpOutcome = { kind: "batch", outcomes: [{ kind: "drawn", sketch: 1, regions: [3, 5], faces: [3], inside: 5 }, { kind: "sketch_moved", sketch: 2, regions: [[2, 4]] }] };
    r.answer({ id: 1, ok: true, outcome });
    expect(outcome).toEqual({ kind: "batch", outcomes: [{ kind: "drawn", sketch: 1, regions: [3, 5], faces: [3], inside: 5 }, { kind: "sketch_moved", sketch: 2, regions: [[2, 4]] }] });
    expect(r.renumbered(1)).toBe(true);
    expect(r.renumbered(1)).toBe(false);
    expect(shown(r, 1, 2)).toEqual([6, 7, 9]);
    r.answer({ id: 2, ok: true, outcome });
    expect(outcome).toEqual({ kind: "batch", outcomes: [{ kind: "drawn", sketch: 1, regions: [8, 10], faces: [3], inside: 10 }, { kind: "sketch_moved", sketch: 2, regions: [[2, 9]] }] });
    expect(sent(r, { op: "extrude", sketch: 1, region: 7 })).toEqual({ op: "extrude", sketch: 1, region: 2 });
    expect(sent(r, { op: "extrude", sketch: 1, region: 2 })).toEqual({ op: "extrude", sketch: 1, region: 0 });
    // Again: past those too. And a document rebuilt goes on from there.
    r.renumbered(2);
    const again = new RegionIds();
    again.start(r.now());
    for (const x of [r, again]) expect(shown(x, 1)).toEqual([11, 9]);
    // Another document starts at the beginning.
    again.start();
    expect(shown(again, 1)).toEqual([1, 9]);
  });

  it("finds the id in every op that has one, and leaves the rest", () => {
    const r = new RegionIds();
    shown(r, 9);
    r.renumbered(1);
    const at = (region: unknown, regions: unknown) => ({
      op: "batch",
      ops: [
        { op: "erase_region", sketch: 1, region },
        { op: "follow_me", profile: { of: "region", sketch: 1, region }, path: [[0, 0, 0], [12, 0, 0]], closed: false },
        { op: "offset", source: { of: "region", sketch: 1, region }, distance: 12 },
        { op: "transform_sketch", sketch: 12, regions, curves: [12], xform: { translation: [12, 0, 0] } },
        { op: "push_pull", object: 12, face: 12, distance: 12 },
      ],
    });
    const ref = { $ref: 0, path: "regions.0" };
    expect(sent(r, at(12, [12, 4, ref]))).toEqual(at(3, [3, 0, ref]));
  });

  // (The kernel's `adjacent` is a solid's face each time; its type could hold a region.)
  it("finds the id in every place a pick or a snap can have one, and leaves a face's", () => {
    const r = new RegionIds();
    shown(r, 9);
    r.renumbered(1);
    const at = (region: number) => ({ kind: "region", sketch: 2, region });
    const face = { kind: "face", object: 2, face: 2 };
    const answer = (x: object) => {
      const picked = () => ({ entity: { ...x }, point: [2, 0, 0], surface: { at: { ...x }, t: 2 } });
      return { id: 1, ok: true, picked: picked(), inference: { kind: "on-face", entity: { ...x }, surface: { at: { ...x } }, adjacent: { at: { ...x } }, picked: picked() } } as unknown as WorkerResponse & { ok: true };
    };
    for (const [given, told] of [[at(2), at(11)], [face, face]]) {
      const res = answer(given);
      r.answer(res);
      expect(res).toEqual(answer(told));
    }
    const none = { id: 1, ok: true as const, picked: null, inference: null };
    r.answer(none);
    expect(none).toEqual({ id: 1, ok: true, picked: null, inference: null });
  });

  it("leaves the face a stroke on a solid encloses, whatever its number", () => {
    const r = new RegionIds();
    shown(r, 9);
    r.renumbered(1);
    const outcome = (): OpOutcome => ({ kind: "batch", outcomes: [{ kind: "drawn", sketch: null, regions: [], faces: [1, 7], inside: 7 }] });
    const res = { id: 1, ok: true as const, outcome: outcome() };
    r.answer(res);
    expect(res.outcome).toEqual(outcome());
    expect(shown(r, 1)).toEqual([10, 9]);
  });
});

/** Where the kernel's own types speak of a region or hold a type that does: the variants of its
 * enums and the fields of its structs, in their order. Each is written out in regionIds.ts
 * (or, as `PartKind`, in the scene's parts) and met in "every kind of answer" below. */
const HOLD: [file: string, type: string, parts: string[]][] = [
  ["kernel/src/model.rs", "Op", ["Extrude", "EraseRegion", "Batch", "TransformSketch", "Offset", "FollowMe"]],
  ["kernel/src/offset.rs", "OffsetSource", ["Region"]],
  ["kernel/src/sweep.rs", "Profile", ["Region"]],
  ["kernel/src/model.rs", "OpOutcome", ["SketchEdited", "Drawn", "Batch", "SketchMoved", "SketchCopied", "ObjectCollapsed"]],
  ["kernel/src/mesh.rs", "PartKind", ["Region"]],
  ["inference/src/pick.rs", "Entity", ["Region"]],
  ["inference/src/scene.rs", "SurfaceRef", ["Region"]],
  ["inference/src/pick.rs", "SurfaceHit", ["at"]],
  ["inference/src/pick.rs", "Picked", ["entity", "surface"]],
  ["inference/src/infer.rs", "Inference", ["entity", "surface", "picked", "adjacent"]],
];

describe("the kernel's types", () => {
  it.each(HOLD)("%s: %s holds a region id where regionIds.ts looks for one", (file, type, parts) => {
    const src = readFileSync(`crates/${file}`, "utf8");
    const at = src.search(new RegExp(`^pub (enum|struct) ${type} \\{`, "m"));
    expect(at).toBeGreaterThan(0);
    // Each part with the comments above it and what is in it.
    const text = new Map<string, string>();
    let name = "";
    let above = "";
    for (const line of src.slice(at, src.indexOf("\n}", at)).split("\n").slice(1)) {
      const starts = /^ {4}(?:pub )?([A-Za-z]\w*)/.exec(line);
      if (starts) {
        name = starts[1];
        text.set(name, above + line);
        above = "";
      } else if (/^ {4}(\/\/|#)/.test(line)) above += line;
      else text.set(name, text.get(name) + line);
    }
    const holds = /[Rr]egion|\binside:|\b(OffsetSource|Profile|OpOutcome|Entity|SurfaceHit|SurfaceRef|Picked)\b|<Op>/;
    expect([...text].filter(([, t]) => holds.test(t)).map(([n]) => n)).toEqual(parts);
  });
});

const pkg = path.resolve(__dirname, "../wasm/pkg");
const built = existsSync(path.join(pkg, "sawhorse_wasm_bg.wasm"));

/** The worker module as a worker would run it: a copy of its own, a kernel of its own, and
 * what goes in and out cloned. */
function worker(): Worker {
  const w = { onmessage: null as ((e: { data: WorkerResponse }) => void) | null, onerror: null, postMessage: (_: WorkerRequest) => undefined as void, terminate: () => void (w.gone = true), gone: false };
  const answer = (r: WorkerResponse) => {
    // (jsdom's clone of a file's bytes is not a Uint8Array of this window.)
    const file = r.ok && r.file !== undefined ? { file: r.file } : {};
    if (!w.gone) w.onmessage?.({ data: { ...structuredClone(r), ...file } as WorkerResponse });
  };
  const scope = { onmessage: null as ((e: { data: WorkerRequest }) => Promise<void>) | null, postMessage: answer };
  const loaded = (async () => {
    vi.resetModules();
    vi.stubGlobal("self", scope);
    const wasm = (await import(/* @vite-ignore */ path.join(pkg, "sawhorse_wasm.js"))) as { initSync(o: { module: Buffer }): void };
    wasm.initSync({ module: readFileSync(path.join(pkg, "sawhorse_wasm_bg.wasm")) });
    await import("./kernel.worker");
  })();
  let turn: Promise<void> = loaded;
  w.postMessage = (m) => {
    const data = structuredClone(m);
    turn = turn.then(() => scope.onmessage!({ data }));
  };
  return w as unknown as Worker;
}

const run = built || process.env.REQUIRE_KERNEL ? describe : describe.skip;

run("region ids through the worker and the kernel", () => {
  let k: KernelClient;
  let restarts: RestartInfo[];
  beforeEach(async () => {
    k = new KernelClient(worker);
    restarts = [];
    k.onRestart = (i) => restarts.push(i);
    await k.init();
  });
  afterEach(() => {
    k.dispose();
    vi.unstubAllGlobals();
  });

  const rect = (x: number): KernelOp => ({ op: "add_rectangle", sketch: 1, x, y: 0, w: 1, h: 1 });
  const guide = (x: number): KernelOp => ({ op: "add_guide", point: [x, 0, 0], dir: null });
  const pull = (region: number): KernelOp => ({ op: "extrude", sketch: 1, region, distance: 0.5 });
  const refusal = (p: Promise<unknown>) => p.then(() => "taken", (e: Error) => e.message);
  /** Each region in the scene with where it is: its triangles' lowest x. */
  const regions = (s: SceneData) => {
    const m = s.mesh;
    const at = new Map<number, number>();
    m.faceIds.forEach((part, t) => {
      const p = m.parts[part];
      if (p.kind !== "region") return;
      for (let c = 0; c < 3; c++) at.set(p.index, Math.min(at.get(p.index) ?? Infinity, m.positions[m.indices[t * 3 + c] * 3]));
    });
    return [...at].sort((a, b) => a[1] - b[1]).map(([id, x]) => ({ id, x }));
  };
  const idsOf = (s: SceneData) => regions(s).map((r) => r.id);
  const solidsAt = (s: SceneData) => s.state.solids.map((o) => o.min[0]).sort((a, b) => a - b);

  /** Three rectangles, the first pulled, then the log started over with a guide: the two
   * left were 2 and 3, and 2 is now the kernel's word for the last one. */
  async function startedOver() {
    for (const x of [0, 2, 4]) await k.apply(rect(x));
    const before = (await k.apply(pull(1))).scene;
    expect(idsOf(before)).toEqual([2, 3]);
    k.startLogOverAtNextEditForTest();
    const r = await k.apply(guide(9));
    expect(r.renumbered).toBe(true);
    expect(k.logTexts()).toHaveLength(1);
    return { before, now: r.scene };
  }

  it("gives the kernel's own ids while the log has never been started over", async () => {
    for (const x of [0, 2, 4]) await k.apply(rect(x));
    const r = await k.apply({ op: "erase_region", sketch: 1, region: 1 });
    expect(r.renumbered).toBeUndefined();
    const drawn = await k.apply(rect(6));
    expect(drawn.outcome).toMatchObject({ regions: [2 ** 32 + 1] });
    expect(idsOf(drawn.scene)).toEqual([2, 3, 2 ** 32 + 1]);
    expect(k.logTexts()).toHaveLength(6);
  });

  it("an id from before names nothing: not in the scene, and refused in every op and query", async () => {
    const { now } = await startedOver();
    expect(idsOf(now).every((id) => id > 3)).toBe(true);
    const same = async () => ({ log: k.logJson(), hash: (await k.apply(guide(1)).then(() => k.undo())).scene.state.stats.hash });
    const { hash } = await same();
    const move = { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 5, 0] };
    for (const region of [1, 2, 3]) {
      for (const op of [
        pull(region),
        { op: "erase_region", sketch: 1, region },
        { op: "transform_sketch", sketch: 1, regions: [region], xform: move },
        { op: "offset", source: { of: "region", sketch: 1, region }, distance: 0.1 },
        { op: "follow_me", profile: { of: "region", sketch: 1, region }, path: [[0, 0, 0], [0, 0, 1]], closed: false },
        { op: "batch", ops: [guide(7), pull(region)] },
      ] as KernelOp[]) {
        const log = k.logJson();
        expect(await refusal(k.apply(op)), op.op).toContain("no region #0");
        expect(k.logJson()).toBe(log);
      }
      expect(await refusal(k.namedBatch("Plugin", [pull(region)]))).toContain("no region #0");
      expect(await refusal(k.outline("region", 1, region))).toContain("no region #0");
      expect(await refusal(k.offsetPreview({ of: "region", sketch: 1, region }, 0.1))).toContain("no region #0");
      expect(await refusal(k.exportFile("svg-outline", { outline: { kind: "region", owner: 1, index: region } }))).toContain("no region #0");
    }
    expect((await same()).hash).toBe(hash);
  });

  it("a new id names its board everywhere, and the log rebuilds the same model", async () => {
    const { now } = await startedOver();
    const [two, four] = regions(now);
    expect([two.x, four.x]).toEqual([2, 4]);
    const ring = await k.outline("region", 1, two.id);
    expect(Math.min(...ring[0].map((p) => p[0]))).toBe(2);
    expect((await k.offsetPreview({ of: "region", sketch: 1, region: four.id }, -0.1)).loops[0][0][0]).toBeGreaterThan(4);
    expect(new TextDecoder().decode(await k.exportFile("svg-outline", { outline: { kind: "region", owner: 1, index: two.id } }))).toContain("<svg");
    // What a pick and a snap answer is the scene's id.
    const down = { origin: [2.4, 0.4, 5], dir: [0, 0, -1], px: { ortho: true, scale: 0.001, eye: [2.4, 0.4, 5], forward: [0, 0, -1] } };
    expect(await k.pick(down as unknown as PickQuery)).toMatchObject({ entity: { kind: "region", region: two.id }, surface: { at: { region: two.id } } });
    expect(JSON.stringify(await k.infer(down as unknown as InferQuery))).toContain(`"region":${two.id}`);
    // A plugin's batch that names the region it draws, and one from the scene.
    await k.namedBatch("Plugin", [rect(6), { op: "extrude", sketch: 1, region: { $ref: 0, path: "regions.0" }, distance: 0.5 }, pull(two.id)]);
    const end = (await k.apply(pull(four.id))).scene;
    expect(solidsAt(end)).toEqual([0, 2, 4, 6]);
    // The log holds the kernel's ids: it replays in a document of its own.
    const other = new KernelClient(worker);
    const replayed = await other.replay(k.logJson());
    expect(replayed.state.stats.hash).toBe(end.state.stats.hash);
    expect(replayed.state.log_hash).toBe(end.state.log_hash);
    other.dispose();
  });

  it("an op already waiting when the log starts over is refused, not done to another board", async () => {
    for (const x of [0, 2, 4]) await k.apply(rect(x));
    await k.apply(pull(1));
    k.startLogOverAtNextEditForTest();
    const first = k.apply(guide(9));
    const waiting = refusal(k.apply(pull(2)));
    const { scene } = await first;
    expect(await waiting).toContain("no region #0");
    expect(solidsAt((await k.apply(guide(10))).scene)).toEqual([0]);
    expect(idsOf(scene)).toHaveLength(2);
  });

  it("the op the log starts over with says what it drew by the old ids, which name nothing", async () => {
    await k.apply(rect(0));
    k.startLogOverAtNextEditForTest();
    const r = await k.apply(rect(2));
    const [id] = (r.outcome as { regions: number[] }).regions;
    expect(r.renumbered).toBe(true);
    expect(idsOf(r.scene)).not.toContain(id);
    expect(await refusal(k.apply(pull(id)))).toContain("no region #0");
  });

  it("Undo and Redo past it each number the regions anew, and only those", async () => {
    const { now } = await startedOver();
    const seen = new Set(idsOf(now));
    for (const step of ["undo", "undo", "redo", "redo", "undo"] as const) {
      const r = await k[step]();
      expect(r.renumbered).toBe(true);
      expect(k.logTexts()).toHaveLength(1);
      for (const id of idsOf(r.scene)) {
        expect(seen.has(id)).toBe(false);
        seen.add(id);
      }
    }
    // A step of this log is undone and redone in it.
    const at = idsOf((await k.apply(guide(1))).scene);
    for (const step of ["undo", "redo"] as const) {
      const r = await k[step]();
      expect(r.renumbered).toBeUndefined();
      expect(idsOf(r.scene)).toEqual(at);
    }
    expect(k.logTexts()).toHaveLength(4);
  });

  // Two documents given the same ops, the log of one started over first: whatever an answer
  // names, a region or a face, by its outline, is the same in both.
  it("every kind of answer names what it named without a start-over, a face as well as a region", async () => {
    const plain = new KernelClient(worker);
    await plain.init();
    const docs = [plain, k];
    for (const d of docs) for (const x of [0, 2, 4, 6, 8, 10, 12]) await d.apply(rect(x));
    for (const d of docs) await d.apply(pull(1));
    k.startLogOverAtNextEditForTest();
    const scenes = [(await plain.apply(guide(99))).scene, (await k.apply(guide(99))).scene];
    const renumbered = Math.min(...idsOf(scenes[1]));
    expect(renumbered).toBeGreaterThan(Math.max(...idsOf(scenes[0])));

    type Named = { sketch?: number | null; object?: number };
    const solidsOf = (s: SceneData) => s.state.solids.map((o) => [o.id, o.min, o.max, o.volume.toFixed(9)]);
    /** Its rings, each from the same point on (where one starts differs between the two). */
    const outline = async (d: KernelClient, part: "region" | "face", owner: number, id: number) =>
      (await d.outline(part, owner, id)).map((ring) => {
        const first = ring.reduce((a, p, i) => (String(ring[a]) <= String(p) ? a : i), 0);
        return [...ring.slice(first), ...ring.slice(0, first)];
      });
    /** The face ids met in each document: the same ones. */
    const faces: number[][] = [[], []];
    /** An answer with each region and face in it replaced by its outline. */
    const named = async (d: KernelClient, v: unknown, on: Named = {}): Promise<unknown> => {
      if (typeof v !== "object" || v === null) return v;
      if (Array.isArray(v)) return Promise.all(v.map((x) => named(d, x, on)));
      const o = v as Record<string, unknown>;
      const at = { sketch: (o.sketch as number | undefined) ?? on.sketch, object: (o.object as number | undefined) ?? on.object };
      const region = (id: number, sketch = at.sketch) => {
        if (d === k) expect(id).toBeGreaterThanOrEqual(renumbered);
        return outline(d, "region", sketch!, id);
      };
      const face = (id: number) => {
        faces[docs.indexOf(d)].push(id);
        return outline(d, "face", at.object!, id);
      };
      const out: Record<string, unknown> = {};
      for (const [key, x] of Object.entries(o)) {
        if (key === "region") out[key] = await region(x as number);
        else if (key === "face") out[key] = await face(x as number);
        else if (key === "faces") out[key] = await Promise.all((x as number[]).map(face));
        else if (key === "regions") out[key] = await Promise.all((x as (number | [number, number])[]).map((r) => (typeof r === "number" ? region(r) : region(r[1], r[0]))));
        else if (key === "inside" && x !== null) out[key] = await (o.sketch === null ? face : region)(x as number);
        else out[key] = await named(d, x, at);
      }
      return out;
    };

    const met = new Set<string>();
    const kinds = (o: OpOutcome) => {
      met.add(o.kind === "drawn" ? `drawn in ${o.sketch === null ? "a solid" : "a sketch"}` : o.kind);
      if (o.kind === "batch") o.outcomes.forEach(kinds);
    };
    /** One op, or a plugin's batch of them, in both documents; `at(x)` is the region there. */
    const both = async (op: (at: (x: number) => number) => KernelOp | unknown[], object?: number) => {
      const say: unknown[] = [];
      for (const [i, d] of docs.entries()) {
        const o = op((x) => regions(scenes[i]).find((r) => r.x === x)!.id);
        const r = await (Array.isArray(o) ? d.namedBatch("Plugin", o) : d.apply(o));
        expect(r.renumbered).toBeUndefined();
        scenes[i] = r.scene;
        if (d === k) kinds(r.outcome);
        say.push(await named(d, r.outcome, { sketch: 1, object }));
      }
      expect(say[1]).toEqual(say[0]);
      expect(faces[1]).toEqual(faces[0]);
      // (Not the hash: a sweep numbers its corners from where the region's ring starts.)
      expect(solidsOf(scenes[1])).toEqual(solidsOf(scenes[0]));
      return say[1] as { inside: V3[][]; regions: V3[][][]; outcomes: { inside: V3[][] }[] };
    };
    const square = (x: number, y: number, z: number, w: number): V3[] => [[x, y, z], [x + w, y, z], [x + w, y + w, z], [x, y + w, z]];
    const on = (target: Extract<KernelOp, { op: "draw" }>["target"], points: V3[]): KernelOp => ({ op: "draw", target, points, closed: true });
    const move = (translation: V3): Xform => ({ linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation });
    const low = (rings: V3[][]) => Number(Math.min(...rings[0].map((p) => p[0])).toFixed(9));

    // On the solid's top: what is enclosed is a face, by the number the kernel gave it.
    const top = { on: "face" as const, object: 1, face: 2 };
    expect(low((await both(() => on(top, square(0.4, 0.4, 0.5, 0.2)), 1)).inside)).toBe(0.4);
    expect(low((await both(() => ({ op: "offset", source: { of: "face", object: 1, face: 2 }, distance: -0.05 }), 1)).inside)).toBe(0.05);
    // What a plugin gets back for it, and its placeholder for the same face.
    const plugin = await both(() => [on(top, square(0.1, 0.1, 0.5, 0.2)), { op: "push_pull", object: 1, face: { $ref: 0, path: "inside" }, distance: 0.25 }, rect(20)], 1);
    expect(low(plugin.outcomes[0].inside)).toBe(0.1);
    // In a sketch: a region.
    await both((at) => ({ op: "extrude", sketch: 1, region: at(2), distance: 0.5 }));
    await both(() => ({ op: "offset", source: { of: "edges", points: square(2, 0, 0.5, 1), closed: true, normal: [0, 0, 1], object: 2 }, distance: -0.1 }), 2);
    expect(low((await both(() => on({ on: "sketch", sketch: 1 }, square(30, 0, 0, 1)))).inside)).toBe(30);
    expect(low((await both(() => on({ on: "plane", origin: [0, 0, 3], normal: [0, 0, 1] }, square(31, 0, 3, 1)))).inside)).toBe(31);
    expect(low((await both((at) => ({ op: "offset", source: { of: "region", sketch: 1, region: at(4) }, distance: -0.1 }))).inside)).toBe(4.1);
    expect(low((await both(() => ({ op: "batch", ops: [rect(33), on({ on: "sketch", sketch: 1 }, square(35, 0, 0, 1))] }))).outcomes[1].inside)).toBe(35);
    // Moved in its plane, lifted to another, copied, erased, swept.
    const moved = (r: { regions: V3[][][] }) => r.regions.map(low);
    expect(moved(await both((at) => ({ op: "transform_sketch", sketch: 1, regions: [at(6)], xform: move([0, 5, 0]) })))).toEqual([6]);
    expect(moved(await both((at) => ({ op: "transform_sketch", sketch: 1, regions: [at(8)], xform: move([0, 0, 1]) })))).toEqual([8]);
    expect(moved(await both((at) => ({ op: "transform_sketch", sketch: 1, regions: [at(10)], xform: move([0, 9, 0]), copy: true, count: 2 })))).toEqual([10, 10]);
    await both((at) => ({ op: "erase_region", sketch: 1, region: at(12) }));
    await both((at) => ({ op: "follow_me", profile: { of: "region", sketch: 1, region: at(20) }, path: [[20, 0, 0], [20, 0, 1]], closed: false }));
    // A solid pushed flat: its region is back.
    await both((at) => ({ op: "extrude", sketch: 1, region: at(30), distance: 0.5 }));
    const flat = scenes[1].state.objects.at(-1)!;
    expect(moved(await both(() => ({ op: "push_pull", object: flat, face: 2, distance: -0.5 }), flat))).toEqual([30]);

    // Every kind HOLD lists.
    const listed = HOLD.find(([, type]) => type === "OpOutcome")![2].map((n) => n.replace(/(?<!^)([A-Z])/g, "_$1").toLowerCase());
    for (const kind of listed.flatMap((n) => (n === "drawn" ? ["drawn in a solid", "drawn in a sketch"] : [n]))) expect(met).toContain(kind);

    // A pick and a snap: on a region, on a face, on a corner of a solid (the face beside it).
    const found = new Set<string>();
    for (const [x, y] of [[33.4, 0.4], [0.7, 0.7], [0, 0], [31.5, 0.5]]) {
      const down = { origin: [x, y, 5], dir: [0, 0, -1], px: { ortho: true, scale: 0.001, eye: [x, y, 5], forward: [0, 0, -1] } };
      const say = await Promise.all(docs.map(async (d) => [await d.pick(down as unknown as PickQuery), await d.infer(down as unknown as InferQuery)] as const));
      const [picked, inference] = say[1];
      for (const [key, e] of Object.entries({ entity: picked?.entity, surface: picked?.surface?.at, snap: inference?.entity, under: inference?.surface?.at, picked: inference?.picked?.entity, adjacent: inference?.adjacent?.at })) if (e) found.add(`${key} ${e.kind}`);
      expect(await named(k, say[1])).toEqual(await named(plain, say[0]));
    }
    for (const key of ["entity", "surface", "under", "picked"]) for (const kind of ["region", "face"]) expect(found).toContain(`${key} ${kind}`);
    expect(found).toContain("adjacent face");
    plain.dispose();
  });

  it("a document rebuilt in a fresh worker keeps its ids, and the old ones still name nothing", async () => {
    const { now } = await startedOver();
    const drawn = await k.apply(rect(6));
    await k.cancel();
    expect(restarts).toHaveLength(1);
    expect(restarts[0].error).toBeUndefined();
    expect(idsOf(restarts[0].scene!)).toEqual(idsOf(drawn.scene));
    expect(restarts[0].scene!.state.stats.hash).toBe(drawn.scene.state.stats.hash);
    for (const region of [1, 2, 3]) expect(await refusal(k.apply(pull(region)))).toContain("no region #0");
    expect(solidsAt((await k.apply(pull(idsOf(now)[0]))).scene)).toEqual([0, 2]);
    // Started over again in the fresh worker: past every id given in the old one.
    const top = Math.max(...idsOf(drawn.scene));
    k.startLogOverAtNextEditForTest();
    expect(Math.min(...idsOf((await k.apply(guide(3))).scene))).toBeGreaterThan(top);
  });

  it("a new document a rebuild falls back to has none of the old regions", async () => {
    const { now } = await startedOver();
    (k as unknown as { mirror: string[] }).mirror.push('{"op":"extrude","sketch":1,"region":99,"distance":1}');
    await k.cancel();
    expect(restarts[0].error).toContain("no region #99");
    const { scene, outcome } = await k.apply(rect(0));
    expect(Math.min(...idsOf(scene))).toBeGreaterThan(Math.max(...idsOf(now)));
    expect((outcome as { regions: number[] }).regions).toEqual(idsOf(scene));
    // One the person makes starts at the beginning, as ever.
    await k.init();
    expect(idsOf((await k.apply(rect(0))).scene)).toEqual([1]);
  });
});

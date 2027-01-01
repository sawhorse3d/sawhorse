// Issue #78: a size typed for a selected board. Driven through the real kernel (WASM): every
// board is made by kernel ops, its size is read and typed through the Select tool, and what
// comes back is measured from the kernel's own corners. Needs `npm run wasm`; skipped without
// the kernel unless REQUIRE_KERNEL is set. In the browser: e2e/typed-size.spec.ts.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { CutList, DocState, Entity, FaceInfo, KernelOp, MeshData, OpOutcome, V3, WasmDoc, Xform } from "../kernel/types";
import { friendlyError, setNameSource } from "../lib/names";
import { add, cross, dot, len, sub } from "./draw";
import { fakeHost, type FakeHost } from "./fakeHost";
import { boxOfFaces, cutAcross, flatBox, ownWay, resize, sizesOf, wireOf } from "./resize";
import { SelectTool } from "./select";
import { rotation, translation } from "./xform";

const pkg = path.resolve(__dirname, "../wasm/pkg");
const built = existsSync(path.join(pkg, "sawhorse_wasm_bg.wasm"));
const runKernel = built || process.env.REQUIRE_KERNEL ? describe : describe.skip;
const tick = () => new Promise((r) => setTimeout(r, 0));
const mm = (x: number) => x / 1000;

type Corner = [number, number];
/** A board made by drawing its long side (`profile`, mm: along, up) and pushing it `wide` mm. */
const side = (profile: Corner[], wide: number): KernelOp[] => [
  { op: "draw", target: { on: "plane", origin: [0, 0, 0], normal: [0, 1, 0] }, points: profile.map(([x, z]): V3 => [mm(x), 0, mm(z)]), closed: true },
  // Sketch 1 is the ground's, there from the start.
  { op: "extrude", sketch: 2, region: 1, distance: mm(wide) },
];
const area = (p: Corner[]) => Math.abs(p.reduce((a, [x, z], i) => a + x * p[(i + 1) % p.length][1] - z * p[(i + 1) % p.length][0], 0)) / 2;

const PLAIN: Corner[] = [[0, 0], [600, 0], [600, 40], [0, 40]];
/** A 30 mm long tenon at each end, 10 mm shoulders above and below. */
const TENONS: Corner[] = [[0, 10], [30, 10], [30, 0], [570, 0], [570, 10], [600, 10], [600, 30], [570, 30], [570, 40], [30, 40], [30, 30], [0, 30]];
/** A dado 20 wide and 8 deep, a little before the middle. */
const DADO: Corner[] = [[0, 0], [600, 0], [600, 40], [300, 40], [300, 32], [280, 32], [280, 40], [0, 40]];
const MITRE: Corner[] = [[0, 0], [600, 0], [560, 40], [0, 40]];
const TAPER: Corner[] = [[0, 0], [600, 0], [600, 20], [0, 40]];

async function bench(ops: KernelOp[]) {
  const mod = (await import(/* @vite-ignore */ path.join(pkg, "sawhorse_wasm.js"))) as { initSync(o: { module: Buffer }): void; document_new(): WasmDoc };
  mod.initSync({ module: readFileSync(path.join(pkg, "sawhorse_wasm_bg.wasm")) });
  const d = mod.document_new();
  const calls = { faces: 0, cutList: 0, outline: 0 };
  let error: string | null = null;
  const h: FakeHost = fakeHost({ _units: "mm" });
  const read = () => {
    const m = d.get_scene_mesh();
    h._mesh = { positions: m.positions(), indices: m.indices(), faceIds: m.face_ids(), edges: m.edges(), edgeOwner: m.edge_owner(), edgeOwners: JSON.parse(m.edge_owners_json()), parts: JSON.parse(m.parts_json()), edgeCurve: m.edge_curves(), curves: JSON.parse(m.curves_json()) } as MeshData;
    m.free();
    h._state = JSON.parse(d.state_json()) as DocState;
    setNameSource(h._state, h._mesh);
  };
  h.lastError = () => error;
  h.apply = async (op, describe) => {
    h.ops.push(op);
    try {
      const outcome = JSON.parse(d.apply_op(JSON.stringify(op))) as OpOutcome;
      error = null;
      read();
      const r = { outcome, scene: { mesh: h._mesh!, state: h._state! } };
      if (describe) h.statuses.push({ text: describe(r), error: false });
      return r;
    } catch (e) {
      error = friendlyError(e instanceof Error ? e.message : String(e));
      h.statuses.push({ text: error, error: true });
      return null;
    }
  };
  const faces = (object: number) => JSON.parse(d.faces_json(object)) as FaceInfo[];
  h.faces = async (object) => (calls.faces++, faces(object));
  h.cutList = async () => (calls.cutList++, cutList());
  h.outline = async (t) => {
    calls.outline++;
    const [owner, index] = t.kind === "face" ? [t.object, t.face] : t.kind === "region" ? [t.sketch, t.region] : t.kind === "curve" ? [t.sketch, t.curve] : [t.object, t.curve];
    return JSON.parse(d.outline(t.kind, owner, index)) as V3[][];
  };
  const cutList = () => JSON.parse(d.cut_list(JSON.stringify({ rounding: "sixteenth", visible_only: false }))) as CutList;
  for (const op of ops) d.apply_op(JSON.stringify(op));
  read();
  const tool = new SelectTool(h);
  const look = async () => {
    tool.selectionSettled();
    await tick();
    return h.values.at(-1) ?? "";
  };
  const wire = (object: number) => wireOf(faces(object).flatMap((f) => JSON.parse(d.outline("face", object, f.id)) as V3[][]));
  return {
    d,
    h,
    tool,
    calls,
    look,
    cutList,
    wire,
    faces,
    /** Select it and read the box. */
    select: async (...es: Entity[]) => {
      h.sel = es;
      return look();
    },
    /** Type into the box, press Enter; the status line's last words. */
    type: async (text: string) => {
      tool.onValue(text);
      await tick();
      await look();
      return h.statuses.at(-1)?.text ?? "";
    },
    undo: async () => {
      d.undo();
      read();
      return look();
    },
    redo: async () => {
      d.redo();
      read();
      return look();
    },
    objects: () => h._state!.graph.objects.map((o) => o.id),
    stats: () => h._state!.stats,
    hash: () => d.document_hash(),
    /** Every corner of every solid, to a tenth of a nanometre, sorted. */
    corners: () => h._state!.graph.objects.flatMap((o) => wire(o.id).points.map((p) => p.map((x) => (Math.round(x * 1e10) / 1e10 + 0).toFixed(10)).join(" "))).sort(),
  };
}
type Bench = Awaited<ReturnType<typeof bench>>;
const solid = (object: number): Entity => ({ kind: "object", object });

/** The distances (mm) from one corner to the next along `a`, from its low end. */
function steps(b: Bench, object: number, a: V3): number[] {
  const t = b.wire(object).points.map((p) => dot(p, a)).sort((x, y) => x - y);
  const levels = t.filter((x, i) => i === 0 || x - t[i - 1] > 1e-7);
  return levels.slice(1).map((x, i) => (x - levels[i]) * 1000);
}
const closeTo = (got: number[], want: number[]) => {
  expect(got).toHaveLength(want.length);
  // 1e-6 mm is the 1e-9 m a joint may not change by.
  got.forEach((x, i) => expect(Math.abs(x - want[i]), `${got} against ${want}`).toBeLessThan(1e-6));
};
const sound = (b: Bench, volume: number) => {
  expect(b.stats().watertight).toBe(true);
  expect(b.stats().volume_m3 * 1e9).toBeCloseTo(volume, 3);
};
const X: V3 = [1, 0, 0];
const Y: V3 = [0, 1, 0];
const Z: V3 = [0, 0, 1];

runKernel("the size of what is selected (#78)", () => {
  it("a plain board: longest first, in the document's units, along its own faces as the cut list has it", async () => {
    const b = await bench(side(PLAIN, 90));
    expect(await b.select(solid(1))).toBe("600, 90, 40");
    expect(b.tool.valueLabel()).toBe("Length, width, thickness");
    b.h._units = "frac-in";
    expect(await b.look()).toBe("~ 23 5/8, ~ 3 9/16, ~ 1 9/16");
    // One call for its faces, none for the whole model's cut list, no outlines.
    expect(b.calls).toEqual({ faces: 1, cutList: 0, outline: 0 });
  });

  it("agrees with the cut list for every kind of board, turned or not", async () => {
    const turn: Xform = rotation([0.1, 0.2, 0.3], [0.2, 0.5, 1], 0.7);
    for (const profile of [PLAIN, TENONS, DADO, MITRE, TAPER])
      for (const op of [[], [{ op: "transform", objects: [1], xform: turn } as KernelOp]]) {
        const b = await bench([...side(profile, 90), ...op]);
        await b.select(solid(1));
        const listed = [...b.cutList().rows[0].occurrences[0].size].sort((x, y) => y - x);
        expect(b.tool.restingValue()).toBe(listed.map((m) => b.h.fmt(m)).join(", "));
        const square = boxOfFaces(b.faces(1));
        if (profile === MITRE || profile === TAPER) expect(square).toBeNull();
        else closeTo(sizesOf(ownWay(square!)).map((m) => m * 1000), listed.map((m) => m * 1000));
      }
  });

  it("a group or component holding one solid has its size; several solids, several things, a face and a guide have none", async () => {
    const b = await bench([...side(PLAIN, 90), { op: "copy", objects: [1], xform: translation([0, 1, 0]) }, { op: "make_group", items: [{ object: 1 }] }]);
    const node = b.h._state!.graph.nodes[0].id;
    expect(await b.select({ kind: "node", node })).toBe("600, 90, 40");
    expect(await b.select({ kind: "node", node }, solid(2))).toBe("");
    expect(b.tool.valueLabel()).toBeNull();
    expect(await b.select({ kind: "face", object: 2, face: 1 })).toBe("");
    expect(b.tool.valueLabel()).toBeNull();
    expect(await b.select()).toBe("");
    expect(b.tool.valueLabel()).toBeNull();
    b.d.apply_op(JSON.stringify({ op: "make_group", items: [{ node }, { object: 2 }] }));
    b.h._state = JSON.parse(b.d.state_json()) as DocState;
    const both = b.h._state.graph.nodes.find((n) => n.parent === null)!.id;
    expect(await b.select({ kind: "node", node: both })).toBe("");
    expect(b.tool.valueLabel()).toBeNull();
  });

  it("measures once for a selection, however often it is asked", async () => {
    const b = await bench(side(MITRE, 90));
    await b.select(solid(1));
    for (let k = 0; k < 50; k++) {
      b.tool.valueLabel();
      b.tool.restingValue();
      await b.look();
    }
    expect(b.calls).toEqual({ faces: 1, cutList: 1, outline: 0 });
  });
});

runKernel("a typed size (#78)", () => {
  it("a plain board, longer and shorter, all three sizes, one undo step each; the end nearer the origin stays", async () => {
    const b = await bench(side(PLAIN, 90));
    await b.select(solid(1));
    const before = b.hash();
    const depth = b.h._state!.undo_depth;
    expect(await b.type("750")).toBe("Solid 1 is 750 × 90 × 40 mm now.");
    sound(b, 750 * 90 * 40);
    expect(b.h._state!.undo_depth).toBe(depth + 1);
    expect(await b.type("500, 120, 18")).toBe("Solid 1 is 500 × 120 × 18 mm now.");
    sound(b, 500 * 120 * 18);
    expect(b.h._state!.undo_depth).toBe(depth + 2);
    const lo = b.wire(1).points.reduce((m, p) => m.map((x, k) => Math.min(x, p[k])) as V3, [9, 9, 9] as V3);
    closeTo(lo.map((x) => x * 1000), [0, 0, 0]);
    expect(await b.undo()).toBe("750, 90, 40");
    await b.undo();
    expect(b.hash()).toBe(before);
    await b.redo();
    expect(await b.redo()).toBe("500, 120, 18");
  });

  it("comes out as Push/Pull on its end makes it", async () => {
    const b = await bench(side(PLAIN, 90));
    await b.select(solid(1));
    await b.type("750");
    const p = await bench(side(PLAIN, 90));
    const end = p.faces(1).find((f) => f.normal[0] > 0.5)!.id;
    p.d.apply_op(JSON.stringify({ op: "push_pull", object: 1, face: end, distance: 0.15 }));
    p.h._state = JSON.parse(p.d.state_json()) as DocState;
    expect(b.corners()).toEqual(p.corners());
  });

  it("fewer sizes change the first ones; an empty place, and one left as shown, stay", async () => {
    const b = await bench(side(PLAIN, 90));
    await b.select(solid(1));
    await b.type(",,18mm");
    expect(b.h.values.at(-1)).toBe("600, 90, 18");
    await b.type("700, 90");
    expect(b.h.values.at(-1)).toBe("700, 90, 18");
    // Shown rounded in inches: a size not typed anew is not made the rounded one.
    b.h._units = "frac-in";
    const shown = await b.look();
    expect(shown).toMatch(/^~/);
    await b.type(shown.replace(/^[^,]+/, "30"));
    sound(b, 762 * 90 * 18);
    const ops = b.h.ops.length;
    await b.type(await b.look());
    expect(b.h.ops).toHaveLength(ops);
  });

  it("length stays length while the board stays selected, and is the longest again when it is selected anew", async () => {
    const b = await bench(side(PLAIN, 90));
    await b.select(solid(1));
    await b.type("50");
    expect(b.h.values.at(-1)).toBe("50, 90, 40");
    await b.type("30");
    expect(b.h.values.at(-1)).toBe("30, 90, 40");
    expect(await b.undo()).toBe("50, 90, 40");
    await b.select();
    expect(await b.select(solid(1))).toBe("90, 50, 40");
  });

  it("a board turned 30 degrees: along its own faces", async () => {
    const turn = rotation([0, 0, 0], Z, Math.PI / 6);
    const b = await bench([...side(TENONS, 90), { op: "transform", objects: [1], xform: turn }]);
    expect(await b.select(solid(1))).toBe("600, 90, 40");
    await b.type("800, 100");
    sound(b, (area(TENONS) + 200 * 40) * 100);
    const along: V3 = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6), 0];
    closeTo(steps(b, 1, along), [30, 740, 30]);
    closeTo(steps(b, 1, Z), [10, 20, 10]);
    // The end nearer the origin, counted along its own length, is where it was.
    expect(Math.min(...b.wire(1).points.map((p) => dot(p, along)))).toBeCloseTo(0, 9);
  });

  it("a tenon at each end keeps its length, its thickness and its shoulders, longer and shorter", async () => {
    const b = await bench(side(TENONS, 90));
    await b.select(solid(1));
    for (const long of [900, 200, 61]) {
      await b.type(String(long));
      sound(b, (area(TENONS) + (long - 600) * 40) * 90);
      closeTo(steps(b, 1, X), [30, long - 60, 30]);
      closeTo(steps(b, 1, Z), [10, 20, 10]);
    }
  });

  it("shorter than the joints leave room for is refused, never folded", async () => {
    const b = await bench(side(TENONS, 90));
    await b.select(solid(1));
    const was = b.hash();
    for (const long of ["60", "59", "10"]) {
      expect(await b.type(long)).toBe("The length must stay over 60 mm, or its joints and cuts would change. Scale (S) stretches all of it.");
      expect(b.h.statuses.at(-1)!.error).toBe(true);
    }
    // All or nothing: a width that could be given is not given alone.
    await b.type("60, 120");
    expect(b.hash()).toBe(was);
    expect(b.h.ops).toEqual([]);
    expect(b.h.values.at(-1)).toBe("600, 90, 40");
  });

  it("a dado near the middle keeps its width, its depth and its place from the end that stays", async () => {
    const b = await bench(side(DADO, 90));
    await b.select(solid(1));
    await b.type("1000, 120");
    sound(b, (area(DADO) + 400 * 40) * 120);
    closeTo(steps(b, 1, X), [280, 20, 700]);
    closeTo(steps(b, 1, Z), [32, 8]);
    await b.type("400");
    closeTo(steps(b, 1, X), [280, 20, 100]);
    // Thicker: the wood under the dado grows, the dado keeps its depth.
    await b.type(",,50");
    closeTo(steps(b, 1, Z), [42, 8]);
  });

  it("a hole through the board stays round, at its size", async () => {
    const ring = Array.from({ length: 24 }, (_, k): V3 => [0.4 + Math.cos((k * Math.PI) / 12) * 0.02, 0.045 + Math.sin((k * Math.PI) / 12) * 0.02, 0]);
    const b = await bench([
      { op: "add_rectangle", sketch: 1, x: 0, y: 0, w: 0.6, h: 0.09 },
      { op: "draw", target: { on: "sketch", sketch: 1 }, points: ring, closed: true, curve: { kind: "circle", centre: [0.4, 0.045, 0] } },
      { op: "extrude", sketch: 1, region: 1, distance: 0.018 },
    ]);
    const hole = 12 * 20 * 20 * Math.sin(Math.PI / 12);
    expect(await b.select(solid(1))).toBe("600, 90, 18");
    sound(b, (600 * 90 - hole) * 18);
    const round = () => {
      const inner = b.wire(1).points.filter((p) => p[0] > 1e-6 && Math.abs(p[0] - Math.max(...b.wire(1).points.map((q) => q[0]))) > 1e-6);
      const mid = inner.reduce((a, p) => add(a, p), [0, 0, 0] as V3).map((x) => x / inner.length) as V3;
      expect(inner).toHaveLength(48);
      for (const p of inner) expect(Math.hypot(p[0] - mid[0], p[1] - mid[1])).toBeCloseTo(0.02, 9);
      return mid;
    };
    await b.type("900, 140, 30");
    sound(b, (900 * 140 - hole) * 30);
    // The longest run of plain board is the 380 mm before the hole: the hole goes with the far end.
    expect(round()[0]).toBeCloseTo(0.7, 9);
    // 75 mm of it are plain beside the hole now: 140 can come down to just over 65.
    expect(await b.type("400, 65")).toContain("The width must stay over 65 mm");
    await b.type("400, 70");
    sound(b, (400 * 70 - hole) * 30);
    round();
    // The curve is still one: its rim can be picked whole.
    expect(b.h._mesh!.curves!.filter((c) => c.owner.kind === "object" && c.kind === "circle").length).toBeGreaterThan(0);
  });

  it("a mitred end keeps its angle", async () => {
    const b = await bench(side(MITRE, 90));
    expect(await b.select(solid(1))).toBe("600, 90, 40");
    await b.type("800");
    sound(b, (area(MITRE) + 200 * 40) * 90);
    closeTo(steps(b, 1, X), [760, 40]);
    // Thicker would change the angle: nothing runs straight up through a mitre.
    expect(await b.type(",,60")).toBe("Its thickness can't be typed: something sloped or curved runs all along it. Scale (S) stretches all of it.");
    sound(b, (area(MITRE) + 200 * 40) * 90);
  });

  it("a taper is refused along it and sized across it", async () => {
    const b = await bench(side(TAPER, 90));
    await b.select(solid(1));
    const was = b.hash();
    const [l, w, t] = b.tool.restingValue()!.split(", ").map(Number);
    expect([l, w, t]).toEqual([600, 90, 40]);
    expect(await b.type("800")).toBe("Its length can't be typed: something sloped or curved runs all along it. Scale (S) stretches all of it.");
    expect(b.hash()).toBe(was);
    await b.type(",120");
    sound(b, area(TAPER) * 120);
    // Up through the 20 mm every part of it has, the slope goes up as it is.
    await b.type(",,45");
    sound(b, (area(TAPER) + 5 * 600) * 120);
  });

  it("a comb of 100 dados (406 faces) and a dowel of 500 sides", async () => {
    const comb: Corner[] = [[0, 0], [3000, 0], [3000, 40]];
    for (let k = 99; k >= 0; k--) comb.push([k * 25 + 30, 40], [k * 25 + 30, 30], [k * 25 + 20, 30], [k * 25 + 20, 40]);
    comb.push([0, 40]);
    const b = await bench(side(comb, 90));
    expect(b.faces(1).length).toBe(406);
    await b.select(solid(1));
    const was = steps(b, 1, X);
    await b.type("3500");
    sound(b, (area(comb) + 500 * 40) * 90);
    closeTo(steps(b, 1, X), [...was.slice(0, -1), was.at(-1)! + 500]);

    const ring = Array.from({ length: 500 }, (_, k): V3 => [Math.cos((k * Math.PI) / 250) * 0.01, Math.sin((k * Math.PI) / 250) * 0.01, 0]);
    const dowel = await bench([
      { op: "draw", target: { on: "plane", origin: [0, 0, 0], normal: [0, 0, 1] }, points: ring, closed: true, curve: { kind: "circle", centre: [0, 0, 0] } },
      { op: "extrude", sketch: 1, region: 1, distance: 0.3 },
    ]);
    await dowel.select(solid(1));
    const v = dowel.stats().volume_m3;
    await dowel.type("400");
    expect(dowel.stats().volume_m3).toBeCloseTo((v * 4) / 3, 12);
    expect(await dowel.type(",30")).toContain("Scale (S)");
    expect(dowel.stats().volume_m3).toBeCloseTo((v * 4) / 3, 12);
  });

  it("zero, negative, absurd and unreadable sizes change nothing", async () => {
    const b = await bench(side(PLAIN, 90));
    await b.select(solid(1));
    const was = b.hash();
    for (const [text, why] of [
      ["0", "A size must be more than zero."],
      ["-5", "A size must be more than zero."],
      ["700, 0", "A size must be more than zero."],
      ["20000m", "larger than 10 km"],
      ["1,2,3,4", "up to three sizes"],
      ["x3", ""],
      ["abc", ""],
      ["45°", ""],
    ]) {
      expect(await b.type(text), text).toContain(why);
      expect(b.h.statuses.at(-1)!.error, text).toBe(true);
    }
    expect(b.h.ops).toEqual([]);
    expect(b.hash()).toBe(was);
    expect(b.h.values.at(-1)).toBe("600, 90, 40");
  });

  it("a component with three copies, one turned and one mirrored: every copy changes, and the same end stays whichever is open", async () => {
    const mirror: Xform = { linear: [[-1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [-0.1, 0, 0] };
    const turned = rotation([0, 0, 0], [0.3, 0.2, 1], 2.1);
    const ends: string[][] = [];
    for (let open = 0; open < 3; open++) {
      const b = await bench([...side(TENONS, 90), { op: "make_component", items: [{ object: 1 }], name: "Rail" }]);
      const first = b.h._state!.graph.nodes[0].id;
      for (const xform of [{ ...turned, translation: [0, 2, 0] as V3 }, mirror]) b.d.apply_op(JSON.stringify({ op: "copy", nodes: [first], xform }));
      b.h._state = JSON.parse(b.d.state_json()) as DocState;
      const nodes = b.h._state.graph.nodes.map((n) => n.id);
      expect(nodes).toHaveLength(3);
      // From outside: its size is there, and typing says what to do.
      expect(await b.select({ kind: "node", node: nodes[open] })).toBe("600, 90, 40");
      const was = b.hash();
      expect(await b.type("800")).toMatch(/^Double-click component 'Rail' \(\d of 3\) to open it, then double-click the solid and type its size\.$/);
      expect(b.hash()).toBe(was);
      // Opened: one step, all three.
      await b.h.apply({ op: "set_context", node: nodes[open] });
      const inside = b.h._state!.graph.objects.find((o) => o.parent === nodes[open])!.id;
      expect(await b.select(solid(inside))).toBe("600, 90, 40");
      const depth = b.h._state!.undo_depth;
      expect(await b.type("800, 120")).toMatch(/^Solid \d is 800 × 120 × 40 mm now, in all 3 copies\.$/);
      expect(b.h._state!.undo_depth).toBe(depth + 1);
      sound(b, 3 * (area(TENONS) + 200 * 40) * 120);
      for (const o of b.objects()) {
        const box = ownWay(boxOfFaces(b.faces(o))!);
        closeTo(steps(b, o, box.axes[0]), [30, 740, 30]);
        closeTo(steps(b, o, box.axes[2]), [10, 20, 10]);
      }
      ends.push(b.corners());
    }
    expect(ends[1]).toEqual(ends[0]);
    expect(ends[2]).toEqual(ends[0]);
  });

  it("one piece of a glue-up, mitred, has a size the cut list does not list", async () => {
    const b = await bench([...side(MITRE, 90), { op: "copy", objects: [1], xform: translation([0, 1, 0]) }, { op: "make_group", items: [{ object: 1 }, { object: 2 }] }]);
    const g = b.h._state!.graph;
    await b.h.apply({ op: "set_context", node: g.nodes[0].id });
    const inside = b.h._state!.graph.objects[0].id;
    expect(await b.select(solid(inside))).toBe("600, 90, 40");
    await b.type("700");
    closeTo(steps(b, inside, X), [660, 40]);
  });

  it("a locked board says so, and does not send anyone to Scale", async () => {
    const b = await bench([...side(PLAIN, 90), { op: "set_locked", items: [{ object: 1 }], locked: true }]);
    await b.select(solid(1));
    const said = await b.type("700");
    expect(said).toContain("locked");
    expect(said).not.toContain("Scale");
  });

  it("sizes typed one after another before the first is done both count", async () => {
    const b = await bench(side(PLAIN, 90));
    await b.select(solid(1));
    b.tool.onValue("700");
    b.tool.onValue(",100");
    await tick();
    sound(b, 700 * 100 * 40);
  });
});

runKernel("a flat shape's size (#78)", () => {
  const rect = (x: number, y: number, w: number, h: number): KernelOp => ({ op: "add_rectangle", sketch: 1, x: mm(x), y: mm(y), w: mm(w), h: mm(h) });
  const region = (r = 1): Entity => ({ kind: "region", sketch: 1, region: r });
  const flat = (b: Bench, r: number) => wireOf(JSON.parse(b.d.outline("region", 1, r)) as V3[][]);

  it("a rectangle alone in its sketch: length and width, undo and redo, and it stays selected", async () => {
    const b = await bench([rect(100, 50, 400, 300)]);
    expect(await b.select(region())).toBe("400, 300");
    expect(b.tool.valueLabel()).toBe("Length, width");
    expect(await b.type("250, 200")).toBe("Region 1 is 250 × 200 mm now.");
    expect(b.h.sel).toHaveLength(1);
    expect(b.h.values.at(-1)).toBe("250, 200");
    const at = flat(b, (b.h.sel[0] as { region: number }).region).points;
    expect(Math.min(...at.map((p) => p[0]))).toBeCloseTo(0.1, 12);
    expect(Math.min(...at.map((p) => p[1]))).toBeCloseTo(0.05, 12);
    expect(b.h.remembered).toHaveLength(1);
    expect(await b.undo()).toBe("400, 300");
    expect(await b.type("1,2,3")).toBe("Type up to two sizes, like 24, 12.");
  });

  it("a turned rectangle, along its own sides", async () => {
    const turn = rotation([0, 0, 0], Z, 0.5);
    const b = await bench([rect(0, 0, 400, 300), { op: "transform_sketch", sketch: 1, regions: [1], xform: turn }]);
    expect(await b.select(region())).toBe("400, 300");
    await b.type("500");
    expect(b.h.values.at(-1)).toBe("500, 300");
    closeTo(sizesOf(flatBox(flat(b, (b.h.sel[0] as { region: number }).region), Z)!).map((m) => m * 1000).sort((x, y) => y - x), [500, 300]);
  });

  it("a shape beside another one takes their shared edge with it, as Scale does: nothing tears", async () => {
    const b = await bench([rect(0, 0, 400, 300), rect(400, 0, 200, 300)]);
    expect(b.stats().regions).toBe(2);
    const left = [1, 2].find((r) => flat(b, r).points.every((p) => p[0] < 0.401))!;
    await b.select(region(left));
    await b.type("450");
    expect(b.stats().regions).toBe(2);
    const sizes = b.h._mesh!.parts.filter((p) => p.kind === "region").map((p) => sizesOf(flatBox(flat(b, p.index), Z)!).map((m) => Math.round(m * 1e6) / 1e3).sort((x, y) => y - x));
    expect(sizes.sort((p, q) => q[0] - p[0])).toEqual([[450, 300], [300, 150]]);
  });

  it("a hole in it goes along as the circle it is; a circle alone has no sizes here", async () => {
    const ring = Array.from({ length: 24 }, (_, k): V3 => [0.35 + Math.cos((k * Math.PI) / 12) * 0.02, 0.15 + Math.sin((k * Math.PI) / 12) * 0.02, 0]);
    const b = await bench([rect(0, 0, 400, 300), { op: "draw", target: { on: "sketch", sketch: 1 }, points: ring, closed: true, curve: { kind: "circle", centre: [0.35, 0.15, 0] } }]);
    const disc = [1, 2].find((r) => flat(b, r).points.length === 24)!;
    expect(await b.select(region(disc))).toBe("");
    expect(b.tool.valueLabel()).toBeNull();
    await b.select(region(disc === 1 ? 2 : 1));
    await b.type("600");
    const c = b.h._mesh!.curves!;
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ kind: "circle", closed: true });
    expect(c[0].radius).toBeCloseTo(0.02, 9);
    expect(c[0].centre![0]).toBeCloseTo(0.55, 9);
  });

  it("a triangle is refused, with the way that works", async () => {
    const b = await bench([{ op: "draw", target: { on: "plane", origin: [0, 0, 0], normal: [0, 0, 1] }, points: [[0, 0, 0], [0.4, 0, 0], [0.1, 0.3, 0]], closed: true }]);
    await b.select(region());
    const was = b.hash();
    expect(await b.type("500")).toContain("Scale (S) stretches all of it.");
    expect(b.hash()).toBe(was);
  });
});

describe("where a board is cut across", () => {
  const box = (xs: number[]): V3[][] => [[...xs.map((x): V3 => [x, 0, 0]), ...[...xs].reverse().map((x): V3 => [x, 1, 0])]];

  it("the longest stretch with no corner in it; of equal ones the farthest from the end that stays", () => {
    expect(cutAcross(wireOf(box([0, 2, 7, 10])), X)).toEqual({ at: 4.5, room: 5 });
    expect(cutAcross(wireOf(box([0, 4, 6, 10])), X)).toEqual({ at: 8, room: 4 });
  });

  it("never where an edge slopes across, and nowhere when one slopes all along", () => {
    const mitre = wireOf([[[0, 0, 0], [10, 0, 0], [4, 1, 0], [0, 1, 0]]]);
    expect(cutAcross(mitre, X)).toEqual({ at: 2, room: 4 });
    expect(cutAcross(wireOf([[[0, 0, 0], [10, 0, 0], [10, 1, 0], [0, 2, 0]]]), X)).toBeNull();
  });

  it("never through a round, though a segment of it runs along; through the flat between two rounded edges", () => {
    const arc = (x: number, y: number, from: number, n: number, r: number) => Array.from({ length: n + 1 }, (_, k): V3 => [x + r * Math.cos(from + (k * Math.PI) / 2 / n), y + r * Math.sin(from + (k * Math.PI) / 2 / n), 0]);
    const q = Math.PI / 2;
    const circle = [0, 1, 2, 3].flatMap((k) => arc(0, 0, k * q + q / 12, 6, 1).slice(0, -1));
    expect(Math.max(...wireOf([circle]).edges.map(({ ends: [i, j] }) => Math.abs(circle[i][0] - circle[j][0])))).toBeCloseTo(0.261, 3);
    expect(cutAcross(wireOf([circle]), X)).toBeNull();
    const rounded = [...arc(9, 1, -q, 6, 1), ...arc(9, 3, 0, 6, 1), ...arc(1, 3, q, 6, 1), ...arc(1, 1, 2 * q, 6, 1)];
    expect(cutAcross(wireOf([rounded]), X)!.room).toBeCloseTo(8, 9);
    expect(cutAcross(wireOf([rounded]), Y)!.room).toBeCloseTo(2, 9);
  });

  it("moves what lies past the cut and nothing else", () => {
    const r = resize(wireOf(box([0, 2, 7, 10])), [X, Y], [12, null]);
    if (!r.ok) throw new Error("refused");
    expect(r.shifts).toHaveLength(1);
    expect(r.shifts[0].by).toEqual([2, 0, 0]);
    expect(r.shifts[0].points.map((p) => p[0]).sort((a, b) => a - b)).toEqual([7, 7, 10, 10]);
    expect(resize(wireOf(box([0, 2, 7, 10])), [X, Y], [5, null])).toEqual({ ok: false, why: "joints", size: 0, above: 5 });
  });

  it("the end that stays is the same in a frame however that frame is turned or mirrored", () => {
    const board = { axes: [X, Y, Z], lo: [0, 0, 0], hi: [3, 2, 1] };
    const flipped = ownWay(board, [[-1, 0, 0], [0, 1, 0], [0, 0, 1]]);
    expect(flipped.axes[0].map((x) => x + 0)).toEqual([-1, 0, 0]);
    expect([flipped.lo[0], flipped.hi[0]]).toEqual([-3, -0]);
    const { axes } = ownWay({ axes: [[Math.SQRT1_2, -Math.SQRT1_2, 0], [-Math.SQRT1_2, -Math.SQRT1_2, 0], Z], lo: [0, 0, 0], hi: [3, 2, 1] });
    expect(axes[0][0]).toBeGreaterThan(0);
    expect(axes[1][0]).toBeGreaterThan(0);
    expect(len(cross(axes[0], sub(axes[0], [0, 0, 0])))).toBe(0);
  });
});

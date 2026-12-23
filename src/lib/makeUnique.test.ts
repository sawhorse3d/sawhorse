// #198: Make Unique is offered for one component instance whose component has another copy:
// one rule, `canMakeUnique`, read by the Edit menu, the 3D view's right-click menu (which is
// the Edit menu's own item) and the Outliner's. Held here against what the kernel does with
// the op on every group and instance of a document, for the kinds of copy there are.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { DocState, Entity, KernelOp, SceneGraph, WasmDoc } from "../kernel/types";
import { canMakeUnique, graphOf } from "./scope";

const pkg = path.resolve(__dirname, "../wasm/pkg");
const built = existsSync(path.join(pkg, "sawhorse_wasm_bg.wasm"));
if (!built && process.env.REQUIRE_KERNEL === "1") throw new Error("REQUIRE_KERNEL=1 but src/wasm/pkg is missing: run npm run wasm");

interface Mod {
  initSync(o: { module: Uint8Array }): void;
  document_new(): WasmDoc;
  document_replay(ops: string): WasmDoc;
}

async function kernel(): Promise<Mod> {
  const mod = (await import(/* @vite-ignore */ path.join(pkg, "sawhorse_wasm.js"))) as Mod;
  mod.initSync({ module: readFileSync(path.join(pkg, "sawhorse_wasm_bg.wasm")) });
  return mod;
}

const node = (n: number): Entity => ({ kind: "node", node: n });
const along = (x: number) => ({ linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [x, 0, 0] }) as never;
const apply = (d: WasmDoc, op: KernelOp) => void d.apply_op(JSON.stringify(op));
const graph = (d: WasmDoc): SceneGraph => graphOf(JSON.parse(d.state_json()) as DocState);

/** A document with one box, solid 1, on the ground. */
function boxed(mod: Mod): WasmDoc {
  const d = mod.document_new();
  apply(d, { op: "add_rectangle", sketch: 1, x: 0, y: 0, w: 1, h: 1 } as KernelOp);
  apply(d, { op: "extrude", sketch: 1, region: 1, distance: 1 });
  return d;
}

/** What the kernel does with Make Unique on `n`, tried on a copy of the document: null when
 * it takes it, else its refusal. */
function refusal(mod: Mod, d: WasmDoc, n: number): string | null {
  try {
    apply(mod.document_replay(d.op_log_json()), { op: "make_unique", node: n });
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** The nodes the rule offers Make Unique for, once every node of the document is seen to get
 * the kernel's answer: offered where it is taken, not offered where it is refused. A locked
 * instance with other copies is the one difference: offered, and refused as locked. */
function offered(mod: Mod, d: WasmDoc): number[] {
  const g = graph(d);
  for (const n of g.nodes) {
    const no = refusal(mod, d, n.id);
    if (n.locked && canMakeUnique(g, [node(n.id)])) expect(no, `node ${n.id}`).toMatch(/locked/);
    else expect(no === null, `node ${n.id}: ${no}`).toBe(canMakeUnique(g, [node(n.id)]));
  }
  return g.nodes.filter((n) => canMakeUnique(g, [node(n.id)])).map((n) => n.id);
}

describe("#198: what Make Unique is offered for", () => {
  const g = {
    nodes: [
      { id: 1, kind: "group", definition: null, parent: null },
      { id: 2, kind: "instance", definition: 1, parent: null },
      { id: 3, kind: "instance", definition: 1, parent: null },
      { id: 4, kind: "instance", definition: 2, parent: null },
    ],
    objects: [],
    meshes: [],
    sketches: [],
    definitions: [
      { id: 1, name: "Shelf", instances: 2 },
      { id: 2, name: "Side", instances: 1 },
    ],
  } as unknown as SceneGraph;

  it("one instance with another copy; not the only copy, a group, a solid, two things, nothing or something gone", () => {
    expect(canMakeUnique(g, [node(2)])).toBe(true);
    expect(canMakeUnique(g, [node(3)])).toBe(true);
    expect(canMakeUnique(g, [node(4)])).toBe(false);
    expect(canMakeUnique(g, [node(1)])).toBe(false);
    expect(canMakeUnique(g, [{ kind: "object", object: 2 }])).toBe(false);
    expect(canMakeUnique(g, [node(2), node(3)])).toBe(false);
    // An imported mesh's row in the Outliner stands for nothing that can be selected.
    expect(canMakeUnique(g, [node(2), null])).toBe(false);
    expect(canMakeUnique(g, [null])).toBe(false);
    expect(canMakeUnique(g, [])).toBe(false);
    expect(canMakeUnique(g, [node(9)])).toBe(false);
  });
});

describe.skipIf(!built)("#198: the rule against the kernel", () => {
  it("one copy, a second, Undo, Redo, and the second deleted and brought back", async () => {
    const mod = await kernel();
    const d = boxed(mod);
    apply(d, { op: "make_component", items: [{ object: 1 }], name: "Side" });
    expect(offered(mod, d)).toEqual([]);
    apply(d, { op: "copy", nodes: [1], xform: along(3) });
    expect(offered(mod, d)).toEqual([1, 2]);
    d.undo();
    expect(offered(mod, d)).toEqual([]);
    d.redo();
    expect(offered(mod, d)).toEqual([1, 2]);
    apply(d, { op: "delete_node", node: 2 });
    expect(offered(mod, d)).toEqual([]);
    d.undo();
    expect(offered(mod, d)).toEqual([1, 2]);
    // Made unique, neither has another copy.
    apply(d, { op: "make_unique", node: 2 });
    expect(offered(mod, d)).toEqual([]);
  });

  it("a hidden copy counts, and so does a locked one; a group is never offered it", async () => {
    const mod = await kernel();
    const d = boxed(mod);
    apply(d, { op: "make_component", items: [{ object: 1 }], name: "Side" });
    apply(d, { op: "copy", nodes: [1], xform: along(3) });
    apply(d, { op: "set_hidden", items: [{ node: 2 }], hidden: true });
    expect(offered(mod, d)).toEqual([1, 2]);
    apply(d, { op: "set_locked", items: [{ node: 2 }], locked: true });
    expect(offered(mod, d)).toEqual([1, 2]);
    expect(refusal(mod, d, 1)).toBeNull();
    apply(d, { op: "make_group", items: [{ node: 1 }] });
    expect(graph(d).nodes.map((n) => [n.id, n.kind])).toEqual([
      [1, "instance"],
      [2, "instance"],
      [3, "group"],
    ]);
    expect(offered(mod, d)).toEqual([1, 2]);
  });

  it("a component inside a component: each copy of the outer one holds a copy of the inner one, and they count", async () => {
    const mod = await kernel();
    const d = boxed(mod);
    apply(d, { op: "make_component", items: [{ object: 1 }], name: "Inner" });
    apply(d, { op: "make_component", items: [{ node: 1 }], name: "Outer" });
    // One of each: neither.
    expect(offered(mod, d)).toEqual([]);
    apply(d, { op: "copy", nodes: [graph(d).nodes.find((n) => n.label === "Outer")!.id], xform: along(3) });
    const all = graph(d);
    expect(all.nodes.map((n) => n.label).sort()).toEqual(["Inner", "Inner", "Outer", "Outer"]);
    expect(offered(mod, d)).toEqual(all.nodes.map((n) => n.id));
    // The same with a copy open, where the inner one can be selected.
    apply(d, { op: "set_context", node: all.nodes.find((n) => n.label === "Outer")!.id });
    expect(offered(mod, d)).toEqual(all.nodes.map((n) => n.id));
  });
});

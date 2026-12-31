// Tests only (#238): a document in the real WASM kernel with boards and sheets laid out side
// by side, and its nesting.
import { readFileSync } from "node:fs";
import path from "node:path";
import type { CutList, Nesting, WasmDoc } from "../kernel/types";

const IN = 0.0254;
const pkg = path.resolve(__dirname, "../wasm/pkg");

export interface TestPart {
  name: string;
  /** Inches: thickness, width, length. */
  size: [number, number, number];
  copies?: number;
}

export async function kernelDoc(parts: TestPart[], ops: object[] = []): Promise<{ op: (o: object) => Record<string, unknown>; cutList: () => CutList; nest: (o?: object) => Nesting }> {
  const mod = (await import(/* @vite-ignore */ path.join(pkg, "sawhorse_wasm.js"))) as { initSync(o: { module: Uint8Array }): void; document_new(): WasmDoc };
  mod.initSync({ module: readFileSync(path.join(pkg, "sawhorse_wasm_bg.wasm")) });
  const d = mod.document_new();
  const op = (o: object) => JSON.parse(d.apply_op(JSON.stringify(o))) as Record<string, unknown>;
  let x = 0;
  for (const { name, size: [t, w, l], copies = 1 } of parts) {
    const drawn = op({ op: "draw", target: { on: "plane", origin: [0, 0, 0], normal: [0, 0, 1] }, points: [[x, 0], [x + w, 0], [x + w, l], [x, l]].map(([a, b]) => [a * IN, b * IN, 0]), closed: true });
    const made = op({ op: "extrude", sketch: drawn.sketch, region: drawn.inside, distance: t * IN });
    const c = op({ op: "make_component", items: [{ object: made.object }], name });
    if (copies > 1) op({ op: "array", objects: [], nodes: [c.instance], xform: { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, (t + 1) * IN] }, count: copies - 1 });
    x += w + 2;
  }
  for (const o of ops) op(o);
  return { op, cutList: () => JSON.parse(d.cut_list("{}")) as CutList, nest: (o = {}) => JSON.parse(d.nest(JSON.stringify(o))) as Nesting };
}

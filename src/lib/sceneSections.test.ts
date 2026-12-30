// #226: a scene saved while the model has no section plane remembers that none cut, and the
// kernel (WASM, as the worker runs it) keeps that through Save and Open. The scene the app
// makes is tested in e2e/sections.spec.ts. Needs `npm run wasm`; skipped without the kernel
// unless REQUIRE_KERNEL is set.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { DocState, WasmDoc } from "../kernel/types";
import { sceneSectionsOf } from "./sections";

const pkg = path.resolve(__dirname, "../wasm/pkg");
const built = existsSync(path.join(pkg, "sawhorse_wasm_bg.wasm"));
type Mod = { initSync(o: { module: Buffer }): void; document_new(): WasmDoc };
async function kernel(): Promise<Mod> {
  const mod = (await import(/* @vite-ignore */ path.join(pkg, "sawhorse_wasm.js"))) as Mod;
  mod.initSync({ module: readFileSync(path.join(pkg, "sawhorse_wasm_bg.wasm")) });
  return mod;
}
const run = built || process.env.REQUIRE_KERNEL ? describe : describe.skip;

run("a scene saved with no section plane in the model (#226)", () => {
  it("records that none cut, keeps it in the file, and switches off and shows a plane made later", async () => {
    const mod = await kernel();
    const state = (d: WasmDoc) => JSON.parse(d.state_json()) as DocState;
    const apply = (d: WasmDoc, op: object) => d.apply_op(JSON.stringify(op));
    const view = { eye: [3, -3, 2], target: [0, 0, 0], up: [0, 0, 1], fov: 35, parallel: false };
    const planes = (d: WasmDoc) => (state(d).graph?.sections ?? []).map((s) => ({ active: s.active, hidden: s.hidden }));

    const d = mod.document_new();
    const now = sceneSectionsOf(state(d).graph);
    expect(now).toEqual({ active: [], hidden: [] });
    apply(d, { op: "add_scene", scene: { name: "Whole", ...view, sections: now } });
    apply(d, { op: "add_scene", scene: { name: "Says nothing", ...view } });

    const e = mod.document_new();
    e.open_shz(d.save_shz("mm", new Uint8Array()));
    expect(e.document_hash()).toBe(d.document_hash());
    expect(state(e).scenes.map((s) => s.sections)).toEqual([{}, undefined]);

    apply(e, { op: "add_section", origin: [0, 0, 1], normal: [0, 0, -1] });
    apply(e, { op: "set_section_hidden", section: state(e).graph!.sections![0].id, hidden: true });
    apply(e, { op: "activate_scene", name: "Says nothing" });
    expect(planes(e)).toEqual([{ active: true, hidden: true }]);
    apply(e, { op: "activate_scene", name: "Whole" });
    expect(planes(e)).toEqual([{ active: false, hidden: false }]);
  });
});

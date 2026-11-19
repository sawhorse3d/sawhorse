// @vitest-environment node
// The last check against files the real writer makes: every cabinet preset, nested on 4 x 4
// plywood with CNC spacing in either unit system, written with the overcut, must pass the
// independent checker for a 1/4 in profile bit (a false positive would block a legitimate
// export: the corner of a dado that runs out of a part, drawn past it both ways, was one).
// Needs `npm run wasm`; skipped without the kernel unless REQUIRE_KERNEL is set.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, importOp, MATERIALS, plan, PRESETS } from "../../plugins/cabinet-generator/cabinet.js";
import { cncSettings } from "../components/NestingSection";
import type { DocState, FaceInfo, Nesting, V3 } from "../kernel/types";
import { routerShare } from "./cnc";
import { measureNest } from "./measure";
import { nestingDxf } from "./dxf";
import { sheetSetOps } from "./sheetset";
import { sheetGate } from "./sheetGate";

const pkg = path.resolve(__dirname, "../wasm/pkg");
const built = existsSync(path.join(pkg, "sawhorse_wasm_bg.wasm"));
const run = built || process.env.REQUIRE_KERNEL ? describe : describe.skip;

run("the last check on real cabinet files", () => {
  for (const metric of [false, true]) {
    for (const preset of PRESETS as { id: string }[]) {
      it(`${preset.id}, ${metric ? "metric" : "inch"}: every sheet file passes`, async () => {
        const mod = (await import(/* @vite-ignore */ path.join(pkg, "sawhorse_wasm.js"))) as { initSync(o: { module: Buffer }): void; document_new(): any };
        mod.initSync({ module: readFileSync(path.join(pkg, "sawhorse_wasm_bg.wasm")) });
        const d = mod.document_new();
        const s = applyPreset(defaults(metric), preset.id, metric);
        const p = plan(s, metric);
        expect(p.error).toBeNull();
        d.apply_named_batch(JSON.stringify({ name: "Generate cabinet", ops: [importOp(p.parts, [0, 0, 0], s.name, s.name, Object.values(MATERIALS))] }));
        const lib = (JSON.parse(d.nest("{}")) as Nesting).library;
        d.apply_op(JSON.stringify(sheetSetOps(lib, 48 * 0.0254, 48 * 0.0254).op));
        const lib2 = (JSON.parse(d.nest("{}")) as Nesting).library;
        d.apply_op(JSON.stringify({ op: "set_nest_settings", settings: { ...lib2.settings, ...cncSettings(metric) } }));
        const n = routerShare(JSON.parse(d.nest("{}")) as Nesting);
        const st = JSON.parse(d.state_json()) as DocState;
        const measured = await measureNest(
          {
            faces: async (o: number) => JSON.parse(d.faces_json(o)) as FaceInfo[],
            outline: async (_k: string, owner: number, index: number) => JSON.parse(d.outline("face", owner, index)) as V3[][],
          },
          st.graph.objects,
          n,
        );
        const files = n.pieces.map((_, i) => ({ index: i, text: nestingDxf(n, "lwpolyline", measured.features, { piece: i, overcut: true }) }));
        expect(files.length).toBeGreaterThan(0);
        expect(sheetGate(n, files, { diameter: 0.25 * 0.0254, name: "1/4 in" })).toEqual([]);
      });
    }
  }
});

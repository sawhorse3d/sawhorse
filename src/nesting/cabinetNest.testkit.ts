// Test helper (needs `npm run wasm`): a starting cabinet nested on 4 x 4 plywood with CNC
// spacing, as the CNC files button takes it, optionally with extra nest settings, and measured.
// Not imported by the app.
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect } from "vitest";
import { applyPreset, defaults, importOp, MATERIALS, plan } from "../../plugins/cabinet-generator/cabinet.js";
import { cncSettings } from "../components/NestingSection";
import type { DocState, FaceInfo, Nesting, NestSettings, V3 } from "../kernel/types";
import { routerShare } from "./cnc";
import { measureNest, type MeasuredNest } from "./measure";
import { sheetSetOps } from "./sheetset";

export const pkg = path.resolve(__dirname, "../wasm/pkg");

/** A fresh kernel document. */
export async function newDoc(): Promise<any> {
  const mod = (await import(/* @vite-ignore */ path.join(pkg, "sawhorse_wasm.js"))) as { initSync(o: { module: Buffer }): void; document_new(): any };
  mod.initSync({ module: readFileSync(path.join(pkg, "sawhorse_wasm_bg.wasm")) });
  return mod.document_new();
}

/** The Trim a metric document saved before the owner's 1/2 in rule (13 mm) holds: 12 mm. Its files are
 * pinned by the snapshots, so they are nested with it, not with today's CNC spacing. */
export const SAVED_METRIC_TRIM = 0.012;

/** A preset's router sheets: `all` is the whole nesting, `n` its router share, measured. */
export async function cabinetNest(id: string, metric: boolean, extra: Partial<NestSettings> = {}): Promise<{ all: Nesting; n: Nesting; measured: MeasuredNest }> {
  const d = await newDoc();
  const s = applyPreset(defaults(metric), id, metric);
  const p = plan(s, metric);
  expect(p.error, `${id}: the preset does not build`).toBeNull();
  d.apply_named_batch(JSON.stringify({ name: "Generate cabinet", ops: [importOp(p.parts, [0, 0, 0], s.name, s.name, Object.values(MATERIALS))] }));
  const nest = () => JSON.parse(d.nest("{}")) as Nesting;
  d.apply_op(JSON.stringify(sheetSetOps(nest().library, 48 * 0.0254, 48 * 0.0254, metric).op));
  d.apply_op(JSON.stringify({ op: "set_nest_settings", settings: { ...nest().library.settings, ...cncSettings(metric), ...(metric ? { trim: SAVED_METRIC_TRIM } : {}), ...extra } }));
  const all = nest();
  const n = routerShare(all);
  const st = JSON.parse(d.state_json()) as DocState;
  const measured = await measureNest(
    {
      faces: async (o: number) => JSON.parse(d.faces_json(o)) as FaceInfo[],
      outline: async (_k: string, owner: number, index: number) => JSON.parse(d.outline("face", owner, index)) as V3[][],
      cutList: async (o: unknown) => JSON.parse(d.cut_list(JSON.stringify(o))),
    },
    st.graph.objects,
    n,
  );
  expect(measured.skipped, `${id}: cuts left out`).toEqual([]);
  return { all, n, measured };
}

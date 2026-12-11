// @vitest-environment node
// Every starting cabinet's cut files, pinned (AGENTS.md: nothing changes for a cabinet that
// does not use a new feature). For each preset, in inch and metric, nested on 4 x 4 plywood with
// CNC spacing, plain and finished on the saw: the model hash, the cut list, the nesting, and for
// each router sheet its file name, DXF, R12, job sheet and Carbide Create file, compared with
// cabinetFiles.snapshot.json. Taken on 2026-12-05 before the upstream 0.1.0-alpha.7 merge and
// unchanged by it. A change that moves one of these says why in its commit and updates the
// snapshot with UPDATE_SNAPSHOT=1. The same cabinets saved by the kernel before that merge
// (tests/fixtures/cabinets-alpha6) must open to exactly the files they made then
// (the snapshot, with cabinetFiles.saved.snapshot.json over it: the files of a preset that has
// changed since, as trash-kit did on 2026-12-11, as the saved cabinet made them. Never updated:
// a later preset does not change a cabinet already saved). Needs `npm run wasm`.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { applyPreset, defaults, importOp, MATERIALS, plan, PRESETS } from "../../plugins/cabinet-generator/cabinet.js";
import { defaultShop } from "../cam/store";
import { cncSettings } from "../components/NestingSection";
import type { DocState, FaceInfo, Nesting, V3 } from "../kernel/types";
import { sheetC2d } from "./c2dJob";
import { newDoc, pkg, SAVED_METRIC_TRIM } from "./cabinetNest.testkit";
import { cncFileName, routerShare } from "./cnc";
import { nestingDxf } from "./dxf";
import { jobSheet, jobSheets, jobSheetText } from "./jobsheet";
import { measureNest } from "./measure";
import { SCORE_INCH, SCORE_METRIC } from "./sawFinish";
import { sheetSetOps } from "./sheetset";
import { cncDxfOptions } from "./tool-layers";

const built = existsSync(path.join(pkg, "sawhorse_wasm_bg.wasm"));
const run = built || process.env.REQUIRE_KERNEL ? describe : describe.skip;
const file = path.resolve(__dirname, "cabinetFiles.snapshot.json");
const savedFile = path.resolve(__dirname, "cabinetFiles.saved.snapshot.json");
/** The same cabinets, each saved as .shz by 0.1.0-alpha.6 (the kernel before the upstream merge). */
const fixtures = path.resolve(__dirname, "../../tests/fixtures/cabinets-alpha6");
const sha = (s: string | Uint8Array) => createHash("sha256").update(s).digest("hex").slice(0, 16);

/** The files of one nested document, by key. */
async function files(d: any, key: string, metric: boolean, got: Record<string, string>) {
  // A Carbide Create file's ids are random; numbered here so its bytes can be compared.
  let uuid = 0;
  const ids = vi.spyOn(crypto, "randomUUID").mockImplementation(() => `00000000-0000-4000-8000-${String(++uuid).padStart(12, "0")}` as `${string}-${string}-${string}-${string}-${string}`);
  try {
    got[`${key}/model`] = d.document_hash();
    const cut = d.cut_list("{}");
    got[`${key}/cutlist`] = `${JSON.parse(cut).hash} ${sha(cut)}`;
    const raw = d.nest("{}");
    const all = JSON.parse(raw) as Nesting;
    got[`${key}/nesting`] = `${all.hash} ${sha(raw)}`;
    const n = routerShare(all);
    const st = JSON.parse(d.state_json()) as DocState;
    const m = await measureNest(
      {
        faces: async (o: number) => JSON.parse(d.faces_json(o)) as FaceInfo[],
        outline: async (_k: string, owner: number, index: number) => JSON.parse(d.outline("face", owner, index)) as V3[][],
        cutList: async (o: unknown) => JSON.parse(d.cut_list(JSON.stringify(o))),
      },
      st.graph.objects,
      n,
    );
    expect(m.skipped, `${key}: cuts left out`).toEqual([]);
    const shop = { ...defaultShop(), profileTool: "seed-downcut" };
    const units = metric ? "half_mm" : "sixteenth";
    const sheets = jobSheets(all, m, shop, units, "Kitchen", () => "Cabinet 1");
    n.pieces.forEach((_, i) => {
      const name = cncFileName(n, i);
      got[`${key}/${i}/name`] = name;
      const dxf = nestingDxf(n, "lwpolyline", m.features, { piece: i, overcut: true, ...cncDxfOptions(sheets[i]) });
      got[`${key}/${i}/dxf`] = sha(dxf);
      got[`${key}/${i}/r12`] = sha(nestingDxf(n, "r12", m.features, { piece: i, overcut: true }));
      got[`${key}/${i}/job`] = sha(jobSheetText(jobSheet({ n, index: i, measured: m, shop, units, file: name, ownerOf: () => "Cabinet 1", all }), "Kitchen"));
      const res = sheetC2d({ n, index: i, sheet: sheets[i], dxf, shop, options: { hold: "skin", through: 0.5, chips: true } });
      got[`${key}/${i}/c2d`] = res.ok ? sha(res.sheet.file) : `refused: ${res.why.join(" | ")}`;
    });
  } finally {
    ids.mockRestore();
  }
}

run("every starting cabinet's cut files", () => {
  it("are exactly what they were, inch and metric, plain and finished on the saw", async () => {
    const got: Record<string, string> = {};
    for (const metric of [false, true]) {
      for (const { id } of PRESETS as { id: string }[]) {
        const key = `${id}-${metric ? "mm" : "in"}`;
        const s = applyPreset(defaults(metric), id, metric);
        const p = plan(s, metric);
        expect(p.error, `${key}: the preset does not build`).toBeNull();
        for (const saw of [false, true]) {
          const d = await newDoc();
          d.apply_named_batch(JSON.stringify({ name: "Generate cabinet", ops: [importOp(p.parts, [0, 0, 0], s.name, s.name, Object.values(MATERIALS))] }));
          const nest = () => JSON.parse(d.nest("{}")) as Nesting;
          d.apply_op(JSON.stringify(sheetSetOps(nest().library, 48 * 0.0254, 48 * 0.0254, metric).op));
          const extra = saw ? { finishSaw: true, scoreDepth: metric ? SCORE_METRIC : SCORE_INCH } : {};
          d.apply_op(JSON.stringify({ op: "set_nest_settings", settings: { ...nest().library.settings, ...cncSettings(metric), ...(metric ? { trim: SAVED_METRIC_TRIM } : {}), ...extra } }));
          await files(d, `${key}${saw ? "-saw" : ""}`, metric, got);
        }
      }
    }
    if (process.env.UPDATE_SNAPSHOT) writeFileSync(file, JSON.stringify(got, null, 1) + "\n");
    expect(got).toEqual(JSON.parse(readFileSync(file, "utf8")));
  }, 300_000);

  it("and the same cabinets saved by 0.1.0-alpha.6 open to exactly those files", async () => {
    const want = { ...JSON.parse(readFileSync(file, "utf8")), ...JSON.parse(readFileSync(savedFile, "utf8")) } as Record<string, string>;
    const keys = [...new Set(Object.keys(want).map((k) => k.split("/")[0]))];
    expect(keys.length).toBe(PRESETS.length * 4);
    for (const key of keys) {
      const saved = path.join(fixtures, `${key}.shz`);
      expect(existsSync(saved), `${key}.shz is missing from ${fixtures}`).toBe(true);
      const d = await newDoc();
      d.open_shz(readFileSync(saved));
      const got: Record<string, string> = {};
      await files(d, key, key.includes("-mm"), got);
      expect(got).toEqual(Object.fromEntries(Object.entries(want).filter(([k]) => k.split("/")[0] === key)));
    }
  }, 300_000);
});

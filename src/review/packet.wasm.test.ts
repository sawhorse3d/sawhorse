// @vitest-environment node
// The review packet from the real kernel: a cabinet generated into a document, its tree, cut list,
// stock library and nesting read as the app reads them, and the checker run on the file. Needs
// `npm run wasm` (it builds nothing); skipped without the kernel unless REQUIRE_KERNEL is set.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, importOp, MATERIALS, plan } from "../../plugins/cabinet-generator/cabinet.js";
import { pack } from "../../plugins/cabinet-generator/keep.js";
import { IDENTITY } from "../../plugins/cabinet-generator/row.js";
import { cncSettings } from "../components/NestingSection";
import type { CutList, DocState, Nesting, StockLibrary } from "../kernel/types";
import { sheetSetOps } from "../nesting/sheetset";
import { loadCheck, only } from "./checker.testkit";
import { packetJson, reviewPacket } from "./packet";

const pkg = path.resolve(__dirname, "../wasm/pkg");
const run = existsSync(path.join(pkg, "sawhorse_wasm_bg.wasm")) || process.env.REQUIRE_KERNEL ? describe : describe.skip;
const IN = 0.0254;

type Doc = { apply_op(j: string): string; apply_named_batch(j: string): string; nest(o: string): string; state_json(): string; cut_list(o: string): string; stock_library(): string };
async function doc(): Promise<Doc> {
  const mod = (await import(/* @vite-ignore */ path.join(pkg, "sawhorse_wasm.js"))) as { initSync(o: { module: Buffer }): void; document_new(): Doc };
  mod.initSync({ module: readFileSync(path.join(pkg, "sawhorse_wasm_bg.wasm")) });
  return mod.document_new();
}

run("the review packet from the kernel", () => {
  it("reads a real cabinet, cut list, stock library and nesting, and the checker has nothing to say against them", async () => {
    const d = await doc();
    const s = { ...applyPreset(defaults(false), "base", false), name: "Base 1" };
    const p = plan(s, false);
    expect(p.error).toBeNull();
    d.apply_named_batch(JSON.stringify({ name: "Generate cabinet", ops: [importOp(p.parts, [0, 0, 0], s.name, s.name, Object.values(MATERIALS))] }));
    const nest = () => JSON.parse(d.nest("{}")) as Nesting;
    d.apply_op(JSON.stringify(sheetSetOps(nest().library, 48 * IN, 48 * IN, false).op));
    d.apply_op(JSON.stringify({ op: "set_nest_settings", settings: { ...nest().library.settings, ...cncSettings(false) } }));
    const st = JSON.parse(d.state_json()) as DocState;
    const top = st.graph.nodes.find((n) => n.kind === "instance" && n.parent == null)!;
    const input = {
      title: "Kitchen",
      units: "frac-in",
      appVersion: "test",
      now: new Date(2026, 11, 3),
      nodes: st.graph.nodes,
      definitions: st.graph.definitions,
      cabinetStore: { [`n${top.id}`]: { ...pack(s, false), frame: IDENTITY } },
      roomStore: null,
      cutList: JSON.parse(d.cut_list(JSON.stringify({ rounding: "sixteenth", visible_only: false }))) as CutList,
      nesting: nest(),
      library: JSON.parse(d.stock_library()) as StockLibrary,
      setup: null,
      shop: null,
    };
    const packet = reviewPacket(input);
    expect(packet.notes).toEqual([]);
    expect(packet.cabinets).toHaveLength(1);
    expect(packet.cabinets[0].plan?.parts.length).toBe(p.parts.length);
    expect(packet.cabinets[0].box!.max[0] - packet.cabinets[0].box!.min[0]).toBeCloseTo(24 * IN, 9);
    expect(packet.cutList!.rows.length).toBeGreaterThan(5);
    expect(packet.cutList!.rows.every((r) => r.quantity > 0 && r.size.thickness > 0)).toBe(true);
    expect(packet.nesting!.sheets).toBeGreaterThan(0);
    expect(packet.nesting!.unplaced).toEqual([]);
    expect(packet.project.stock!.stocks.some((k) => k.kind === "sheet")).toBe(true);
    const json = packetJson(packet);
    expect(JSON.parse(json).format).toBe("sawhorse-review/1");
    const found = (await loadCheck()).reviewCheck(JSON.parse(json));
    expect(only(found, "unplaced", "error")).toEqual([]);
    expect(only(found, "planner-refused")).toEqual([]);
    expect(found.filter((f) => f.level === "error")).toEqual([]);
  });
});

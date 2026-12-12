// @vitest-environment node
// The checklist's labels against a real nest: every cabinet preset generated into the kernel and nested, and each planner copy's
// label read back to the piece it names. The cut list's rows are in the Outliner's order, which in a saved kitchen was the
// planner's the other way round, so both orders are nested. Needs `npm run wasm`; skipped without the kernel unless REQUIRE_KERNEL is set.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, importOp, MATERIALS, plan, PRESETS } from "../../plugins/cabinet-generator/cabinet.js";
import type { DocState, Nesting } from "../kernel/types";
import { cncSettings } from "../components/NestingSection";
import { sheetSetOps } from "../nesting/sheetset";
import type { ReviewInput } from "../review/packet";
import { matchPieces, nestPieces } from "./nestmatch";

const pkg = path.resolve(__dirname, "../wasm/pkg");
const run = existsSync(path.join(pkg, "sawhorse_wasm_bg.wasm")) || process.env.REQUIRE_KERNEL ? describe : describe.skip;
const IN = 0.0254;

type Doc = { apply_op(j: string): string; apply_named_batch(j: string): string; nest(o: string): string; state_json(): string };
async function doc(): Promise<Doc> {
  const mod = (await import(/* @vite-ignore */ path.join(pkg, "sawhorse_wasm.js"))) as { initSync(o: { module: Buffer }): void; document_new(): Doc };
  mod.initSync({ module: readFileSync(path.join(pkg, "sawhorse_wasm_bg.wasm")) });
  return mod.document_new();
}
const bySize = (v: readonly number[]) => [...v].sort((a, b) => a - b);

run("labels from the kernel's nest", () => {
  // The pantry as stacked boxes too: a left side a box, all of one part name.
  const cabinets = [...PRESETS.map((x) => [x.id, "one"] as const), ["pantry", "boxes"] as const];
  it.each(cabinets.flatMap(([id, stack]) => [[id, stack, "as planned"], [id, stack, "last to first"]] as const))("%s (%s), parts %s: each copy's piece is cut from the copy's own part, at its size, and every piece is given once", async (id, stack, order) => {
    const d = await doc();
    const s = { ...applyPreset(defaults(false), id, false), stack, name: "Cabinet 1" };
    const p = plan(s, false);
    expect(p.error).toBeNull();
    const made = order === "as planned" ? p.parts : [...p.parts].reverse().map((x) => ({ ...x, copies: [...x.copies].reverse() }));
    d.apply_named_batch(JSON.stringify({ name: "Generate cabinet", ops: [importOp(made, [0, 0, 0], s.name, s.name, Object.values(MATERIALS))] }));
    const nest = () => JSON.parse(d.nest("{}")) as Nesting;
    d.apply_op(JSON.stringify(sheetSetOps(nest().library, 48 * IN, 96 * IN, false).op));
    d.apply_op(JSON.stringify({ op: "set_nest_settings", settings: { ...nest().library.settings, ...cncSettings(false) } }));
    const { graph } = JSON.parse(d.state_json()) as DocState;
    const nesting = nest();
    expect(nesting.unplaced).toEqual([]);
    const { byOwner, orphans } = nestPieces({ nodes: graph.nodes, objects: graph.objects, nesting } as unknown as ReviewInput);
    expect(orphans).toEqual([]);
    const placed = [...byOwner.values()].flat();
    const { copies, leftover } = matchPieces(p.parts, placed);
    expect(leftover).toEqual([]);
    const names = new Map(graph.nodes.map((n) => [n.id, n.name ?? n.label]));
    const given: string[] = [];
    p.parts.forEach((part, i) =>
      part.copies.forEach((c, j) => {
        const want = c.name ?? part.name;
        expect(copies[i][j], want).toHaveLength(1);
        const [{ p: q }] = copies[i][j];
        given.push(q.tag);
        expect("node" in q.item ? names.get(q.item.node) : null).toBe(want);
        bySize(part.blank).forEach((v, k) => expect(bySize(q.size)[k], want).toBeCloseTo(v, 6));
      }),
    );
    expect(new Set(given).size).toBe(given.length);
    expect(given.length).toBe(placed.length);
  });
});

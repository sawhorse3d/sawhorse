// @vitest-environment node
// Share sheets through the real kernel: the Cabinet generator's Base (a drawer over a door),
// nested on 4 x 4 plywood with CNC spacing. Off, the door (Door plywood) and the drawer front
// (Drawer front plywood) each take a sheet of their own. On, parts on one stock share its
// sheets: fewer sheets, the door and the drawer front on one, every grain as set, every part
// inside the 1/2 in margin. Needs `npm run wasm`; skipped without the kernel unless
// REQUIRE_KERNEL is set.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, flatImportOp, MATERIALS, plan, type Part } from "../../plugins/cabinet-generator/cabinet.js";
import type { Nesting, Placement, StockPiece, V3 } from "../kernel/types";
import { cncSettings } from "../components/NestingSection";
import { sheetSetOps } from "./sheetset";

const pkg = path.resolve(__dirname, "../wasm/pkg");
const built = existsSync(path.join(pkg, "sawhorse_wasm_bg.wasm"));
const run = built || process.env.REQUIRE_KERNEL ? describe : describe.skip;
const IN = 0.0254;

type Doc = { apply_op(json: string): string; apply_named_batch(json: string): string; nest(o: string): string };
async function doc(): Promise<Doc> {
  const mod = (await import(/* @vite-ignore */ path.join(pkg, "sawhorse_wasm.js"))) as { initSync(o: { module: Buffer }): void; document_new(): Doc };
  mod.initSync({ module: readFileSync(path.join(pkg, "sawhorse_wasm_bg.wasm")) });
  return mod.document_new();
}

/** The ops main.js's addParts sends (grain, keep together), then the cabinet's component. */
function generate(parts: Part[], name: string, at: V3) {
  const ref = (k: number) => ({ $ref: 0, path: `groups.${k}` });
  const ops: Record<string, unknown>[] = [flatImportOp(parts, at, Object.values(MATERIALS))];
  const items: unknown[] = [];
  let k = 0;
  for (const part of parts) {
    const first = ref(k);
    for (let c = 0; c < part.copies.length; c++) items.push({ node: ref(k++) });
    if (part.grain !== "length") ops.push({ op: "set_grain", part: { node: first }, grain: part.grain });
    if (part.together) ops.push({ op: "set_together", part: { node: first }, together: part.together });
  }
  ops.push({ op: "make_component", items, name });
  return { name: "Generate cabinet", ops };
}

const placed = (n: Nesting) => n.pieces.flatMap((pc) => pc.placements.map((q) => ({ pc, q })));
const sheetOf = (n: Nesting, name: string): StockPiece[] => placed(n).filter((x) => x.q.name === name).map((x) => x.pc);

run("share sheets through the kernel", () => {
  it("puts the door and the drawer front on one sheet, grain and margin kept", async () => {
    const d = await doc();
    // A drawer over one door, 24 in wide: the cabinet of the 2026-11-29 demo.
    const s = { ...applyPreset(defaults(false), "mixed", false), doors: "one" as const, name: "Base 8" };
    const p = plan(s, false);
    expect(p.error).toBeNull();
    d.apply_named_batch(JSON.stringify(generate(p.parts, s.name, [0, 0, 0])));
    d.apply_op(JSON.stringify(sheetSetOps((JSON.parse(d.nest("{}")) as Nesting).library, 48 * IN, 48 * IN).op));
    const settings = { ...(JSON.parse(d.nest("{}")) as Nesting).library.settings, ...cncSettings(false) };
    d.apply_op(JSON.stringify({ op: "set_nest_settings", settings }));
    const apart = JSON.parse(d.nest("{}")) as Nesting;
    d.apply_op(JSON.stringify({ op: "set_nest_settings", settings: { ...settings, share: true } }));
    const shared = JSON.parse(d.nest("{}")) as Nesting;

    // Apart: the door and the drawer front each have a sheet to themselves.
    expect(sheetOf(apart, "Door")).toHaveLength(1);
    expect(sheetOf(apart, "Drawer front")).toHaveLength(1);
    expect(sheetOf(apart, "Door")[0]).not.toBe(sheetOf(apart, "Drawer front")[0]);
    expect(sheetOf(apart, "Door")[0].placements).toHaveLength(1);
    expect(sheetOf(apart, "Drawer front")[0].placements).toHaveLength(1);

    // Shared: one sheet has both, and the nesting takes fewer sheets.
    expect(shared.settings.share).toBe(true);
    expect(sheetOf(shared, "Door")[0]).toBe(sheetOf(shared, "Drawer front")[0]);
    expect(shared.pieces.length).toBeLessThan(apart.pieces.length);
    expect(shared.unplaced).toEqual(apart.unplaced);
    expect(placed(shared)).toHaveLength(placed(apart).length);

    // Grain as set: a part with a grain lies the one way its sheet's grain lets it, the same
    // way as apart. Thickness: every part on a sheet of its own.
    const way = (n: Nesting) => new Map(placed(n).filter((x) => x.q.grain !== "none").map((x): [string, boolean] => [x.q.tag, x.q.turned]));
    expect(way(shared)).toEqual(way(apart));
    expect(way(shared).size).toBeGreaterThan(0);
    for (const { pc, q } of placed(shared)) expect(Math.abs(q.size[0] - pc.thickness)).toBeLessThanOrEqual(IN / 16);

    // The margin: every part at least 1/2 in from each edge of its sheet, and parts at least
    // the kerf (3/8 in) apart.
    const eps = 1e-9;
    const m = 0.5 * IN;
    const gap = (a: Placement, b: Placement) => Math.max(a.x - (b.x + b.dx), b.x - (a.x + a.dx), a.y - (b.y + b.dy), b.y - (a.y + a.dy));
    for (const pc of shared.pieces) {
      for (const q of pc.placements) {
        expect(Math.min(q.x, q.y)).toBeGreaterThanOrEqual(m - eps);
        expect(Math.max(q.x + q.dx, q.y + q.dy)).toBeLessThanOrEqual(48 * IN - m + eps);
      }
      pc.placements.forEach((a, i) => pc.placements.slice(i + 1).forEach((b) => expect(gap(a, b)).toBeGreaterThanOrEqual(0.375 * IN - eps)));
    }

    // Off again: the nesting is the one by material.
    d.apply_op(JSON.stringify({ op: "set_nest_settings", settings: { ...settings, share: false } }));
    expect((JSON.parse(d.nest("{}")) as Nesting).hash).toBe(apart.hash);

    // What it comes to: six sheets become five, the 3/4 in ones four become three.
    expect([apart.pieces.length, shared.pieces.length]).toEqual([6, 5]);
    expect(sheetOf(shared, "Door")[0].placements.map((q) => q.name).sort()).toEqual(["Door", "Drawer front", "Shelf"]);
  });
});

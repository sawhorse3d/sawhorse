// @vitest-environment node
// A sheet with no grain through the real kernel: Project setup's stock (stockPlan, with the box
// ticked or not) on a 4 x 8 sheet, and three parts 24 x 40 in with their grain along the 40 in
// side. With the grain along the sheet's length, each part lies 40 in along the 96 and 24 across
// the 48, and the third part takes a second sheet. With no grain a part may turn (24 in along the
// sheet, 40 across it) and the three fit one sheet. Unticked, the sheets are what they were.
// Needs `npm run wasm`; skipped without the kernel unless REQUIRE_KERNEL is set.
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { flatImportOp, MATERIALS } from "../../plugins/cabinet-generator/cabinet.js";
import { partMesh } from "../../plugins/cabinet-generator/mesh.js";
import { defaultSetup, stockPlan, type ProjectSetup } from "../cam/project";
import type { Nesting, StockLibrary, V3 } from "../kernel/types";
import { newDoc, pkg } from "./cabinetNest.testkit";

const built = existsSync(path.join(pkg, "sawhorse_wasm_bg.wasm"));
const run = built || process.env.REQUIRE_KERNEL ? describe : describe.skip;
const IN = 0.0254;

/** The project's stock for a 4 x 8 sheet of 3/4 in, the box ticked or not, then three parts
 * nested on it. The kernel's sample stock is taken away first: the project starts with none. */
async function nestOn(noGrain: boolean): Promise<Nesting> {
  const d = await newDoc();
  const kernel = (JSON.parse(d.nest("{}")) as Nesting).library as StockLibrary;
  d.apply_op(JSON.stringify({ op: "batch", ops: kernel.stocks.map((x) => ({ op: "delete_stock", name: x.name })) }));
  const lib: StockLibrary = { ...kernel, stocks: [] };
  const defs = [0, 1, 2].map((i) => ({ name: `Shelf ${i}`, material: "Cabinet plywood", mesh: partMesh(`Shelf ${i}`, [0.75 * IN, 24 * IN, 40 * IN] as V3), copies: [{ at: [0, 0, 0] as V3 }] }));
  d.apply_op(JSON.stringify(flatImportOp(defs as never, [0, 0, 0], Object.values(MATERIALS))));
  const s: ProjectSetup = { ...defaultSetup(), cnc: false, sheet: { width: 48 * IN, length: 96 * IN }, thickness: { carcass: 0.75 * IN, box: null, back: null }, carcassNoGrain: noGrain };
  d.apply_op(JSON.stringify(stockPlan(lib, s, false, null).op));
  return JSON.parse(d.nest("{}")) as Nesting;
}

run("a sheet with no grain through the kernel", () => {
  it("unticked: the parts lie with their grain along the sheet, two to a sheet, so three need two sheets", async () => {
    const n = await nestOn(false);
    expect(n.unplaced).toEqual([]);
    expect(n.pieces).toHaveLength(2);
    expect(n.pieces.every((p) => p.grain === "length")).toBe(true);
    expect(n.pieces.flatMap((p) => p.placements).every((q) => !q.turned)).toBe(true);
  });

  it("ticked: the same parts turn on the sheet and three fit one sheet", async () => {
    const n = await nestOn(true);
    expect(n.unplaced).toEqual([]);
    expect(n.pieces).toHaveLength(1);
    expect(n.pieces[0].grain).toBe("none");
    expect(n.pieces[0].placements).toHaveLength(3);
    // The kernel mixes orientations on the sheet: at least one part lies turned.
    expect(n.pieces[0].placements.some((q) => q.turned)).toBe(true);
  });
});

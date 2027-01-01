// #244: a table on a sheet says what the Cut list pane says. The kernel writes the table's cells
// (crates/export/src/table.rs) and the app writes the pane's (src/cutlist/format.ts), so the two
// are compared here row by row, in the real WASM kernel. Needs `npm run wasm`; skipped without
// the kernel unless REQUIRE_KERNEL is set.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { NOT_SOLID_NOTE, UNCOUNTED_NOTES, reportCells, rowNotes } from "../cutlist/format";
import type { CutList, WasmDoc } from "../kernel/types";
import { newSetup } from "./paper";
import type { SheetRender } from "./render";

const IN = 0.0254;
const pkg = path.resolve(__dirname, "../wasm/pkg");
const built = existsSync(path.join(pkg, "sawhorse_wasm_bg.wasm"));
const run = built || process.env.REQUIRE_KERNEL ? describe : describe.skip;

type Mod = { initSync(o: { module: Uint8Array }): void; document_replay(ops: string): WasmDoc };
type P2 = [number, number];

/** The `cutlist` golden's bookshelf, as a document to add to. */
async function bookshelf() {
  const mod = (await import(/* @vite-ignore */ path.join(pkg, "sawhorse_wasm.js"))) as Mod;
  mod.initSync({ module: readFileSync(path.join(pkg, "sawhorse_wasm_bg.wasm")) });
  const golden = JSON.parse(readFileSync(path.resolve(__dirname, "../../crates/kernel/tests/golden/cutlist.json"), "utf8")) as { ops: object[] };
  const doc = mod.document_replay(JSON.stringify(golden.ops));
  const op = (o: object) => JSON.parse(doc.apply_op(JSON.stringify(o))) as Record<string, unknown>;
  const target = (name: string) => (JSON.parse(doc.cut_list("{}")) as CutList).rows.find((r) => r.name === name && !r.scaled)!.target;
  return { doc, op, target };
}

/** A solid with this outline (inches, on the ground), pulled up `height` in, as a component. */
function prism(op: (o: object) => Record<string, unknown>, name: string, outline: P2[], height: number) {
  const drawn = op({ op: "draw", target: { on: "plane", origin: [0, 0, 0], normal: [0, 0, 1] }, points: outline.map(([x, y]) => [x * IN, y * IN, 0]), closed: true });
  const made = op({ op: "extrude", sketch: drawn.sketch, region: drawn.inside, distance: height * IN });
  return op({ op: "make_component", items: [{ object: made.object }], name }).instance as number;
}

const box = (x: number, w: number, l: number): P2[] => [[x, 100], [x + w, 100], [x + w, 100 + l], [x, 100 + l]];

/** A group of open faces: a box `size` in with no bottom, or its bottom alone. */
function openGroup(name: string, x: number, size: [number, number, number], flat = false) {
  const positions = Array.from({ length: 8 }, (_, i) => [(x + (i & 1 ? size[0] : 0)) * IN, (300 + (i & 2 ? size[1] : 0)) * IN, (i & 4 ? size[2] : 0) * IN]);
  const bottom = [0, 2, 3, 1];
  const sides = [[4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
  const item = { name, group: null, tag: null, material: null, positions, faces: (flat ? [bottom] : sides).map((q) => [q]), lines: [] };
  return { name, tag: null, hidden: false, kind: "group", items: [item] };
}

/** The table's rows as the sheet draws them: the cells' whole words, before a narrow column
 * shortens them. */
function tableRows(doc: WasmDoc, sheet: number, columns: number): string[][] {
  const r = JSON.parse(doc.sheet_render(sheet)) as SheetRender;
  const table = r.items.find((i) => i.kind === "table")!;
  const words = r.prims.slice(...table.prims).flatMap((p) => (p.p === "text" ? [p.text] : []));
  const rows = [];
  for (let k = 0; k < words.length; k += columns) rows.push(words.slice(k, k + columns));
  return rows.slice(1);
}

run("a cut list table on a sheet", () => {
  it.each([["inches", false], ["mm", true]] as const)("has the printed report's words for every part but those left out of the totals, in %s", async (_, metric) => {
    const { doc, op, target } = await bookshelf();
    prism(op, "Carcass", box(0, 24, 24), 18);
    prism(op, "Tabletop", box(40, 60, 96), 0.75);
    prism(op, "Bracket", [[110, 100], [120, 100], [120, 101.5], [111.5, 101.5], [111.5, 110], [110, 110]], 30);
    op({ op: "import", items: [], nodes: [openGroup("Bench", 0, [14, 18, 72]), openGroup("Rail", 40, [5, 30, 0.75]), openGroup("Rug", 80, [9, 20, 1], true)] });
    prism(op, "Gusset", [[130, 100], [136, 100], [130, 106]], 0.75);
    const cleat = prism(op, "Cleat", box(150, 4, 20), 0.75);
    op({ op: "copy", nodes: [cleat], xform: { linear: [[1, 0, 0], [0, 1.5, 0], [0, 0, 1]], translation: [10 * IN, 0, 0] } });
    const left = prism(op, "Bevel", [[170, 100], [175, 100], [173, 120], [170, 120]], 0.75);
    op({ op: "transform", nodes: [left], xform: { linear: [[-1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [400 * IN, 0, 0] } });
    const lid = prism(op, "Lid", box(190, 10, 18), 0.75);
    op({ op: "set_hidden", items: [{ node: lid }], hidden: true });
    op({ op: "set_grain", part: target("Top"), grain: "width" });
    op({ op: "set_grain", part: target("Lid"), grain: "none" });
    op({ op: "set_include", part: target("Toe kick"), include: false });
    op({ op: "add_sheet", setup: newSetup("Parts", metric) });
    const sheet = (JSON.parse(doc.sheets()) as { id: number }[])[0].id;
    op({ op: "add_sheet_item", sheet, item: { kind: "table", rect: [0.0254, 0.0254, 0.2, 0.15], columns: ["part", "qty", "thickness", "width", "length", "material", "grain", "amount", "notes"] } });

    const whole = JSON.parse(doc.cut_list(JSON.stringify({ rounding: metric ? "half_mm" : "sixteenth" }))) as CutList;
    const { rows } = whole;
    // Every reason a part is not counted is in the list, and a part that is not solid.
    expect(new Set(rows.flatMap((r) => r.uncounted ?? []))).toEqual(new Set(Object.keys(UNCOUNTED_NOTES)));
    expect(rows.find((r) => r.name === "Toe kick")).toMatchObject({ included: false });
    // So is every other note, in each form it takes.
    const notes = new Set(rows.flatMap(rowNotes));
    for (const note of [NOT_SOLID_NOTE, "grain across W", "no grain", "shaped", "handed", "1 of 3 handed", "hidden", "1 hidden", "scaled"]) expect(notes).toContain(note);
    // The printed report's cells, but for its row numbers: the table has none.
    const report = rows.map((r, k) => reportCells(r, k, whole).slice(1)).filter(([name]) => name !== "Toe kick");
    expect(tableRows(doc, sheet, 9)).toEqual(report);
    doc.free();
  });
});

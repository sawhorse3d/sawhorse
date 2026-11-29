// @vitest-environment node
// Carbide Create files through the real kernel: starting cabinets nested on 4 x 4 plywood with CNC
// spacing and Finish on the saw, in either unit system. Every router sheet gets a file; it holds
// exactly its DXF's shapes; every cut layer but the outline has one enabled toolpath of the right
// kind at the depth its name gives; the file passes the Carbide Create check; and real SQLite
// reads it. Needs `npm run wasm`; skipped without the kernel unless REQUIRE_KERNEL is set.
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { describeLayer } from "../c2d/layers";
import { decodeC2d } from "../c2d/model";
import { integrity, withDb } from "../c2d/sqlite-oracle.testutil";
import { defaultShop } from "../cam/store";
import { sheetC2d } from "./c2dJob";
import { cabinetNest, pkg } from "./cabinetNest.testkit";
import { nestingDxf } from "./dxf";
import { parseDxfEntities } from "./dxfVerify";
import { jobSheets } from "./jobsheet";
import { runSheetsText } from "./runsheet";
import { SCORE_INCH, SCORE_METRIC } from "./sawFinish";
import { sheetGate } from "./sheetGate";
import { cncDxfOptions } from "./tool-layers";

const built = existsSync(path.join(pkg, "sawhorse_wasm_bg.wasm"));
const run = built || process.env.REQUIRE_KERNEL ? describe : describe.skip;
const BIT = { diameter: 0.25 * 0.0254, name: "1/4 in" };

run("Carbide Create files, through the kernel", () => {
  for (const metric of [false, true]) {
    for (const id of ["base", "drawers", "sink"]) {
      it(`${id}, ${metric ? "metric" : "inch"}: every router sheet is a checked file with its toolpaths set`, async () => {
        const { all, n, measured } = await cabinetNest(id, metric, { finishSaw: true, scoreDepth: metric ? SCORE_METRIC : SCORE_INCH });
        const shop = { ...defaultShop(), profileTool: "seed-downcut" };
        const units = metric ? "half_mm" : "sixteenth";
        const sheets = jobSheets(all, measured, shop, units, "Kitchen", () => "Cabinet 1");
        const dxfs = n.pieces.map((_, i) => nestingDxf(n, "lwpolyline", measured.features, { piece: i, overcut: true, ...cncDxfOptions(sheets[i]) }));
        expect(sheetGate(n, dxfs.map((text, index) => ({ index, text })), BIT)).toEqual([]);
        const runs = n.pieces.map((piece, i) => {
          const res = sheetC2d({ n, index: i, sheet: sheets[i], dxf: dxfs[i], shop, options: { hold: "skin", through: 0.5, chips: true } });
          if (!res.ok) throw new Error(`${id} sheet ${i}: ${res.why.join(" | ")}`);
          const { file, steps, check } = res.sheet;
          expect(check.ready, `sheet ${i}`).toBe(true);
          expect(check.problems).toEqual([]);
          withDb(file, (db) => expect(integrity(db)).toEqual(["ok"]));

          const m = decodeC2d(file);
          expect(m.unreadable).toEqual([]);
          expect(m.thickness).toBeCloseTo(piece.thickness * 1000, 3);
          expect([m.width, m.height]).toEqual([Number((piece.length * 1000).toFixed(4)), Number((piece.width * 1000).toFixed(4))]);
          // The same shapes as the DXF, in its order, on its layers.
          const ents = parseDxfEntities(dxfs[i]).filter((e) => e.layer !== "0" && !e.layer.startsWith("LABELS"));
          expect(m.shapes.map((s) => s.layerName)).toEqual(ents.map((e) => e.layer));
          ents.forEach((e, k) => {
            const got = m.shapes[k].points[0];
            const want = e.kind === "circle" ? [e.center![0] + e.radius!, e.center![1]] : e.points[0];
            expect(Math.hypot(got[0] - want[0], got[1] - want[1]), `sheet ${i} shape ${k}`).toBeLessThan(1e-6);
          });

          // One toolpath a cut layer, of its kind, at its depth; only the outline is off.
          const through = piece.thickness * 1000 + 0.5;
          const cutLayers = m.layers.filter((l) => describeLayer(l.name).kind !== "none");
          expect(m.toolpaths.length).toBe(cutLayers.length);
          expect(steps.length).toBe(m.toolpaths.length);
          for (const t of m.toolpaths) {
            expect(t.layers.length).toBe(1);
            const layer = m.layers.find((l) => l.key === t.layers[0])!;
            const info = describeLayer(layer.name);
            const outline = info.short === "PROFILE_THRU";
            expect(t.enabled, layer.name).toBe(!outline);
            expect(t.depth, layer.name).toBeCloseTo(info.depth ?? through, 3);
            expect(t.type, layer.name).toBe(outline ? "cutout" : info.kind === "profile" ? "contour" : "pocket_toolpath");
            if (info.kind === "profile" && !outline) expect(t.offsetDir).toBe(1);
            if (info.hole !== null) expect(t.toolDiameter).toBeLessThan(info.hole);
            expect(t.stockToLeave).toBe(0);
          }
          expect(m.toolpaths[m.toolpaths.length - 1].name).toMatch(/OFF - Outlines/);
          return { piece, job: sheets[i], c2d: res.sheet };
        });
        // The run sheet names every file, every toolpath that runs, and every part.
        const text = runSheetsText(runs, all, units, "Kitchen", () => "Cabinet 1");
        for (const r of runs) {
          expect(text).toContain(`File: ${r.c2d.name}`);
          for (const s of r.c2d.steps.filter((x) => x.enabled)) expect(text).toContain(`[ ] ${s.name}`);
          for (const q of r.piece.placements) expect(text).toContain(`[ ] ${q.tag}  ${q.name}`);
        }
        expect(text.split("\n").filter((l) => !l.startsWith("File: ") && !/^  \d+\. /.test(l) && l.length > 80)).toEqual([]);
      }, 120000);
    }
  }
});

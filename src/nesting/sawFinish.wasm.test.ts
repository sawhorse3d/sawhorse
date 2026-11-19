// @vitest-environment node
// Finish on the saw through the real kernel: cabinets nested on 4 x 4 plywood with CNC spacing,
// in either unit system, with the setting on. Each sheet's file has the rails' and sides' notches
// on NOTCH_THRU, drawn past the part's edges, a score loop equal to each part's blank, the
// real outline on PROFILE_THRU, and passes the last check; the sheets are laid out in straight
// cuts; the setting is saved and hashed only when set; the job sheet orders the layers. Needs
// `npm run wasm`; skipped without the kernel unless REQUIRE_KERNEL is set.
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PRESETS } from "../../plugins/cabinet-generator/cabinet.js";
import { defaultShop } from "../cam/store";
import type { DocState, Nesting, StockPiece } from "../kernel/types";
import { cabinetNest, newDoc, pkg } from "./cabinetNest.testkit";
import { nestingDxf, pocketOvercut } from "./dxf";
import { parseDxfEntities } from "./dxfVerify";
import { jobSheet, jobSheetText } from "./jobsheet";
import { notchLoops, SCORE_INCH, SCORE_METRIC } from "./sawFinish";
import { sheetGate } from "./sheetGate";

const built = existsSync(path.join(pkg, "sawhorse_wasm_bg.wasm"));
const run = built || process.env.REQUIRE_KERNEL ? describe : describe.skip;

const BIT = { diameter: 0.25 * 0.0254, name: "1/4 in" };
const MM = 1000;
const round = (x: number) => x;
const lex = (a: number[], b: number[]) => a.reduce((d, x, k) => d || x - b[k], 0);
/** The same boxes, in any order, to within a thousandth of a millimetre (the file keeps six places). */
function sameBoxes(got: number[][], want: number[][], what: string) {
  expect(got.length, what).toBe(want.length);
  const g = [...got].sort(lex);
  [...want].sort(lex).forEach((w, k) => w.forEach((x, j) => expect(Math.abs(g[k][j] - x), `${what} ${k}.${j}: ${g[k]} vs ${w}`).toBeLessThan(1e-3)));
}
const bbox = (pts: [number, number][]) => [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))].map(round);

/** A part's blank in a one-sheet file (origin at the sheet's corner, y up): x0, y0, x1, y1 in mm. */
const blankBox = (p: StockPiece, q: StockPiece["placements"][number]) => [q.x * MM, (p.width - q.y - q.dy) * MM, (q.x + q.dx) * MM, (p.width - q.y) * MM].map(round);

run("finish on the saw, through the kernel", () => {
  for (const metric of [false, true]) {
    const unit = metric ? "metric" : "inch";
    const depth = metric ? SCORE_METRIC : SCORE_INCH;
    const layer = `SCORE_${metric ? "1.5" : "1.59"}MM`;

    it(`base cabinet, ${unit}: NOTCH_THRU for every notch past the edges, SCORE equal to the blanks, the real outline last, the check passes`, async () => {
      const { all, n, measured } = await cabinetNest("base", metric, { finishSaw: true, scoreDepth: depth });
      // CNC spacing asks for the tightest layout; finishing on the saw lays out in straight cuts.
      expect(all.settings.algorithm).toBe("guillotine");
      expect(n.pieces.every((p) => p.guillotine)).toBe(true);
      let notchesSeen = 0;
      const names = new Set<string>();
      for (const [i, p] of n.pieces.entries()) {
        const text = nestingDxf(n, "lwpolyline", measured.features, { piece: i, overcut: true });
        const ents = parseDxfEntities(text);
        const on = (l: string) => ents.filter((e) => e.layer === l && e.kind === "poly");
        // The score: each part's blank, exactly, and nothing else.
        sameBoxes(on(layer).map((e) => bbox(e.points)), p.placements.map((q) => blankBox(p, q)), `sheet ${i} score`);
        expect(on(layer).every((e) => e.closed && e.points.length === 4)).toBe(true);
        // The notches: one rectangle for each of the part's, past the edges by the overcut.
        const e = pocketOvercut(p) * MM;
        const expected: number[][] = [];
        for (const q of p.placements) {
          const f = measured.features.get(q.tag);
          for (const loop of notchLoops(f, q.dx, q.dy) ?? []) {
            names.add(q.name);
            const [u0, v0, u1, v1] = bbox(loop.map(([u, v]) => [u * MM, v * MM] as [number, number]));
            const [x0, y0, x1, y1] = blankBox(p, q);
            // u runs with x; v runs down the sheet, so file y is the blank's top less v.
            const left = u0 <= 1e-6 ? x0 - e : x0 + u0;
            const right = u1 >= q.dx * MM - 1e-6 ? x1 + e : x0 + u1;
            const top = v0 <= 1e-6 ? y1 + e : y1 - v0;
            const bottom = v1 >= q.dy * MM - 1e-6 ? y0 - e : y1 - v1;
            expected.push([left, bottom, right, top].map(round));
          }
        }
        notchesSeen += expected.length;
        sameBoxes(on("NOTCH_THRU").map((x) => bbox(x.points)), expected, `sheet ${i} notches`);
        // Each notch reaches past at least one edge of its part, into the gap.
        for (const x of expected) expect(p.placements.some((q) => { const [a, b, c, d] = blankBox(p, q); return x[0] < a - 1e-6 || x[1] < b - 1e-6 || x[2] > c + 1e-6 || x[3] > d + 1e-6; })).toBe(true);
        // The real outline stays, one for each part, in the file's last cut layer apart from the features.
        expect(on("PROFILE_THRU")).toHaveLength(p.placements.length);
      }
      // The rails' corner notches and the sides' toe kick.
      expect(notchesSeen).toBeGreaterThanOrEqual(2 + 2 + 2);
      expect([...names].some((s) => /side/i.test(s))).toBe(true);
      expect([...names].some((s) => /stretcher|rail|bottom/i.test(s))).toBe(true);
      const files = n.pieces.map((_, i) => ({ index: i, text: nestingDxf(n, "lwpolyline", measured.features, { piece: i, overcut: true }) }));
      expect(sheetGate(n, files, BIT)).toEqual([]);
    });

    it(`every starting cabinet, ${unit}: the last check passes and each job sheet lists the DXF's layers in the cut order`, async () => {
      const shop = defaultShop();
      shop.profileTool = "seed-compression";
      for (const preset of PRESETS as { id: string }[]) {
        const { all, n, measured } = await cabinetNest(preset.id, metric, { finishSaw: true, scoreDepth: depth });
        const files = n.pieces.map((_, i) => ({ index: i, text: nestingDxf(n, "lwpolyline", measured.features, { piece: i, overcut: true }) }));
        expect(sheetGate(n, files, BIT), preset.id).toEqual([]);
        n.pieces.forEach((_, i) => {
          const js = jobSheet({ n, index: i, measured, shop, units: metric ? "half_mm" : "sixteenth", file: "f.dxf", ownerOf: () => null, all });
          const names = js.layers.map((l) => l.name);
          expect(names, preset.id).toContain(layer);
          const steps = js.order.flatMap((s) => s.layers);
          // Drills and pockets, NOTCH_THRU, cutouts, score, then the profile, last.
          const rank = (l: string) => (l === "PROFILE_THRU" ? 4 : l.startsWith("SCORE_") ? 3 : l === "CUTOUT_THRU" ? 2 : l === "NOTCH_THRU" ? 1 : 0);
          expect(steps.map(rank), `${preset.id} sheet ${i}: ${steps.join(", ")}`).toEqual([...steps.map(rank)].sort());
          expect(steps.at(-1)).toBe("PROFILE_THRU");
          expect(steps.indexOf(layer)).toBe(steps.length - 2);
          expect(js.finish).toHaveLength(2);
          if (names.includes("NOTCH_THRU")) expect(js.layers.find((l) => l.name === "NOTCH_THRU")!.toolpath).toBe("Pocket, through");
          expect(jobSheetText(js, "K")).toContain("Stop after the score to finish on the saw.");
        });
      }
    }, 300_000);
  }

  it("a 3/8 in bit, whose spacing makes the overcut as wide as the narrowest notch, still passes the last check", async () => {
    for (const metric of [false, true]) {
      const bit = { diameter: 0.375 * 0.0254, name: "3/8 in" };
      // The gap the bit needs (bit + 1/16 in), rounded up to a step the Kerf field takes: 11.5 mm, 7/16 in.
      const kerf = metric ? 0.0115 : (7 / 16) * 0.0254;
      for (const id of ["base", "drawers", "tall"]) {
        const { n, measured } = await cabinetNest(id, metric, { finishSaw: true, scoreDepth: metric ? SCORE_METRIC : SCORE_INCH, kerf });
        const files = n.pieces.map((_, i) => ({ index: i, text: nestingDxf(n, "lwpolyline", measured.features, { piece: i, overcut: true }) }));
        expect(sheetGate(n, files, bit), `${id} ${metric ? "metric" : "inch"}`).toEqual([]);
      }
    }
  });

  it("the setting is saved and hashed only when set, and the score depth with it", async () => {
    const d = await newDoc();
    const nest = () => JSON.parse(d.nest("{}")) as Nesting;
    const state = () => (JSON.parse(d.state_json()) as DocState).nest_settings as Record<string, unknown> | undefined;
    const before = d.document_hash();
    const base = nest().library.settings;
    expect(JSON.stringify(state() ?? {})).not.toMatch(/finishSaw|scoreDepth/);
    d.apply_op(JSON.stringify({ op: "set_nest_settings", settings: { ...base, finishSaw: true, scoreDepth: 0.0015875 } }));
    expect(state()).toMatchObject({ finishSaw: true, scoreDepth: 0.0015875 });
    expect(d.document_hash()).not.toBe(before);
    const hashOn = d.document_hash();
    // Saved and opened again: the same settings, the same hash.
    const back = (await newDoc()) as typeof d;
    back.open_shz(d.save_shz("frac-in", new Uint8Array(), ""));
    expect(back.document_hash()).toBe(hashOn);
    expect((JSON.parse(back.state_json()) as DocState).nest_settings).toMatchObject({ finishSaw: true, scoreDepth: 0.0015875 });
    // Off again: back to the first hash, with neither key in the settings.
    d.apply_op(JSON.stringify({ op: "set_nest_settings", settings: base }));
    expect(d.document_hash()).toBe(before);
    expect(JSON.stringify(state() ?? {})).not.toMatch(/finishSaw|scoreDepth/);
    // The kernel refuses a score under 0.5 mm.
    expect(() => d.apply_op(JSON.stringify({ op: "set_nest_settings", settings: { ...base, finishSaw: true, scoreDepth: 0.0001 } }))).toThrow();
  });
});

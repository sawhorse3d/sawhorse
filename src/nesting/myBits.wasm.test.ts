// @vitest-environment node
// The user's own bits (src/cam/project.ts `starterShop`) through the real kernel: the starting
// cabinets nested for the 1/4 in compression bit on 4 x 4 sheets, finished on the saw and not.
// Nothing is typed: every sheet passes the checks and gets a Carbide Create file; a 3/16 in pull
// hole the 1/8 in bit's 15 mm flutes cannot take through a 3/4 in door is bored 14 mm and said;
// 3/4 and 1/2 in sheets are scored by the compression bit's first pass and 1/4 in backs by the
// down-cut; and what finishing on the saw saves is the difference between the two files.
// Needs `npm run wasm`; skipped without the kernel unless REQUIRE_KERNEL is set.
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { starterShop } from "../cam/project";
import { profileBit } from "../cam/shop";
import { defaultShop } from "../cam/store";
import { sheetC2d, type SheetC2d } from "./c2dJob";
import { cabinetNest, pkg } from "./cabinetNest.testkit";
import { isBlocking } from "./cnc";
import { nestingDxf } from "./dxf";
import { HAND_DRILL, jobSheets } from "./jobsheet";
import { runSheetText } from "./runsheet";
import { lastCheck, leadProblems } from "./sheetGate";
import { renestPatch } from "./spacingFix";
import { cncDxfOptions } from "./tool-layers";
import { cncToolProblems } from "./tool-preflight";

const built = existsSync(path.join(pkg, "sawhorse_wasm_bg.wasm"));
const run = built || process.env.REQUIRE_KERNEL ? describe : describe.skip;
const IN = 0.0254;

run("the user's bits, through the kernel", () => {
  const shop = starterShop(defaultShop());
  const bit = profileBit(shop)!;

  async function files(id: string, finishSaw: boolean) {
    const { all, n, measured } = await cabinetNest(id, false, { ...renestPatch(bit.diameter, false, 0), ...(finishSaw ? { finishSaw: true, scoreDepth: IN / 16 } : {}) });
    expect(leadProblems(all, "sixteenth", bit)).toEqual([]);
    expect(isBlocking(cncToolProblems(n, measured, shop, "sixteenth", { profiles: true }))).toBe(false);
    const sheets = jobSheets(all, measured, shop, "sixteenth", "Kitchen", () => "Cabinet 1");
    const dxfs = n.pieces.map((_, i) => nestingDxf(n, "lwpolyline", measured.features, { piece: i, overcut: true, ...cncDxfOptions(sheets[i]) }));
    expect(lastCheck(n, dxfs.map((text, index) => ({ index, text })), bit)).toEqual([]);
    const made: SheetC2d[] = n.pieces.map((_, i) => {
      const res = sheetC2d({ n, index: i, sheet: sheets[i], dxf: dxfs[i], shop, options: { hold: "other", through: 0.5, chips: true } });
      if (!res.ok) throw new Error(`${id} sheet ${i + 1}: ${res.why.join(" | ")}`);
      expect(res.sheet.check.problems).toEqual([]);
      return res.sheet;
    });
    return { n, sheets, made };
  }

  for (const id of ["base", "drawers", "sink"]) {
    it(`${id}: every sheet has a checked file, finished on the saw or not, and the saving said is the difference`, async () => {
      const on = await files(id, true);
      const off = await files(id, false);
      const lines: string[] = [];
      on.n.pieces.forEach((piece, i) => {
        const [a, b] = [on.made[i], off.made[i]];
        const score = a.steps.find((s) => s.layer.startsWith("SCORE_"))!;
        const thick = piece.thickness >= 2 * 0.00555;
        // The compression bit's first pass on a sheet thick enough; the down-cut's 1/16 in on a back.
        expect(score.layer.split("__")[0], `sheet ${i + 1}`).toBe(thick ? "SCORE_5.55MM" : "SCORE_1.59MM");
        expect(score.bit, `sheet ${i + 1}`).toMatch(thick ? /compression/ : /down-cut/);
        // Never deeper than the 1/8 in bit's flutes reach, and never more than a diameter a pass.
        for (const s of a.steps) {
          if (/1\/8 in/.test(s.bit)) expect(s.passDepth, s.name).toBeLessThanOrEqual(1.6);
          if (/1\/4 in/.test(s.bit)) expect(s.passDepth, s.name).toBeLessThanOrEqual(6.35);
        }
        // The same parts either way: then the saving said on the full file is what the other file saves.
        const same = JSON.stringify(piece.placements.map((q) => q.tag)) === JSON.stringify(off.n.pieces[i]?.placements.map((q) => q.tag));
        if (same && b) expect(b.time.sawSaves!, `sheet ${i + 1}`).toBeCloseTo(Math.max(0, b.time.total - a.time.total), 1);
        lines.push(`${id} sheet ${i + 1} (${(piece.thickness / IN).toFixed(3)} in, ${piece.placements.length} parts): saw ${a.time.total.toFixed(1)} min, router ${b ? b.time.total.toFixed(1) : "?"} min, ${a.steps.filter((s) => s.changeBit).length} bit change`);
      });
      console.log(lines.join("\n"));
    }, 240000);
  }

  it("a pull hole through a 3/4 in door: bored 14 mm with the 1/8 in bit, and the run sheet says to drill it through", async () => {
    const { n, sheets, made } = await files("base", true);
    const i = sheets.findIndex((s) => s.pilot.length > 0);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(sheets[i].pilot).toEqual([["4.76", expect.closeTo(0.014, 9)]]);
    const step = made[i].steps.find((s) => s.what === "Holes 4.76 mm")!;
    expect(step.how).toBe("pocket 14 mm deep");
    expect(step.bit).toMatch(/1\/8 in down-cut/);
    expect(made[i].steps.some((s) => /THRU/.test(s.layer) && s.what.startsWith("Holes"))).toBe(false);
    const text = runSheetText({ piece: n.pieces[i], job: sheets[i], c2d: made[i] }, n, "sixteenth").join("\n");
    expect(text).toContain(HAND_DRILL);
    expect(text).toMatch(/4\.76 mm hole/);
  }, 240000);
});

// Closing the loop on the nine real files: plan the fixes, put the corrected toolpath JSON back in
// the items, read it again and check it. What is left is pinned, and a fix never adds a problem.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkModel, problemLine } from "./check";
import { planFixes } from "./fix";
import { buildModel, readSource } from "./model";

const dir = path.resolve(__dirname, "../../tests/fixtures/c2d");
const FILES = ["test-3-4-01", "shifted-batch01", "rotated", "half-inch", "half-inch-rotated", "2of3", "3of3-3-4", "quarter-inch", "hlaf-inve-v3"];

function fixed(f: string) {
  const src = readSource(new Uint8Array(readFileSync(path.join(dir, `${f}.c2d`))));
  const plan = planFixes(src);
  const changed = plan.apply();
  const after = { ...src, items: src.items.map((i) => (changed.has(i.rowid) ? { ...i, json: changed.get(i.rowid)! } : i)) };
  const lines = (s: typeof src) => checkModel(buildModel(s)).problems.map(problemLine);
  return { fixes: plan.fixes.map((x) => `${x.layer}: ${x.text}`), before: lines(src), left: lines(after), plan };
}

const DRILLED = ["DRILL_D5MM_11.5MM: Drilling → Pocket toolpath, same 3.175 mm bit, stepover half the bit, no Stock to Leave", "DRILL_D5MM_13MM: Drilling → Pocket toolpath, same 3.175 mm bit, stepover half the bit, no Stock to Leave"];
const LEAVE = (l: string) => `${l}: Stock to Leave 0.5 mm → 0`;
const through = (from: string, to: string) => `PROFILE_THRU: Depth ${from} mm → ${to} mm, through the sheet`;
const JOINT = [...DRILLED, LEAVE("POCKET_7.94MM"), LEAVE("POCKET_6.35MM"), through("19.075", "19.575")];
const HALF = ["DRILL_D6MM_10MM: Depth 13 mm → 10 mm", "DRILL_D6MM_10MM: Drilling → Pocket toolpath, same 3.175 mm bit, stepover half the bit, no Stock to Leave", "POCKET_6.35MM: Drilling → Pocket toolpath, same 6.35 mm bit, stepover half the bit, no Stock to Leave", through("12.751", "13.251")];
const WANT: Record<string, string[]> = {
  "test-3-4-01": JOINT,
  "shifted-batch01": JOINT,
  rotated: [...JOINT.slice(0, 4), through("13.005", "19.575")],
  "half-inch": HALF,
  "half-inch-rotated": HALF,
  "2of3": [LEAVE("DRILL_D35MM_13MM"), through("19.075", "19.575")],
  "3of3-3-4": [LEAVE("POCKET_7.94MM"), through("19.075", "19.575")],
  "quarter-inch": [through("6.401", "6.901")],
  "hlaf-inve-v3": [LEAVE("POCKET_6.35MM"), through("12.751", "13.251")],
};

describe("the fixes on the nine real files", () => {
  for (const f of FILES) {
    it(`${f}: the fixes, and what is left`, () => {
      const r = fixed(f);
      expect({ fixes: r.fixes, left: r.left }).toEqual({ fixes: WANT[f], left: f === "hlaf-inve-v3" ? ["DRILL_D6MM_10MM: cut won't be made, no enabled toolpath. Link an enabled toolpath to this layer."] : [] });
    });
    it(`${f}: no problem is added`, () => {
      const r = fixed(f);
      for (const l of r.left) expect(r.before, l).toContain(l);
    });
  }
});

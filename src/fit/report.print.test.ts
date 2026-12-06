// Prints the fit report of a preset, for a person to read. Skipped unless FIT_REPORT is set:
// FIT_REPORT=mixed prints `mixed` in inch, FIT_REPORT=mixed:metric in metric, FIT_REPORT=all every
// preset in inch. Asserts only that each text is not empty.
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, normalize, PRESETS, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { planCabinet } from "../../plugins/cabinet-generator/trim.js";
import { fitReport, reportText } from "./report";

const want = process.env.FIT_REPORT;
const INCH = (m: number) => (m / 0.0254).toFixed(4) + " in";
const METRIC = (m: number) => (m * 1000).toFixed(3) + " mm";

/** One preset, built and reported, printed as text. */
function printOne(id: string, metric: boolean): string {
  const s = normalize({ ...applyPreset(defaults(metric), id, metric), band: false }, metric) as Sizes;
  const r = fitReport(id, planCabinet(s, metric), s);
  const text = reportText(r, metric ? METRIC : INCH);
  console.log(text);
  return text;
}

describe.skipIf(!want)("fit report, printed", () => {
  it("prints the report the environment variable asks for", () => {
    const ids = PRESETS.map((p) => p.id);
    if (want === "all") {
      for (const id of ids) expect(printOne(id, false).length, id).toBeGreaterThan(0);
      return;
    }
    const [id, unit] = (want ?? "").split(":");
    if (!ids.includes(id)) throw new Error(`Unknown preset "${id}". The preset ids are: ${ids.join(", ")}, or all.`);
    if (unit !== undefined && unit !== "metric") throw new Error(`Unknown unit "${unit}". Use ${id} for inch or ${id}:metric for metric.`);
    expect(printOne(id, unit === "metric").length).toBeGreaterThan(0);
  });
});

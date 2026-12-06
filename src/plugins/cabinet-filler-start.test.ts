// The corner filler and the row's fillers start from one value (trimsizes.js fillerStart): 3 in,
// 50 mm. The panel (main.js) reads what was stored first and only then starts from it.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { fillerStart, trimDefaults } from "../../plugins/cabinet-generator/trimsizes.js";

const IN = 0.0254;
const MM = 0.001;

describe("a filler's starting width", () => {
  it("is 3 in, or 50 mm in a metric document", () => {
    expect(fillerStart(false)).toBe(3 * IN);
    expect(fillerStart(true)).toBe(50 * MM);
  });
  it("is what a cabinet's own fillers start at, byte for byte", () => {
    for (const m of [false, true]) {
      expect(trimDefaults(m).fillerLeft).toBe(fillerStart(m));
      expect(trimDefaults(m).fillerRight).toBe(fillerStart(m));
    }
    expect(trimDefaults(false).fillerLeft).toBe(3 * IN);
    expect(trimDefaults(true).fillerRight).toBe(50 * MM);
  });
  it("is the corner filler's start in main.js, behind the stored value (stored 75 mm stays 75 mm)", () => {
    const src = readFileSync(resolve(process.cwd(), "plugins/cabinet-generator/main.js"), "utf8");
    const line = src.split("\n").find((l) => l.startsWith("let filler = "));
    expect(line).toBeDefined();
    expect(line).toBe('let filler = /** @type {number} */ ((await storage.app.get("filler")) ?? fillerStart(metric()));');
    expect(src).toContain('import { fillerStart } from "./trimsizes.js";');
  });
});

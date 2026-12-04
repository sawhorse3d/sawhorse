import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { zipFiles } from "../io/files";
import { unzipSync } from "fflate";
import { CHECKER_NAME, GUIDE_NAME, reviewFiles } from "./exportReview";
import { base, drawers, IN, kitchen, room12x10, run } from "./kitchen.testkit";
// @ts-expect-error a plain .mjs script with no types: its one export is checked below
import { reviewCheck } from "../../scripts/review-check.mjs";

const A = run("A", 0, 0, 120);
function two() {
  const rm = room12x10();
  rm.runs = [A];
  return kitchen(rm, [
    { sizes: base({ name: "Base 1" }), run: A, t: 0 },
    { sizes: drawers({ name: "Drawer base 2" }), run: A, t: 24 * IN },
  ]);
}

describe("reviewFiles", () => {
  const made = reviewFiles(two());
  const text = (name: string) => new TextDecoder().decode(made.files.find((f) => f.name === name)!.bytes);

  it("is the review file, the checker and the guide, named for the kitchen and the day", () => {
    expect(made.zip).toMatch(/^Kitchen review \d{4}-\d\d-\d\d\.zip$/);
    expect(made.files.map((f) => f.name)).toEqual([made.zip.replace(/\.zip$/, ".json"), CHECKER_NAME, GUIDE_NAME]);
    expect(made.cabinets).toBe(2);
  });

  it("carries the repository's own checker and guide, whole", () => {
    expect(text(CHECKER_NAME)).toBe(readFileSync("scripts/review-check.mjs", "utf8"));
    expect(text(GUIDE_NAME)).toBe(readFileSync("docs/REVIEW.md", "utf8"));
  });

  it("the readme names the checker as it is in the .zip", () => {
    const packet = JSON.parse(text(made.files[0].name));
    expect(packet.readme.join("\n")).toContain(`node ${CHECKER_NAME}`);
  });

  it("the checker reads the review file as it is saved in the .zip", () => {
    const zip = unzipSync(zipFiles(made.files));
    expect(Object.keys(zip).sort()).toEqual(made.files.map((f) => f.name).sort());
    const packet = JSON.parse(new TextDecoder().decode(zip[made.files[0].name]));
    const findings = reviewCheck(packet) as { level: string }[];
    expect(findings.filter((f) => f.level === "error")).toEqual([]);
  });
});

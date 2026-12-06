import { expect, test, type Page } from "@playwright/test";
import { solids, type Solid } from "./helpers";
import { action, empty, fld, generate, hint, note, panel, pick, rows, selectCabinet, start, type } from "./kitchen";

// A ladder base follows its row, and an upper never gets one (plugins/cabinet-generator: row.js floorRow,
// ladderfit.js, main.js). Cabinets stand backs in line from x = 0 on a floor at z = 0; a ladder base is 4 in tall
// (its solids end at 4 in, a cabinet on it starts there). The Rows panel is the Kitchen tab's second panel.

/** A ladder base's strips run from the floor to 4 in; a cabinet on it starts at 4 in or more. */
const frameSolids = (ss: Solid[]) => ss.filter((s) => Math.abs(s.min[2]) < 1e-3 && Math.abs(s.max[2] - 4) < 1e-3);
const cabSolids = (ss: Solid[]) => ss.filter((s) => s.min[2] >= 4 - 1e-3);
/** The frame's extent along x, in inches to a thousandth: [least, greatest]. */
async function frameSpan(page: Page) {
  const f = frameSolids(await solids(page));
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return [r(Math.min(...f.map((s) => s.min[0]))), r(Math.max(...f.map((s) => s.max[0])))];
}

test("an upper has no ladder base: its row's ladder runs under the floor cabinets only, and the panel says so", async ({ page }) => {
  test.setTimeout(240_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("base");
  await type(page, "width", "24");
  await generate(page, "Base 1");
  await empty(page);
  await pick(page, "place", "right");
  await fld(page, panel, "preset").selectOption("wall");
  await type(page, "width", "24");
  await generate(page, "Wall 2");

  // The upper is selected: no ladder fields, no button, one line.
  await expect(note(page, rows, "noBase")).toHaveText("Uppers hang on the wall: no ladder base.");
  await expect(action(page, rows, "makeBase")).toHaveCount(0);
  await expect(action(page, rows, "previewBase")).toHaveCount(0);
  await expect(page.locator(`[data-panel="${rows}"]`)).not.toContainText("Put the row on a ladder base");

  // The base cabinet beside it (the same row): its ladder runs under it alone, 24 in, and the upper stays where it was.
  await selectCabinet(page, "Base 1");
  await expect(note(page, rows, "noBase")).toHaveCount(0);
  await expect(page.locator(`[data-panel="${rows}"] [data-note="row"]`)).toContainText("Row of 2: Base 1, Wall 2");
  await action(page, rows, "makeBase").click();
  await expect(hint(page)).toContainText("Made Base frame 1 under 1 cabinet");
  await expect.poll(() => frameSpan(page)).toEqual([0, 24]);
  const ss = await solids(page);
  expect(Math.min(...cabSolids(ss).map((s) => s.min[0]))).toBeCloseTo(0, 3);
  // Wall 2 (x from 24) is on the floor still: nothing of it was lifted.
  expect(Math.min(...ss.filter((s) => s.min[0] >= 24 - 1e-3).map((s) => s.min[2]))).toBeCloseTo(0, 3);

  // Select the upper again: still no ladder block.
  await selectCabinet(page, "Wall 2");
  await expect(note(page, rows, "noBase")).toHaveText("Uppers hang on the wall: no ladder base.");
  await expect(action(page, rows, "selectBase")).toHaveCount(0);
});

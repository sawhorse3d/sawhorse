import { expect, test } from "@playwright/test";
import { empty, fld, generate, note, panel, pick, rows, selectCabinet, start, type } from "./kitchen";

// Rows and base frames' Cannot open list (plugins/cabinet-generator/clearance.js), driven as a person does.
// A blind base with the app's 3 in corner filler: nothing listed. A plain 42 in base with a cabinet round
// its corner: its doors are named. The numbers are worked in src/plugins/cabinet-clearance.test.ts.

const list = (page: import("@playwright/test").Page) => page.locator(`[data-panel="${rows}"] [data-note^="clash_"]`);

test("a blind base with its corner filler lists nothing; a plain base with a cabinet round its corner lists its doors", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("blind");
  await generate(page, "Blind base 1");
  await empty(page);
  await pick(page, "place", "cornerRight");
  await fld(page, panel, "preset").selectOption("base");
  await generate(page, "Base 2");
  await selectCabinet(page, "Base 2");
  await expect(note(page, rows, "row")).toContainText("Row of 1: Base 2");
  await expect(list(page)).toHaveCount(0);
});

test("a plain 42 in base with a cabinet round its corner: Cannot open names its door, and the panel still shows its row", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("base");
  await type(page, "width", "42");
  await generate(page, "Base 1");
  await empty(page);
  await pick(page, "place", "cornerRight");
  await generate(page, "Base 2");
  await selectCabinet(page, "Base 1");
  await expect(note(page, rows, "row")).toContainText("Row of 1: Base 1");
  await expect(list(page).first()).toContainText("Base 1: Left door hits Base 2 when opened");
});

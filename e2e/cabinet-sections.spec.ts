import { expect, test } from "@playwright/test";
import { solids } from "./helpers";
import { fld, generate, openSection, panel, start } from "./kitchen";

// A pull-out pantry, set up section by section as a person would.

test("a pull-out pantry: a third section added, its door taken off, and built", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("pantry");
  await openSection(page, "secLayout");
  await expect(fld(page, panel, "sec1In")).toHaveValue("trays");
  await fld(page, panel, "sections").fill("3");
  await fld(page, panel, "sections").press("Enter");
  await expect(fld(page, panel, "sec3In")).toHaveValue("shelves");
  await fld(page, panel, "sec1Front").selectOption("open");
  if (process.env.SKETCH_SHOTS) await page.screenshot({ path: `${process.env.SKETCH_SHOTS}/pantry-panel.png` });
  await generate(page, "Pantry 1");
  // Two doors, not three: the trays show.
  const fronts = (await solids(page)).filter((x) => x.max[1] < 0.001 && x.max[2] - x.min[2] > 5);
  expect(fronts).toHaveLength(2);
  if (process.env.SKETCH_SHOTS) {
    await page.keyboard.press("Shift+Z");
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${process.env.SKETCH_SHOTS}/pantry.png` });
  }
});

test("a pull-out pantry with shelf slots: the spacing shows, and the loose shelves are built in slots", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("pantry");
  await openSection(page, "secLayout");
  await fld(page, panel, "shelfType").selectOption("slots");
  await expect(fld(page, panel, "slotStep")).toBeVisible();
  await fld(page, panel, "sec2Count").fill("4");
  await fld(page, panel, "sec2Count").press("Enter");
  if (process.env.SKETCH_SHOTS) await page.screenshot({ path: `${process.env.SKETCH_SHOTS}/slots-panel.png` });
  await generate(page, "Pantry 1");
  // The loose shelves: wider than the inside by a tongue each side (24 in box, 23/32 in sides), between
  // the divider (49.4 in up) and the top, and short of the rails' depth (they stop before the slots' ends).
  const inside = 24 - 2 * 0.71875;
  const shelves = (await solids(page)).filter((x) => x.min[2] > 49.5 && x.max[2] < 83 && x.max[2] - x.min[2] < 0.75 && x.max[0] - x.min[0] > inside + 0.1 && x.max[0] - x.min[0] < inside + 0.5);
  expect(shelves).toHaveLength(4);
  if (process.env.SKETCH_SHOTS) {
    await page.keyboard.press("Shift+Z");
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${process.env.SKETCH_SHOTS}/slots.png` });
  }
});

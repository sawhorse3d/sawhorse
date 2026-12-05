import { expect, test, type Page } from "@playwright/test";
import { floorShown, onScreen, point } from "./helpers";
import { clickPt, openRoomSection, roomAction, roomPanel, start } from "./kitchen";

// Walls are drawn a piece at a time: each stays when Escape, or another tool, ends it.

const walls = (page: Page) => page.locator(`[data-panel="${roomPanel}"] [data-table="wallTable"] tbody tr`);
const summary = (page: Page) => page.locator(`[data-panel="${roomPanel}"] [data-section="room"]`);

test("a wall, Escape, an invisible wall, another wall elsewhere: everything stays", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page, true);
  await roomAction(page, "sketchWalls").click();
  await floorShown(page);
  await clickPt(page, [0, 0, 0]);
  await clickPt(page, [30, 0, 0]);
  await page.keyboard.press("Escape");
  await expect(walls(page)).toHaveCount(1);

  await roomAction(page, "drawLine").click();
  await clickPt(page, [8, 12, 0]);
  await clickPt(page, [22, 12, 0]);
  await expect(page.locator(`[data-panel="${roomPanel}"]`)).toContainText("H1");

  // Another wall, elsewhere. Picking another tool ends it, with no Escape.
  await roomAction(page, "sketchWalls").click();
  await clickPt(page, [0, 24, 0]);
  await clickPt(page, [30, 24, 0]);
  await point(page, [32, 20, 0]);
  await roomAction(page, "drawLine").click();
  await expect(walls(page)).toHaveCount(2);
  await expect(summary(page)).toContainText("2 pieces");

  // A third, from the first wall's end to the second's: they are one chain of three.
  await roomAction(page, "sketchWalls").click();
  await clickPt(page, [30, 0, 0]);
  await clickPt(page, [30, 24, 0]);
  await page.keyboard.press("Escape");
  await expect(walls(page)).toHaveCount(3);
  await expect(summary(page)).toContainText("3 walls, open");
  if (process.env.SKETCH_SHOTS) await page.screenshot({ path: `${process.env.SKETCH_SHOTS}/walls.png` });
  await openRoomSection(page, "room");
});

test("a wall longer than the view: Tab, its length, Enter, and the view follows it", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page, true);
  await roomAction(page, "sketchWalls").click();
  // The empty room's view has 12 ft of floor in it before anything is drawn.
  await floorShown(page);
  // With nothing being drawn, Tab moves between controls as everywhere.
  await page.keyboard.press("Tab");
  await expect(page.locator("#vcb")).not.toBeFocused();

  await clickPt(page, [0, 0, 0]);
  await point(page, [60, 0, 0]);
  await expect(page.locator("#vcb")).toHaveValue(/^60\b/);
  await page.keyboard.press("Tab");
  await expect(page.locator("#vcb")).toBeFocused();
  await page.keyboard.type("288");
  await page.keyboard.press("Enter");
  await expect.poll(() => onScreen(page, [288, 0, 0])).toBe(true);
  if (process.env.SKETCH_SHOTS) await page.screenshot({ path: `${process.env.SKETCH_SHOTS}/long-wall.png` });
  await page.keyboard.press("Escape");
  await expect(walls(page)).toHaveCount(1);
  await expect(walls(page).first()).toContainText("288");
});

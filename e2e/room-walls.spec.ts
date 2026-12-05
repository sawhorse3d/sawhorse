import { expect, test, type Page } from "@playwright/test";
import { floorShown, onScreen, point, solids, type as typeKeys, type V3 } from "./helpers";
import { clickPt, drawRoom, fld, openRoomSection, roomAction, roomPanel, start } from "./kitchen";

// Walls are drawn a piece at a time: each stays when Escape, or another tool, ends it. One line can change kind as it
// goes (a wall, a door in it, an invisible wall), and comes out straight and joined.

const walls = (page: Page) => page.locator(`[data-panel="${roomPanel}"] [data-table="wallTable"] tbody tr`);
const summary = (page: Page) => page.locator(`[data-panel="${roomPanel}"] [data-section="room"]`);

test("a wall, Escape, an invisible wall, another wall elsewhere: everything stays", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page, true);
  await roomAction(page, "paint_wall").click();
  await floorShown(page);
  await clickPt(page, [0, 0, 0]);
  await clickPt(page, [30, 0, 0]);
  await page.keyboard.press("Escape");
  await expect(walls(page)).toHaveCount(1);

  await roomAction(page, "paint_line").click();
  await clickPt(page, [8, 12, 0]);
  await clickPt(page, [22, 12, 0]);
  await page.keyboard.press("Escape");
  await expect(page.locator(`[data-panel="${roomPanel}"]`)).toContainText("H1");

  // Another wall, elsewhere. Picking another tool ends it, with no Escape.
  await roomAction(page, "paint_wall").click();
  await clickPt(page, [0, 24, 0]);
  await clickPt(page, [30, 24, 0]);
  await point(page, [32, 20, 0]);
  await page.locator('button.tool[data-tool="select"]').click();
  await expect(walls(page)).toHaveCount(2);
  await expect(summary(page)).toContainText("2 pieces");

  // A third, from the first wall's end to the second's: they are one chain of three.
  await roomAction(page, "paint_wall").click();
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
  await roomAction(page, "paint_wall").click();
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

/** Point the cursor and wait for the painter to have it: the value box shows the length to it. */
async function aim(page: Page, p: V3, shows: RegExp) {
  await point(page, p);
  await expect(page.locator("#vcb")).toHaveValue(shows);
}

test("one line, its kind changed as it goes: a wall with a door in it, an invisible wall round the corner, straight", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page, true);
  await roomAction(page, "paint_wall").click();
  await floorShown(page);
  await clickPt(page, [0, 0, 0]);
  // 30 in of wall, aimed a little off the axis: it stays on it.
  await aim(page, [20, 1, 0], /^20\b/);
  await typeKeys(page, "30");
  // A 36 in door in line, then the wall carries on to 96 in: one wall with the door in it.
  await roomAction(page, "paint_door").click();
  await aim(page, [50, 0.8, 0], /^20\b/);
  await typeKeys(page, "36");
  await roomAction(page, "paint_wall").click();
  await aim(page, [80, -0.8, 0], /^14\b/);
  await typeKeys(page, "30");
  // Round the corner: an invisible wall 40 in up, clicked a little off square.
  await roomAction(page, "paint_line").click();
  await aim(page, [97, 20, 0], /^20\b/);
  await typeKeys(page, "40");
  await page.keyboard.press("Escape");

  await expect(walls(page)).toHaveCount(1);
  await expect(walls(page).first()).toContainText("96");
  await expect(page.locator(`[data-panel="${roomPanel}"]`)).toContainText("H1");
  // The sketch's marks: the wall's 1 in mark along y = 0 (outward to y = -1), broken at the door from 30 to 66 in, square:
  // no piece leans. The invisible wall's dashes stand on x = 96, 1 in wide.
  const marks = (await solids(page)).filter((m) => m.max[2] < 0.1);
  const wall = marks.filter((m) => m.max[1] < 0.5).map((m) => [Math.round(m.min[0] * 100) / 100, Math.round(m.max[0] * 100) / 100, m.min[1], m.max[1]]);
  expect(wall.map((m) => m.slice(0, 2)).sort((x, y) => x[0] - y[0])).toEqual([[0, 30], [66, 96]]);
  for (const m of wall) {
    expect(m[2]).toBeCloseTo(-1, 3);
    expect(m[3]).toBeCloseTo(0, 3);
  }
  const dashes = marks.filter((m) => m.min[1] > 0.5);
  expect(dashes.length).toBeGreaterThan(0);
  for (const m of dashes) {
    expect(m.min[0]).toBeCloseTo(95.5, 3);
    expect(m.max[0]).toBeCloseTo(96.5, 3);
  }
  await openRoomSection(page, "openings");
  await expect(page.locator(`[data-panel="${roomPanel}"] [data-table="openingTable"]`)).toContainText("Door");
  await expect(page.locator(`[data-panel="${roomPanel}"] [data-table="openingTable"]`)).toContainText("36");
});

test("Pick: click wall 2, type its length, Enter: the walls table shows it, and Escape clears the pick", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page, true);
  await drawRoom(page, 42, 30);
  // Wall 2 runs up the right, x = 42, 30 in long. The Pick tool shows its length as the cursor passes over it.
  await roomAction(page, "pick").click();
  await aim(page, [42, 15, 0], /^30\b/);
  await clickPt(page, [42, 15, 0]);
  await expect(fld(page, roomPanel, "editWall")).toHaveValue("1");
  await expect(fld(page, roomPanel, "wallLength")).toHaveValue(/^30\b/);
  await typeKeys(page, "36");
  await expect(walls(page).nth(1)).toContainText("36");
  // The corners after it moved with it: the room still closes, so its last wall is 36 too.
  await expect(walls(page).nth(3)).toContainText("36");
  // Picked again, then Escape clears the pick: no Length field, nothing selected.
  await clickPt(page, [42, 15, 0]);
  await expect(fld(page, roomPanel, "wallLength")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(fld(page, roomPanel, "editWall")).toHaveValue("");
  await expect(fld(page, roomPanel, "wallLength")).toHaveCount(0);
});

test("Pick: an invisible wall's length changes the same way, and its half wall is the one picked", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page, true);
  await drawRoom(page, 42, 30);
  // An invisible wall 20 in long, out past the room's front (y = 50).
  await roomAction(page, "paint_line").click();
  await clickPt(page, [10, 50, 0]);
  await aim(page, [30, 50, 0], /^20\b/);
  await typeKeys(page, "20");
  await page.keyboard.press("Escape");
  await expect(page.locator(`[data-panel="${roomPanel}"]`)).toContainText("H1");

  await roomAction(page, "pick").click();
  await aim(page, [20, 50, 0], /^20\b/);
  await clickPt(page, [20, 50, 0]);
  await expect(fld(page, roomPanel, "editHalf")).toHaveValue("1");
  await expect(fld(page, roomPanel, "halfEditLength")).toHaveValue(/^20\b/);
  await typeKeys(page, "25");
  await expect(fld(page, roomPanel, "halfEditLength")).toHaveValue(/^25\b/);
  await page.keyboard.press("Escape");
  await expect(fld(page, roomPanel, "editHalf")).toHaveValue("");
});

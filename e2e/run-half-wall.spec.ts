import { expect, test, type Page } from "@playwright/test";
import { point } from "./helpers";
import { action, clickPt, drawRoom, drawRunA, fld, hint, note, openRoomSection, roomPanel, start } from "./kitchen";

// A run whose strip passes through a half wall is said, with the button that cuts it there, as a run across a door is.
// Room 42 x 30 in; run A is a base run along wall 1 (y = 0) from x = 0, 24 in deep. A half wall 4 1/2 in thick is then drawn
// out from wall 1 at x = 24: it stands x 21 3/4 to 26 1/4, across the run's strip.

const room = (page: Page) => page.locator(`[data-panel="${roomPanel}"]`);
const runs = (page: Page) => room(page).locator('[data-table="runTable"]');
const stop = (page: Page) => room(page).getByRole("button", { name: "Stop run A at half wall H1" });

/** A half wall 42 in high out from wall 1 at x = 24, 20 in long. */
async function halfWall(page: Page) {
  await openRoomSection(page, "room");
  await action(page, roomPanel, "paint_half").click();
  const height = fld(page, roomPanel, "halfHeight");
  await height.fill("42");
  await height.press("Enter");
  await clickPt(page, [24, 0.5, 0]);
  await point(page, [24, 10, 0]);
  await page.waitForTimeout(400);
  await page.keyboard.type("20");
  await page.keyboard.press("Enter");
  // The painter goes on until Escape: then the half wall is made.
  await page.keyboard.press("Escape");
  // The painter stays on until another tool is picked; the runs' table is in its own group.
  await page.locator('button.tool[data-tool="select"]').click();
  await openRoomSection(page, "runs");
}

test("a run through a half wall is said, and one button stops it at the half wall", async ({ page }) => {
  test.setTimeout(180_000);
  await start(page, true);
  await drawRoom(page);
  await drawRunA(page, "30");
  await page.keyboard.press("Escape");
  await halfWall(page);

  await expect(room(page)).toContainText("Run A runs through half wall H1.");
  await expect(note(page, roomPanel, "status")).toContainText("1 problem to fix before cutting.");
  // What is left past the half wall (3 3/4 in) is under the shortest run (9 in) and holds no cabinet: the run stops at the half wall.
  await stop(page).click();
  await expect(hint(page)).toContainText("Run A stops at the half wall: 21 3/4 in now.");
  await expect(room(page)).not.toContainText("runs through half wall");
  await expect(note(page, roomPanel, "status")).not.toContainText("problem");
  await expect(runs(page)).toContainText("21 3/4 in");

  // One undo: the run as it was drawn, and its line.
  await page.keyboard.press("Control+z");
  await expect(runs(page)).toContainText("30 in");
  await expect(stop(page)).toBeVisible();
});

test("a run with room on both sides of the half wall is split in two there", async ({ page }) => {
  test.setTimeout(180_000);
  await start(page, true);
  await drawRoom(page);
  await drawRunA(page, "40");
  await page.keyboard.press("Escape");
  await halfWall(page);

  await stop(page).click();
  await expect(hint(page)).toContainText("Run A is split at the half wall: run A 21 3/4 in, run B 13 3/4 in.");
  await expect(runs(page)).toContainText("21 3/4 in");
  await expect(runs(page)).toContainText("13 3/4 in");
  await expect(room(page)).not.toContainText("runs through half wall");
  await page.keyboard.press("Control+z");
  await expect(runs(page)).toContainText("40 in");
  await expect(runs(page)).not.toContainText("13 3/4 in");
});

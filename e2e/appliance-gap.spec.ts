import { expect, test, type Page } from "@playwright/test";
import { solids } from "./helpers";
import { action, drawRoom, drawRunA, fld, openRoomSection, roomPanel, start } from "./kitchen";

// Appliances › Add asks which space when more than one holds the appliance. Room 96 x 30 in; run A is a base run 90 in along
// wall 1 (y = 0) from x = 0, so its left end, facing the wall, is x = 90: a thing `t` in from the left end stands at x = 90 - t.

const room = (page: Page) => page.locator(`[data-panel="${roomPanel}"]`);
/** The ranges' boxes (30 in wide, 36 in high), as [x0, x1] in inches, left to right in the model. */
const ranges = async (page: Page) =>
  (await solids(page))
    .filter((s) => Math.abs(s.max[0] - s.min[0] - 30) < 0.01 && Math.abs(s.max[2] - 36) < 0.01 && s.min[2] < 0.01)
    .map((s) => [Math.round(s.min[0] * 100) / 100, Math.round(s.max[0] * 100) / 100])
    .sort((p, q) => p[0] - q[0]);

test("with two spaces that hold a range, Add is a button for each, and the range goes in the one pressed", async ({ page }) => {
  test.setTimeout(180_000);
  await start(page, true);
  await drawRoom(page, 96, 30);
  await drawRunA(page, "90");
  await page.keyboard.press("Escape");

  // An empty run is one space: the one button, as before. The range goes at the run's left end (x 60 to 90).
  await openRoomSection(page, "appliances");
  await expect(action(page, roomPanel, "appAdd")).toHaveText("Add range");
  await action(page, roomPanel, "appAdd").click();
  await expect.poll(() => ranges(page)).toEqual([[60, 90]]);

  // Moved to the middle (30 in from the left end: x 30 to 60), it leaves 30 in on each side, and a range takes 30.
  const from = fld(page, roomPanel, "appAt");
  await from.fill("30");
  await from.press("Enter");
  await expect.poll(() => ranges(page)).toEqual([[30, 60]]);
  await expect(action(page, roomPanel, "appAdd")).toHaveCount(0);
  await expect(action(page, roomPanel, "appAdd_0")).toHaveText("Add range at its left end (30 in)");
  await expect(action(page, roomPanel, "appAdd_1")).toHaveText("Add range at its right end (30 in)");
  await expect(room(page)).toContainText("A range needs 30 in with its sides.");

  // The right end is x 0 to 30: the second range stands there, not in the first space.
  await action(page, roomPanel, "appAdd_1").click();
  await expect.poll(() => ranges(page)).toEqual([[0, 30], [30, 60]]);
  await expect(room(page)).toContainText("Range 2");
  // One space left: the one button again.
  await expect(action(page, roomPanel, "appAdd")).toHaveText("Add range");
  await expect(action(page, roomPanel, "appAdd_0")).toHaveCount(0);

  // One undo takes the second range away, and the question is back.
  await page.keyboard.press("Control+z");
  await expect.poll(() => ranges(page)).toEqual([[30, 60]]);
  await expect(action(page, roomPanel, "appAdd_1")).toBeVisible();
});

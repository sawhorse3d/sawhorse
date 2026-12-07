import { expect, test, type Page } from "@playwright/test";
import { at, point, solids } from "./helpers";
import { action, drawRoom, empty, fld, generate, hint, openRoomSection, placeAt, roomPanel, start, topNames, type as setField } from "./kitchen";

// Placing with no run drawn first: an appliance is carried by Place and its run is made where it is put; a cabinet generated
// beside one that stands on a run is put on that run by the room, with no button to press.

const panel = (page: Page) => page.locator(`[data-panel="${roomPanel}"]`);
const runRow = (page: Page, kind: string) => panel(page).locator('[data-table="runTable"] tbody tr', { hasText: kind });
/** The range's box: 30 in wide, 36 in high, standing on the floor. */
const range = async (page: Page) => (await solids(page)).filter((s) => Math.abs(s.max[0] - s.min[0] - 30) < 0.01 && Math.abs(s.max[2] - 36) < 0.01 && Math.abs(s.min[2]) < 0.01);

test("a range is placed against a wall that has no run: its run is made with it, and one undo takes both", async ({ page }) => {
  await start(page, true);
  await drawRoom(page, 120, 60);
  await openRoomSection(page, "appliances");
  await fld(page, roomPanel, "appKind").selectOption("range");
  const place = action(page, roomPanel, "appPlace");
  await expect(place).toHaveText("Place a range");
  await place.click();
  await expect(hint(page)).toContainText("Move the range against a wall or beside a cabinet.");
  await expect(async () => {
    await point(page, [61, 3, 0]);
    await point(page, [60, 3, 0]);
    await expect(hint(page)).toContainText("Click to put Range on run A", { timeout: 1500 });
  }).toPass({ timeout: 10_000 });
  const [x, y] = await at(page, [60, 3, 0]);
  await page.mouse.click(x, y);
  await expect.poll(async () => (await range(page)).length).toBe(1);
  // Its back on wall 1 (y = 0), centred on the click.
  const box = (await range(page))[0];
  expect(Math.abs(box.min[1])).toBeLessThan(0.01);
  expect(Math.abs((box.min[0] + box.max[0]) / 2 - 60)).toBeLessThan(0.6);
  await openRoomSection(page, "runs");
  await expect(runRow(page, "Base").locator("td").nth(3)).toHaveText("30 in");

  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await range(page)).length).toBe(0);
  await expect(runRow(page, "Base")).toHaveCount(0);
});

test("a cabinet generated beside one on a run is put on that run by the room", async ({ page }) => {
  await start(page, true);
  await drawRoom(page, 120, 60);
  await setField(page, "width", "24");
  await generate(page, "Cabinet 1");
  await placeAt(page, 60, 3);
  await expect.poll(() => topNames(page)).toContain("A1 · Cabinet 1");
  await openRoomSection(page, "runs");
  await expect(runRow(page, "Base").locator("td").nth(3)).toHaveText("24 in");

  // The next one goes against the last, as the Cabinet generator puts it: no Place, no run to lengthen by hand.
  await empty(page);
  await generate(page, "Cabinet 2");
  await expect.poll(async () => (await topNames(page)).some((n) => /^A\d · Cabinet 2$/.test(n))).toBe(true);
  await expect(runRow(page, "Base").locator("td").nth(3)).toHaveText("48 in");
  await expect(hint(page)).toContainText("on run A now");
});

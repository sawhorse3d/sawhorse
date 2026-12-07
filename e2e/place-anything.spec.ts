import { expect, test, type Page } from "@playwright/test";
import { drawRoom, empty, generate, hint, openRoomSection, placeAt, roomPanel, start, topNames, type as setField } from "./kitchen";

// Placing with no run drawn first: a cabinet generated beside one that stands on a run is put on that run by the room, with no
// button to press.

const panel = (page: Page) => page.locator(`[data-panel="${roomPanel}"]`);
const runRow = (page: Page, kind: string) => panel(page).locator('[data-table="runTable"] tbody tr', { hasText: kind });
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

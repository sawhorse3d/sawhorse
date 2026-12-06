import { expect, test, type Page } from "@playwright/test";
import { point } from "./helpers";
import { drawRoom, drawRunA, generate, hint, openRoomSection, placeAt, roomAction, roomPanel, start, tops } from "./kitchen";

// The owner places a cabinet with the walls hidden: the walls are not drawn, yet a cabinet still goes against one.

const hideWalls = async (page: Page) => {
  await openRoomSection(page, "room");
  await roomAction(page, "toggleWalls").click();
  await expect(roomAction(page, "toggleWalls")).toHaveText("Show walls");
};
const names = async (page: Page) => (await tops(page)).map((n) => n.name ?? n.label);

test("with the walls hidden, a cabinet placed against a bare wall starts run A on it", async ({ page }) => {
  await start(page, true);
  await drawRoom(page, 42, 30);
  await generate(page, "Cabinet 1");
  await hideWalls(page);
  await placeAt(page, 12, 3);
  await expect.poll(async () => (await names(page)).some((n) => n.startsWith("A1 · "))).toBe(true);
  await expect(page.locator(`[data-panel="${roomPanel}"] [data-note="status"]`)).toContainText("1 cabinet on 1 run");
  await expect(hint(page)).not.toContainText("would be");
});

test("with the walls hidden, a cabinet placed on an existing run joins it", async ({ page }) => {
  await start(page, true);
  await drawRoom(page, 60, 30);
  await drawRunA(page, "24");
  await generate(page, "Cabinet 1");
  await hideWalls(page);
  await placeAt(page, 12, 3);
  await expect.poll(async () => (await names(page)).some((n) => n.startsWith("A1 · "))).toBe(true);
  await expect(page.locator(`[data-panel="${roomPanel}"] [data-note="status"]`)).toContainText("1 cabinet on 1 run");
});

test("with the walls hidden and the eye level (Front view), the cursor over where a wall stands catches it", async ({ page }) => {
  await start(page, true);
  await drawRoom(page, 42, 30);
  await generate(page, "Cabinet 1");
  await hideWalls(page);
  await openRoomSection(page, "cabinets");
  await roomAction(page, "place").click();
  await page.getByRole("button", { name: "Front", exact: true }).click();
  // The ray runs level along y: it never reaches the floor, so only the wall's foot (up to 6 in) can catch it.
  await expect(async () => {
    await point(page, [13, 0, 3]);
    await point(page, [12, 0, 3]);
    await expect(hint(page)).toContainText("Click to put Cabinet 1 on run A", { timeout: 1500 });
  }).toPass({ timeout: 10_000 });
  // Above the low height there is no wall to catch.
  await point(page, [12, 0, 30]);
  await expect(hint(page)).toContainText("Move Cabinet 1 over a run or against a wall");
});

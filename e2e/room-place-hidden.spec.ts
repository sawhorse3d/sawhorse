import { expect, test, type Page } from "@playwright/test";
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

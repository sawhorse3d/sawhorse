import { expect, test } from "@playwright/test";
import { drawRoom, fld, generate, hint, openRoomSection, roomAction, placeAt, roomPanel, start, tops } from "./kitchen";
import { point } from "./helpers";

// Placing a cabinet against a wall with no run starts a run there: the cabinet's back on the wall, the run
// named by the next letter, its cabinet labelled with it. One undo takes both back.

test("a cabinet placed against a bare wall starts run A on that wall", async ({ page }) => {
  await start(page, true);
  await drawRoom(page, 42, 30);
  await generate(page, "Cabinet 1");
  await openRoomSection(page, "cabinets");
  // Its back against wall 1 (y = 0), its centre 12 in along it: the run starts at its left end, x = 0.
  await placeAt(page, 12, 3);
  await openRoomSection(page, "runs");
  await expect(page.locator(`[data-panel="${roomPanel}"] [data-table="runTable"]`)).toContainText("A");
  await expect.poll(async () => (await tops(page)).some((n) => (n.name ?? n.label).startsWith("A1 · "))).toBe(true);
  await expect(page.locator(`[data-panel="${roomPanel}"] [data-note="status"]`)).toContainText("1 cabinet on 1 run");
  await expect(hint(page)).not.toContainText("would be");

  // One undo takes the cabinet and the run it started.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await tops(page)).some((n) => (n.name ?? n.label).startsWith("A1 · "))).toBe(false);
  await openRoomSection(page, "runs");
  // No run left: the run table is not drawn.
  await expect(page.locator(`[data-panel="${roomPanel}"] [data-table="runTable"]`)).toHaveCount(0);
});

test("Place says what it caught, and with Snap off it says Free", async ({ page }) => {
  await start(page, true);
  await drawRoom(page, 42, 30);
  await generate(page, "Cabinet 1");
  await openRoomSection(page, "cabinets");
  await roomAction(page, "place").click();
  // Its side near wall 1's end: flush on the wall.
  await expect(async () => {
    await point(page, [13, 3, 0]);
    await expect(hint(page)).toContainText("Flush on wall 1.", { timeout: 1500 });
  }).toPass({ timeout: 10_000 });
  // Snap off: nothing is caught, not even the grid.
  await fld(page, roomPanel, "snapOn").click();
  await expect(fld(page, roomPanel, "snapOn")).not.toBeChecked();
  await expect(fld(page, roomPanel, "snapNear")).toBeVisible();
  await expect(async () => {
    await point(page, [13.3, 3, 0]);
    await expect(hint(page)).toContainText("Free.", { timeout: 1500 });
  }).toPass({ timeout: 10_000 });
  await expect(hint(page)).not.toContainText("Flush");
});

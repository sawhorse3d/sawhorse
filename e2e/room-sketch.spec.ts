import { expect, test, type Page } from "@playwright/test";
import { floorShown, point, solids, type as typeKeys, type V3 } from "./helpers";
import { clickPt, fld, graph, note, openRoomSection, roomAction, roomPanel, start } from "./kitchen";

// The room sketch: draw a 42 x 30 in room as flat marks, an invisible wall in it, two runs, read the countertops' area
// from the panel and raise the walls. Hand numbers: runs 12 in deep, tops 13 deep (1 in overhang). Run A on wall 1 is
// 42 long (546 sq in); B on wall 2 starts 12 in up, 18 long (13 x 18 = 234); C on the invisible wall's lower face (x 13 to
// 29 at y = 26, 12 deep, its top 13: 16 x 13 = 208). A and B overlap 13 x 1 = 13 at the corner. Union 546 + 234 + 208 - 13 =
// 975 sq in = 6.77 sq ft, shown as 6.8; the lines add to 988 sq in = 6.86, shown as 6.9.

const panelEl = (page: Page) => page.locator(`[data-panel="${roomPanel}"]`);
const names = async (page: Page) => (await graph(page)).nodes.filter((n) => n.parent === null).map((n) => n.name ?? n.label);
/** The tallest solid, in inches. */
const tallest = async (page: Page) => Math.max(0, ...(await solids(page)).map((s) => s.max[2]));

async function aim(page: Page, p: V3, shows: RegExp) {
  await point(page, p);
  const vcb = page.locator("#vcb");
  if (await vcb.evaluate((el) => el === document.activeElement)) await page.waitForTimeout(400);
  else await expect(vcb).toHaveValue(shows);
}

test("sketch a room, an invisible wall and runs, read the countertop area, raise the walls", async ({ page }) => {
  test.setTimeout(180_000);
  await start(page, true);
  const shots = process.env.SKETCH_SHOTS;
  // The sketch: the same typed room as the other specs, painted as walls.
  await roomAction(page, "paint_wall").click();
  await floorShown(page);
  await clickPt(page, [0, 0, 0]);
  await aim(page, [21, 0, 0], /^21\b/);
  await typeKeys(page, "42");
  await aim(page, [42, 15, 0], /^15\b/);
  await typeKeys(page, "30");
  await aim(page, [21, 30, 0], /^21\b/);
  await typeKeys(page, "42");
  await clickPt(page, [0, 0, 0]);
  await expect.poll(() => names(page)).toContain("Room");
  await page.keyboard.press("Shift+Z");
  // Nothing solid: only flat marks (2 mm), four walls of them.
  expect(await tallest(page)).toBeLessThan(0.1);
  const flat = (await solids(page)).length;
  expect(flat).toBe(4);
  // It says the walls close, and the plan is there with no tool active.
  await expect(note(page, roomPanel, "f0")).toHaveText("The walls close.");
  await expect(panelEl(page).locator("img.pf-image")).toBeVisible();
  await expect(panelEl(page).locator('[data-section="room"]')).toContainText("Sketch");

  // An invisible wall (dashed): three dashes for 16 in (a dash 4 in long every 6).
  await roomAction(page, "paint_line").click();
  await clickPt(page, [13, 26, 0]);
  await aim(page, [29, 26, 0], /^16\b/);
  await typeKeys(page, "16");
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await solids(page)).length).toBe(flat + 3);
  expect(await tallest(page)).toBeLessThan(0.1);

  if (shots) {
    await page.getByRole("button", { name: "Top", exact: true }).click();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${shots}/sketch-lines.png` });
  }

  // Runs, 12 in deep: along wall 1, along wall 2 (it starts 12 in up, where A's strip ends), and along the invisible wall's lower face.
  await openRoomSection(page, "runs");
  const depth = fld(page, roomPanel, "runDepth");
  await depth.fill("12");
  await depth.press("Enter");
  const table = panelEl(page).locator('[data-table="runTable"]');
  await roomAction(page, "runAlong").click();
  await expect(table.locator("tbody tr")).toHaveCount(1);
  await fld(page, roomPanel, "alongKey").selectOption("1");
  await roomAction(page, "runAlong").click();
  await expect(table.locator("tbody tr")).toHaveCount(2);
  await fld(page, roomPanel, "alongKey").selectOption("h1b");
  await roomAction(page, "runAlong").click();
  await expect(table.locator("tbody tr")).toHaveCount(3);
  const rowsText = await table.locator("tbody tr").allInnerTexts();
  expect(rowsText.map((r) => r.replace(/\s+/g, " "))).toEqual(["A Base 1 42 in 0 42 in", "B Base 2 18 in 0 18 in", "C Base H1b 16 in 0 16 in"]);

  // The countertop area: a line per top, the total counting the corner once.
  await openRoomSection(page, "tops");
  const area = panelEl(page).locator('[data-table="topTable"]');
  await expect(area).toContainText("6.8 sq ft");
  const lines = (await area.locator("tbody tr").allInnerTexts()).map((r) => r.replace(/\s+/g, " "));
  expect(lines).toEqual(["A 3.8 sq ft", "B 1.6 sq ft", "H1 1.4 sq ft", "Total 6.8 sq ft"]);
  await expect(panelEl(page).locator('[data-section="tops"]')).toContainText("6.8 sq ft");
  if (shots) {
    await page.getByRole("button", { name: "Top", exact: true }).click();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${shots}/sketch-top.png` });
    await panelEl(page).screenshot({ path: `${shots}/sketch-panel.png` });
  }

  // Raise the walls: solid, as tall as the wall height; back to the sketch takes them down; raised again.
  await openRoomSection(page, "room");
  await roomAction(page, "raise").click();
  await expect.poll(() => tallest(page)).toBeGreaterThan(90);
  await roomAction(page, "unraise").click();
  await expect.poll(() => tallest(page)).toBeLessThan(40);
  await roomAction(page, "raise").click();
  await expect.poll(() => tallest(page)).toBeGreaterThan(90);
  await expect(roomAction(page, "unraise")).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/raised.png` });
});

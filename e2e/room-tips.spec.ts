import { expect, test, type Page } from "@playwright/test";
import { drawRoom, drawRunA, fld, generate, panel, placeAt, roomPanel, start, topNames, type } from "./kitchen";

// The Tips switch in the Room panel: a run that stops 1 1/2 in short of a wall. With Tips off the panel shows no tip; on, it
// shows the wall-end tip with its quote under "Why?"; off again, it is gone.

const room = (page: Page) => page.locator(`[data-panel="${roomPanel}"]`);

test("Tips on shows the wall-end tip for a run 1 1/2 in short of a wall, with its Why; off shows none", async ({ page }) => {
  test.setTimeout(300_000);
  await start(page, true);
  // Wall 1 is 42 in; run A is 40 1/2 in from the corner, one cabinet that wide: 1 1/2 in left at the wall's far end.
  await drawRoom(page, 42, 30);
  await drawRunA(page, "40.5");
  await fld(page, panel, "preset").selectOption("base");
  await type(page, "width", "40.5");
  await generate(page, "Base 1");
  await placeAt(page, 20, 12);
  await expect.poll(async () => await topNames(page)).toEqual(["A1 · Base 1"]);

  // Off to start: the switch is there, no tip is.
  const tips = room(page).locator('[data-field="tips"]');
  await expect(tips).not.toBeChecked();
  await expect(room(page)).toContainText("Tips from kitchen guidelines, woodwork standards and makers; Why? says who. Off: nothing changes.");
  await expect(room(page)).not.toContainText("left at wall");
  await expect(room(page).locator('[data-note="tip0"]')).toHaveCount(0);
  const before = await room(page).locator('[data-note^="f"]').allTextContents();

  // On: the tip, one line, who says so in words under Why?, with its quote.
  // The panel redraws when the check is done, so the box is read after the click, not by it.
  await tips.click();
  await expect(tips).toBeChecked();
  const tip = room(page).locator('[data-note="tip0"]');
  await expect(tip).toContainText(/1.?1\/2.* left at wall 1: a gap that small is scribed away/);
  await expect(tip).not.toContainText(/\b(NKBA|AWS|BK|JLC|BLUM)-[A-Z0-9]+\b/);
  await expect(room(page).locator('[data-note="tipsHead"]')).toHaveText("Tips");
  const why = tip.locator("xpath=following-sibling::details[contains(@class,'pf-why')]");
  await why.locator("summary").click();
  await expect(why).toContainText('"scribes at wall to wall installations not exceeding 1-1/2” (38.1 mm) in width"');
  await expect(why).toContainText("Barker Cabinets, a frameless cabinet maker, on its base cabinet filler page");
  await expect(why).not.toContainText(/\b(NKBA|AWS|BK|JLC|BLUM)-[A-Z0-9]+\b/);
  await expect(why).toContainText("docs/DESIGN-TIPS.md");
  // The check's own findings are as they were.
  expect(await room(page).locator('[data-note^="f"]').allTextContents()).toEqual(before);

  // Off again: gone.
  await tips.click();
  await expect(tips).not.toBeChecked();
  await expect(room(page)).not.toContainText("left at wall");
  await expect(room(page).locator('[data-note="tipsHead"]')).toHaveCount(0);
  expect(await room(page).locator('[data-note^="f"]').allTextContents()).toEqual(before);
});

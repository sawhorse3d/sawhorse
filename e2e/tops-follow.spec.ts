import { expect, test, type Page } from "@playwright/test";
import { drawRoom, drawRunA, generate, pick, placeAt, roomPanel, solidsNow, start, topNames, type } from "./kitchen";

// Placing a cabinet on a run that is already there moved the cabinet and left the countertop as it was, with "The countertops do
// not match the cabinets as they stand now." and a button to press after every placement. The top now follows in the same
// undo step (as it always did when Place started the run).

const room = (page: Page) => page.locator(`[data-panel="${roomPanel}"]`);
/** The countertop's solids (from the run's 34 1/2 in up, under 37 in), each as its bounds to a thousandth, sorted. */
async function tops(page: Page) {
  return (await solidsNow(page))
    .filter((x) => Math.abs(x.min[2] - 34.5) < 0.01 && x.max[2] < 37)
    .map((s) => [...s.min, ...s.max].map((v) => Math.round(v * 1e3) / 1e3).join(","))
    .sort();
}

test("a cabinet placed on a run: the countertop is fitted in the same step, and one undo takes the move and the top back", async ({ page }) => {
  test.setTimeout(180_000);
  await start(page, true);
  await drawRoom(page, 96, 30);
  await drawRunA(page, "57");
  await pick(page, "preset", "base");
  await type(page, "width", "24");
  await generate(page, "Base 1");
  const before = await tops(page);

  await placeAt(page, 45, 3);
  await expect.poll(() => topNames(page)).toEqual(["A1 · Base 1"]);
  // The top is not what it was, and the room has nothing to say about it: no line, no button.
  await expect.poll(() => tops(page)).not.toEqual(before);
  const placed = await tops(page);
  await expect(room(page)).not.toContainText("The countertops do not match");
  await expect(room(page).getByRole("button", { name: "Fit the countertops to the cabinets" })).toHaveCount(0);

  // One undo step: the cabinet is off the run, unlabelled, and the top is the one from before.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect.poll(() => topNames(page)).toEqual(["Base 1"]);
  await expect.poll(() => tops(page)).toEqual(before);
  // And one redo puts both back.
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(() => topNames(page)).toEqual(["A1 · Base 1"]);
  await expect.poll(() => tops(page)).toEqual(placed);
  await expect(room(page)).not.toContainText("The countertops do not match");
});

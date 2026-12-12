import { expect, test, type Page } from "@playwright/test";
import { action, drawRoom, drawRunA, generate, hint, pick, placeAt, roomPanel, selectCabinet, solidsNow, start, topNames, type } from "./kitchen";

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

// Deleting a cabinet left the countertop over the hole, with the same line and button. The room now fits itself to the cabinets
// left as a step of its own, right after the delete. Run A is 57 in from x = 0; filled with two, A1 stands x 28 1/2 to 57 and A2 x 0 to 28 1/2.
test("a cabinet deleted from a run: the countertop and the labels fit the ones left by themselves, and two undos bring it all back", async ({ page }) => {
  test.setTimeout(180_000);
  await start(page, true);
  await drawRoom(page, 96, 30);
  await drawRunA(page, "57");
  await action(page, roomPanel, "fillRun_2").click();
  const names = async () => (await topNames(page)).filter((n) => n !== "Room");
  await expect.poll(names).toEqual(["A1 · Base 1", "A2 · Base 2"]);
  /** How far the countertop reaches along the wall, in inches. */
  const reach = async () => Math.max(...(await solidsNow(page)).filter((x) => Math.abs(x.min[2] - 34.5) < 0.01 && x.max[2] < 37).map((s) => s.max[0]));
  await expect.poll(reach).toBeGreaterThan(56.9);
  const both = await tops(page);

  // Delete A1: nothing to press. The top stops over the cabinet left (x 0 to 28 1/2, and its overhang), which is A1 now.
  await selectCabinet(page, "A1 · Base 1");
  await page.keyboard.press("Delete");
  await expect.poll(names).toEqual(["A1 · Base 2"]);
  await expect(hint(page)).toContainText("A cabinet is gone: the countertops are fitted to the ones left, and 1 cabinet labelled again by its place.");
  await expect.poll(reach).toBeLessThan(30.1);
  const one = await tops(page);
  await expect(room(page)).not.toContainText("The countertops do not match");
  await expect(room(page)).not.toContainText("labels are out of date");

  // The first undo takes the room's step back and it is not made again: the line and its button are there to press.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect(hint(page)).toContainText("Undone: Fit the room to the cabinets left");
  await expect.poll(names).toEqual(["A2 · Base 2"]);
  await expect(room(page)).toContainText("The countertops do not match the cabinets as they stand now.");
  await page.waitForTimeout(1200);
  expect(await tops(page)).toEqual(both);
  expect(await names()).toEqual(["A2 · Base 2"]);

  // The second brings the cabinet back, under the top it had.
  await page.keyboard.press("Control+z");
  await expect.poll(names).toEqual(["A1 · Base 1", "A2 · Base 2"]);
  await expect(room(page)).not.toContainText("The countertops do not match");
  expect(await tops(page)).toEqual(both);

  // Two redos: the delete, then the room's step, as they were.
  await page.keyboard.press("Control+Shift+z");
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(names).toEqual(["A1 · Base 2"]);
  await expect.poll(() => tops(page)).toEqual(one);
});

test("resizing a placed cabinet grows its run and slab and leaves undo available", async ({ page }) => {
  await start(page, true);
  await drawRoom(page, 96, 48);
  await pick(page, "preset", "base");
  await type(page, "width", "24");
  await generate(page, "Base 1");
  await placeAt(page, 60, 3);
  await expect.poll(() => topNames(page)).toEqual(["A1 · Base 1"]);
  const before = await tops(page);
  // 23 1/4 box + 23/32 door + 1 overhang, rounded to 0.001 in.
  expect(before).toEqual(["48,0,34.5,72,24.969,36"]);
  await selectCabinet(page, "Base 1");
  await type(page, "width", "30");
  await expect.poll(() => tops(page)).toEqual(["42,0,34.5,72,24.969,36"]);
  await expect(room(page)).not.toContainText(/past run|short:|tops do not match/);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect.poll(() => tops(page)).toEqual(before);
  await expect(room(page)).toContainText("Fit runs and tops to cabinets");
  await page.keyboard.press("Control+z");
  await expect(room(page)).not.toContainText("Fit runs and tops to cabinets");
  await expect.poll(() => tops(page)).toEqual(before);
});

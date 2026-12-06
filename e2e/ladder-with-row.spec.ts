import { expect, test, type Page } from "@playwright/test";
import { at, solids, type Solid, type V3 } from "./helpers";
import { action, empty, fld, generate, hint, note, panel, pick, rows, selectCabinet, start, topNames, type } from "./kitchen";

// A ladder base follows its row, and an upper never gets one (plugins/cabinet-generator: row.js floorRow,
// ladderfit.js, main.js). Cabinets stand backs in line from x = 0 on a floor at z = 0; a ladder base is 4 in tall
// (its solids end at 4 in, a cabinet on it starts there). The Rows panel is the Kitchen tab's second panel.

/** A ladder base's strips run from the floor to 4 in; a cabinet on it starts at 4 in or more. */
const frameSolids = (ss: Solid[]) => ss.filter((s) => Math.abs(s.min[2]) < 1e-3 && Math.abs(s.max[2] - 4) < 1e-3);
const cabSolids = (ss: Solid[]) => ss.filter((s) => s.min[2] >= 4 - 1e-3);
/** The frame's extent along x, in inches to a thousandth: [least, greatest]. */
async function frameSpan(page: Page) {
  const f = frameSolids(await solids(page));
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return [r(Math.min(...f.map((s) => s.min[0]))), r(Math.max(...f.map((s) => s.max[0])))];
}

/** A click on a part of the model, point in inches. */
async function clickAt(page: Page, p: V3) {
  const [x, y] = await at(page, p);
  await page.mouse.click(x, y);
}
/** Move the selection `d` in along red (either way) with the Move tool, typed, as base-follows.spec does. */
async function moveAlong(page: Page, from: V3, d: number) {
  await page.keyboard.press("m");
  const [x, y] = await at(page, from);
  await page.mouse.move(x, y, { steps: 3 });
  await page.mouse.click(x, y);
  const [x2, y2] = await at(page, [from[0] + Math.sign(d) * 4, from[1], from[2]]);
  await page.mouse.move(x2, y2, { steps: 6 });
  await page.keyboard.type(String(Math.abs(d)));
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Space");
}

test("an upper has no ladder base: its row's ladder runs under the floor cabinets only, and the panel says so", async ({ page }) => {
  test.setTimeout(240_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("base");
  await type(page, "width", "24");
  await generate(page, "Base 1");
  await empty(page);
  await pick(page, "place", "right");
  await fld(page, panel, "preset").selectOption("wall");
  await type(page, "width", "24");
  await generate(page, "Wall 2");

  // The upper is selected: no ladder fields, no button, one line.
  await expect(note(page, rows, "noBase")).toHaveText("Uppers hang on the wall: no ladder base.");
  await expect(action(page, rows, "makeBase")).toHaveCount(0);
  await expect(action(page, rows, "previewBase")).toHaveCount(0);
  await expect(page.locator(`[data-panel="${rows}"]`)).not.toContainText("Put the row on a ladder base");

  // The base cabinet beside it (the same row): its ladder runs under it alone, 24 in, and the upper stays where it was.
  await selectCabinet(page, "Base 1");
  await expect(note(page, rows, "noBase")).toHaveCount(0);
  await expect(page.locator(`[data-panel="${rows}"] [data-note="row"]`)).toContainText("Row of 2: Base 1, Wall 2");
  await action(page, rows, "makeBase").click();
  await expect(hint(page)).toContainText("Made Base frame 1 under 1 cabinet");
  await expect.poll(() => frameSpan(page)).toEqual([0, 24]);
  const ss = await solids(page);
  expect(Math.min(...cabSolids(ss).map((s) => s.min[0]))).toBeCloseTo(0, 3);
  // Wall 2 (x from 24) is on the floor still: nothing of it was lifted.
  expect(Math.min(...ss.filter((s) => s.min[0] >= 24 - 1e-3).map((s) => s.min[2]))).toBeCloseTo(0, 3);

  // Select the upper again: still no ladder block.
  await selectCabinet(page, "Wall 2");
  await expect(note(page, rows, "noBase")).toHaveText("Uppers hang on the wall: no ladder base.");
  await expect(action(page, rows, "selectBase")).toHaveCount(0);
});

test("a cabinet of the row that is on no frame is named, and one button fits the ladder to the row; two frames are named, and one button makes them one", async ({ page }) => {
  test.setTimeout(300_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("base");
  await type(page, "width", "24");
  await generate(page, "Base 1");
  await empty(page);
  await pick(page, "place", "right");
  await generate(page, "Base 2");
  await selectCabinet(page, "Base 1");
  await expect(note(page, rows, "row")).toContainText("Row of 2");
  await action(page, rows, "makeBase").click();
  await expect(hint(page)).toContainText("Made Base frame 1 under 2 cabinets");
  await expect.poll(() => frameSpan(page)).toEqual([0, 48]);
  await page.waitForTimeout(1000);
  // Base 2 moved 30 in away gets a frame of its own (the first is cut back to 24 in), then moved 30 in back: flush with the first
  // cabinet and its frame, standing on its own frame. The row now stands on two frames.
  await clickAt(page, [36, 11.6, 34.5]);
  await moveAlong(page, [36, 11.6, 34.5], 30);
  await expect.poll(() => frameSpan(page).then((s) => s[1])).toBeGreaterThan(70);
  await page.waitForTimeout(800);
  await clickAt(page, [66, 11.6, 34.5]);
  await moveAlong(page, [66, 11.6, 34.5], -30);
  await expect.poll(async () => Math.min(...cabSolids(await solids(page)).filter((s) => s.min[0] > 23.9).map((s) => s.min[0]))).toBeCloseTo(24, 3);
  await selectCabinet(page, "Base 1");
  await expect(note(page, rows, "baseOff")).toHaveText("This row stands on Base frame 1 and Base frame 2.");
  await expect(action(page, rows, "fitBase")).toHaveCount(0);
  await expect(action(page, rows, "selectBase")).toBeVisible();

  // They have the same settings, so one button makes them one ladder under both: the other frame is gone, in one undo step.
  await expect(action(page, rows, "joinBase_0")).toHaveText("Make it one ladder");
  await expect(action(page, rows, "joinBase_1")).toHaveCount(0);
  await action(page, rows, "joinBase_0").click();
  await expect(hint(page)).toContainText("Base frame 1 now runs under 2 cabinets. Removed Base frame 2.");
  await expect.poll(() => topNames(page)).toEqual(["Base 1", "Base 2", "Base frame 1"]);
  await expect.poll(() => frameSpan(page)).toEqual([0, 48]);
  {
    const ss = await solids(page);
    expect(Math.min(...cabSolids(ss).map((s) => s.min[2]))).toBeCloseTo(4, 3);
    expect(Math.min(...frameSolids(ss).map((s) => s.min[2]))).toBeCloseTo(0, 3);
  }
  await expect(note(page, rows, "baseOff")).toHaveCount(0);
  await expect(action(page, rows, "joinBase_0")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect.poll(() => topNames(page)).toEqual(["Base 1", "Base 2", "Base frame 1", "Base frame 2"]);
  await selectCabinet(page, "Base 1");
  await expect(note(page, rows, "baseOff")).toHaveText("This row stands on Base frame 1 and Base frame 2.");

  // Frame 2 taken away: Base 2 is in the row and on no frame. One line, one button.
  await selectCabinet(page, "Base frame 2");
  await page.keyboard.press("Delete");
  await expect.poll(async () => frameSolids(await solids(page)).length).toBeGreaterThan(0);
  await selectCabinet(page, "Base 1");
  await expect(note(page, rows, "baseOff")).toHaveText("Base 2 is not on Base frame 1.");
  await expect(action(page, rows, "fitBase")).toHaveText("Fit the ladder to the row");
  expect(await frameSpan(page)).toEqual([0, 24]);
  await action(page, rows, "fitBase").click();
  await expect(hint(page)).toContainText("Base frame 1 now runs under 2 cabinets.");
  await expect.poll(() => frameSpan(page)).toEqual([0, 48]);
  // Base 2 stands on the frame's top, the frame on the floor.
  const ss = await solids(page);
  expect(Math.min(...cabSolids(ss).filter((s) => s.min[0] > 23.9).map((s) => s.min[2]))).toBeCloseTo(4, 3);
  expect(Math.min(...frameSolids(ss).map((s) => s.min[2]))).toBeCloseTo(0, 3);
  await expect(note(page, rows, "baseOff")).toHaveCount(0);
  await expect(action(page, rows, "fitBase")).toHaveCount(0);
  // One undo takes the fit back: Base 2 is off the frame again.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect.poll(() => frameSpan(page)).toEqual([0, 24]);
});

test("a cabinet generated beside a row on a ladder base gets the ladder fitted at once", async ({ page }) => {
  test.setTimeout(240_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("base");
  await type(page, "width", "24");
  await generate(page, "Base 1");
  await action(page, rows, "makeBase").click();
  await expect(hint(page)).toContainText("Made Base frame 1 under 1 cabinet");
  await expect.poll(() => frameSpan(page)).toEqual([0, 24]);

  // A second cabinet right of it: the frame runs under both, and the line says so.
  await empty(page);
  await pick(page, "place", "right");
  await action(page, panel, "generate").click();
  await expect(hint(page)).toContainText("Base frame 1 now runs under Base 2.");
  await expect.poll(() => frameSpan(page)).toEqual([0, 48]);
  const ss = await solids(page);
  // The second cabinet's bottom is the frame's top, the frame is on the floor, and the first is where it was.
  expect(Math.min(...cabSolids(ss).filter((s) => s.min[0] > 23.9).map((s) => s.min[2]))).toBeCloseTo(4, 3);
  expect(Math.min(...cabSolids(ss).filter((s) => s.max[0] < 24.1).map((s) => s.min[2]))).toBeCloseTo(4, 3);
  expect(Math.min(...frameSolids(ss).map((s) => s.min[2]))).toBeCloseTo(0, 3);
  // Nothing is left to fit: no line, no button.
  await selectCabinet(page, "Base 2");
  await expect(note(page, rows, "row")).toContainText("Row of 2: Base 1, Base 2");
  await expect(note(page, rows, "baseOff")).toHaveCount(0);
  await expect(action(page, rows, "fitBase")).toHaveCount(0);
  await expect(action(page, rows, "selectBase")).toBeVisible();

  // Two undo steps: the ladder goes back to 24 in first (the cabinet stays, off the frame), then the cabinet goes.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect.poll(() => frameSpan(page)).toEqual([0, 24]);
  expect((await solids(page)).some((s) => s.min[0] > 23.9 && s.max[2] > 30)).toBe(true);
  await selectCabinet(page, "Base 1");
  await expect(note(page, rows, "baseOff")).toHaveText("Base 2 is not on Base frame 1.");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await solids(page)).filter((s) => s.min[0] > 23.9).length).toBe(0);
});

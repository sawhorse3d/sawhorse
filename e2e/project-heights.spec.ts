import { expect, test, type Page } from "@playwright/test";
import { solids } from "./helpers";
import { drawRoom, drawRunA, extentOf, fld, panel, roomPanel, rows, start } from "./kitchen";
import { applyProject, clearModel, generateAny } from "./project";

// Project heights in the running app: presets start at them, a cabinet that is off is fixed with a
// button, and the room's runs are set to them. The numbers are docs/PROJECT-DEFAULTS.md's worked ones:
// ceiling 96 in, gap 3, counter 36, slab 30 mm, ladder 3 1/2, uppers from 54, on a ladder base.
// The box is rounded down to 1/16 in: 36 - 1.1811 - 3 1/2 = 31.3189 in makes 31 5/16, shimmed up to the counter.

const BASE = Math.floor((36 - 30 / 25.4 - 3.5) * 16) / 16;
const TOP = BASE + 3.5; // the cabinets' tops
const PROJECT = { carcass: "0.752", base: "frame", heights: true } as const;
const tall = async (page: Page) => {
  const e = await extentOf(page);
  return e.max[2] - e.min[2];
};

test("a cabinet made before is fixed with a button, and new ones start at the project's heights", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("base");
  await generateAny(page);
  expect(await tall(page)).toBeCloseTo(34.5, 2);
  await applyProject(page, PROJECT);

  // Its toe kick first (the ladder takes its place), then its height.
  await page.locator(`[data-panel="${rows}"] [data-action$="_kick"]`).click();
  await page.locator(`[data-panel="${rows}"] [data-action$="_height"]`).click();
  await expect.poll(() => tall(page)).toBeCloseTo(BASE, 2);
  await expect(page.locator(`[data-panel="${rows}"] [data-action$="_height"]`)).toHaveCount(0);

  // A new floor cabinet stands on its ladder at once, so its top is the project's: the cabinets' tops, and 3 in under the ceiling.
  for (const [preset, high] of [["base", TOP], ["wall", 39], ["tall", 93]] as const) {
    await clearModel(page);
    await fld(page, panel, "preset").selectOption(preset);
    await generateAny(page);
    await expect.poll(() => tall(page), { message: preset }).toBeCloseTo(high, 2);
  }
});

test("Set runs and top to the project's heights moves a run's countertop, and the line goes away", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page, true);
  await drawRoom(page);
  await drawRunA(page, "36");
  const counter = async () => (await solids(page)).filter((s) => Math.abs(s.max[2] - 36) < 0.01 && s.min[2] > 30).map((s) => s.min[2])[0];
  expect(await counter()).toBeCloseTo(34.5, 2);
  // The Nesting section, where Project setup is, opens on a cut list with something in it.
  await generateAny(page);
  await applyProject(page, PROJECT);

  const set = page.locator(`[data-panel="${roomPanel}"]`).getByRole("button", { name: "Set runs and top to the project's heights" });
  await set.click();
  await expect.poll(counter).toBeCloseTo(TOP, 2);
  await expect(set).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect.poll(counter).toBeCloseTo(34.5, 2);
});

test("a room drawn under the project's heights has its counter at the project's", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page, true);
  await generateAny(page);
  await applyProject(page, PROJECT);
  await clearModel(page);
  await drawRoom(page);
  await drawRunA(page, "36");
  const top = (await solids(page)).find((s) => Math.abs(s.max[2] - 36) < 0.01 && s.min[2] > 30);
  expect(top?.min[2]).toBeCloseTo(TOP, 2);
});

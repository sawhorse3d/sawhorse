import { expect, test } from "@playwright/test";

// Mate (G): a solid's face is laid flush on another face. Two boxes: a small one beside the
// big one on the ground. Its side (facing -x) goes onto the big box's front (facing -y): the
// side turns a quarter about the blue axis. An upright side onto a level top is refused.
import { box, clickAt, point, ready, solids, type } from "./helpers";

test("an upright side onto a level top is refused in one line, and nothing moves", async ({ page }) => {
  const vp = await ready(page);
  await box(page);
  await page.keyboard.press("r");
  await clickAt(page, [36, 0, 0], "grid", 1, 1);
  await point(page, [40, 6, 0]);
  await type(page, "6,6");
  await page.keyboard.press("p");
  await type(page, "3");
  await expect(vp).toHaveAttribute("data-objects", "2");
  await page.keyboard.press("g");
  const hint = page.locator("#hint");
  await clickAt(page, [36, 3, 1.5], "on-face");
  await expect(hint).toContainText("Click where it goes. Esc: back.");
  await clickAt(page, [6, 6, 6], "on-face");
  await expect(hint).toContainText("Mate needs both faces upright, or both level.");
  const s = await solids(page);
  expect(s.some((x) => Math.abs(x.min[0] - 36) < 1e-3)).toBe(true);
  // Esc backs out to the first step.
  await page.keyboard.press("Escape");
  await expect(hint).toContainText("Mate: click the face to move.");
});

test("a side that turns a quarter onto the front of the big box", async ({ page }) => {
  await ready(page);
  await box(page);
  await page.keyboard.press("r");
  await clickAt(page, [36, 0, 0], "grid", 1, 1);
  await point(page, [40, 6, 0]);
  await type(page, "6,6");
  await page.keyboard.press("p");
  await type(page, "3");
  await page.keyboard.press("g");
  await clickAt(page, [36, 3, 1.5], "on-face");
  await clickAt(page, [6, 0, 3], "on-face");
  await expect(page.locator("#hint")).toContainText("Mated");
  const s = await solids(page);
  const moved = s.find((x) => x.min[1] < -5);
  expect(moved).toBeTruthy();
  // A quarter turn: the side lies on the front (y = 0) and the box is 6 in along y now.
  expect(Math.abs(moved!.max[1])).toBeLessThan(0.01);
  expect(Math.abs(moved!.max[1] - moved!.min[1] - 6)).toBeLessThan(0.01);
  // One undo step puts it back.
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await solids(page)).some((x) => Math.abs(x.min[0] - 36) < 1e-3)).toBe(true);
});

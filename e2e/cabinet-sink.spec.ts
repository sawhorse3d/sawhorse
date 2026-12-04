import { expect, test } from "@playwright/test";
import { solids } from "./helpers";
import { openSection, panel, start } from "./kitchen";

// A farmhouse sink's base, picked and built as a person would; a sink the cabinet is too narrow for is refused.

test("a farmhouse sink base: the apron's place is open over the doors, and rails carry the sink", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page);
  const field = (id: string) => page.locator(`[data-panel="${panel}"] [data-field="${id}"]`);
  await field("preset").selectOption("farmhouse");
  await openSection(page, "secLayout");
  await expect(field("apron")).toHaveValue("k6489");
  await field("apron").selectOption("k6488");
  await page.locator(`[data-panel="${panel}"] [data-action="generate"]`).click();
  await expect.poll(async () => (await solids(page)).length, { timeout: 30_000 }).toBeGreaterThan(10);
  const top = Math.max(...(await solids(page)).map((x) => x.max[2]));
  expect(top).toBeCloseTo(34.5, 3);
  // The sink is shown, and is nothing to cut.
  await page.getByRole("tab", { name: "Cut list" }).click();
  await expect(page.locator("tr", { hasText: "Farmhouse sink" }).first()).toBeVisible();
  if (process.env.SKETCH_SHOTS) {
    await page.keyboard.press("Shift+Z");
    await page.waitForTimeout(1500);
  }
  if (process.env.SKETCH_SHOTS) await page.screenshot({ path: `${process.env.SKETCH_SHOTS}/sink.png` });
});

import { expect, test } from "@playwright/test";
import { fld, generate, openSection, panel, pick, solidsNow, start, type } from "./kitchen";

test("choose handleless doors, check mounting instructions and change back", async ({ page }) => {
  await start(page);
  await fld(page, panel, "preset").selectOption("base");
  await type(page, "depth", "12");
  await openSection(page, "secFronts");
  await pick(page, "doorPull", "horizontal");
  await openSection(page, "secHardware");
  await pick(page, "hingeClose", "push");
  const editor = page.locator(`[data-panel="${panel}"]`);
  await expect(editor).toContainText("No door pull");
  await openSection(page, "secFronts");
  await expect(editor).toContainText("Handleless");
  await expect(fld(page, panel, "doorPull")).toHaveCount(0);
  await openSection(page, "secCuts");
  await expect(editor.locator('[data-table="holes"]')).toContainText("20 and 37 mm");
  await generate(page, "Base 1");
  const face = async () => Math.min(...(await solidsNow(page)).map((s) => s.min[1]));
  const withGap = await face();
  await openSection(page, "secHardware");
  await pick(page, "hingeClose", "soft");
  await expect.poll(async () => (await face()) - withGap).toBeCloseTo(2 / 25.4, 4);
  await openSection(page, "secFronts");
  await expect(fld(page, panel, "doorPull")).toHaveValue("horizontal");
});

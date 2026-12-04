import { expect, test, type Page } from "@playwright/test";
import { fld, panel, start } from "./kitchen";
import { generateAny } from "./project";

// Shop > Finishes…: what is picked is there after a reload, new doors are in its color, and a pull sets the holes.

const open = async (page: Page) => {
  await page.getByRole("button", { name: "Shop", exact: true }).click();
  await page.getByRole("menuitem", { name: "Finishes…" }).click();
  const dlg = page.getByRole("dialog", { name: "Finishes" });
  await expect(dlg).toBeVisible();
  return dlg;
};
const colorOf = (page: Page, name: string) => page.evaluate((n) => (window as unknown as { __sawhorse: { materials(): { name: string; color: number[] }[] } }).__sawhorse.materials().find((m) => m.name === n)?.color, name);

test("a pick is kept after a reload, drills new cabinets and colors the model", async ({ page }, info) => {
  await start(page);
  await fld(page, panel, "preset").selectOption("base");
  await generateAny(page);
  expect(await colorOf(page, "Door plywood")).toEqual([52, 80, 111, 255]);

  let dlg = await open(page);
  await expect(dlg).toContainText("needed");
  await dlg.getByRole("radio", { name: /Amerdeco ZH0041/ }).check();
  await dlg.getByLabel("Cabinet color").fill("#102030");
  await dlg.getByRole("button", { name: "Color this model" }).click();
  await expect.poll(() => colorOf(page, "Door plywood")).toEqual([16, 32, 48, 255]);
  await page.screenshot({ path: info.outputPath("finishes.png") });
  await dlg.getByRole("button", { name: "Close" }).click();

  await page.reload();
  await expect(page.locator("main.vp")).toHaveAttribute("data-kernel", "ready", { timeout: 15_000 });
  dlg = await open(page);
  await expect(dlg.getByRole("radio", { name: /Amerdeco ZH0041/ })).toBeChecked();
  await expect(dlg.getByLabel("Cabinet color")).toHaveValue("#102030");
  const kept = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes("cabinet-generator")).map((k) => JSON.parse(localStorage.getItem(k)!)).find((v) => v.sizes)?.sizes);
  expect([kept.pullSpacing, kept.doorPullSpacing]).toEqual([0.128, 0.128]);
});

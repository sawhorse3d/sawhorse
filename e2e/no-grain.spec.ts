import { expect, test } from "@playwright/test";
import { CABINET, fld, panel, start } from "./kitchen";
import { generateAny, nestNow, openProjectSetup, type NestM } from "./project";

// Project setup's No grain box in the running app: ticked for the carcass sheet, Apply sets that
// sheet's stock to no grain (the model's stock library, read back), and its summary line says so.
// Unticked, the sheet keeps the grain it has. Driven as a person does: Cut list > Nesting > Project
// setup…, the Stock step, Next to the end, Apply.

/** The model's stocks with their grain (NestM types the library without it). */
const stocksOf = (n: NestM) => n.library.stocks as { name: string; thickness: number; grain: string }[];

async function setupWithNoGrain(page: import("@playwright/test").Page, noGrain: boolean) {
  const dlg = await openProjectSetup(page);
  await dlg.getByRole("tab", { name: /Stock/ }).click();
  const t = dlg.locator('[data-field="t-carcass"]');
  await t.fill("0.752");
  await t.press("Enter");
  if (noGrain) await dlg.locator('[data-field="carcass-no-grain"]').check();
  await dlg.getByRole("tab", { name: /Stock/ }).click();
  for (let k = 0; k < 8; k++) {
    if (await dlg.locator('[data-action="project-apply"]').count()) break;
    await dlg.locator('[data-action="project-next"]').click();
  }
  return dlg;
}

test("No grain on the carcass sheet: ticked, Apply sets its stock to no grain", async ({ page }) => {
  test.setTimeout(150_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("base");
  await generateAny(page);
  const dlg = await setupWithNoGrain(page, true);
  await dlg.locator('[data-action="project-apply"]').click();
  await expect(dlg).toHaveCount(0);
  await page.getByRole("tab", { name: "Plugins" }).click();
  await expect(page.locator(`.plugin-row[data-plugin="${CABINET}"]`)).toBeVisible();
  const n = await nestNow(page);
  const sheet = stocksOf(n).find((s) => s.name === "4 x 4 sheet, 3/4");
  expect(sheet?.grain).toBe("none");
  expect(sheet && Math.abs(sheet.thickness / 0.0254 - 0.752) < 1e-3).toBe(true);
});

test("unticked, the carcass sheet keeps the grain it has", async ({ page }) => {
  test.setTimeout(150_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("base");
  await generateAny(page);
  const dlg = await setupWithNoGrain(page, false);
  await dlg.locator('[data-action="project-apply"]').click();
  await expect(dlg).toHaveCount(0);
  const n = await nestNow(page);
  expect(stocksOf(n).find((s) => s.name === "4 x 4 sheet, 3/4")?.grain).toBe("length");
});

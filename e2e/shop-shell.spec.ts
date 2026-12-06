import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { box, ready } from "./helpers";
import { drawRoom, drawRunA, empty, fld, generate, panel, pick, placeAt, start, topNames, type } from "./kitchen";

// The shop's shell in the running app: the machine chip, the Shop menu, the Build plans button in
// Nesting and the start card on an empty model. Saves are downloads here (?io=basic): a job's files are one .zip.

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const bar = (page: Page) => page.getByRole("navigation", { name: "Menu" });

/** Measure the carcass sheet, walk Project setup's steps to the last one and press Apply (the defaults: CNC on, track saw on). */
async function applyDefaults(page: Page) {
  const dlg = page.getByRole("dialog", { name: "Project setup" });
  await expect(dlg).toBeVisible();
  // Apply waits for a measured carcass sheet: nothing is assumed.
  await dlg.getByRole("tab", { name: /Stock/ }).click();
  const t = dlg.locator('[data-field="t-carcass"]');
  await t.fill("0.709");
  await t.press("Enter");
  for (let k = 0; k < 8; k++) {
    if (await dlg.locator('[data-action="project-apply"]').count()) break;
    await dlg.locator('[data-action="project-next"]').click();
  }
  await dlg.locator('[data-action="project-apply"]').click();
  await expect(dlg).toHaveCount(0);
}

async function shopEntry(page: Page, name: string) {
  await bar(page).getByRole("button", { name: "Shop", exact: true }).click();
  await page.getByRole("menu", { name: "Shop" }).getByRole("menuitem", { name, exact: true }).click();
}
async function download(page: Page, click: () => Promise<void>) {
  const [d] = await Promise.all([page.waitForEvent("download"), click()]);
  return { zip: d.suggestedFilename(), files: unzipSync(new Uint8Array(readFileSync((await d.path())!))) };
}

test("machine chip: 'Set up the project' with no setup, a click opens Project setup, and after Apply it names the machine", async ({ page }) => {
  await ready(page);
  const chip = page.locator(".chip.machine");
  await expect(chip).toHaveText("Set up the project");
  await chip.click();
  await expect(page.getByRole("dialog", { name: "Project setup" })).toBeVisible();
  await applyDefaults(page);
  await expect(chip).toHaveText("Shapeoko 5 Pro · 4 × 4 ft · track saw");
});

/** A room with a base run and two cabinets on it: what plans-export.spec.ts builds. */
async function kitchen(page: Page) {
  await start(page, true);
  await drawRoom(page);
  await drawRunA(page, "36");
  await fld(page, panel, "preset").selectOption("base");
  await type(page, "width", "12");
  await generate(page, "Base 1");
  await placeAt(page, 30, 12);
  await expect.poll(async () => await topNames(page)).toEqual(["A1 · Base 1"]);
  await empty(page);
  await pick(page, "place", "apart");
  await generate(page, "Base 2");
  await placeAt(page, 18, 12);
  await expect.poll(async () => await topNames(page)).toEqual(["A1 · Base 1", "A2 · Base 2"]);
}

test("Shop menu: its six entries, Stock opening the sheets; Build plans gives the job .zip with both PDFs, Review file the review .zip; Nesting's Build plans button gives the same", async ({ page }) => {
  test.setTimeout(240_000);
  await kitchen(page);
  const shop = bar(page).getByRole("button", { name: "Shop", exact: true });
  await shop.click();
  const menu = page.getByRole("menu", { name: "Shop" });
  await expect(menu.locator(":scope > button")).toHaveText(["Project setup…", "Stock…", "CNC setup…", "Finishes…", "Build plans (PDF)…", "Review file (.zip)…"]);
  // Stock opens from here too (it was only under Cut list > Nesting).
  await menu.getByRole("menuitem", { name: "Stock…", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Stock" }).getByRole("table", { name: "Stock library" })).toBeVisible();
  await page.getByRole("dialog", { name: "Stock" }).getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("dialog", { name: "Stock" })).toHaveCount(0);

  const folder = `Untitled ${today()}`;
  const plans = [`${folder}/Plans/Install plan.pdf`, `${folder}/Plans/Assembly sheets.pdf`];
  const a = await download(page, () => shopEntry(page, "Build plans (PDF)…"));
  expect(a.zip).toBe(`${folder}.zip`);
  expect(Object.keys(a.files)).toEqual(plans);
  for (const f of plans) expect(Buffer.from(a.files[f].subarray(0, 4)).toString()).toBe("%PDF");

  const r = await download(page, () => shopEntry(page, "Review file (.zip)…"));
  expect(r.zip).toBe(`Untitled review ${today()}.zip`);
  expect(Object.keys(r.files)).toEqual([`Untitled review ${today()}.json`, "review-check.mjs", "REVIEW.md"]);

  // Nesting's button row: Build plans last, Carbide Create files the one primary button.
  await page.getByRole("tab", { name: "Cut list" }).click();
  const toggle = page.getByRole("button", { name: /^Nesting [›‹]$/ });
  if ((await toggle.textContent()) === "Nesting ›") await toggle.click();
  const btn = page.locator('[data-action="build-plans"]');
  await expect(btn).toHaveText("Build plans");
  const row: Locator = page.locator(".btnrow", { has: btn });
  await expect(row.locator("button").last()).toHaveText("Build plans");
  await expect(row.locator("button.primary")).toHaveText(["Carbide Create files"]);
  const n = await download(page, () => btn.click());
  expect(n.zip).toBe(`${folder}.zip`);
  expect(Object.keys(n.files)).toEqual(plans);
});

const card = (page: Page) => page.getByTestId("start-card");

test("start card: on an empty model under the empty text; its buttons go to the Kitchen and Cut list tabs; the setup shows a tick; Hide stays hidden after a reload", async ({ page }) => {
  await ready(page);
  await page.getByRole("tab", { name: "Outliner" }).click();
  const outliner = page.getByTestId("outliner");
  await expect(outliner.locator("p.note").first()).toContainText("Nothing yet.");
  await expect(card(page)).toBeVisible();
  await expect(card(page)).toContainText("Kitchen on the Shapeoko");
  // Under the existing empty text.
  const [t, c] = await Promise.all([outliner.locator("p.note").first().boundingBox(), card(page).boundingBox()]);
  expect(c!.y).toBeGreaterThan(t!.y);
  await expect(page.getByTestId("start-setup")).toHaveCount(0);

  await card(page).getByRole("button", { name: "Make cabinets" }).click();
  await expect(page.getByRole("tab", { name: "Kitchen" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Outliner" }).click();
  await card(page).getByRole("button", { name: "Nest and save files" }).click();
  await expect(page.getByRole("tab", { name: "Cut list" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Outliner" }).click();

  // A saved setup: step 1 shows a tick and the machine line.
  await card(page).getByRole("button", { name: "Project setup", exact: true }).click();
  await applyDefaults(page);
  await expect(page.getByTestId("start-setup")).toHaveText("✓ Shapeoko 5 Pro · 4 × 4 ft · track saw");

  // Hide removes it, for good.
  await card(page).getByRole("button", { name: "Hide" }).click();
  await expect(card(page)).toHaveCount(0);
  await page.reload();
  await expect(page.locator("main.vp")).toHaveAttribute("data-kernel", "ready", { timeout: 15_000 });
  await page.getByRole("tab", { name: "Outliner" }).click();
  await expect(page.getByTestId("outliner").locator("p.note").first()).toContainText("Nothing yet.");
  await expect(card(page)).toHaveCount(0);
});

test("start card: with anything in the model the card is gone", async ({ page }) => {
  await ready(page);
  await page.getByRole("tab", { name: "Outliner" }).click();
  await expect(card(page)).toBeVisible();
  await box(page);
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByTestId("outliner").locator("p.note").filter({ hasText: "Nothing yet." })).toHaveCount(0);
});

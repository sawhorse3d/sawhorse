import { expect, test, type Page } from "@playwright/test";
import { ready } from "./helpers";
import { panel, roomPanel } from "./kitchen";

async function atTool(page: Page, key: string) {
  const bar = page.locator("#pane-plugins .jumps");
  const target = page.locator(`[data-jump="${key}"]`);
  await expect(bar.locator('[aria-current="true"]')).toHaveAttribute("data-jump-to", key);
  await expect.poll(async () => {
    const top = await bar.boundingBox();
    const box = await target.boundingBox();
    return top && box && Math.abs(box.y - (top.y + top.height));
  }).toBeLessThan(10);
}

test("the start card finds the requested tool on first use, after cancellation and when folded", async ({ page }) => {
  await ready(page);
  const start = page.getByTestId("start-card");
  const make = start.getByRole("button", { name: "Make cabinets" });
  await make.click();
  await atTool(page, panel);
  await page.keyboard.press("Tab");
  const enable = page.getByRole("button", { name: "Enable Cabinet…" });
  await expect(enable).toBeFocused();
  await enable.click();
  const dialog = page.getByRole("dialog", { name: "Enable Cabinet generator" });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(enable).toBeVisible();
  await enable.click();
  await dialog.getByRole("button", { name: "Enable" }).click();
  const cabinet = page.locator(`[data-panel="${panel}"]`);
  await expect(cabinet.locator("[data-field=preset]")).toBeVisible();
  await atTool(page, panel);
  await cabinet.locator(":scope > summary").click();
  await page.locator("#tab-outliner").click();
  await start.getByRole("button", { name: "Draw the room" }).click();
  await atTool(page, roomPanel);
  await page.getByRole("button", { name: "Enable Room layout…" }).click();
  await page.getByRole("dialog", { name: "Enable Room layout" }).getByRole("button", { name: "Enable" }).click();
  await expect(page.locator(`[data-panel="${roomPanel}"]`)).toBeVisible();
  await page.locator("#tab-outliner").click();
  await make.click();
  await atTool(page, panel);
  await expect(cabinet.locator("[data-field=preset]")).toBeVisible();
  await expect(page.locator("#pane-plugins .jump")).toHaveText(["Room", "Cabinet", "Rows", "Plugins"]);
});

test("the last jump stays on Plugins even with room to spare or at the minimum width", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1050 });
  await ready(page);
  await page.locator("#tab-plugins").click();
  for (const width of ["End", "Home"]) {
    await page.getByTestId("side-grip").press(width);
    await page.getByRole("button", { name: "Go to Room layout" }).click();
    await page.getByRole("button", { name: "Go to Plugins" }).click();
    await atTool(page, "manage");
    expect(await page.locator("#pane-plugins").evaluate((p) => p.scrollWidth <= p.clientWidth)).toBe(true);
  }
});

test("Manage Plugins on a fresh, stacked layout lands on the list after loading", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 720 });
  await ready(page);
  await page.getByRole("button", { name: "Plugins", exact: true }).click();
  await page.getByRole("menuitem", { name: "Manage Plugins…" }).click();
  await expect(page.locator(".plugin-row").first()).toBeVisible();
  await atTool(page, "manage");
  await page.getByRole("button", { name: "Go to Cabinet" }).click();
  await atTool(page, panel);
});

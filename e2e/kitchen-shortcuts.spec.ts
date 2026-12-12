import { expect, test, type Page } from "@playwright/test";
import { point, ready } from "./helpers";
import { action, clickPt, drawRoom, drawRunA, fld, generate, hint, openSection, panel, roomAction, roomPanel, start, topNames, type } from "./kitchen";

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

test("build, place, edit and add a dishwasher without leaving the cabinet settings behind", async ({ page }) => {
  test.setTimeout(90_000);
  await start(page, true);
  await drawRoom(page);
  await drawRunA(page, "36");
  const tools = page.getByRole("group", { name: "Cabinet tools" });
  const edit = tools.getByRole("button", { name: "Edit" });
  const place = tools.getByRole("button", { name: "Place" });
  await edit.click();
  await fld(page, panel, "preset").selectOption("base");
  await type(page, "width", "12");
  const build = action(page, panel, "generate");
  await expect(build).toBeInViewport({ ratio: 0.99 });
  await generate(page, "Base 1");
  await expect(place).toBeInViewport();
  await place.click();
  await expect(place).toHaveAttribute("aria-pressed", "true");
  await expect(fld(page, panel, "width")).toBeInViewport();
  await expect(async () => {
    await point(page, [31, 12, 0]);
    await point(page, [30, 12, 0]);
    await expect(hint(page)).toContainText("Click to put", { timeout: 1500 });
  }).toPass({ timeout: 10_000 });
  await clickPt(page, [30, 12, 0]);
  await expect.poll(() => topNames(page)).toEqual(["A1 · Base 1"]);
  await edit.click();
  await expect(action(page, panel, "newCabinet")).toBeInViewport();
  await type(page, "depth", "22");
  await expect(fld(page, panel, "depth")).toHaveValue("22");
  await openSection(page, "secBuild");
  const settings = page.locator(".cabinet-fields");
  const offset = await settings.evaluate((el) => (el.scrollTop = Math.min(90, el.scrollHeight - el.clientHeight)));
  expect(offset).toBeGreaterThan(0);
  await expect(build).toBeInViewport({ ratio: 0.99 });
  await tools.getByRole("button", { name: "Appliances" }).click();
  await expect(fld(page, roomPanel, "appKind")).toBeInViewport();
  await fld(page, roomPanel, "appKind").selectOption("dishwasher");
  await expect(roomAction(page, "appAdd")).toBeInViewport();
  await roomAction(page, "appAdd").click();
  await expect(fld(page, roomPanel, "appEdit")).toContainText("Dishwasher");
  await edit.click();
  await expect(settings).toBeInViewport();
  await expect(action(page, panel, "newCabinet")).toBeInViewport();
  await expect(page.locator('[data-section="secBuild"]')).toHaveAttribute("aria-expanded", "true");
  expect(await settings.evaluate((el) => el.scrollTop)).toBe(offset);
  await openSection(page, "secSize");
  await expect(fld(page, panel, "width")).toHaveValue("12");
  await expect(fld(page, panel, "depth")).toHaveValue("22");
  await expect(fld(page, panel, "width")).toBeInViewport();
});

test("on a short screen the build actions and tool switches stay in reach while editing", async ({ page }) => {
  await page.setViewportSize({ width: 1152, height: 650 });
  await start(page, true);
  await page.getByTestId("side-grip").press("Home");
  await page.getByRole("button", { name: "Go to Cabinet" }).click();
  await openSection(page, "secBuild");
  const fields = page.locator(".cabinet-fields");
  await fields.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  const y = await fields.evaluate((el) => el.scrollTop);
  expect(y).toBeGreaterThan(0);
  await expect(action(page, panel, "generate")).toBeInViewport({ ratio: 0.99 });
  await expect(page.getByRole("group", { name: "Cabinet tools" })).toBeInViewport({ ratio: 0.99 });
  await page.getByRole("button", { name: "Go to Rows and base frames" }).click();
  await expect(fields).not.toBeInViewport();
  await page.getByRole("button", { name: "Go to Cabinet" }).click();
  await expect(fields).toBeInViewport();
  expect(await fields.evaluate((el) => el.scrollTop)).toBe(y);
  expect(await fields.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

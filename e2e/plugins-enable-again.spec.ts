import { expect, test, type Page } from "@playwright/test";

// A plugin that was on, and whose update asks for one more permission, is off until the person
// says yes (a grant never grows by itself). The app asks at start, with the plugin's own enable
// dialog and what is new marked: before, its panels were gone and nothing said why.

const requireKernel = !!process.env.REQUIRE_KERNEL;
const ID = "com.sawhorse3d.model-report";
const KEY = "sawhorse.plugins.enabled";

/** The app as it starts for a person who enabled Model report when it asked for less than it does now. */
async function start(page: Page, granted: string[] | null) {
  await page.addInitScript(
    ([key, id, perms]) => {
      // Only before the first load: a reload keeps what the person chose since.
      if (localStorage.getItem(key) === null && perms) localStorage.setItem(key as string, JSON.stringify({ [id as string]: { version: "1.0.0", permissions: perms, source: "bundled" } }));
    },
    [KEY, ID, granted] as const,
  );
  await page.goto("/?autosave=0&io=basic");
  const vp = page.locator("main.vp");
  await expect(vp).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  if (!requireKernel && (await vp.getAttribute("data-kernel")) === "missing") test.skip(true, "kernel WASM not built");
}

const entry = (page: Page) =>
  page.evaluate((id) => {
    const w = window as unknown as { __sawhorse: { plugins: { list: () => { id: string; enabled: boolean; status: string }[] } } };
    return w.__sawhorse.plugins.list().find((e) => e.id === id) ?? null;
  }, ID);

test("an update that asks for more: asked at start, what is new is marked, Enable turns it on", async ({ page }) => {
  await start(page, ["model.read", "ui", "file"]);
  const dialog = page.getByRole("dialog", { name: "Enable Model report" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Enable Model report again?")).toBeVisible();
  await expect(dialog.locator("[data-more]")).toHaveText("It was on. This version asks for more (marked new), so it is off until you say yes.");
  // Every permission is listed; only the one that was not granted is marked.
  await expect(dialog.locator("[data-permission]")).toHaveCount(4);
  await expect(dialog.locator("[data-new]")).toHaveCount(1);
  await expect(dialog.locator("[data-new]")).toHaveAttribute("data-permission", "storage");
  expect((await entry(page))?.enabled).toBe(false);

  await dialog.getByRole("button", { name: "Enable" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await entry(page))?.enabled).toBe(true);
  const grant = await page.evaluate(([key, id]) => JSON.parse(localStorage.getItem(key)!)[id], [KEY, ID] as const);
  expect(grant.permissions).toEqual(["model.read", "ui", "file", "storage"]);

  // Granted: the next start asks nothing.
  await page.reload();
  await expect(page.locator("main.vp")).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  await expect.poll(async () => (await entry(page))?.enabled).toBe(true);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("Cancel leaves it off and says where to turn it on", async ({ page }) => {
  await start(page, ["model.read", "ui", "file"]);
  const dialog = page.getByRole("dialog", { name: "Enable Model report" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("#hint")).toContainText("Model report stays off. Enable it in the Plugins pane.");
  expect((await entry(page))?.enabled).toBe(false);
});

test("a plugin whose grant covers what it asks starts with no dialog", async ({ page }) => {
  await start(page, ["model.read", "ui", "file", "storage"]);
  await expect.poll(async () => (await entry(page))?.enabled).toBe(true);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("with nothing ever enabled, nothing is asked", async ({ page }) => {
  await start(page, null);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

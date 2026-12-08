import { expect, test, type Page } from "@playwright/test";
import { action, CABINET, drawRoom, drawRunA, note, ROOM, roomPanel, topNames } from "./kitchen";

// The update that brings the run fill, as the shop meets it: Room layout and Cabinet generator were both on, and each now asks to
// work with the other. Each is off until the person says yes, and the app asks as it starts, one dialog after the other with the
// new permission marked. Two presses, and a run just drawn offers its fill. Before, both panels were gone and nothing said why.

const requireKernel = !!process.env.REQUIRE_KERNEL;
const KEY = "sawhorse.plugins.enabled";
/** What each was granted before this update: everything it asks now but working with other plugins. */
const BEFORE = ["model.read", "model.write", "ui", "storage"];

const list = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __sawhorse: { plugins: { list: () => { id: string; enabled: boolean; status: string }[] } } };
    return Object.fromEntries(w.__sawhorse.plugins.list().map((e) => [e.id, e.enabled]));
  });

test("both plugins were on before the update: asked twice at start, two presses, and a new run offers its fill", async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(
    ([key, room, cabinet, perms]) => {
      const grant = { version: "1.0.0", permissions: perms, source: "bundled" };
      if (localStorage.getItem(key as string) === null) localStorage.setItem(key as string, JSON.stringify({ [room as string]: grant, [cabinet as string]: grant }));
    },
    [KEY, ROOM, CABINET, BEFORE] as const,
  );
  await page.goto("/?autosave=0&io=basic");
  const vp = page.locator("main.vp");
  await expect(vp).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  if (!requireKernel && (await vp.getAttribute("data-kernel")) === "missing") test.skip(true, "kernel WASM not built");

  // One dialog at a time, in the Plugins pane's order (by name): the Cabinet generator, then the Room layout.
  for (const name of ["Cabinet generator", "Room layout"]) {
    const dialog = page.getByRole("dialog", { name: `Enable ${name}` });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(`Enable ${name} again?`)).toBeVisible();
    await expect(dialog.locator("[data-new]")).toHaveCount(1);
    await expect(dialog.locator("[data-new]")).toHaveAttribute("data-permission", "plugins");
    await dialog.getByRole("button", { name: "Enable" }).click();
    await expect(dialog).toBeHidden();
  }
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(async () => (await list(page))[ROOM]).toBe(true);
  expect((await list(page))[CABINET]).toBe(true);

  // Both run, and the room can ask the Cabinet generator: a run just drawn offers its fill and makes it.
  await page.getByRole("tab", { name: "Kitchen" }).click();
  await drawRoom(page, 96, 30);
  await drawRunA(page, "57");
  await expect(note(page, roomPanel, "fillRun")).toHaveText("Run A is empty · 57 in (1/2 in kept at the wall). Fill with:");
  await action(page, roomPanel, "fillRun_2").click();
  await expect.poll(async () => (await topNames(page)).filter((n) => n !== "Room")).toEqual(["A1 · Base 1", "A2 · Base 2"]);
});

import { expect, test, type Page } from "@playwright/test";

// ADR-0016: a plugin's line in the 3D view's right-click menu. A test plugin declares one line
// "on a face" and one "on any" right-click; the face line shows only for a face, choosing it
// calls the command with what was clicked and what was selected before, and the Plugins menu
// still calls it with nothing.
import { at, box, hover, ready } from "./helpers";

type Hook = {
  plugins: {
    list(): { id: string; status: string; logs: string[] }[];
    loadSession(files: Record<string, string>): Promise<string>;
    enable(id: string): Promise<void>;
    commands(): string[];
  };
};

const ID = "org.example.viewlines";
const MAIN = `
import { ui } from "sawhorse";
const report = (k, v) => console.log(k + "=" + JSON.stringify(v));
await ui.registerCommand({ id: "face", run: (...args) => report("face", { n: args.length, at: args[0] ?? null }) });
await ui.registerCommand({ id: "any", run: (...args) => report("any", { n: args.length, at: args[0] ?? null }) });
console.log("ready");
`;
const MANIFEST = JSON.stringify({
  id: ID,
  name: "Viewer",
  version: "1.0.0",
  api: 1,
  description: "test",
  author: "Sawhorse",
  license: "MIT",
  permissions: ["model.read", "ui"],
  contributes: {
    commands: [{ id: "face", title: "Snap to face" }, { id: "any", title: "Show size" }],
    menus: [{ command: "face", where: "view", on: "face" }, { command: "any", where: "view" }],
  },
});

const menu = (page: Page) => page.getByRole("menu", { name: "View actions" });

async function logged(page: Page, key: string): Promise<{ n: number; at: Record<string, unknown> | null }> {
  let v: { n: number; at: Record<string, unknown> | null } | undefined;
  await expect
    .poll(async () => {
      const logs = (await page.evaluate((id) => (window as unknown as { __sawhorse: Hook }).__sawhorse.plugins.list().find((e) => e.id === id)!.logs, ID)) as string[];
      const line = [...logs].reverse().find((l) => l.startsWith(`log: ${key}=`));
      v = line ? JSON.parse(line.slice(`log: ${key}=`.length)) : undefined;
      return v !== undefined;
    })
    .toBe(true);
  return v!;
}

test("a plugin's line shows after the app's items, only on a face if it says so, and its command is told what was clicked", async ({ page }) => {
  const vp = await ready(page);
  await box(page);
  await page.keyboard.press("Space");
  await page.keyboard.press("Escape");
  const id = await page.evaluate((files) => (window as unknown as { __sawhorse: Hook }).__sawhorse.plugins.loadSession(files), { "plugin.json": MANIFEST, "main.js": MAIN });
  await page.evaluate((i) => (window as unknown as { __sawhorse: Hook }).__sawhorse.plugins.enable(i), id);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __sawhorse: Hook }).__sawhorse.plugins.commands())).toEqual(expect.arrayContaining([`${ID}/face`, `${ID}/any`]));

  // Empty space: the "any" line only, after a separator, below the app's own items.
  const b = (await page.locator("#cv").boundingBox())!;
  await page.mouse.click(b.x + b.width / 2, b.y + 40, { button: "right" });
  await expect(menu(page)).toBeVisible();
  const names = (await menu(page).getByRole("menuitem").allTextContents()).map((n) => n.replace(/\s+/g, " ").trim());
  expect(names.at(-1)).toBe("Show size (Viewer)");
  expect(names).not.toContain("Snap to face (Viewer)");
  expect(await menu(page).locator("hr").count()).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);

  // A face: both lines. Nothing was selected before this right-click, and the right-click selects the box.
  await hover(page, [6, 6, 6], "face", 1, -1, "data-hover");
  const [x, y] = await at(page, [6, 6, 6], 1, -1);
  await page.mouse.click(x, y, { button: "right" });
  await expect(menu(page)).toBeVisible();
  await expect(vp).toHaveAttribute("data-selection", "1");
  await menu(page).getByRole("menuitem", { name: "Snap to face (Viewer)" }).click();
  await expect(menu(page)).toHaveCount(0);
  const got = await logged(page, "face");
  expect(got.n).toBe(1);
  expect(got.at).toMatchObject({ snap: { surface: { at: { kind: "face" } } }, selection: [] });
  expect(Object.keys(got.at!).sort()).toEqual(["picked", "ray", "selection", "snap"]);

  // What the first right-click selected (the face it landed on) is "before" for the next one.
  await page.mouse.click(x, y, { button: "right" });
  await menu(page).getByRole("menuitem", { name: "Show size (Viewer)" }).click();
  const again = await logged(page, "any");
  expect(again.n).toBe(1);
  expect(again.at).toMatchObject({ selection: [{ kind: "face" }] });

  // From the Plugins menu the command gets no argument.
  await page.getByRole("button", { name: "Plugins", exact: true }).click();
  await page.getByRole("menuitem", { name: "Viewer" }).click();
  await page.getByRole("menuitem", { name: "Snap to face", exact: true }).click();
  await expect.poll(async () => ((await page.evaluate((i) => (window as unknown as { __sawhorse: Hook }).__sawhorse.plugins.list().find((e) => e.id === i)!.logs, ID)) as string[]).filter((l) => l.startsWith("log: face=")).length).toBe(2);
  const logs = (await page.evaluate((i) => (window as unknown as { __sawhorse: Hook }).__sawhorse.plugins.list().find((e) => e.id === i)!.logs, ID)) as string[];
  expect(JSON.parse(logs.filter((l) => l.startsWith("log: face=")).at(-1)!.slice("log: face=".length))).toEqual({ n: 0, at: null });
});

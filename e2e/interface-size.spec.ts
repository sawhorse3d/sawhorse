import { expect, test, type Locator, type Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { at, box, clickAt, hover, near, ready, solids, type, type V3 } from "./helpers";

// #205: Edit > Settings, Interface size (100, 125, 150 %) and Contrast (Normal, High). At
// 125 and 150 % the menus, dialogs, fields and overlays are measured in the page: inside the
// window, not cut off, not over one another, in windows from 1024 x 700 up. Then what the
// mouse has to keep doing (a click lands on the point under it), the colours on High, and
// both choices kept over a reload and taken back.

type Size = "100" | "125" | "150";
const WINDOWS = [[1440, 900], [1366, 768], [1024, 700]] as const;

/** Open the app at a window size, with the choices already saved as Settings saves them. */
async function open(page: Page, o: { size?: Size; contrast?: "high"; window?: readonly [number, number]; dark?: boolean } = {}) {
  await page.setViewportSize({ width: o.window?.[0] ?? 1440, height: o.window?.[1] ?? 900 });
  if (o.dark) await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(
    ([size, contrast]) => {
      // Once: a reload later in a test reads what the page itself saved.
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      if (size) localStorage.setItem("sawhorse.uiScale", size);
      if (contrast) localStorage.setItem("sawhorse.contrast", contrast);
    },
    [o.size ?? "", o.contrast ?? ""],
  );
  const vp = await ready(page);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  return vp;
}

interface Box { left: number; top: number; right: number; bottom: number; width: number; height: number }
const rect = (l: Locator): Promise<Box> =>
  l.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  });

/** All of `l` is in the window. */
async function inWindow(l: Locator, what: string) {
  const r = await rect(l);
  const w = l.page().viewportSize()!;
  expect(r.width, `${what}: shown`).toBeGreaterThan(0);
  expect(r.left, `${what}: left edge`).toBeGreaterThanOrEqual(-0.5);
  expect(r.top, `${what}: top edge`).toBeGreaterThanOrEqual(-0.5);
  expect(r.right, `${what}: right edge`).toBeLessThanOrEqual(w.width + 0.5);
  expect(r.bottom, `${what}: bottom edge`).toBeLessThanOrEqual(w.height + 0.5);
  return r;
}

/** Nothing cuts `l` off or covers it: what is on top at its middle and just inside its top
 * and bottom edges is `l` or part of it. */
async function uncovered(l: Locator, what: string) {
  await inWindow(l, what);
  const hidden = await l.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return [r.top + 2, (r.top + r.bottom) / 2, r.bottom - 2].filter((y) => {
      const top = document.elementFromPoint((r.left + r.right) / 2, y);
      return !top || !(e === top || e.contains(top));
    });
  });
  expect(hidden, `${what}: heights at which something else is on top`).toEqual([]);
}

/** Its text fits its own box (an ellipsis or a cut-off value does not). */
async function unclipped(l: Locator, what: string) {
  const over = await l.evaluateAll((es) => es.map((e) => [(e as HTMLInputElement).value ?? e.textContent, e.scrollWidth - e.clientWidth] as const).filter(([, n]) => n > 0));
  expect(over, `${what}: cut off, and by how many px`).toEqual([]);
}

const bar = (page: Page) => page.getByRole("navigation", { name: "Menu" });
const title = (page: Page, name: string) => bar(page).getByRole("button", { name, exact: true });
const menuOf = (page: Page, name: string) => page.getByRole("menu", { name, exact: true });
const settings = (page: Page) => page.getByRole("dialog", { name: "Settings" });

async function openSettings(page: Page) {
  await title(page, "Edit").click();
  await menuOf(page, "Edit").getByRole("menuitem", { name: "Settings…" }).click();
  await expect(settings(page)).toBeVisible();
}

test("Settings makes the tools half as large again and High keeps its colours, both kept over a reload, and back (#205)", async ({ page }) => {
  await open(page);
  const tool = page.locator('.tool[data-tool="pushpull"]');
  const measure = async () => {
    const t = await rect(tool);
    const label = await tool.locator("small").evaluate((e) => getComputedStyle(e).fontSize);
    return { tool: [t.width, t.height], icon: (await rect(tool.locator("svg"))).width, label, rail: (await rect(page.locator(".rail"))).width };
  };
  const normal = { tool: [44, 40], icon: 20, label: "8px", rail: 56 };
  const large = { tool: [66, 60], icon: 30, label: "12px", rail: 84 };
  const html = page.locator("html");
  expect(await measure()).toEqual(normal);

  await openSettings(page);
  await settings(page).getByRole("button", { name: "150%" }).click();
  await settings(page).getByRole("button", { name: "High", exact: true }).click();
  await settings(page).getByRole("button", { name: "Done" }).click();
  expect(await measure()).toEqual(large);
  await expect(html).toHaveAttribute("data-contrast", "high");

  await page.reload();
  await expect(page.locator("main.vp")).toHaveAttribute("data-kernel", "ready");
  expect(await measure()).toEqual(large);
  await expect(html).toHaveAttribute("data-contrast", "high");
  await openSettings(page);
  await expect(settings(page).getByRole("button", { name: "150%" })).toHaveAttribute("aria-pressed", "true");
  await expect(settings(page).getByRole("button", { name: "High", exact: true })).toHaveAttribute("aria-pressed", "true");

  await settings(page).getByRole("button", { name: "100%" }).click();
  await settings(page).getByRole("button", { name: "Normal" }).click();
  await settings(page).getByRole("button", { name: "Done" }).click();
  expect(await measure()).toEqual(normal);
  await page.reload();
  await expect(page.locator("main.vp")).toHaveAttribute("data-kernel", "ready");
  expect(await measure()).toEqual(normal);
  await expect(html).not.toHaveAttribute("data-ui-scale");
  await expect(html).not.toHaveAttribute("data-contrast");
});

for (const window of [[1366, 768], [1024, 700]] as const) {
  test(`at 150 % in ${window.join(" x ")}, Edit > Settings is reached with the wheel and with Tab, each entry brought into view (#205)`, async ({ page }) => {
    await open(page, { size: "150", window });
    const menu = menuOf(page, "Edit");
    const entry = menu.getByRole("menuitem", { name: "Settings…" });

    await title(page, "Edit").click();
    await inWindow(menu, "the Edit menu");
    const m = await rect(menu);
    await page.mouse.move((m.left + m.right) / 2, (m.top + m.bottom) / 2);
    await page.mouse.wheel(0, 2000);
    await expect(async () => uncovered(entry, "Settings, after the wheel")).toPass();
    const s = await rect(entry);
    await page.mouse.click((s.left + s.right) / 2, (s.top + s.bottom) / 2);
    await expect(settings(page)).toBeVisible();
    await settings(page).getByRole("button", { name: "Done" }).click();

    await title(page, "Edit").focus();
    await page.keyboard.press("Enter");
    await expect(menu).toBeVisible();
    const count = await menu.locator("button:enabled").count();
    expect(count).toBeGreaterThan(3);
    for (let i = 0; i < count; i++) {
      await page.keyboard.press("Tab");
      const on = menu.locator("button:focus");
      await expect(on).toHaveCount(1);
      await uncovered(on, `the entry Tab reaches, "${await on.textContent()}"`);
    }
    await expect(entry).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(settings(page)).toBeVisible();
    await expect(menu).toHaveCount(0);
  });
}

for (const size of ["125", "150"] as const) {
  test(`at ${size} % every menu and submenu is in the window, the submenus beside their entries (#205)`, async ({ page }) => {
    await open(page, { size });
    await box(page);
    for (const [width, height] of WINDOWS) {
      await page.setViewportSize({ width, height });
      for (const name of await bar(page).getByRole("button").allTextContents()) {
        const where = `${name} at ${width} x ${height}`;
        await title(page, name).click();
        const menu = menuOf(page, name);
        await inWindow(menu, where);
        const entries = menu.locator(":scope > .subwrap > button:enabled");
        for (let i = 0; i < (await entries.count()); i++) {
          const entry = entries.nth(i);
          const label = (await entry.locator("span").textContent())!;
          await entry.click();
          const sub = menuOf(page, label);
          const r = await inWindow(sub, `${where} > ${label}`);
          // Beside the menu, over its edge by its border and no more, and level with its entry.
          const m = await rect(menu);
          const e = await rect(entry);
          expect(Math.abs(r.left - (m.right - 3)), `${where} > ${label}: beside the menu`).toBeLessThanOrEqual(1);
          expect(r.top, `${where} > ${label}: from above its entry`).toBeLessThanOrEqual(e.top);
          expect(r.bottom, `${where} > ${label}: to below its entry`).toBeGreaterThanOrEqual(e.bottom);
          // The menu it opens from does not cut it off.
          const items = sub.getByRole("menuitem").or(sub.getByRole("menuitemcheckbox"));
          await uncovered(items.first(), `${where} > ${label}, the first`);
          await uncovered(items.last(), `${where} > ${label}, the last`);
        }
        await page.keyboard.press("Escape");
        await expect(menu).toHaveCount(0);
      }
    }
  });
}

test("at 150 % in 1024 x 700 a submenu's entry is picked with the mouse from a menu that scrolls (#205)", async ({ page }) => {
  await open(page, { size: "150", window: [1024, 700] });
  await title(page, "Edit").click();
  const entry = menuOf(page, "Edit").getByRole("menuitem", { name: "Units" });
  await entry.scrollIntoViewIfNeeded();
  await entry.hover();
  const mm = menuOf(page, "Units").getByRole("menuitemcheckbox", { name: "Millimetres" });
  await uncovered(mm, "Millimetres");
  // Straight across from the entry into the submenu, over the menu's edge.
  const from = await rect(entry);
  const to = await rect(mm);
  const y = (from.top + from.bottom) / 2;
  await page.mouse.move(to.left + 40, y, { steps: 12 });
  await page.mouse.move(to.left + 40, (to.top + to.bottom) / 2, { steps: 12 });
  await page.mouse.down();
  await page.mouse.up();
  await expect(menuOf(page, "Edit")).toHaveCount(0);
  await expect(page.locator(".vcb button.units")).toContainText("mm");
});

// A plugin that asks for everything, with a long description: the tallest dialog there is.
const GREEDY = {
  id: "org.example.greedy",
  name: "Greedy",
  version: "1.0.0",
  api: 1,
  description: "Asks for every permission a plugin can ask for, so that its question is long. ".repeat(3).trim(),
  author: "Sawhorse",
  license: "MIT",
  permissions: ["model.read", "model.write", "ui", "storage", "file"],
};

/** A dialog shows what it is and its buttons, whatever part of it is scrolled into view. */
async function dialogFits(d: Locator, what: string) {
  await expect(d).toBeVisible();
  await inWindow(d, what);
  const head = d.locator("header, .question").first();
  const scrolls = await d.evaluate((e) => e.scrollHeight > e.clientHeight + 1);
  expect(await d.evaluate((e) => e.scrollTop), `${what}: opened at its top`).toBe(0);
  for (const end of scrolls ? [0, 1] : [0]) {
    await d.evaluate((e, end) => (e.scrollTop = end * e.scrollHeight), end);
    await uncovered(head, `${what}, its title (scrolled ${end ? "down" : "up"})`);
    for (const b of await d.locator(".btnrow button").all()) await uncovered(b, `${what}, ${await b.textContent()} (scrolled ${end ? "down" : "up"})`);
  }
  return scrolls;
}

for (const [size, window] of [["100", [1024, 700]], ["125", [1366, 768]], ["150", [1440, 900]], ["150", [1366, 768]], ["150", [1024, 700]]] as const) {
  test(`at ${size} % in ${window.join(" x ")} every dialog shows its title and its buttons (#205)`, async ({ page }) => {
    await open(page, { size, window });
    await box(page);
    const dialog = (name: string | RegExp) => page.getByRole("dialog", { name });
    const cancel = (d: Locator) => d.getByRole("button", { name: /^(Cancel|Done)$/ }).click();

    await openSettings(page);
    await dialogFits(settings(page), "Settings");
    await cancel(settings(page));

    await title(page, "File").click();
    await menuOf(page, "File").getByRole("menuitem", { name: "New", exact: true }).click();
    const unsaved = page.locator("dialog.unsaved-dialog");
    await dialogFits(unsaved, "the question over unsaved changes");
    await cancel(unsaved);

    await page.locator(".tree li", { hasText: "Solid 1" }).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Make Component…" }).click();
    await dialogFits(dialog("Make Component"), "Make Component");
    await cancel(dialog("Make Component"));

    await page.getByRole("tab", { name: "Cut list" }).click();
    await page.locator(".cutlist tbody tr").first().click({ button: "right" });
    await page.getByRole("menuitem", { name: "Stock / material…" }).click();
    await dialogFits(dialog(/^Stock for/), "Stock for a part");
    await cancel(dialog(/^Stock for/));
    await page.getByRole("button", { name: /^Nesting/ }).click();
    await page.getByRole("button", { name: "Stock…" }).click();
    await dialogFits(dialog("Stock"), "Stock");
    await cancel(dialog("Stock"));

    await page.getByRole("tab", { name: "Plugins" }).click();
    await page.locator('.plugin-row[data-plugin="com.sawhorse3d.cabinet-generator"], .plugin-row').first().getByRole("button", { name: "Enable…" }).click();
    await dialogFits(dialog(/^Enable /), "a bundled plugin's permissions");
    await cancel(dialog(/^Enable /));
    const zip = zipSync({ "greedy/plugin.json": strToU8(JSON.stringify(GREEDY)), "greedy/main.js": strToU8("export {};") });
    await page.evaluate(() => Object.defineProperty(window, "showOpenFilePicker", { value: undefined }));
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.locator('[data-do="load-session"]').click()]);
    await chooser.setFiles({ name: "greedy.zip", mimeType: "application/zip", buffer: Buffer.from(zip) });
    await page.locator(`.plugin-row[data-plugin="${GREEDY.id}"]`).getByRole("button", { name: "Enable…" }).click();
    const scrolled = await dialogFits(dialog("Enable Greedy"), "every permission");
    // The last permission can be read: scrolled to the end it is above the buttons.
    if (size === "150" && window[1] < 900) expect(scrolled, "this one scrolls").toBe(true);
    await dialog("Enable Greedy").evaluate((e) => (e.scrollTop = e.scrollHeight));
    await uncovered(dialog("Enable Greedy").locator(".plugin-perms li").last(), "the last permission");
  });
}

for (const size of ["125", "150"] as const) {
  test(`at ${size} % the fields and names beside the model are not cut off (#205)`, async ({ page }) => {
    await open(page, { size });
    await box(page);
    await page.getByRole("tab", { name: "Cut list" }).click();
    await page.getByRole("button", { name: /^Nesting/ }).click();
    const fields = page.locator(".nest-controls input");
    await expect(fields.first()).toHaveValue("1/8 in");
    await expect(fields).toHaveCount(4);
    await unclipped(fields, "Kerf, Trim, Joint loss, Minimum strip");

    await page.getByRole("tab", { name: "Materials" }).click();
    const names = page.locator(".mat-grid .mat span:last-child");
    await expect(names.filter({ hasText: "Hardboard" })).toHaveCount(1);
    await unclipped(names, "the materials' names");

    await page.getByRole("tab", { name: "Styles" }).click();
    const month = page.getByRole("combobox", { name: "Month" });
    expect(await month.evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeCloseTo((13.3333 * Number(size)) / 100, 1);

    // Two sizes with fractions, as long as the box holds at 100 %.
    await page.keyboard.press("r");
    await page.keyboard.type("24 1/2,12 3/4");
    await expect(page.locator("#vcb")).toHaveValue("24 1/2,12 3/4");
    await unclipped(page.locator("#vcb"), "the typed value");
  });

  test(`at ${size} % the import report is clear of the tools and the status line (#205)`, async ({ page }) => {
    await open(page, { size });
    // One open face: kept as a mesh, so the report has a line about it.
    await page.getByTestId("file-input").setInputFiles({ name: "flat.obj", mimeType: "text/plain", buffer: Buffer.from("v 0 0 0\nv 100 0 0\nv 100 50 0\nv 0 50 0\nf 1 2 3 4\n") });
    const report = page.getByTestId("import-report");
    await expect(report).toContainText("4 open edges");
    for (const [width, height] of WINDOWS) {
      await page.setViewportSize({ width, height });
      const r = await inWindow(report, `the report at ${width} x ${height}`);
      expect(r.left, `right of the tools at ${width}`).toBeGreaterThanOrEqual((await rect(page.locator(".rail"))).right);
      expect(r.bottom, `above the status line at ${width}`).toBeLessThanOrEqual((await rect(page.locator(".vcb"))).top);
    }
  });

  test(`at ${size} % the snap legend and the axes' key are apart, and in the view (#205)`, async ({ page }) => {
    await open(page, { size });
    for (const [width, height] of WINDOWS) {
      await page.setViewportSize({ width, height });
      const view = await rect(page.locator("main.vp"));
      const axes = await rect(page.locator(".vp .axes"));
      for (const word of await page.locator(".legend > span").all()) {
        const w = await rect(word);
        const name = `${await word.textContent()} at ${width}`;
        expect(w.right < axes.left || w.bottom <= axes.top, `${name}: clear of the axes' key`).toBe(true);
        expect(w.left >= view.left && w.bottom <= view.bottom, `${name}: in the view`).toBe(true);
      }
    }
  });
}

for (const size of ["100", "125", "150"] as const) {
  test(`at ${size} % a right-click menu opened at the window's edge stays in it (#205)`, async ({ page }) => {
    await open(page, { size, window: [1024, 700] });
    await box(page);
    const wide = async (menu: Locator, what: string) => {
      await inWindow(menu, what);
      // Its entries keep to one line: it is moved, not squeezed against the edge.
      const lines = await menu.locator("button").evaluateAll((es) => es.map((e) => Math.round(e.getBoundingClientRect().height)));
      expect(new Set(lines).size, `${what}: entry heights ${lines.join()}`).toBe(1);
      await uncovered(menu.locator("button").last(), `${what}, its last entry`);
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
    };
    // The Outliner's row, at its right end, before the eye.
    const row = page.locator(".tree li", { hasText: "Solid 1" });
    const r = await rect(row);
    await row.click({ button: "right", position: { x: r.width - 70, y: r.height / 2 } });
    await wide(page.getByRole("menu", { name: "Outliner actions" }), "the Outliner's menu");
    // The cut list's row, at its right end.
    await page.getByRole("tab", { name: "Cut list" }).click();
    const part = page.locator(".cutlist tbody tr").first();
    const p = await rect(part);
    await part.click({ button: "right", position: { x: p.width - 12, y: p.height / 2 } });
    await wide(page.getByRole("menu", { name: /^Cut list:/ }), "the cut list's menu");
    // The view, in its bottom right corner, with the panel as narrow as it goes.
    const grip = page.getByRole("separator", { name: /panel/i });
    await grip.focus();
    await page.keyboard.press("Home");
    const spot = await rect(page.locator("#cv"));
    await page.mouse.click(spot.right - 6, spot.bottom - 40, { button: "right" });
    await wide(page.getByRole("menu", { name: "View actions" }), "the view's menu");
    // A scene's tab, with the menu near the window's right edge.
    await page.getByRole("button", { name: "Add a scene from the current view" }).click();
    await page.getByRole("tab", { name: "Scene 1" }).click({ button: "right" });
    await wide(page.getByRole("menu", { name: "Scene Scene 1" }), "the scene's menu");
  });
}

test("at 150 % in 1024 x 700 Tab brings every tool on the rail into view (#205)", async ({ page }) => {
  await open(page, { size: "150", window: [1024, 700] });
  const rail = await rect(page.locator(".rail"));
  const tools = page.locator(".rail .tool");
  const n = await tools.count();
  expect((await rect(tools.last())).top, "the last tool starts below the rail's edge").toBeGreaterThan(rail.bottom);
  await tools.first().focus();
  for (let i = 0; i < n; i++) {
    await expect(tools.nth(i)).toBeFocused();
    const t = await rect(tools.nth(i));
    expect(t.top, `tool ${i + 1}: top`).toBeGreaterThanOrEqual(rail.top - 0.5);
    expect(t.bottom, `tool ${i + 1}: bottom`).toBeLessThanOrEqual(rail.bottom + 0.5);
    if (i < n - 1) await page.keyboard.press("Tab");
  }
  await page.keyboard.press("Enter");
  await expect(tools.last()).toHaveAttribute("aria-pressed", "true");
});

test("at 150 % a click lands on the point under the cursor, after the size changes with a model open (#205)", async ({ page }) => {
  await open(page);
  await box(page);
  // The number's own box is what a click on a dimension is held against, and it is measured
  // once and kept: at 100 % first, then at 150 % without a reload.
  await page.keyboard.press("d");
  await clickAt(page, [0, 0, 6], "endpoint");
  await clickAt(page, [12, 0, 6], "endpoint");
  const [x, y] = await at(page, [6, -6, 6]);
  await page.mouse.move(x, y, { steps: 4 });
  await page.mouse.click(x, y);
  const number = page.locator(".vp .vlabel.dim");
  // Placed, not the tool's own preview of it.
  await expect(page.locator("#hint")).toContainText("Dimension 12 in");
  await expect(number).toHaveText("12");
  await page.keyboard.press("Space");
  await page.keyboard.press("Escape");
  const onNumber = async (fx: number, fy: number) => {
    // The box is read and pointed at until the view has taken its new size.
    await expect(async () => {
      const b = await rect(number);
      await page.mouse.move(b.left + b.width / 2, b.top + b.height / 2 - 60);
      await page.mouse.move(b.left + b.width * fx, b.top + b.height * fy, { steps: 3 });
      await expect(page.locator("main.vp")).toHaveAttribute("data-hover", "dimension", { timeout: 800 });
      expect(await rect(number)).toEqual(b);
    }).toPass({ timeout: 10_000 });
  };
  await onNumber(0.06, 0.06);
  await openSettings(page);
  await settings(page).getByRole("button", { name: "150%" }).click();
  await settings(page).getByRole("button", { name: "Done" }).click();
  await onNumber(0.06, 0.06);
  await onNumber(0.94, 0.94);

  // A corner of the box, and a point on the ground in front of it.
  await page.keyboard.press("r");
  await clickAt(page, [12, 0, 0], "endpoint");
  const to: V3 = [24, -12, 0];
  await hover(page, to, "grid");
  const [cx, cy] = await at(page, to);
  await page.mouse.click(cx, cy);
  await page.keyboard.press("p");
  await hover(page, [18, -6, 0], "region", 1, -1, "data-hover");
  await clickAt(page, [18, -6, 0], "grid");
  await type(page, "3");
  await expect(page.locator("main.vp")).toHaveAttribute("data-objects", "2");
  const drawn = (await solids(page)).find((s) => Math.abs(s.max[2] - 3) < 1e-6)!;
  near(drawn.min, [12, -12, 0]);
  near(drawn.max, [24, 0, 3]);
});

test("back from 150 to 100 %, a cut list on two lines a part goes back to one (#205)", async ({ page }) => {
  await open(page);
  // Sizes with fractions, in a panel where they fit on one line at 100 % and not at 150 %.
  await box(page, "24 13/16,12 5/16", "6 3/16");
  await page.getByRole("tab", { name: "Cut list" }).click();
  const side = page.locator(".side");
  await page.getByRole("separator", { name: /panel/i }).focus();
  for (let w = 360; w < 500; w += 20) {
    await expect.poll(async () => (await rect(side)).width).toBe(w);
    await page.keyboard.press("ArrowLeft");
  }
  await expect.poll(async () => (await rect(side)).width).toBe(500);
  const table = page.locator(".cutlist table");
  await expect(table).toHaveAttribute("data-layout", "one-line");
  for (const [size, layout] of [["150%", "two-line"], ["100%", "one-line"]] as const) {
    await openSettings(page);
    await settings(page).getByRole("button", { name: size }).click();
    await settings(page).getByRole("button", { name: "Done" }).click();
    await expect(table).toHaveAttribute("data-layout", layout);
  }
});

/** WCAG contrast of two computed colours. */
function contrast(a: string, b: string): number {
  const lum = (c: string) => {
    const [r, g, bl] = c.match(/[\d.]+/g)!.slice(0, 3).map((v) => Number(v) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
}

for (const dark of [false, true]) {
  test(`on High, ${dark ? "dark" : "light"}, the open panel's tab is underlined and the selected tool's key is as strong as its label (#205)`, async ({ page }) => {
    await open(page, { contrast: "high", dark });
    const panel = await page.locator(".side").evaluate((e) => getComputedStyle(e).backgroundColor);
    const line = (name: string) =>
      page.getByRole("tab", { name, exact: true }).evaluate((e) => {
        const s = getComputedStyle(e);
        return { colour: s.borderBottomColor, width: parseFloat(s.borderBottomWidth), style: s.borderBottomStyle };
      });
    for (const name of ["Outliner", "Cut list", "Styles"]) {
      await page.getByRole("tab", { name, exact: true }).click();
      const on = await line(name);
      expect(on.style).toBe("solid");
      expect(on.width).toBeGreaterThanOrEqual(2);
      expect(contrast(on.colour, panel), `${name}: ${on.colour} on ${panel}`).toBeGreaterThan(7);
      expect((await line("Tags")).colour, "a closed one has none").toBe("rgba(0, 0, 0, 0)");
    }
    await page.keyboard.press("p");
    const tool = page.locator('.tool[data-tool="pushpull"]');
    await expect(tool).toHaveAttribute("aria-pressed", "true");
    const key = await tool.evaluate((e) => {
      const k = getComputedStyle(e.querySelector("kbd")!);
      return { text: e.querySelector("kbd")!.textContent, colour: k.color, opacity: k.opacity, label: getComputedStyle(e.querySelector("small")!).color, back: getComputedStyle(e).backgroundColor };
    });
    expect(key).toMatchObject({ text: "P", opacity: "1", colour: key.label });
    expect(contrast(key.colour, key.back), `${key.colour} on ${key.back}`).toBeGreaterThan(7);
  });
}

test("at 150 % the browser demo's notice does not cover the Edit menu (#205)", async ({ page }) => {
  await open(page, { size: "150", window: [1440, 900] });
  // This build is not the demo's, so the notice is stood in for, with its class and its words.
  await page.evaluate(() => {
    const notice = document.createElement("aside");
    notice.className = "demo-banner";
    notice.innerHTML = "<b>Alpha</b><span>Runs in your browser, nothing is uploaded.</span><a>Download the desktop app</a><button>×</button>";
    document.body.append(notice);
  });
  await title(page, "Edit").click();
  const menu = await rect(menuOf(page, "Edit"));
  const notice = await rect(page.locator(".demo-banner"));
  expect(menu.bottom, "the menu reaches down to the notice").toBeGreaterThan(notice.top);
  expect(menu.right, "and across it").toBeGreaterThan(notice.left);
  await uncovered(menuOf(page, "Edit"), "Edit");
  await menuOf(page, "Edit").getByRole("menuitem", { name: "Settings…" }).click();
  await expect(settings(page)).toBeVisible();
});

import { expect, test, type Page } from "@playwright/test";
import { at, box, clickAt, near, point, ready, selectAt, setUnits, solids, type, type V3 } from "./helpers";

// #78: select a board and type its size, as a person does: a double-click on a board, its
// length, width and thickness in the Value Control Box, another size typed over them. Then
// the box with nothing to size: it does not look ready for typing and keeps no key. What the
// kernel makes of a size (joints, turned boards, copies) is src/tools/resize.test.ts.
const vcb = (page: Page) => page.locator("#vcb");
const label = (page: Page) => page.locator("#vcbName");
const hint = (page: Page) => page.locator("#hint");

/** Double-click the solid there with the Select tool. */
async function pickSolid(page: Page, p: V3) {
  await selectAt(page, p, "face");
  const [x, y] = await at(page, p, 1, -1);
  await page.mouse.dblclick(x, y);
}

const size = async (page: Page, k = 0) => {
  const s = (await solids(page))[k];
  return s.max.map((x, i) => x - s.min[i]) as V3;
};

test("a board's size is shown and typed, in inches and in millimetres, undone and redone", async ({ page }) => {
  await ready(page);
  await box(page, "24,12", "3/4");
  await page.keyboard.press("Space");
  await expect(label(page)).toHaveText("Measurements");
  await pickSolid(page, [12, 6, 0.75]);
  await expect(label(page)).toHaveText("Length, width, thickness");
  await expect(vcb(page)).toHaveValue("24, 12, 3/4");
  // Typed without a click in the box, as for every other tool.
  await page.keyboard.type("72, 3 1/2");
  await expect(vcb(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(hint(page)).toContainText("Solid 1 is 72 × 3 1/2 × 3/4 in now.");
  await expect(vcb(page)).toHaveValue("72, 3 1/2, 3/4");
  await expect(vcb(page)).not.toBeFocused();
  near(await size(page), [72, 3.5, 0.75], 1e-9);
  near((await solids(page))[0].min, [0, 0, 0], 1e-9);
  await page.keyboard.press("Control+z");
  await expect(vcb(page)).toHaveValue("24, 12, 3/4");
  near(await size(page), [24, 12, 0.75], 1e-9);
  await page.keyboard.press("Control+y");
  await expect(vcb(page)).toHaveValue("72, 3 1/2, 3/4");
  // The same in millimetres, the thickness alone.
  await setUnits(page, "mm");
  await expect(vcb(page)).toHaveValue("1828.8, 88.9, ~ 19.1");
  await type(page, ",,18");
  await expect(vcb(page)).toHaveValue("1828.8, 88.9, 18");
  near(await size(page), [72, 3.5, 18 / 25.4], 1e-9);
  // Esc drops what is typed and shows the size again; the board stays selected.
  await page.keyboard.type("5");
  await expect(vcb(page)).toHaveValue("5");
  await page.keyboard.press("Escape");
  await expect(vcb(page)).toHaveValue("1828.8, 88.9, 18");
  await expect(vcb(page)).not.toBeFocused();
  // A size that cannot be is refused by name, and nothing changes.
  await type(page, "0");
  await expect(hint(page)).toContainText("A size must be more than zero.");
  await expect(vcb(page)).toHaveValue("1828.8, 88.9, 18");
  near(await size(page), [72, 3.5, 18 / 25.4], 1e-9);
});

test("typed at once after the click, no digit is lost; Backspace in the box edits the size, not the model", async ({ page }) => {
  await ready(page);
  await box(page, "24,12", "3/4");
  await page.keyboard.press("Space");
  await selectAt(page, [12, 6, 0.75], "face");
  const [x, y] = await at(page, [12, 6, 0.75], 1, -1);
  // No wait between the clicks and the keys.
  await page.mouse.dblclick(x, y);
  await page.keyboard.type("36");
  await page.keyboard.press("Enter");
  await expect(vcb(page)).toHaveValue("36, 12, 3/4");
  near(await size(page), [36, 12, 0.75], 1e-9);
  // Clicked into, it is a text field: the last character goes, the board does not.
  await vcb(page).click();
  await page.keyboard.press("End");
  await page.keyboard.press("Backspace");
  await expect(vcb(page)).toHaveValue("36, 12, 3/");
  await page.keyboard.type("8");
  await page.keyboard.press("Enter");
  await expect(hint(page)).toContainText("Solid 1 is 36 × 12 × 3/8 in now.");
  await expect(vcb(page)).toHaveValue("36, 12, 3/8");
  expect(await solids(page)).toHaveLength(1);
  near(await size(page), [36, 12, 0.375], 1e-9);
  // Out of the box, Delete erases it as ever.
  await page.keyboard.press("Delete");
  await expect.poll(async () => (await solids(page)).length).toBe(0);
  await expect(label(page)).toHaveText("Measurements");
  await expect(vcb(page)).toHaveValue("");
});

test("with nothing to size the box does not look ready for typing, and every key still works after a click in it", async ({ page }) => {
  const vp = await ready(page);
  await box(page, "24,12", "3/4");
  await page.keyboard.press("Space");
  const look = () =>
    vcb(page).evaluate((e) => {
      const s = getComputedStyle(e);
      return { outline: s.outlineStyle, border: s.borderStyle, cursor: s.cursor };
    });
  const idle = { outline: "none", border: "dashed", cursor: "default" };
  for (const key of ["Space", "e", "d", "b", "o"]) {
    await page.keyboard.press(key);
    await expect(label(page)).toHaveText("Measurements");
    await vcb(page).click();
    await expect(vcb(page)).toBeFocused();
    expect(await look(), key).toEqual(idle);
  }
  await page.keyboard.press("Space");
  // Still there for a screen reader: a read-only text box, with its name.
  await expect(page.getByRole("textbox", { name: "Value" })).toHaveAttribute("readonly", "");
  await vcb(page).click();
  await page.keyboard.type("72");
  await expect(vcb(page)).toHaveValue("");
  // Shortcuts after the click: select all, then a tool's key.
  await page.keyboard.press("Control+a");
  await expect(vp).toHaveAttribute("data-selection", "1");
  // The box it is in has the board's size now: Esc leaves the box, and again the board.
  await expect(vcb(page)).toHaveValue("24, 12, 3/4");
  await page.keyboard.press("Escape");
  await expect(vcb(page)).not.toBeFocused();
  await page.keyboard.press("Escape");
  await expect(vp).toHaveAttribute("data-selection", "0");
  await vcb(page).click();
  await page.keyboard.press("r");
  await expect(page.locator('.tool[data-tool="rect"]')).toHaveAttribute("aria-pressed", "true");
  // A tool that takes a value looks as it did.
  await vcb(page).click();
  expect(await look()).toEqual({ outline: "solid", border: "solid", cursor: "text" });
});

test("a flat rectangle takes a length and a width; what is typed for one thing never lands on another", async ({ page }) => {
  await ready(page);
  await setUnits(page, "mm");
  await page.keyboard.press("r");
  await type(page, "600,400");
  await page.keyboard.press("Space");
  await selectAt(page, [12, 8, 0], "region");
  await expect(label(page)).toHaveText("Length, width");
  await expect(vcb(page)).toHaveValue("600, 400");
  await type(page, "500,300");
  await expect(hint(page)).toContainText("Region 1 is 500 × 300 mm now.");
  await expect(vcb(page)).toHaveValue("500, 300");
  // It is a 500 x 300 rectangle to Push/Pull too.
  await page.keyboard.press("p");
  await type(page, "20");
  await expect.poll(async () => (await solids(page)).length).toBe(1);
  near(await size(page), [500 / 25.4, 300 / 25.4, 20 / 25.4], 1e-9);
  // An entry begun for the solid is let go when something else is selected.
  await page.keyboard.press("Space");
  await pickSolid(page, [8, 6, 20 / 25.4]);
  await expect(vcb(page)).toHaveValue("500, 300, 20");
  await page.keyboard.type("77");
  await expect(vcb(page)).toHaveValue("77");
  await selectAt(page, [8, 6, 20 / 25.4], "face");
  await expect(label(page)).toHaveText("Measurements");
  await expect(vcb(page)).toHaveValue("");
  await expect(vcb(page)).not.toBeFocused();
});

test("a component takes a size on one click: every copy, one step, and it is never drawn open; inside it works as well", async ({ page }) => {
  await ready(page);
  await box(page, "20,4", "1");
  await page.keyboard.press("Space");
  await page.keyboard.press("Control+a");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: /Make Component/ }).click();
  const name = page.getByRole("dialog", { name: "Make Component" }).getByLabel("Name");
  await name.fill("Rail");
  await name.press("Enter");
  await expect(hint(page)).toContainText("Made component 'Rail'");
  await expect(vcb(page)).toHaveValue("20, 4, 1");
  await page.keyboard.press("m");
  await page.keyboard.press("Control");
  await clickAt(page, [0, 0, 1], "endpoint", 1, 1);
  await page.keyboard.press("ArrowLeft");
  await point(page, [0, 8, 1]);
  await type(page, "10");
  await expect.poll(async () => (await solids(page)).length).toBe(2);
  await page.keyboard.press("Space");
  await page.keyboard.press("Escape");
  await selectAt(page, [10, 2, 1], "node");
  await expect(vcb(page)).toHaveValue("20, 4, 1");
  // Every change of the view's own line, from here on: what is open is written there.
  await page.evaluate(() => {
    const w = window as unknown as { opened: string[] };
    w.opened = [];
    const look = () => {
      const t = document.querySelector(".vp .hud")?.textContent ?? "";
      if (t.includes("Edit: Model ›")) w.opened.push(t);
    };
    new MutationObserver(look).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  const opened = () => page.evaluate(() => (window as unknown as { opened: string[] }).opened.length);
  const vp = page.locator("main.vp");
  const both = async (want: V3) => {
    await expect(vcb(page)).toHaveValue(want.join(", "));
    near(await size(page, 0), want, 1e-9);
    near(await size(page, 1), want, 1e-9);
    await expect(vp).toHaveAttribute("data-selection", "1");
  };
  await type(page, "30 x 5");
  await expect(hint(page)).toContainText("Component 'Rail' is 30 × 5 × 1 in now, in all 2 copies. Make Unique first to size one alone.");
  await both([30, 5, 1]);
  await page.keyboard.press("Control+z");
  await both([20, 4, 1]);
  await page.keyboard.press("Control+y");
  await both([30, 5, 1]);
  await page.keyboard.press("Control+z");
  await both([20, 4, 1]);
  // Refused: still closed, still selected.
  await type(page, "0");
  await expect(hint(page)).toContainText("A size must be more than zero.");
  await type(page, "x3");
  await expect(hint(page)).toContainText("Arrays (x3, /4) follow a copy");
  await both([20, 4, 1]);
  await type(page, "25");
  await both([25, 4, 1]);
  expect(await opened()).toBe(0);
  // Opened with a double-click, the same from inside; Undo of that one stays inside.
  const [x, y] = await at(page, [10, 2, 1], 1, -1);
  await page.mouse.dblclick(x, y);
  await expect(page.locator(".vp .hud")).toContainText("Edit: Model › Rail");
  expect(await opened()).toBeGreaterThan(0);
  await pickSolid(page, [10, 2, 1]);
  await expect(vcb(page)).toHaveValue("25, 4, 1");
  await type(page, "30");
  await expect(hint(page)).toContainText("30 × 4 × 1 in now, in all 2 copies.");
  await both([30, 4, 1]);
  await page.keyboard.press("Control+z");
  await expect(vcb(page)).toHaveValue("25, 4, 1");
  await expect(page.locator(".vp .hud")).toContainText("Edit: Model › Rail");
});

test("a long size is read whole, in the window, at 100 and 150 %", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 760 });
  for (const scale of ["100", "150"]) {
    await page.addInitScript((s) => localStorage.setItem("sawhorse.uiScale", s), scale);
    await ready(page);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await setUnits(page, "ft-in");
    await box(page, "11'10 13/16\",1'11 15/16\"", '1 13/16"');
    await page.keyboard.press("Space");
    await pickSolid(page, [70, 12, 1.8125]);
    for (const [units, shown] of [["ft-in", "11' 10 13/16\", 1' 11 15/16\", 1 13/16\""], ["mm", /^~ 3627.4, /]] as const) {
      await setUnits(page, units);
      await expect(vcb(page)).toHaveValue(shown);
      const r = await vcb(page).evaluate((e) => ({ over: e.scrollWidth - e.clientWidth, left: e.getBoundingClientRect().left, right: e.getBoundingClientRect().right }));
      expect(r.over, `${scale} % ${units}: cut off by`).toBe(0);
      expect(r.left).toBeGreaterThanOrEqual(0);
      expect(r.right).toBeLessThanOrEqual(1100);
    }
  }
});

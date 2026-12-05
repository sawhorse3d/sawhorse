import { expect, test, type Page } from "@playwright/test";
import { box, ready } from "./helpers";

// Lane 109 (#172): the sheet tabs, and the model's scene tabs that share their row and style,
// keep their size where scroll bars take room. On a Mac with a mouse attached (and on
// Windows) a scroll bar is not drawn over the page but takes room beside or under what
// scrolls. The row's list of tabs scrolls sideways; before lane 109 it overflowed by a pixel
// downwards too (the tabs' -1px bottom margin), so it got a vertical bar beside the tabs, and
// in Safari, which sized the list before that bar came, a second bar under them that left each
// tab a faint sliver with no name. These specs run with such scroll bars: the headless
// browser's --hide-scrollbars is dropped and the page is given 15 px scroll bars, as a Mac set
// to always show them has.

test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const add = () => {
      const s = document.createElement("style");
      s.textContent = "::-webkit-scrollbar{width:15px;height:15px;background:#d0d0d0}::-webkit-scrollbar-thumb{background:#808080}";
      document.head.appendChild(s);
    };
    if (document.head) add();
    else document.addEventListener("DOMContentLoaded", add);
  });
});

type Box = { x: number; y: number; w: number; h: number };
type Row = {
  viewport: number;
  nav: Box;
  list: Box & { ow: number; cw: number; sw: number; oh: number; ch: number; sl: number };
  tabs: (Box & { text: string; cw: number; sw: number; selected: boolean; line: string })[];
  add: Box;
  modes: Box;
};

/** A tab is one line: 13 px type, 3 px padding above and below, a 1 px top and 2 px bottom
 * border measure about 27 px; a name wrapped onto a second line would add about 17. */
const ONE_LINE = 33;
const SHEETS = "nav.sheet-tabs";
const SCENES = "nav.scenes:not(.sheet-tabs)";

/** The row's boxes, read in the page: the list of tabs, every tab, the + button and the switch. */
function row(page: Page, nav: string): Promise<Row> {
  return page.evaluate((sel) => {
    const n = document.querySelector(sel)!;
    const list = n.querySelector<HTMLElement>(".scene-list")!;
    const b = (e: Element) => {
      const r = e.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    };
    return {
      viewport: window.innerWidth,
      nav: b(n),
      list: { ...b(list), ow: list.offsetWidth, cw: list.clientWidth, sw: list.scrollWidth, oh: list.offsetHeight, ch: list.clientHeight, sl: list.scrollLeft },
      tabs: Array.from(list.querySelectorAll<HTMLElement>('[role="tab"]')).map((t) => ({
        ...b(t),
        text: t.textContent ?? "",
        cw: t.clientWidth,
        sw: t.scrollWidth,
        selected: t.getAttribute("aria-selected") === "true",
        line: getComputedStyle(t).borderBottomColor,
      })),
      add: b(n.querySelector(".scene-add")!),
      modes: b(n.querySelector(".mode-switch")!),
    };
  }, nav);
}

/** How much of a tab the list shows: the part inside the list's client box (inside its bars). */
function shown(r: Row, t: Box) {
  const left = Math.max(t.x, r.list.x);
  const right = Math.min(t.x + t.w, r.list.x + r.list.cw);
  const top = Math.max(t.y, r.list.y);
  const bottom = Math.min(t.y + t.h, r.list.y + r.list.ch);
  return { w: right - left, h: bottom - top };
}

/** Every problem with a row whose tabs all fit: none when each tab is full size, named, and
 * shown whole (but the one pixel of its bottom edge the row has always tucked under its line). */
function fitProblems(r: Row, names: string[]): string[] {
  const out: string[] = [];
  if (r.tabs.map((t) => t.text).join("|") !== names.join("|")) out.push(`tabs ${r.tabs.map((t) => t.text).join("|")}`);
  if (r.list.ow !== r.list.cw) out.push(`a bar beside the tabs takes ${r.list.ow - r.list.cw} px`);
  if (r.list.oh !== r.list.ch) out.push(`a bar under the tabs takes ${r.list.oh - r.list.ch} px`);
  if (r.list.sw > r.list.cw) out.push(`the list scrolls sideways (${r.list.sw} > ${r.list.cw})`);
  for (const t of r.tabs) {
    if (t.h < 24 || t.h > ONE_LINE || t.w < 40) out.push(`${t.text} is ${t.w.toFixed(1)} x ${t.h.toFixed(1)}`);
    if (t.sw > t.cw) out.push(`${t.text}'s name is cut (${t.sw} > ${t.cw})`);
    const s = shown(r, t);
    if (s.w < t.w - 0.5 || s.h < t.h - 1.5) out.push(`${t.text} shows ${s.w.toFixed(1)} x ${s.h.toFixed(1)} of ${t.w.toFixed(1)} x ${t.h.toFixed(1)}`);
  }
  return out;
}

async function fits(page: Page, nav: string, names: string[]) {
  await expect.poll(async () => fitProblems(await row(page, nav), names)).toEqual([]);
}

async function addSheet(page: Page, name: string) {
  await page.locator(SHEETS).getByRole("button", { name: "Add a sheet", exact: true }).click();
  await expect(page.locator(`${SHEETS} [role="tab"][data-sheet="${name}"]`)).toHaveAttribute("aria-selected", "true");
}

async function toSheets(page: Page) {
  await page.locator(`${SCENES} .mode-switch [data-mode="sheets"]`).click();
  await expect(page.locator(".sheet-area")).toBeVisible();
}

test("the sheet tabs keep their size and names through the six steps of #172", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await ready(page);
  // 1. A rectangle pulled up into a box.
  await box(page, "10,0.75", "5");
  // 2. A sheet, and a view on it.
  await toSheets(page);
  await addSheet(page, "Sheet 1");
  await fits(page, SHEETS, ["Sheet 1"]);
  await page.getByRole("combobox", { name: "Shows" }).selectOption("std:front");
  const at = (p: [number, number]) => page.evaluate((q) => (window as unknown as { __sawhorse: { sheet: { toClient(p: [number, number]): [number, number] | null } } }).__sawhorse.sheet.toClient(q), p);
  const [a, b] = [(await at([0.02, 0.02]))!, (await at([0.12, 0.15]))!];
  await page.mouse.move(a[0], a[1]);
  await page.mouse.down();
  await page.mouse.move(b[0], b[1], { steps: 6 });
  await page.mouse.up();
  await expect(page.locator("#hint")).toContainText("Viewport: Front");
  await fits(page, SHEETS, ["Sheet 1"]);
  // 3. Another sheet.
  await addSheet(page, "Sheet 2");
  await fits(page, SHEETS, ["Sheet 1", "Sheet 2"]);
  // 4. Model; 5. Sheets again: the workspace and its tabs are made afresh.
  await page.locator(`${SHEETS} .mode-switch [data-mode="model"]`).click();
  await expect(page.locator(".sheet-area")).toHaveCount(0);
  await toSheets(page);
  await expect(page.locator(`${SHEETS} [role="tab"][data-sheet="Sheet 2"]`)).toHaveAttribute("aria-selected", "true");
  await fits(page, SHEETS, ["Sheet 1", "Sheet 2"]);
  // 6. One more sheet.
  await addSheet(page, "Sheet 3");
  await fits(page, SHEETS, ["Sheet 1", "Sheet 2", "Sheet 3"]);
  // The + and the Model / Sheets switch sit beside the tabs, in the row.
  const r = await row(page, SHEETS);
  const last = r.tabs[r.tabs.length - 1];
  expect(r.add.x).toBeGreaterThanOrEqual(last.x + last.w);
  expect(r.modes.x + r.modes.w).toBeLessThanOrEqual(r.tabs[0].x);
});

test("the model's scene tabs keep their size the same way", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ready(page);
  const add = page.locator(SCENES).getByRole("button", { name: "Add a scene from the current view" });
  await add.click();
  await expect(page.locator(`${SCENES} [role="tab"]`)).toHaveCount(1);
  const first = (await page.locator(`${SCENES} [role="tab"]`).first().textContent()) ?? "";
  await fits(page, SCENES, [first]);
  await add.click();
  await add.click();
  await expect(page.locator(`${SCENES} [role="tab"]`)).toHaveCount(3);
  await fits(page, SCENES, await page.locator(`${SCENES} [role="tab"]`).allTextContents());
});

test("thirty sheets in a narrow window scroll sideways; every tab is reachable, marked and renamable", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 700, height: 800 });
  await ready(page);
  await toSheets(page);
  const names = Array.from({ length: 30 }, (_, i) => `Sheet ${i + 1}`);
  for (const n of names) await addSheet(page, n);
  const list = page.locator(`${SHEETS} .scene-list`);

  const check = async () => {
    const r = await row(page, SHEETS);
    expect(r.tabs.map((t) => t.text)).toEqual(names);
    // It scrolls sideways, with no bar beside the tabs, and its bar under them takes no room
    // from them: every tab is full size, named in full, its whole height shown.
    expect(r.list.sw).toBeGreaterThan(r.list.cw);
    expect(r.list.ow).toBe(r.list.cw);
    for (const t of r.tabs) {
      expect(t.h, t.text).toBeGreaterThanOrEqual(24);
      expect(t.h, t.text).toBeLessThanOrEqual(ONE_LINE);
      expect(t.w, t.text).toBeGreaterThanOrEqual(40);
      expect(t.sw, t.text).toBeLessThanOrEqual(t.cw);
    }
    expect(r.list.ch).toBeGreaterThanOrEqual(r.tabs[0].h - 1.5);
    // The + and the Model / Sheets switch stay in the window and in the row.
    for (const [what, b] of [["+", r.add], ["switch", r.modes]] as const) {
      expect(b.x, what).toBeGreaterThanOrEqual(0);
      expect(b.x + b.w, what).toBeLessThanOrEqual(Math.min(r.viewport, r.nav.x + r.nav.w));
      expect(b.y, what).toBeGreaterThanOrEqual(r.nav.y);
      expect(b.y + b.h, what).toBeLessThanOrEqual(r.nav.y + r.nav.h);
    }
    return r;
  };
  // One tab is marked, the selected one: its bottom line differs from the others'.
  const marked = (r: Row, name: string) => {
    const sel = r.tabs.filter((t) => t.selected);
    expect(sel.map((t) => t.text)).toEqual([name]);
    for (const t of r.tabs) if (!t.selected) expect(t.line, t.text).not.toBe(sel[0].line);
  };
  /** Wheel the list sideways until `name` is shown whole, then click it. */
  const reach = async (name: string, dx: number) => {
    const lb = (await list.boundingBox())!;
    await page.mouse.move(lb.x + lb.width / 2, lb.y + 8);
    const whole = async () => {
      const r = await row(page, SHEETS);
      const t = r.tabs.find((x) => x.text === name)!;
      const s = shown(r, t);
      return s.w >= t.w - 0.5 && s.h >= t.h - 1.5;
    };
    await expect
      .poll(async () => {
        if (await whole()) return true;
        await page.mouse.wheel(dx, 0);
        return whole();
      })
      .toBe(true);
    await page.locator(`${SHEETS} [role="tab"][data-sheet="${name}"]`).click();
    await expect(page.locator(`${SHEETS} [role="tab"][data-sheet="${name}"]`)).toHaveAttribute("aria-selected", "true");
  };

  marked(await check(), "Sheet 30");
  await reach("Sheet 1", -400);
  marked(await check(), "Sheet 1");
  await reach("Sheet 30", 400);
  marked(await check(), "Sheet 30");
  await reach("Sheet 15", -400);
  marked(await check(), "Sheet 15");

  // Renaming in place: the field takes the tab's place in the row, at a size to type in.
  await page.locator(`${SHEETS} [role="tab"][data-sheet="Sheet 15"]`).dblclick();
  const field = page.getByRole("textbox", { name: "New name for sheet Sheet 15" });
  await expect(field).toBeFocused();
  const fb = (await field.boundingBox())!;
  const lb = (await list.boundingBox())!;
  expect(fb.height).toBeGreaterThanOrEqual(18);
  // The field is 110 px wide (app.css). One set several times as wide is squeezed to about
  // 160 px in this full row, or keeps its width if it may not shrink; either crowds the row.
  expect(fb.width).toBeLessThanOrEqual(140);
  expect(fb.x).toBeGreaterThanOrEqual(lb.x - 0.5);
  expect(fb.x + fb.width).toBeLessThanOrEqual(lb.x + lb.width + 0.5);
  await field.fill("Back");
  await page.keyboard.press("Enter");
  names[14] = "Back";
  await expect(page.locator(`${SHEETS} [role="tab"][data-sheet="Back"]`)).toHaveAttribute("aria-selected", "true");
  marked(await check(), "Back");
});

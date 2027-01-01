import { expect, test, type Page } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { readPdf } from "../src/cutlist/pdf";
import { pngDpi } from "../src/sheets/exports";
import { buildShz, goldenShz, openShz } from "./shz";
import { at, box, clickAt, hover, ready, setUnits, type } from "./helpers";

// Drawing sheets (lane 12) through the browser build: the sheet golden laid out by the
// kernel on the canvas; then a sheet built from nothing on the bookshelf with every tool
// (viewport, dimension, label, table, line, rectangle), moved, resized, deleted and undone,
// the paper and title block changed, and the sheet saved as SVG.

type P2 = [number, number];
type V3 = [number, number, number];
type Info = { id: number; rect: [number, number, number, number]; factor: number; centre: P2; frame: { right: V3; up: V3 } };
type Item = { id: number; kind: string; bounds: [number, number, number, number]; text?: string; points?: V3[]; detached?: boolean; prims: [number, number] };
type Render = { id: number; name: string; size: P2; items: Item[]; viewports: Info[]; prims: { p: string; text?: string; at?: P2; size?: number; anchor?: string; rings?: P2[][] }[] };
type W = { __sawhorse: { sheet: { render(): Render | null; selection(): number[]; tool(): string; toClient(p: P2): P2 | null } } };

const IN = 0.0254;
const render = (page: Page) => page.evaluate(() => (window as unknown as W).__sawhorse.sheet.render());
const selection = (page: Page) => page.evaluate(() => (window as unknown as W).__sawhorse.sheet.selection());
const hint = (page: Page) => page.locator("#hint");
const texts = (r: Render | null) => (r?.prims ?? []).filter((p) => p.p === "text").map((p) => p.text);

/** A paper point inside an item's first text (its words): the sheet picks a dimension or a
 * label only on what it draws (lane 12c), not anywhere in its bounding box. */
function onTextOf(r: Render, it: Item): P2 {
  const t = r.prims.slice(it.prims[0], it.prims[1]).find((p) => p.p === "text" && p.at && p.size);
  if (!t) throw new Error(`item ${it.id} draws no text`);
  const dx = t.anchor === "start" ? 2 * t.size! : t.anchor === "end" ? -2 * t.size! : 0;
  return [t.at![0] + dx, t.at![1] - 0.4 * t.size!];
}

/** Page coordinates of a paper point (metres). */
async function client(page: Page, p: P2): Promise<P2> {
  const c = await page.evaluate((q) => (window as unknown as W).__sawhorse.sheet.toClient(q), p);
  if (!c) throw new Error("no sheet canvas");
  return c;
}

/** Page coordinates of a model point seen in viewport `v`. */
async function modelClient(page: Page, v: Info, m: V3): Promise<P2> {
  const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const d: P2 = [dot(m, v.frame.right), dot(m, v.frame.up)];
  const cx = v.rect[0] + v.rect[2] / 2;
  const cy = v.rect[1] + v.rect[3] / 2;
  return client(page, [cx + (d[0] - v.centre[0]) * v.factor, cy - (d[1] - v.centre[1]) * v.factor]);
}

async function drag(page: Page, a: P2, b: P2) {
  const [p, q] = [await client(page, a), await client(page, b)];
  await page.mouse.move(p[0], p[1]);
  await page.mouse.down();
  await page.mouse.move((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, { steps: 4 });
  await page.mouse.move(q[0], q[1], { steps: 4 });
  await page.mouse.up();
}

async function sheetsMode(page: Page) {
  await page.locator('.scenes:not(.sheet-tabs) .mode-switch [data-mode="sheets"]').click();
  await expect(page.locator(".sheet-area")).toBeVisible();
}

test("the sheet golden lays out on the canvas as the kernel draws it", async ({ page }) => {
  test.setTimeout(60_000);
  await openShz(page, await goldenShz("sheet"), 9, "sheet.shz");
  await sheetsMode(page);
  await expect(page.locator('.sheet-tabs [role="tab"][data-sheet="Bookshelf"]')).toHaveAttribute("aria-selected", "true");
  await expect.poll(async () => (await render(page))?.items.length).toBe(8);
  const r = (await render(page))!;
  const golden = JSON.parse(readFileSync("crates/kernel/tests/golden/sheet.json", "utf8")) as { renders: string[] };
  expect((r as unknown as { hash: string }).hash).toBe(golden.renders[0]);
  expect(r.items.filter((i) => i.kind === "dimension").map((i) => i.text)).toEqual(['36"', '72"', '17 1/4"']);
  // The canvas draws the kernel's primitives: the dimension strings and the title block.
  const svg = page.getByTestId("sheet-svg");
  for (const t of ['36"', '72"', "17 1/4\"", "CUT LIST", "FRONT ELEVATION 1:12", "1 of 1", "As noted"]) await expect(svg.locator("text", { hasText: t }).first()).toBeAttached();
  await page.screenshot({ path: "test-results/sheets-golden.png" });
  // Back to the model: the 3D view was there all along.
  await page.locator('.sheet-tabs .mode-switch [data-mode="model"]').click();
  await expect(page.locator("main.vp")).toBeVisible();
  await expect(page.locator(".sheet-area")).toHaveCount(0);
});

test("a part left out of the totals in the Cut list is not in a sheet's table (#244)", async ({ page }) => {
  await openShz(page, await goldenShz("sheet"), 9, "sheet.shz");
  await sheetsMode(page);
  const svg = page.getByTestId("sheet-svg");
  const cell = (words: string) => svg.locator("text", { hasText: new RegExp(`^${words}$`) });
  await expect(cell("Side")).toHaveCount(1);
  const before = texts(await render(page));

  // Untick its box in the Cut list: the pane still lists it, the sheet does not.
  await page.locator('.sheet-tabs .mode-switch [data-mode="model"]').click();
  await page.getByRole("tab", { name: "Cut list" }).click();
  const side = page.locator('.cutlist tbody tr[data-part="Side"]');
  await side.getByRole("checkbox").click();
  await expect(side.getByRole("checkbox")).not.toBeChecked();
  await expect(side).toContainText("left out");
  await sheetsMode(page);
  await expect(cell("Shelf")).toHaveCount(1);
  await expect(cell("Side")).toHaveCount(0);
  const at = before.indexOf("Side");
  expect(texts(await render(page))).toEqual([...before.slice(0, at), ...before.slice(at + 8)]);

  // Undo counts it again, and the sheet is as it was.
  await page.keyboard.press("Control+z");
  await expect(cell("Side")).toHaveCount(1);
  expect(texts(await render(page))).toEqual(before);
});

test("build a sheet of the bookshelf with every tool, edit it, undo, and save it as SVG", async ({ page }) => {
  test.setTimeout(120_000);
  const shz = await goldenShz("cutlist", [], (o) => o.op !== "set_hidden" && !(o.op === "copy" && (o as unknown as { xform: { linear: number[][] } }).xform.linear[0][0] < 0));
  await openShz(page, shz, 9, "bookshelf.shz");
  await sheetsMode(page);
  await expect(page.locator(".sheet-empty")).toContainText("No drawing sheets yet");
  await page.getByRole("button", { name: "Add a sheet", exact: true }).first().click();
  await expect(page.locator('.sheet-tabs [role="tab"][data-sheet="Sheet 1"]')).toHaveAttribute("aria-selected", "true");
  await expect.poll(async () => (await render(page))?.size[0]).toBeCloseTo(11 * IN, 9);
  // The View tool is in hand; the bookshelf's front, dragged on the grid.
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__sawhorse.sheet.tool())).toBe("viewport");
  await page.getByRole("combobox", { name: "Shows" }).selectOption("std:front");
  await drag(page, [0.75 * IN, 0.625 * IN], [4.75 * IN, 7.625 * IN]);
  await expect(hint(page)).toContainText("Viewport: Front at 1:12");
  // The status line can change before the sheet is laid out again.
  await expect.poll(async () => (await render(page))?.viewports.length).toBe(1);
  let r = (await render(page))!;
  const v = r.viewports[0];
  expect(v.factor).toBeCloseTo(1 / 12, 12);
  expect(v.rect.map((x) => x / IN)).toEqual([0.75, 0.625, 4, 7].map((x) => expect.closeTo(x, 9)));
  expect(texts(r)).toContain("FRONT ELEVATION 1:12");

  // Dimensions: hover a corner (the kernel snaps to the drawing), click, the other, then where.
  await page.locator('.tool[data-sheet-tool="dimension"]').click();
  const dimension = async (kind: string, a: V3, b: V3, at: P2, want: string) => {
    await page.getByRole("radio", { name: kind, exact: true }).click();
    for (const m of [a, b]) {
      const c = await modelClient(page, v, m.map((x) => x * IN) as V3);
      await page.mouse.move(c[0] + 2, c[1] - 2, { steps: 3 });
      await expect(page.locator(".sh-snap")).toBeAttached();
      await page.mouse.click(c[0] + 2, c[1] - 2);
    }
    await expect(hint(page)).toContainText("where the dimension line goes");
    const c = await client(page, at);
    await page.mouse.click(c[0], c[1]);
    await expect.poll(async () => (await render(page))?.items.filter((i) => i.kind === "dimension").map((i) => i.text)).toContain(want);
  };
  const cx = v.rect[0] + v.rect[2] / 2;
  await dimension("Horizontal", [0, 0, 0], [36, 0, 0], [cx, 7.3 * IN], '36"');
  await dimension("Vertical", [36, 0, 0], [36, 0, 72], [4.6 * IN, 4 * IN], '72"');
  await dimension("Vertical", [0.75, 0, 4.25], [0.75, 0, 21.5], [0.65 * IN, 5 * IN], '17 1/4"');
  r = (await render(page))!;
  // At 1:12, 36 in is 3 in of paper between the dimension's ends.
  const horiz = r.items.find((i) => i.text === '36"')!;
  expect(horiz.bounds[2] / IN).toBeGreaterThan(2.999);
  expect(horiz.bounds[2] / IN).toBeLessThan(3.2);

  // A label pointing at the middle of a shelf, its text off to the side.
  await page.locator('.tool[data-sheet-tool="label"]').click();
  const shelf = await modelClient(page, v, [18 * IN, 0, 21.5 * IN]);
  await page.mouse.move(shelf[0] + 1, shelf[1] + 1, { steps: 3 });
  await expect(page.locator(".sh-snap")).toBeAttached();
  await page.mouse.click(shelf[0] + 1, shelf[1] + 1);
  const textAt = await client(page, [5.25 * IN, 7.25 * IN]);
  await page.mouse.click(textAt[0], textAt[1]);
  await expect(page.getByRole("textbox", { name: "Label text" })).toBeFocused();
  await page.keyboard.type("Walnut, oil finish");
  await page.keyboard.press("Enter");
  await expect.poll(async () => texts(await render(page))).toContain("Walnut, oil finish");

  // The cut list as a table, a line and a rectangle.
  await page.locator('.tool[data-sheet-tool="table"]').click();
  await drag(page, [5.25 * IN, 3.5 * IN], [10.375 * IN, 6.5 * IN]);
  await expect.poll(async () => texts(await render(page))).toContain("CUT LIST");
  expect(texts(await render(page))).toContain("Side");
  await page.locator('.tool[data-sheet-tool="line"]').click();
  await drag(page, [5.25 * IN, 1 * IN], [8 * IN, 1 * IN]);
  await page.locator('.tool[data-sheet-tool="rect"]').click();
  await drag(page, [8.5 * IN, 0.75 * IN], [10 * IN, 2.5 * IN]);
  await expect.poll(async () => (await render(page))?.items.map((i) => i.kind)).toEqual(["viewport", "dimension", "dimension", "dimension", "label", "table", "line", "rect"]);
  const rectId = (await selection(page))[0];

  // Move the rectangle half an inch left (on the grid), resize the viewport from its corner.
  const rb = (await render(page))!.items.find((i) => i.id === rectId)!.bounds;
  await drag(page, [rb[0] + rb[2] / 2, rb[1] + rb[3] / 2], [rb[0] + rb[2] / 2 - 0.5 * IN, rb[1] + rb[3] / 2 + 0.003]);
  await expect.poll(async () => (await render(page))!.items.find((i) => i.id === rectId)!.bounds[0] / IN).toBeCloseTo(8.0, 2);
  const vp = (await render(page))!.items[0];
  await page.mouse.click(...(await client(page, [vp.bounds[0] + 0.3 * IN, vp.bounds[1] + 0.3 * IN])));
  expect(await selection(page)).toEqual([vp.id]);
  await drag(page, [4.75 * IN, 7.625 * IN], [5 * IN, 7.625 * IN]);
  await expect.poll(async () => (await render(page))!.viewports[0].rect[2] / IN).toBeCloseTo(4.25, 6);
  // The dimensions followed (they are on the model, not the paper).
  expect((await render(page))!.items.filter((i) => i.kind === "dimension").map((i) => i.text)).toEqual(['36"', '72"', '17 1/4"']);

  // Delete the label, then undo it back.
  const withLabel = (await render(page))!;
  const label = withLabel.items.find((i) => i.kind === "label")!;
  await page.mouse.click(...(await client(page, onTextOf(withLabel, label))));
  expect(await selection(page)).toEqual([label.id]);
  await page.keyboard.press("Delete");
  await expect.poll(async () => (await render(page))!.items.length).toBe(7);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await render(page))!.items.length).toBe(8);

  // The paper and the title block.
  await page.getByRole("combobox", { name: "Paper size" }).selectOption("tabloid");
  await expect.poll(async () => (await render(page))!.size.map((x) => Math.round((x / IN) * 100) / 100)).toEqual([17, 11]);
  const title = page.getByRole("textbox", { name: "Title", exact: true });
  await title.fill("Bookshelf, walnut");
  await title.press("Enter");
  await expect.poll(async () => texts(await render(page))).toContain("Bookshelf, walnut");
  await page.screenshot({ path: "test-results/sheets-built.png" });

  // Saved as SVG at the paper's size, the dimension strings in it.
  const download = page.waitForEvent("download");
  await page.locator('[data-testid="sheet-export"]').getByRole("button", { name: "SVG", exact: true }).click();
  const file = await (await download).path();
  const svg = readFileSync(file, "utf8");
  expect(svg).toContain('width="17in" height="11in"');
  expect(svg).toContain('viewBox="0 0 1224 792"');
  for (const t of ["36&quot;", "72&quot;", "17 1/4&quot;", "CUT LIST", "Walnut, oil finish", "Bookshelf, walnut"]) expect(svg).toContain(`>${t}<`);
});

test("a metric document's views come in at metric scales; a placed view keeps its scale when the units change (#195)", async ({ page }) => {
  test.setTimeout(90_000);
  const shz = await goldenShz("cutlist", [], (o) => o.op !== "set_hidden" && !(o.op === "copy" && (o as unknown as { xform: { linear: number[][] } }).xform.linear[0][0] < 0));
  await openShz(page, shz, 9, "bookshelf.shz");
  await setUnits(page, "mm");
  await page.getByRole("button", { name: "Front", exact: true }).click();
  await expect(page.locator("main.vp")).toHaveAttribute("data-projection", "parallel");
  await sheetsMode(page);
  await page.getByRole("button", { name: "Add a sheet", exact: true }).first().click();
  await expect.poll(async () => (await render(page))?.size[0]).toBeCloseTo(0.297, 9);
  const place = async (shows: string, a: P2, b: P2) => {
    await page.locator('.tool[data-sheet-tool="viewport"]').click();
    await page.getByRole("combobox", { name: "Shows" }).selectOption(shows);
    await drag(page, a, b);
  };
  const factors = async () => (await render(page))?.viewports.map((v) => Math.round(1 / v.factor));
  const scale = page.getByTestId("item-props").getByRole("combobox", { name: "Scale" });

  // 72 in (1,829 mm) in 170 mm of paper: 1:12 fits, and a metric view takes 1:20.
  await place("std:front", [0.02, 0.015], [0.12, 0.185]);
  await expect(hint(page)).toContainText("Viewport: Front at 1:20");
  // The status line can change before the sheet is laid out again.
  await expect.poll(async () => texts(await render(page))).toContain("FRONT ELEVATION 1:20");
  await expect(scale).toHaveValue("1:20");
  await expect(scale.locator("optgroup").first().locator("option")).toHaveText(["1:1", "1:2", "1:5", "1:10", "1:20", "1:50"]);
  // The title block and an export say it too.
  expect(texts(await render(page))).toContain("1:20");
  const download = page.waitForEvent("download");
  await page.locator('[data-testid="sheet-export"]').getByRole("button", { name: "SVG", exact: true }).click();
  const svg = readFileSync(await (await download).path(), "utf8");
  for (const t of ["FRONT ELEVATION 1:20", "1:20"]) expect(svg).toContain(`>${t}<`);
  await scale.selectOption("1:10");
  await expect.poll(factors).toEqual([10]);

  // Inches: the view keeps 1:10, and a new view and Fit scale pick from the inch scales.
  await setUnits(page, "frac-in");
  await expect(scale).toHaveValue("1:10");
  expect(await factors()).toEqual([10]);
  await expect(scale.locator("optgroup").first().locator("option")).toHaveText(["1:1", "1:2", "1:4", "1:8", "1:12", "1:16", "1:24", "1:48"]);
  await page.getByRole("button", { name: "Fit scale" }).click();
  await expect.poll(factors).toEqual([12]);
  await place("std:front", [0.14, 0.015], [0.24, 0.185]);
  await expect.poll(factors).toEqual([12, 12]);

  // Metric again: both keep 1:12 until Fit scale or Use 3D view is pressed.
  await setUnits(page, "cm");
  await expect(scale).toHaveValue("1:12");
  expect(await factors()).toEqual([12, 12]);
  await page.getByRole("button", { name: "Fit scale" }).click();
  await expect.poll(factors).toEqual([12, 20]);
  expect(texts(await render(page))).toEqual(expect.arrayContaining(["FRONT ELEVATION 1:12", "FRONT ELEVATION 1:20"]));
  await scale.selectOption("1:50");
  await expect.poll(factors).toEqual([12, 50]);
  await setUnits(page, "m");
  await expect(scale).toHaveValue("1:50");
  await page.getByRole("button", { name: "Use 3D view" }).click();
  await expect(hint(page)).toContainText("Viewport shows the 3D view at 1:20");
  await expect.poll(factors).toEqual([12, 20]);
});

test("the sheet golden out as PDF (its dimension strings are text in it), DXF, PNG and print", async ({ page }) => {
  test.setTimeout(90_000);
  await openShz(page, await goldenShz("sheet"), 9, "sheet.shz");
  await sheetsMode(page);
  await expect.poll(async () => (await render(page))?.items.length).toBe(8);
  const exportButton = (kind: string) => page.locator(`[data-testid="sheet-export"] [data-export="${kind}"]`);
  const save = async (kind: string) => {
    const download = page.waitForEvent("download");
    await exportButton(kind).click();
    const d = await download;
    return { name: d.suggestedFilename(), bytes: readFileSync((await d.path())!) };
  };

  // The golden PDF text check: one Letter landscape page, every dimension string as text.
  const pdf = await save("pdf");
  expect(pdf.name).toBe("sheet - Bookshelf.pdf");
  const check = readPdf(new Uint8Array(pdf.bytes));
  expect(check.pages).toBe(1);
  for (const t of ['36"', '72"', '17 1/4"', "FRONT ELEVATION 1:12", "PLAN 1:12", "SECTION A 1:4", "CUT LIST", "Back panel 1/4 ply in a rabbet", "Bookshelf", "1 of 1", "As noted"]) expect(check.text[0]).toContain(t);
  expect(pdf.bytes.toString("latin1")).toContain("/MediaBox [0 0 792 612]");
  writeFileSync("test-results/sheets-golden.pdf", pdf.bytes);

  // DXF: paper inches, text for the dimensions.
  const dxf = (await save("dxf")).bytes.toString("utf8");
  expect(dxf).toContain("$INSUNITS\n 70\n1\n");
  expect(dxf).toContain('\n36"\n');
  expect(dxf).not.toContain("DIMENSION\n");

  // PNG at 150 dpi: 11 x 8.5 in is 1650 x 1275 pixels, and says so.
  const png = (await save("png150")).bytes;
  expect(png.readUInt32BE(16)).toBe(1650);
  expect(png.readUInt32BE(20)).toBe(1275);
  expect(pngDpi(new Uint8Array(png))).toBe(150);
  writeFileSync("test-results/sheets-golden-150dpi.png", png);

  // Print: the sheet alone, at its real size, through the print dialog.
  await page.evaluate(() => {
    const w = window as unknown as { printed?: string[] };
    w.printed = [];
    window.print = () => {
      w.printed!.push(document.querySelector(".print-sheets")?.innerHTML.slice(0, 400) ?? "");
      w.printed!.push(document.querySelector("style[data-print-sheets]")?.textContent ?? "");
    };
  });
  await exportButton("print").click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { printed: string[] }).printed.length)).toBe(2);
  const printed = await page.evaluate(() => (window as unknown as { printed: string[] }).printed);
  expect(printed[0]).toContain('width="11in" height="8.5in"');
  expect(printed[1]).toContain("@page { size: 11in 8.5in; margin: 0 }");
});

// The 2026-10-12 verifier: widening the cabinet from 30 to 36 in left the sheet saying 30",
// its dimension line 3 3/4 in beside a 4 1/2 in outline. A dimension placed on a solid's
// corners now follows the solid; and a click on a dimension (no drag) only selects it.
test("a dimension on the model follows it when the model changes; a click on it only selects", async ({ page }) => {
  test.setTimeout(120_000);
  await ready(page);
  await box(page, "30,12", "36");
  await sheetsMode(page);
  await page.getByRole("button", { name: "Add a sheet", exact: true }).first().click();
  await page.getByRole("combobox", { name: "Shows" }).selectOption("std:front");
  await drag(page, [0.75 * IN, 0.625 * IN], [7.75 * IN, 7.625 * IN]);
  await expect(hint(page)).toContainText("Viewport: Front");
  // The status line can change before the sheet is laid out again.
  await expect.poll(async () => (await render(page))?.viewports.length).toBe(1);
  const v = (await render(page))!.viewports[0];
  const f = v.factor;
  // The overall width, corner to corner.
  await page.locator('.tool[data-sheet-tool="dimension"]').click();
  await page.getByRole("radio", { name: "Horizontal", exact: true }).click();
  for (const m of [[0, 0, 0], [30, 0, 0]] as V3[]) {
    const c = await modelClient(page, v, m.map((x) => x * IN) as V3);
    await page.mouse.move(c[0] + 2, c[1] - 2, { steps: 3 });
    await expect(page.locator(".sh-snap")).toBeAttached();
    await page.mouse.click(c[0] + 2, c[1] - 2);
  }
  await expect(hint(page)).toContainText("where the dimension line goes");
  const below = await client(page, [v.rect[0] + v.rect[2] / 2, v.rect[1] + v.rect[3] - 0.2 * IN]);
  await page.mouse.click(below[0], below[1]);
  await expect(hint(page)).toContainText("follows it when the model changes");
  // The sheet is laid out again a moment after Sheets mode comes back: until then, none.
  const dims = async () => ((await render(page))?.items ?? []).filter((i) => i.kind === "dimension");
  await expect.poll(async () => (await dims()).map((i) => i.text)).toEqual(['30"']);

  // Select it with a click on its text, and click it again: nothing changes.
  await page.locator('.tool[data-sheet-tool="select"]').click();
  const d0 = (await dims())[0];
  // Lane 12c: inside the dimension's box but on none of its lines or text, a click picks the
  // viewport it sits on (the box used to steal it).
  const vpItem = (await render(page))!.items.find((i) => i.kind === "viewport")!;
  const inBox = await client(page, [d0.bounds[0] + d0.bounds[2] / 2, d0.bounds[1] + 0.02 * IN]);
  await page.mouse.click(inBox[0], inBox[1]);
  expect(await selection(page)).toEqual([vpItem.id]);
  const onText = await client(page, onTextOf((await render(page))!, d0));
  await page.mouse.click(onText[0], onText[1]);
  expect(await selection(page)).toEqual([d0.id]);
  await expect(page.getByTestId("dim-follows")).toContainText("follows the model when you change it");
  const before = JSON.stringify(await render(page));
  const nearEnd = await client(page, [d0.bounds[0] + 0.03 * IN, d0.bounds[1] + d0.bounds[3] / 2]);
  await page.mouse.click(nearEnd[0], nearEnd[1]);
  await page.mouse.click(onText[0], onText[1]);
  await expect(hint(page)).not.toContainText("Dimension changed");
  expect(JSON.stringify(await render(page))).toBe(before);

  // Back in the model, pull the right side out 6 in.
  await page.locator('.sheet-tabs .mode-switch [data-mode="model"]').click();
  await expect(page.locator("main.vp")).toBeVisible();
  // The Right view looks straight at that face (+X), so the click lands on it.
  await page.getByRole("button", { name: "Right", exact: true }).click();
  await page.keyboard.press("p");
  await clickAt(page, [30, 6, 18], "on-face");
  await expect(hint(page)).toContainText("Pushing face");
  await type(page, "6");
  await expect(hint(page)).toContainText("Pulled 6 in");
  const solid = await page.evaluate(() => (window as unknown as { __sawhorse: { solids(): { max: V3 }[] } }).__sawhorse.solids());
  expect(solid[0].max[0] / IN).toBeCloseTo(36, 9);

  // The sheet says 36", and its ends are 4 1/2 in apart at 1:8 (factor f), on the new corner.
  await sheetsMode(page);
  await expect.poll(async () => (await dims()).map((i) => i.text)).toEqual(['36"']);
  const d1 = (await dims())[0];
  expect(d1.detached).toBeUndefined();
  const [a, b] = d1.points!;
  expect(b[0] / IN).toBeCloseTo(36, 9);
  expect(((b[0] - a[0]) * f) / IN).toBeCloseTo(36 * f, 9);
  expect(d1.bounds[2]).toBeGreaterThan(36 * IN * f - 1e-9);
  await page.screenshot({ path: "test-results/sheets-dimension-follows.png" });
});

test("a 20 mm board's thickness on a sheet saved at 1:8 has its arrows outside and its number past the end (#197)", async ({ page }) => {
  test.setTimeout(60_000);
  const shz = await buildShz((apply) => {
    apply({ op: "add_rectangle", sketch: 1, x: 0, y: 0, w: 0.6, h: 0.02 });
    apply({ op: "extrude", sketch: 1, region: 1, distance: 0.3 });
    apply({
      op: "add_sheet",
      setup: { name: "Board", paper: { kind: "a4" }, landscape: true, margins: [0.0127, 0.0127, 0.0127, 0.0127], units: "millimetres", grid: 0.005, format: { kind: "millimetres", places: 0 }, title: { title: "Board" } },
    });
    apply({ op: "add_sheet_item", sheet: 1, item: { kind: "viewport", rect: [0.03, 0.03, 0.12, 0.05], source: { from: "standard", view: "top" }, scale: { kind: "ratio", paper: 1, model: 8 } } });
    const dim = (d: string, points: V3[], offset: number) => apply({ op: "add_sheet_item", sheet: 1, item: { kind: "dimension", viewport: 1, dim: d, points, offset, style: "arrows" } });
    dim("horizontal", [[0, 0, 0], [0.6, 0, 0]], -0.01);
    dim("vertical", [[0.6, 0, 0], [0.6, 0.02, 0]], 0.01);
  });
  await openShz(page, shz, 1, "board.shz");
  await sheetsMode(page);
  await expect.poll(async () => (await render(page))?.items.length).toBe(3);
  const r = (await render(page))!;
  const [, long, short] = r.items;
  expect(short.text).toBe("20 mm");
  const drawn = (it: Item) => r.prims.slice(it.prims[0], it.prims[1]);
  // An arrowhead's first corner is its tip; the middle of the other two is behind it.
  const heads = (it: Item, k: 0 | 1) => drawn(it).filter((p) => p.p === "fill").map((p) => ({ tip: p.rings![0][0][k], tail: (p.rings![0][1][k] + p.rings![0][2][k]) / 2 }));
  // 600 mm is 75 mm of paper: the arrows are between its ends, pointing out.
  const [l0, l1] = heads(long, 0).sort((a, b) => a.tip - b.tip);
  expect(l0.tail).toBeGreaterThan(l0.tip);
  expect(l1.tail).toBeLessThan(l1.tip);
  // 20 mm is 2.5 mm of paper: the arrows are outside, pointing in, and the number starts past
  // the top end (paper y runs down).
  const [top, bottom] = heads(short, 1).sort((a, b) => a.tip - b.tip);
  expect(bottom.tip - top.tip).toBeCloseTo(0.0025, 9);
  expect(top.tail).toBeLessThan(top.tip);
  expect(bottom.tail).toBeGreaterThan(bottom.tip);
  const number = drawn(short).find((p) => p.p === "text")!;
  expect(short.bounds[1]).toBeLessThan(number.at![1]);
  expect(number.at![1]).toBeLessThan(top.tip - 0.0016);
  // The number is picked where it is now drawn, once the canvas has its place on the page.
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__sawhorse.sheet.toClient([0, 0]))).not.toBeNull();
  const at = await client(page, [number.at![0] - 0.4 * number.size!, number.at![1]]);
  await page.mouse.click(at[0], at[1]);
  expect(await selection(page)).toEqual([short.id]);
  await page.screenshot({ path: "test-results/sheets-short-dimension.png" });
});

test("the number of a 20 mm side goes past the end away from the bay's number, and back when the bay's is stood off (#197)", async ({ page }) => {
  test.setTimeout(60_000);
  const shz = await buildShz((apply) => {
    apply({ op: "add_rectangle", sketch: 1, x: 0, y: 0, w: 0.18, h: 0.1 });
    apply({ op: "extrude", sketch: 1, region: 1, distance: 0.3 });
    apply({
      op: "add_sheet",
      setup: { name: "Bay", paper: { kind: "a4" }, landscape: true, margins: [0.0127, 0.0127, 0.0127, 0.0127], units: "millimetres", grid: 0.005, format: { kind: "millimetres", places: 0 }, title: { title: "Bay" } },
    });
    apply({ op: "add_sheet_item", sheet: 1, item: { kind: "viewport", rect: [0.03, 0.03, 0.12, 0.05], source: { from: "standard", view: "top" }, scale: { kind: "ratio", paper: 1, model: 8 } } });
    const dim = (from: number, to: number) => apply({ op: "add_sheet_item", sheet: 1, item: { kind: "dimension", viewport: 1, dim: "horizontal", points: [[from, 0, 0], [to, 0, 0]], offset: -0.01, style: "arrows" } });
    dim(0, 0.02);
    dim(0.02, 0.18);
  });
  await openShz(page, shz, 1, "bay.shz");
  await sheetsMode(page);
  await expect.poll(async () => (await render(page))?.items.length).toBe(3);
  // Where the two numbers are, and the corner the side and the bay share.
  const layout = async () => {
    const r = (await render(page))!;
    const [view] = r.viewports;
    const x = (m: number) => view.rect[0] + view.rect[2] / 2 + (m - view.centre[0]) * view.factor;
    const [side, bay] = r.items.slice(1).map((it) => ({ text: it.text, at: r.prims.slice(it.prims[0], it.prims[1]).find((p) => p.p === "text")!.at! }));
    return { side, bay, left: x(0), shared: x(0.02), right: x(0.18) };
  };
  const before = await layout();
  expect([before.side.text, before.bay.text]).toEqual(["20 mm", "160 mm"]);
  expect(before.side.at[0]).toBeLessThan(before.left - 0.0016);
  expect(before.bay.at[0]).toBeCloseTo((before.shared + before.right) / 2, 9);
  await page.screenshot({ path: "test-results/sheets-short-beside-a-bay.png" });
  // The bay's dimension dragged 10 mm further off: the usual end is free again.
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__sawhorse.sheet.toClient([0, 0]))).not.toBeNull();
  const line: P2 = [before.right - 0.004, before.bay.at[1] + 0.001];
  const [from, to] = [await client(page, line), await client(page, [line[0], line[1] + 0.01])];
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  await page.mouse.move(to[0], to[1], { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await layout()).bay.at[1]).toBeGreaterThan(before.bay.at[1] + 0.005);
  expect((await layout()).side.at[0]).toBeGreaterThan(before.shared + 0.0016);
});

test("a board turned 30 degrees and back draws all four of its lines in a view (#193)", async ({ page }) => {
  test.setTimeout(60_000);
  const [length, width, height] = [14 * IN, 4 * IN, IN];
  const shz = await buildShz((apply) => {
    apply({ op: "add_rectangle", sketch: 1, x: 0, y: 0, w: length, h: width });
    apply({ op: "extrude", sketch: 1, region: 1, distance: height });
    for (const deg of [30, -30]) {
      const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
      apply({ op: "transform", objects: [1], xform: { linear: [[c, -s, 0], [s, c, 0], [0, 0, 1]], translation: [0, 0, 0] } });
    }
  });
  await openShz(page, shz, 1, "turned.shz");
  await sheetsMode(page);
  await page.getByRole("button", { name: "Add a sheet", exact: true }).first().click();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__sawhorse.sheet.tool())).toBe("viewport");
  await page.getByRole("combobox", { name: "Shows" }).selectOption("std:back");
  await drag(page, [0.75 * IN, 0.75 * IN], [8.75 * IN, 3.75 * IN]);
  await expect(hint(page)).toContainText("Viewport: Back at");
  // The status line can change before the sheet is laid out again.
  await expect.poll(async () => (await render(page))?.viewports.length).toBe(1);
  const r = (await render(page))!;
  const view = r.items.find((i) => i.kind === "viewport")!;
  // The lines in the view's frame (its caption has a line of its own, under it).
  const [x, y, w, h] = r.viewports[0].rect;
  const inside = (p: P2) => p[0] > x && p[0] < x + w && p[1] > y && p[1] < y + h;
  const lines = (r.prims.slice(view.prims[0], view.prims[1]).filter((p) => p.p === "line") as unknown as { a: P2; b: P2 }[]).filter((l) => inside(l.a) && inside(l.b));
  const size = (l: { a: P2; b: P2 }) => Math.hypot(l.a[0] - l.b[0], l.a[1] - l.b[1]) / r.viewports[0].factor;
  // The board's back: its length twice and its height twice.
  expect(lines.map(size).sort((a, b) => a - b)).toEqual([height, height, length, length].map((x) => expect.closeTo(x, 6)));
  // They meet at the four corners.
  const corners = lines.flatMap((l) => [l.a, l.b]).map((p) => p.map((x) => x.toFixed(6)).join());
  expect(new Set(corners).size).toBe(4);
});

test("a perspective view from inside a cut room is drawn on a sheet, its cut faces filled (#214)", async ({ page }) => {
  test.setTimeout(90_000);
  type Fill = { p: string; rings?: P2[][] };
  // Four walls cut level at 1.2 m, and a scene looking over the cut from inside them: the wall
  // behind the eye is cut too. The sheet's one view is the front.
  const shz = await buildShz((apply) => {
    apply({ op: "add_rectangle", sketch: 1, x: 0, y: 0, w: 4, h: 3 });
    apply({ op: "add_rectangle", sketch: 1, x: 0.15, y: 0.15, w: 3.7, h: 2.7 });
    apply({ op: "extrude", sketch: 1, region: 1, distance: 2.4 });
    apply({ op: "add_section", origin: [2, 1.5, 1.2], normal: [0, 0, -1] });
    apply({ op: "add_scene", scene: { name: "Inside", eye: [1, 0.8, 1.6], target: [3.5, 2.2, 1.2], up: [0, 0, 1], fov: 60, parallel: false, sections: { active: [1] } } });
    apply({ op: "add_sheet", setup: { name: "Room", paper: { kind: "letter" }, landscape: true, margins: [0.0127, 0.0127, 0.0127, 0.0127], units: "inches", grid: 0.003175, format: { kind: "fraction", den: 16 } } });
    apply({ op: "add_sheet_item", sheet: 1, item: { kind: "viewport", rect: [0.03, 0.03, 0.18, 0.13], source: { from: "standard", view: "front" }, scale: { kind: "nts" } } });
  });
  const restarted = () => page.evaluate(() => (window as unknown as { __sawhorse: { lastRestart?: object } }).__sawhorse.lastRestart ?? null);
  const fills = async () => ((await render(page))?.prims as Fill[] | undefined)?.filter((p) => p.p === "fill").map((p) => p.rings!.length);
  await openShz(page, shz, 1, "room.shz");
  await page.locator(".scenes").getByRole("tab", { name: "Inside" }).click();
  await expect(hint(page)).toContainText("Scene 'Inside'");
  await sheetsMode(page);
  await expect.poll(fills).toEqual([]);
  // The front view takes the 3D view's camera: one cut face, its hole open.
  const c = await client(page, [0.12, 0.095]);
  await page.mouse.click(c[0], c[1]);
  await expect.poll(() => selection(page)).toEqual([1]);
  await page.getByRole("button", { name: "Use 3D view" }).click();
  await expect(hint(page)).toContainText("Viewport shows the 3D view (perspective: not to scale)");
  await expect.poll(fills).toEqual([2]);
  await page.screenshot({ path: "test-results/sheets-214.png" });
  // The same from the scene, on the same sheet.
  await page.getByRole("combobox", { name: "Shows" }).selectOption("scene:Inside");
  await expect.poll(async () => (await render(page))?.viewports.length).toBe(1);
  await expect.poll(fills).toEqual([2]);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect.poll(fills).toEqual([]);
  expect(await restarted()).toBeNull();
});

test("a perspective view from inside a room fits what the camera sees, from the 3D view and from a scene (#216)", async ({ page }) => {
  test.setTimeout(90_000);
  // Four walls round the eye: their edges run past it on both sides. The far wall's corners are
  // in the picture of the scene's camera.
  const shz = await buildShz((apply) => {
    apply({ op: "add_rectangle", sketch: 1, x: 0, y: 0, w: 4, h: 3 });
    apply({ op: "add_rectangle", sketch: 1, x: 0.2, y: 0.2, w: 3.6, h: 2.6 });
    apply({ op: "extrude", sketch: 1, region: 1, distance: 2.4 });
    apply({ op: "add_scene", scene: { name: "Inside", eye: [1, 1.5, 1.2], target: [3.8, 1.5, 1.2], up: [0, 0, 1], fov: 60, parallel: false } });
    apply({ op: "add_sheet", setup: { name: "Room", paper: { kind: "letter" }, landscape: true, margins: [0.0127, 0.0127, 0.0127, 0.0127], units: "inches", grid: 0.003175, format: { kind: "fraction", den: 16 } } });
    apply({ op: "add_sheet_item", sheet: 1, item: { kind: "viewport", rect: [0.03, 0.03, 0.18, 0.13], source: { from: "standard", view: "top" }, scale: { kind: "nts" } } });
  });
  // How wide the far wall is on the paper, in millimetres (null: not a view along red).
  const farWall = async () => {
    const v = (await render(page))?.viewports[0];
    return v && v.frame.up[2] > 0.99 ? 2.6 * v.factor * 1000 : null;
  };
  await openShz(page, shz, 1, "room.shz");
  await page.locator(".scenes").getByRole("tab", { name: "Inside" }).click();
  await expect(hint(page)).toContainText("Scene 'Inside'");
  await sheetsMode(page);
  await expect.poll(async () => (await render(page))?.viewports.length).toBe(1);
  expect(await farWall()).toBeNull();
  const c = await client(page, [0.12, 0.095]);
  await page.mouse.click(c[0], c[1]);
  await expect.poll(() => selection(page)).toEqual([1]);
  await page.getByRole("button", { name: "Use 3D view" }).click();
  // 130 mm of frame, 92% of it for the 3.23 m the camera sees of that wall's plane.
  const want = (2.6 * 0.92 * 130) / (2 * 2.8 * Math.tan(Math.PI / 6));
  await expect.poll(farWall).toBeCloseTo(want, 3);
  await page.getByRole("combobox", { name: "Shows" }).selectOption("scene:Inside");
  await expect(page.getByRole("combobox", { name: "Shows" })).toHaveValue("scene:Inside");
  await expect.poll(farWall).toBeCloseTo(want, 3);
});

test("a sheet view of a scene saved before there was a section plane is not cut by one placed later (#226)", async ({ page }) => {
  test.setTimeout(90_000);
  const shz = await buildShz((apply) => {
    apply({ op: "add_rectangle", sketch: 1, x: 0, y: 0, w: 12 * IN, h: 12 * IN });
    apply({ op: "extrude", sketch: 1, region: 1, distance: 6 * IN });
    apply({ op: "add_sheet", setup: { name: "Box", paper: { kind: "letter" }, landscape: true, margins: [0.0127, 0.0127, 0.0127, 0.0127], units: "inches", grid: 0.003175, format: { kind: "fraction", den: 16 } } });
    apply({ op: "add_sheet_item", sheet: 1, item: { kind: "viewport", rect: [0.03, 0.03, 0.18, 0.13], source: { from: "standard", view: "front" }, scale: { kind: "nts" } } });
  });
  const fills = async () => ((await render(page))?.prims as { p: string }[] | undefined)?.filter((p) => p.p === "fill").length;
  await openShz(page, shz, 1, "box.shz");
  await page.getByRole("button", { name: "Iso", exact: true }).click();
  await page.keyboard.press("Shift+Z");
  await page.locator(".scenes").getByRole("button", { name: "Add a scene from the current view" }).click();
  await expect(hint(page)).toContainText("Saved scene 'Scene 1'");
  await page.getByRole("button", { name: "Tools" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Section Plane" }).click();
  await hover(page, [6, 6, 6], "on-face");
  await page.keyboard.press("ArrowRight");
  await expect(hint(page)).toContainText("locked square to red");
  const [x, y] = await at(page, [6, 6, 6], 1, -1);
  await page.mouse.click(x, y);
  await expect(hint(page)).toContainText("Section plane placed");
  await page.keyboard.press(" ");

  await sheetsMode(page);
  const c = await client(page, [0.12, 0.095]);
  await page.mouse.click(c[0], c[1]);
  await expect.poll(() => selection(page)).toEqual([1]);
  // The 3D view as it is now is cut; the scene is not; and back.
  await page.getByRole("button", { name: "Use 3D view" }).click();
  await expect.poll(fills).toBe(1);
  await page.getByRole("combobox", { name: "Shows" }).selectOption("scene:Scene 1");
  await expect.poll(fills).toBe(0);
  await page.keyboard.press("Control+z");
  await expect.poll(fills).toBe(1);
});

test("a sketch on its own draws its lines in a view, to scale (#207)", async ({ page }) => {
  test.setTimeout(60_000);
  const [width, depth] = [30 * IN, 16 * IN];
  const shz = await buildShz((apply) => apply({ op: "add_rectangle", sketch: 1, x: 0, y: 0, w: width, h: depth }));
  await openShz(page, shz, 0, "sketch.shz");
  await sheetsMode(page);
  await page.getByRole("button", { name: "Add a sheet", exact: true }).first().click();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__sawhorse.sheet.toClient([0, 0]))).not.toBeNull();
  // The lengths in the model of the lines a view draws (its caption has a line of its own, under it).
  let placed = 0;
  const place = async (shows: string, name: string, a: P2, b: P2) => {
    await page.locator('.tool[data-sheet-tool="viewport"]').click();
    await page.getByRole("combobox", { name: "Shows" }).selectOption(shows);
    await drag(page, a, b);
    await expect(hint(page)).toContainText(`Viewport: ${name} at 1:8.`);
    // The status line can change before the sheet is laid out again.
    placed++;
    await expect.poll(async () => (await render(page))?.viewports.length).toBe(placed);
    const r = (await render(page))!;
    const v = r.viewports[r.viewports.length - 1];
    const item = r.items.find((i) => i.id === v.id)!;
    const [x, y, w, h] = v.rect;
    const inside = (p: P2) => p[0] > x && p[0] < x + w && p[1] > y && p[1] < y + h;
    const lines = (r.prims.slice(item.prims[0], item.prims[1]).filter((p) => p.p === "line") as unknown as { a: P2; b: P2 }[]).filter((l) => inside(l.a) && inside(l.b));
    return lines.map((l) => Math.hypot(l.a[0] - l.b[0], l.a[1] - l.b[1]) / v.factor).sort((m, n) => m - n);
  };
  const near = (want: number[]) => want.map((x) => expect.closeTo(x, 6));
  expect(await place("std:top", "Top (plan)", [0.75 * IN, 0.75 * IN], [5 * IN, 3.75 * IN])).toEqual(near([depth, depth, width, width]));
  // From the front it is a line: its near and far sides, one over the other.
  expect(await place("std:front", "Front", [0.75 * IN, 4.5 * IN], [5 * IN, 6.5 * IN])).toEqual(near([width, width]));
  // A dimension snaps to the sketch's corners and reads its true width.
  const top = (await render(page))!.viewports[0];
  await page.locator('.tool[data-sheet-tool="dimension"]').click();
  await page.getByRole("radio", { name: "Horizontal", exact: true }).click();
  for (const [m, next] of [[[0, 0, 0], "One more point"], [[width, 0, 0], "where the dimension line goes"]] as [V3, string][]) {
    const c = await modelClient(page, top, m);
    await page.mouse.move(c[0] + 2, c[1] - 2, { steps: 3 });
    await expect(page.locator(".sh-snap")).toBeAttached();
    await page.mouse.click(c[0] + 2, c[1] - 2);
    await expect(hint(page)).toContainText(next);
  }
  const at = await client(page, [top.rect[0] + top.rect[2] / 2, top.rect[1] + top.rect[3] - 0.1 * IN]);
  await page.mouse.click(at[0], at[1]);
  await expect.poll(async () => (await render(page))?.items.filter((i) => i.kind === "dimension").map((i) => i.text)).toEqual(['30"']);
  await page.screenshot({ path: "test-results/sheets-sketch-alone.png" });
});

test("off a Mac a right-drag pans the paper too, and a Ctrl+drag is still the tool's drag (#42)", async ({ page }) => {
  // The platform as it is (Windows here, Linux in CI): nothing is said about it.
  await ready(page);
  test.skip(await page.evaluate(() => /Mac/.test(navigator.platform)), "this one is for Windows and Linux");
  await sheetsMode(page);
  await page.getByRole("button", { name: "Add a sheet", exact: true }).first().click();
  await expect.poll(async () => (await render(page))?.size[0]).toBeCloseTo(11 * IN, 9);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__sawhorse.sheet.tool())).toBe("viewport");
  const mid: P2 = [5.5 * IN, 4.25 * IN];
  const a = await client(page, mid);
  await page.mouse.move(a[0], a[1]);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(a[0] - 60, a[1] + 30, { steps: 4 });
  await page.mouse.move(a[0] - 120, a[1] + 50, { steps: 4 });
  await page.mouse.up({ button: "right" });
  const b = await client(page, mid);
  expect(Math.hypot(b[0] - (a[0] - 120), b[1] - (a[1] + 50))).toBeLessThan(1);
  expect((await render(page))!.viewports).toHaveLength(0);
  // Ctrl held with the left button: the View tool's drag, as before, placing a viewport; the paper stays put.
  await page.keyboard.down("Control");
  await drag(page, [3 * IN, 2 * IN], [6 * IN, 5 * IN]);
  await page.keyboard.up("Control");
  await expect.poll(async () => (await render(page))!.viewports.length).toBe(1);
  const c = await client(page, mid);
  expect(Math.hypot(c[0] - b[0], c[1] - b[1])).toBeLessThan(1e-6);
});

test("a right-drag pans the paper, and on macOS a Control+drag does too; neither places anything", async ({ page }) => {
  // The browser here may not be on a Mac: say it is (the platform is all the app reads).
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "platform", { get: () => "MacIntel" }));
  await ready(page);
  await sheetsMode(page);
  await page.getByRole("button", { name: "Add a sheet", exact: true }).first().click();
  await expect.poll(async () => (await render(page))?.size[0]).toBeCloseTo(11 * IN, 9);
  // The View tool is in hand: a plain drag would place a viewport.
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__sawhorse.sheet.tool())).toBe("viewport");
  const mid: P2 = [5.5 * IN, 4.25 * IN];
  for (const how of ["right", "control"] as const) {
    const a = await client(page, mid);
    const button = how === "right" ? "right" : "left";
    await page.mouse.move(a[0], a[1]);
    if (how === "control") await page.keyboard.down("Control");
    await page.mouse.down({ button });
    await page.mouse.move(a[0] - 60, a[1] + 30, { steps: 4 });
    await page.mouse.move(a[0] - 120, a[1] + 50, { steps: 4 });
    await page.mouse.up({ button });
    if (how === "control") await page.keyboard.up("Control");
    const b = await client(page, mid);
    expect(Math.hypot(b[0] - (a[0] - 120), b[1] - (a[1] + 50)), how).toBeLessThan(1);
    expect((await render(page))!.viewports, how).toHaveLength(0);
  }
});

test("a label's text is typed right after the click that places it, no click in the box (#234)", async ({ page }) => {
  await ready(page);
  await sheetsMode(page);
  await page.getByRole("button", { name: "Add a sheet", exact: true }).first().click();
  await expect.poll(async () => (await render(page))?.size[0]).toBeCloseTo(11 * IN, 9);
  const field = page.getByRole("textbox", { name: "Label text" });
  // What it points at, where the text goes (the same spot: no leader), and how the words are kept.
  const labels: { words: string; tip: P2; at: P2; by: "Enter" | "click" }[] = [
    { words: "Glue this joint", tip: [2 * IN, 6 * IN], at: [4 * IN, 5 * IN], by: "Enter" },
    { words: "Oil finish", tip: [7 * IN, 6 * IN], at: [7 * IN, 6 * IN], by: "Enter" },
    { words: "Sand to 180", tip: [2 * IN, 3 * IN], at: [4 * IN, 2 * IN], by: "click" },
  ];
  for (const [n, l] of labels.entries()) {
    await page.locator('.tool[data-sheet-tool="label"]').click();
    await page.mouse.click(...(await client(page, l.tip)));
    await expect(hint(page)).toContainText("Now click where the text goes");
    await page.mouse.click(...(await client(page, l.at)));
    await expect(field, l.words).toBeFocused();
    await page.keyboard.type(l.words);
    await expect(field).toHaveValue(l.words);
    if (l.by === "Enter") await page.keyboard.press("Enter");
    else await page.mouse.click(...(await client(page, [8 * IN, 4 * IN])));
    await expect(field).toHaveCount(0);
    await expect.poll(async () => (await render(page))!.items.map((i) => i.kind)).toEqual(Array(n + 1).fill("label"));
    expect(texts(await render(page))).toContain(l.words);
  }
});

test("Escape in a sheet tab's menu closes only the menu; the next one clears the selection (#213)", async ({ page }) => {
  await openShz(page, await goldenShz("sheet"), 9, "sheet.shz");
  await sheetsMode(page);
  await expect.poll(async () => (await render(page))?.items.length).toBe(8);
  await page.keyboard.press("Control+a");
  await expect.poll(async () => (await selection(page)).length).toBe(8);
  const menu = page.getByRole("menu", { name: "Sheet", exact: true });
  await page.locator('.sheet-tabs [role="tab"][data-sheet="Bookshelf"]').click({ button: "right" });
  await expect(menu).toBeVisible();
  // Heard by a listener after the menu's: only a key the menu let through.
  const keys = await page.evaluateHandle(() => {
    const seen: string[] = [];
    window.addEventListener("keydown", (e) => seen.push(e.key));
    return seen;
  });
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  expect(await keys.jsonValue()).toEqual([]);
  expect(await selection(page)).toHaveLength(8);
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await selection(page)).length).toBe(0);
  expect(await keys.jsonValue()).toEqual(["Escape"]);
});

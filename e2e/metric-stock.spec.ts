import { expect, test, type Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { answerUnsaved, box, IN, setUnits } from "./helpers";

// #58 (ADR-0014): a new document takes the built-in stock set of the units in force when it
// is made: metric (2400 x 1200 sheets, 19 mm boards, kerf and joint loss 3 mm) in mm, cm and
// m; inch (4 x 8 sheets, 4/4 boards, kerf 1/8 in) in the inch systems. A units change on an
// untouched document makes it again in the new set, with nothing to undo and nothing to save;
// after an edit, or on an opened file, it changes nothing. A file gives what it stores: one
// with no stock block is the inch set, whatever its units.
const requireKernel = !!process.env.REQUIRE_KERNEL;

interface Settings {
  kerf: number;
  trim: number;
  jointLoss?: number;
}
interface Nest {
  settings: Settings;
  library: { stocks: { name: string }[] };
  pieces: { stock: string; kind: string }[];
}

async function loaded(page: Page) {
  const vp = page.locator("main.vp");
  await expect(vp).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  if (!requireKernel && (await vp.getAttribute("data-kernel")) === "missing") test.skip(true, "kernel WASM not built");
  await expect(vp).toHaveAttribute("data-kernel", "ready");
  return vp;
}

async function start(page: Page, url = "/?io=basic&autosave=0") {
  await page.goto(url);
  return loaded(page);
}

/** The nesting after every queued edit (the units change's remake included) has run. */
async function nest(page: Page): Promise<Nest> {
  return page.evaluate(async () => (await (window as unknown as { __sawhorse: { nest(): Promise<unknown> } }).__sawhorse.nest()) as never);
}

const hud = (page: Page) => page.locator(".vp .hud");

async function menu(page: Page, top: string, item: string) {
  await page.getByRole("button", { name: top, exact: true }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}

async function pick(page: Page, name: string, buffer: Buffer) {
  await page.getByTestId("file-input").setInputFiles({ name, mimeType: "application/octet-stream", buffer });
}

async function download(page: Page, action: () => Promise<void>) {
  const [d] = await Promise.all([page.waitForEvent("download"), action()]);
  return readFileSync(await d.path());
}

/** The Cut list pane's Nesting section, opened. */
async function nesting(page: Page) {
  await page.getByRole("tab", { name: "Cut list" }).click();
  await expect(page.locator(".cutlist table")).toBeVisible();
  const section = page.getByTestId("nesting");
  if (!(await section.isVisible())) await page.getByRole("button", { name: "Nesting ›" }).click();
  await expect(section.locator(".nest-body")).toHaveAttribute("aria-busy", "false");
  return section;
}

/** A `.shz` with no stock block, made by the WASM kernel the app runs, in `units`. */
async function plainShz(units: string): Promise<Buffer> {
  const pkg = path.join("src", "wasm", "pkg");
  test.skip(!existsSync(path.join(pkg, "sawhorse_wasm.js")), "kernel WASM not built");
  type Doc = { apply_op(op: string): string; save_shz(u: string, t: Uint8Array): Uint8Array; free(): void };
  const mod = (await import(pathToFileURL(path.resolve(pkg, "sawhorse_wasm.js")).href)) as { initSync(o: { module: Buffer }): void; document_new(): Doc };
  mod.initSync({ module: readFileSync(path.join(pkg, "sawhorse_wasm_bg.wasm")) });
  const doc = mod.document_new();
  const drawn = JSON.parse(doc.apply_op(JSON.stringify({ op: "draw", target: { on: "plane", origin: [0, 0, 0], normal: [0, 0, 1] }, points: [[0, 0, 0], [0.6, 0, 0], [0.6, 0.285, 0], [0, 0.285, 0]], closed: true }))) as { sketch: number; inside: number };
  doc.apply_op(JSON.stringify({ op: "extrude", sketch: drawn.sketch, region: drawn.inside, distance: 0.019 }));
  const shz = doc.save_shz(units, new Uint8Array());
  doc.free();
  return Buffer.from(shz);
}

test("a cold open, mm, a board: kerf 3 mm and a 19 mm board 2400 long; saved, closed and opened again the same", async ({ page }) => {
  test.setTimeout(90_000);
  const vp = await start(page);
  expect((await nest(page)).settings.kerf).toBe(IN / 8);
  await setUnits(page, "mm");
  // Untouched, so made again in the metric set: nothing to undo, nothing to save.
  await expect.poll(async () => (await nest(page)).settings.kerf).toBe(0.003);
  await expect(hud(page)).toContainText("undo 0 · redo 0");
  await expect(page).toHaveTitle("Untitled - Sawhorse");
  const n0 = await nest(page);
  expect(n0.settings.jointLoss).toBe(0.003);
  expect(n0.library.stocks).toHaveLength(26);
  // A board 285 x 600 mm, 19 mm thick.
  await box(page, "285,600", "19");
  await expect(vp).toHaveAttribute("data-objects", "1");
  const section = await nesting(page);
  await expect(section.getByLabel("Kerf", { exact: true })).toHaveValue("3 mm");
  await expect(section.getByLabel("Joint loss")).toHaveValue("3 mm");
  const n = await nest(page);
  expect(n.pieces.map((p) => p.stock)).toEqual(["19 x 285 x 2400"]);
  await expect(section).toContainText("19 x 285 x 2400");
  const hash = await vp.getAttribute("data-hash");
  const saved = await download(page, () => page.keyboard.press("Control+s"));
  await expect(page).toHaveTitle("Untitled - Sawhorse");
  await menu(page, "File", "Close");
  await expect(vp).toHaveAttribute("data-objects", "0");
  // Closed in mm: the new untitled document is metric too.
  expect((await nest(page)).settings.kerf).toBe(0.003);
  await pick(page, "board.shz", saved);
  await expect(vp).toHaveAttribute("data-objects", "1");
  await expect(vp).toHaveAttribute("data-hash", hash!);
  await expect(page).toHaveTitle("board - Sawhorse");
  expect((await nest(page)).pieces.map((p) => p.stock)).toEqual(["19 x 285 x 2400"]);
  // An opened file keeps what it stores whatever the units do.
  await setUnits(page, "frac-in");
  expect((await nest(page)).settings.kerf).toBe(0.003);
  await expect(vp).toHaveAttribute("data-hash", hash!);
});

test("a mm file with no stock block reads kerf 3.18 mm; Built-in stock puts back the metric set, one Undo the file's", async ({ page }) => {
  test.setTimeout(90_000);
  const shz = await plainShz("mm");
  const vp = await start(page);
  await pick(page, "plain.shz", shz);
  await expect(vp).toHaveAttribute("data-objects", "1");
  await expect(page.locator(".vcb button.units")).toHaveText("mm");
  const hash = await vp.getAttribute("data-hash");
  const section = await nesting(page);
  const kerf = section.getByLabel("Kerf", { exact: true });
  // The inch set, as the file stores nothing: 1/8 in, written in mm.
  await expect(kerf).toHaveValue("3.18 mm");
  expect((await nest(page)).settings.kerf).toBe(IN / 8);
  await section.getByRole("button", { name: "Stock…" }).click();
  const dlg = page.getByRole("dialog", { name: "Stock" });
  await dlg.getByRole("button", { name: "Built-in stock" }).click();
  await expect(page.locator("#hint")).toContainText("Stock back to the built-in sheets and boards: kerf 3 mm, no trim, joint loss 3 mm, minimum strip auto, table saw.");
  await dlg.getByRole("button", { name: "Done" }).click();
  await expect(kerf).toHaveValue("3 mm");
  await expect(hud(page)).toContainText("undo 1");
  await expect(page).toHaveTitle("• plain - Sawhorse");
  expect((await nest(page)).pieces.map((p) => p.stock)).toEqual(["19 x 285 x 2400"]);
  await page.keyboard.press("Control+z");
  await expect(kerf).toHaveValue("3.18 mm");
  await expect(hud(page)).toContainText("undo 0");
  await expect(vp).toHaveAttribute("data-hash", hash!);
});

test("a units change after one edit changes nothing; File > New then takes the units in force", async ({ page }) => {
  test.setTimeout(90_000);
  const vp = await start(page);
  await box(page, "12,12", "6");
  await expect(vp).toHaveAttribute("data-objects", "1");
  const hash = await vp.getAttribute("data-hash");
  await setUnits(page, "mm");
  expect((await nest(page)).settings.kerf).toBe(IN / 8);
  await expect(vp).toHaveAttribute("data-hash", hash!);
  await expect(hud(page)).toContainText("undo 2");
  // Undone back to the ground sketch alone: still not untouched (there is a redo).
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(vp).toHaveAttribute("data-objects", "0");
  await setUnits(page, "cm");
  await setUnits(page, "frac-in");
  await setUnits(page, "m");
  expect((await nest(page)).settings.kerf).toBe(IN / 8);
  await expect(hud(page)).toContainText("redo 2");
  // File > New in metres: the metric set.
  await menu(page, "File", "New");
  await answerUnsaved(page, "Discard Changes");
  await expect(hud(page)).toContainText("undo 0 · redo 0");
  await expect.poll(async () => (await nest(page)).settings.kerf).toBe(0.003);
  // And back to inches on the new, untouched document: the inch set again, with the plain
  // new document's hash.
  await setUnits(page, "ft-in");
  await expect.poll(async () => (await nest(page)).settings.kerf).toBe(IN / 8);
  expect("jointLoss" in (await nest(page)).settings).toBe(false);
  await expect(hud(page)).toContainText("undo 0 · redo 0");
});

test("File > New after opening a metric file is metric; opening one in inches leaves the file's stock", async ({ page }) => {
  test.setTimeout(90_000);
  // A metric file: made in mm, a board drawn, saved.
  const vp = await start(page);
  await setUnits(page, "mm");
  await box(page, "285,600", "19");
  await expect(vp).toHaveAttribute("data-objects", "1");
  const saved = await download(page, () => page.keyboard.press("Control+s"));
  // Next start in inches: the file opens as it was saved, metric, and its units (mm) with it.
  await setUnits(page, "frac-in");
  await menu(page, "File", "New");
  await expect(vp).toHaveAttribute("data-objects", "0");
  expect((await nest(page)).settings.kerf).toBe(IN / 8);
  await pick(page, "metric.shz", saved);
  await expect(vp).toHaveAttribute("data-objects", "1");
  await expect(page.locator(".vcb button.units")).toHaveText("mm");
  expect((await nest(page)).settings.kerf).toBe(0.003);
  await menu(page, "File", "New");
  await expect(vp).toHaveAttribute("data-objects", "0");
  await expect(hud(page)).toContainText("undo 0 · redo 0");
  const n = await nest(page);
  expect(n.settings.kerf).toBe(0.003);
  expect(n.library.stocks[0].name).toBe("2400 x 1200 ply, 18");
});

test("an untouched metric document is not offered back as unsaved work after a reload", async ({ page }) => {
  test.setTimeout(90_000);
  await start(page, "/?io=basic");
  await setUnits(page, "mm");
  await expect.poll(async () => (await nest(page)).settings.kerf).toBe(0.003);
  // Inches and back: two more remakes, none of them an undo step.
  await setUnits(page, "in");
  await expect.poll(async () => (await nest(page)).settings.kerf).toBe(IN / 8);
  await setUnits(page, "mm");
  await expect.poll(async () => (await nest(page)).settings.kerf).toBe(0.003);
  await expect(hud(page)).toContainText("undo 0 · redo 0");
  await expect(page).toHaveTitle("Untitled - Sawhorse");
  // Nothing is kept for this session.
  const keys = () =>
    page.evaluate(
      () =>
        new Promise<string[]>((resolve) => {
          const req = indexedDB.open("sawhorse", 1);
          req.onupgradeneeded = () => req.result.createObjectStore("autosave");
          req.onsuccess = () => {
            const db = req.result;
            const all = db.transaction("autosave", "readonly").objectStore("autosave").getAllKeys();
            all.onsuccess = () => {
              db.close();
              resolve(all.result.map(String));
            };
          };
        }),
    );
  expect(await keys()).toEqual([]);
  await page.reload();
  await loaded(page);
  // Started in mm (the units are kept on this browser): metric from the start, and nothing offered.
  await expect(page.locator(".vcb button.units")).toHaveText("mm");
  expect((await nest(page)).settings.kerf).toBe(0.003);
  await expect(page.locator("#hint")).not.toContainText("Restore unsaved work?");
  await expect(page.getByTestId("hint-offers")).toHaveCount(0);
  await expect(hud(page)).toContainText("undo 0 · redo 0");
  await expect(page).toHaveTitle("Untitled - Sawhorse");
});

/** Before the page loads: the units this browser remembers, and a record of every `init`
 * request the app sends its kernel worker (the stock set it asks for), so a start is seen to
 * make its first document in that set and not to make an inch one first. */
async function remembered(page: Page, units: string) {
  await page.addInitScript((u) => {
    localStorage.setItem("sawhorse.units", u);
    const w = window as unknown as { __inits: string[] };
    w.__inits = [];
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, m: unknown, ...rest: unknown[]) {
      const r = m as { kind?: string; set?: string } | null;
      if (r && r.kind === "init") w.__inits.push(r.set ?? "inch");
      return (post as (...a: unknown[]) => void).call(this, m, ...rest);
    } as typeof Worker.prototype.postMessage;
  }, units);
}
const inits = (page: Page) => page.evaluate(() => (window as unknown as { __inits: string[] }).__inits);

for (const [units, chip, metric] of [
  ["mm", "mm", true],
  ["cm", "cm", true],
  ["m", "m", true],
  ["frac-in", "in", false],
  ["in", "in", false],
  ["ft-in", "ft-in", false],
] as const) {
  test(`a start with ${units} remembered makes its first document in the ${metric ? "metric" : "inch"} set`, async ({ page }) => {
    await remembered(page, units);
    const vp = await start(page);
    await expect(page.locator(".vcb button.units")).toHaveText(chip);
    const n = await nest(page);
    if (metric) {
      expect(n.settings).toEqual({ kerf: 0.003, trim: 0, algorithm: "guillotine", jointLoss: 0.003 });
      expect(n.library.stocks).toHaveLength(26);
    } else {
      expect(n.settings.kerf).toBe(IN / 8);
      expect("jointLoss" in n.settings).toBe(false);
      expect(n.library.stocks[0].name).toBe("4 x 8 sheet, 3/4");
    }
    await expect(hud(page)).toContainText("undo 0 · redo 0");
    await expect(page).toHaveTitle("Untitled - Sawhorse");
    await expect(vp).toHaveAttribute("data-objects", "0");
    // One document, made in that set at once: no inch document first and a remake after.
    expect(await inits(page)).toEqual([metric ? "metric" : "inch"]);
  });
}

test("unsaved inch work of one edit, restored in an app that started metric, is marked unsaved and keeps its stock", async ({ page }) => {
  test.setTimeout(60_000);
  await remembered(page, "mm");
  await start(page, "/?io=basic");
  expect((await nest(page)).settings.kerf).toBe(0.003);
  // The work an inch session left: the ground sketch and one guide, two entries in its log.
  const log = '[{"op":"new_sketch","origin":[0.0,0.0,0.0],"normal":[0.0,0.0,1.0]},{"op":"add_guide","point":[0.0,0.0,0.0],"dir":null}]';
  await page.evaluate(
    (rec) =>
      new Promise<void>((resolve) => {
        const req = indexedDB.open("sawhorse", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("autosave");
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction("autosave", "readwrite");
          tx.objectStore("autosave").clear();
          tx.objectStore("autosave").put(rec.log, "current");
          tx.objectStore("autosave").put({ savedAt: Date.now() - 60_000, solids: 0, steps: 2, bytes: rec.log.length, worth: true, rules: 2 }, "current-meta");
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
        };
      }),
    { log },
  );
  await page.reload();
  await loaded(page);
  const hint = page.locator("#hint");
  await expect(hint).toContainText("Restore unsaved work?");
  await hint.getByRole("button", { name: "Restore" }).click();
  await expect(hint).toContainText("Restored your unsaved work");
  // The restored work is the inch log's own (no stock block), and it is unsaved work.
  expect((await nest(page)).settings.kerf).toBe(IN / 8);
  await expect(page).toHaveTitle("• Untitled - Sawhorse");
  // Untitled again, but restored work, not a new document: a units change keeps it.
  const hash = await page.locator("main.vp").getAttribute("data-hash");
  await setUnits(page, "frac-in");
  await expect(page.locator(".vcb button.units")).toHaveText("in");
  expect((await nest(page)).settings.kerf).toBe(IN / 8);
  await expect(page.locator("main.vp")).toHaveAttribute("data-hash", hash!);
  await expect(page).toHaveTitle("• Untitled - Sawhorse");
});

test("an untouched document saved under a name keeps its stock when the units change", async ({ page }) => {
  test.setTimeout(60_000);
  const vp = await start(page);
  expect((await nest(page)).settings.kerf).toBe(IN / 8);
  await download(page, () => page.keyboard.press("Control+s"));
  await expect(page).toHaveTitle("Untitled - Sawhorse");
  await expect(hud(page)).toContainText("undo 0 · redo 0");
  const hash = await vp.getAttribute("data-hash");
  // Named now, though nothing is drawn and nothing can be undone: a file, not a new document.
  await setUnits(page, "mm");
  await expect(page.locator(".vcb button.units")).toHaveText("mm");
  expect((await nest(page)).settings.kerf).toBe(IN / 8);
  await expect(vp).toHaveAttribute("data-hash", hash!);
});

test("an opened file of an untouched inch document keeps its stock when the units change", async ({ page }) => {
  test.setTimeout(60_000);
  // The file holds only the ground sketch: the same log, and log hash, as a new inch document.
  const pkg = path.join("src", "wasm", "pkg");
  test.skip(!existsSync(path.join(pkg, "sawhorse_wasm.js")), "kernel WASM not built");
  type Doc = { save_shz(u: string, t: Uint8Array): Uint8Array; free(): void };
  const mod = (await import(pathToFileURL(path.resolve(pkg, "sawhorse_wasm.js")).href)) as { initSync(o: { module: Buffer }): void; document_new(): Doc };
  mod.initSync({ module: readFileSync(path.join(pkg, "sawhorse_wasm_bg.wasm")) });
  const doc = mod.document_new();
  const bytes = Buffer.from(doc.save_shz("frac-in", new Uint8Array()));
  doc.free();
  const vp = await start(page);
  const before = await vp.getAttribute("data-hash");
  await pick(page, "blank.shz", bytes);
  await expect(page).toHaveTitle("blank - Sawhorse");
  await expect(hud(page)).toContainText("undo 0 · redo 0");
  await expect(vp).toHaveAttribute("data-hash", before!);
  await setUnits(page, "mm");
  await expect(page.locator(".vcb button.units")).toHaveText("mm");
  expect((await nest(page)).settings.kerf).toBe(IN / 8);
  await expect(page).toHaveTitle("blank - Sawhorse");
});

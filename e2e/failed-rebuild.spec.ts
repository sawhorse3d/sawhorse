import { expect, test, type Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { box, clickAt, point, selectAt, setUnits, solids, type, unsavedDialog } from "./helpers";
import { buildShz } from "./shz";
import { answerSave, bridge, closeWindow, desktopBridge, savedBytes, setBridge } from "./tauri";

// #204, #203: the kernel stopped (a cancelled import here) and the model could not be rebuilt
// from its log. The new, empty document shown in its place kept the name, the file and the
// unsaved mark of the model that was gone: Ctrl+S wrote the empty model over the person's file,
// and the next autosave wrote it over their unsaved work. It is an untitled document now, as
// File > New makes, and the unsaved work is set aside (or, when storage refuses that, left as this
// session's autosave). The rebuild is made to fail by a test
// hook (?kerneltest=1, failNextRebuild): the log it replays ends in a step the kernel refuses.
const requireKernel = !!process.env.REQUIRE_KERNEL;
const MODELS = "/home/maker/models";
const SHELF = `${MODELS}/shelf.shz`;
const OTHER = `${MODELS}/other.shz`;
const NOT_REBUILT = "The kernel stopped (cancelled by you) and the model could not be rebuilt: op ";
const UNCHANGED = "The kernel stopped (cancelled by you) and was restarted from your last step; this did not change the model.";
const REBUILT = "The kernel stopped (cancelled by you) and was restarted from your last step: nothing was lost, and undo works as before.";

type Hook = { kernelTest: { failNextImport(how: string): void; failNextRebuild(): void; busySince(): number | null; restarts(): number }; lastRestart?: { rebuilt: boolean; error: string | null } };
type Held = { __kernel: { hold: string[]; held: { kind: string; send: () => void }[]; worker: Worker | null } };

const hint = (page: Page) => page.locator("#hint");
const report = (page: Page) => page.getByTestId("import-report");
const reminder = (page: Page) => page.getByTestId("hint-offers");
const lastRestart = (page: Page) => page.evaluate(() => (window as unknown as { __sawhorse: Hook }).__sawhorse.lastRestart ?? null);
const failNextRebuild = (page: Page) => page.evaluate(() => (window as unknown as { __sawhorse: Hook }).__sawhorse.kernelTest.failNextRebuild());

async function loaded(page: Page) {
  const vp = page.locator("main.vp");
  await expect(vp).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  if (!requireKernel && (await vp.getAttribute("data-kernel")) === "missing") test.skip(true, "kernel WASM not built");
  await expect(vp).toHaveAttribute("data-kernel", "ready");
  return vp;
}

/** One board, 0.3 x 0.2 x 0.1 m. */
const shelf = () =>
  buildShz((apply) => {
    const { regions } = apply({ op: "add_rectangle", sketch: 1, x: 0, y: 0, w: 0.3, h: 0.2 }) as { regions: number[] };
    apply({ op: "extrude", sketch: 1, region: regions[0], distance: 0.1 });
  });

/** Requests to the kernel's worker of the kinds in `hold` wait until they are let go, so a test
 * can act while the model is being rebuilt for as long as it needs. */
async function holdable(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as Held;
    w.__kernel = { hold: [], held: [], worker: null };
    window.Worker = class extends Worker {
      constructor(url: string | URL, o?: WorkerOptions) {
        super(url, o);
        if (o?.name === "sawhorse-kernel") w.__kernel.worker = this;
      }
      postMessage(m: { kind?: string }, t?: unknown) {
        const send = () => super.postMessage(m, t as Transferable[]);
        if (m?.kind && w.__kernel.hold.includes(m.kind)) w.__kernel.held.push({ kind: m.kind, send });
        else send();
      }
    };
  });
}
const hold = (page: Page, ...kinds: string[]) => page.evaluate((k) => void ((window as unknown as Held).__kernel.hold = k), kinds);
const held = (page: Page) => page.evaluate(() => (window as unknown as Held).__kernel.held.map((h) => h.kind));
/** Let go what is held, and hold nothing more. */
const letGo = (page: Page) =>
  page.evaluate(() => {
    const k = (window as unknown as Held).__kernel;
    k.hold = [];
    for (const h of k.held.splice(0)) h.send();
  });

/** The desktop app (its shell stood in for) with shelf.shz opened from the Open dialog: Ctrl+S
 * writes it in place. */
async function shelfOpen(page: Page, url = "/?kerneltest=1") {
  await desktopBridge(page, "Linux x86_64", { files: { [SHELF]: (await shelf()).toString("base64") }, folders: [MODELS] });
  await holdable(page);
  await page.goto(url);
  const vp = await loaded(page);
  await setBridge(page, { pick: SHELF });
  await page.keyboard.press("Control+o");
  await expect(vp).toHaveAttribute("data-objects", "1");
  await expect(page).toHaveTitle("shelf - Sawhorse");
  return vp;
}

/** An import the kernel is kept working on until its Cancel. */
async function hungImport(page: Page) {
  await page.evaluate(() => (window as unknown as { __sawhorse: Hook }).__sawhorse.kernelTest.failNextImport("hang"));
  await page.getByTestId("file-input").setInputFiles({ name: "box.stl", mimeType: "model/stl", buffer: Buffer.from("never read: cancelled first") });
  await expect(hint(page)).toContainText("Importing box.stl");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __sawhorse: Hook }).__sawhorse.kernelTest.busySince())).not.toBeNull();
}
const cancel = (page: Page) => hint(page).getByRole("button", { name: "Cancel" }).click();

/** An import cancelled, and the model not rebuilt: the empty document is on the screen. */
async function loseModel(page: Page) {
  await hungImport(page);
  await failNextRebuild(page);
  await cancel(page);
  await lost(page);
}
async function lost(page: Page) {
  await expect(hint(page)).toContainText(NOT_REBUILT);
  await expect(page.locator("main.vp")).toHaveAttribute("data-objects", "0");
  expect(await lastRestart(page)).toMatchObject({ rebuilt: false });
}

/** How many solids the last file written holds. */
async function solidsWritten(page: Page): Promise<number> {
  const doc = JSON.parse(strFromU8(unzipSync(await savedBytes(page))["scene.json"])) as { objects?: unknown[]; model?: { objects?: unknown[] } };
  return (doc.objects ?? doc.model?.objects ?? []).length;
}

/** Ctrl+S in an untitled document asks where, and writes there; Ctrl+S again writes that file. */
async function savesAsUntitled(page: Page, dialogs = 1) {
  await setBridge(page, { saveAs: OTHER, saveHold: false });
  await page.keyboard.press("Control+s");
  await expect(hint(page)).toContainText("Saved other.shz");
  const b = await bridge(page);
  expect(b.saves).toHaveLength(dialogs);
  expect(b.saves.at(-1)).toMatchObject({ defaultPath: `${MODELS}/Untitled.shz` });
  await expect(page).toHaveTitle("other - Sawhorse");
}

/** A 5 x 5 in rectangle on the ground beside the board: one step. */
async function rectangleBeside(page: Page) {
  await page.keyboard.press("Space");
  await page.keyboard.press("r");
  await clickAt(page, [16, 0, 0], /.+/, 1, 1);
  await point(page, [21, 5, 0]);
  await type(page, "5,5");
  await expect(hint(page)).toContainText("Rectangle 5 × 5 in on the ground: 5 in along +red and 5 in along +green from (16, 0, 0)");
}

/** The browser's storage refuses to set work aside (as when it is full); all else is kept. Until
 * a reload. */
const refuseSetAside = (page: Page) =>
  page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (v: unknown, k?: IDBValidKey) {
      if (String(k).startsWith("offered")) throw new DOMException("full", "QuotaExceededError");
      return put.call(this, v, k);
    };
  });

/** From here on, keep the autosave's timers (300 ms) in sight; the function returned waits until
 * none is left to fire. */
async function autosaveTimers(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __timers: Set<unknown>; setTimeout: (f: () => void, ms?: number, ...a: unknown[]) => unknown; clearTimeout: (id?: unknown) => void };
    const [set, clear, left] = [w.setTimeout.bind(window), w.clearTimeout.bind(window), (w.__timers = new Set())];
    w.setTimeout = (f, ms, ...a) => {
      if (ms !== 300) return set(f, ms, ...a);
      const id = set(() => {
        left.delete(id);
        f();
      }, ms);
      left.add(id);
      return id;
    };
    w.clearTimeout = (id) => {
      left.delete(id);
      clear(id);
    };
  });
  return () => expect.poll(() => page.evaluate(() => (window as unknown as { __timers: Set<unknown> }).__timers.size)).toBe(0);
}

/** The kerf of the document's stock settings, in metres: 0.003 in the metric set. */
const kerf = (page: Page) => page.evaluate(async () => (await (window as unknown as { __sawhorse: { nest(): Promise<{ settings: { kerf: number } }> } }).__sawhorse.nest()).settings.kerf);
const METRIC_KERF = 0.003;

/** The worker dies by itself, at rest or at work: no import, so no report. */
const workerDies = (page: Page) => page.evaluate(() => void (window as unknown as Held).__kernel.worker!.dispatchEvent(new ErrorEvent("error", { message: "boom" })));

const fileMenu = async (page: Page, item: string) => {
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
};

/** What the autosave store holds: this session's steps, and each offer's, sorted. */
async function kept(page: Page): Promise<{ current: number | null; offers: number[] }> {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        const req = indexedDB.open("sawhorse", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("autosave");
        req.onsuccess = () => {
          const out = { current: null as number | null, offers: [] as number[] };
          const cur = req.result.transaction("autosave", "readonly").objectStore("autosave").openCursor();
          cur.onsuccess = () => {
            const c = cur.result;
            if (!c) {
              req.result.close();
              out.offers.sort((a, b) => a - b);
              return resolve(out);
            }
            const steps = (c.value as { steps?: number }).steps ?? -1;
            if (c.key === "current-meta") out.current = steps;
            else if (/^offered(-\d+)?-meta$/.test(String(c.key))) out.offers.push(steps);
            c.continue();
          };
        };
      }),
  );
}

test("the empty document shown for a model that could not be rebuilt is untitled: Ctrl+S asks where, and the opened file is never written (#204, #203)", async ({ page }) => {
  await shelfOpen(page);
  await loseModel(page);
  await expect(page).toHaveTitle("Untitled - Sawhorse");
  // The report over the model says what the status line says (#203).
  const words = (await hint(page).innerText()).replace(/^Can't do that\. /, "");
  await expect(report(page).locator("li")).toHaveText([words]);
  await expect(report(page)).toContainText("Could not import box.stl");
  await expect(report(page)).not.toContainText("did not change the model");
  // The model was as it is in its file: there is no work to set aside, and nothing to ask.
  await expect(reminder(page)).toHaveCount(0);
  await savesAsUntitled(page);
  expect(await solidsWritten(page)).toBe(0);
  await page.keyboard.press("Space");
  await box(page, "5,5", "2");
  await expect(page).toHaveTitle("• other - Sawhorse");
  await page.keyboard.press("Control+s");
  await expect(page).toHaveTitle("other - Sawhorse");
  expect((await bridge(page)).written).toEqual([OTHER, OTHER]);
  expect(await solidsWritten(page)).toBe(1);
  expect((await kept(page)).offers).toEqual([]);
});

test("in a browser that saves in place, the opened file is not written either (#204)", async ({ page }) => {
  const bytes = Array.from(await shelf());
  await page.addInitScript((bytes) => {
    const w = window as unknown as Record<string, unknown>;
    const written: string[] = (w.__written = []);
    const asked: unknown[] = (w.__asked = []);
    const file = (name: string) => ({
      name,
      getFile: async () => new File([Uint8Array.from(bytes)], name),
      createWritable: async () => ({ write: async () => void written.push(name), close: async () => undefined }),
    });
    w.showOpenFilePicker = async () => [file("shelf.shz")];
    w.showSaveFilePicker = async (o: { suggestedName?: string }) => {
      asked.push(o.suggestedName);
      return file("other.shz");
    };
  }, bytes);
  await page.goto("/?kerneltest=1");
  const vp = await loaded(page);
  const files = () => page.evaluate(() => [(window as unknown as { __written: string[] }).__written, (window as unknown as { __asked: string[] }).__asked]);
  await page.keyboard.press("Control+o");
  await expect(vp).toHaveAttribute("data-objects", "1");
  // The handle does save in place.
  await page.keyboard.press("Control+s");
  await expect(hint(page)).toContainText("Saved shelf.shz");
  expect(await files()).toEqual([["shelf.shz"], []]);
  await loseModel(page);
  await expect(page).toHaveTitle("Untitled - Sawhorse");
  await page.keyboard.press("Control+s");
  await expect(hint(page)).toContainText("Saved other.shz");
  expect(await files()).toEqual([["shelf.shz", "other.shz"], ["Untitled.shz"]]);
});

test("the unsaved work of a model that could not be rebuilt is set aside, outlives the new document's work and a reload, and comes back (#204)", async ({ page }) => {
  const vp = await shelfOpen(page);
  await rectangleBeside(page);
  await expect(page).toHaveTitle("• shelf - Sawhorse");
  const parts = (await vp.getAttribute("data-parts"))!;
  await loseModel(page);
  await expect(page).toHaveTitle("Untitled - Sawhorse");
  await expect(reminder(page)).toHaveText("Unsaved work set aside. Click to restore or discard.");
  // The opened file's model and the rectangle.
  expect(await kept(page)).toEqual({ current: null, offers: [2] });
  // Nothing unsaved is left in the window: it closes without a question.
  await expect.poll(async () => (await bridge(page)).unsaved).toBe(false);
  await closeWindow(page);
  expect((await bridge(page)).ended).toBe("closed");
  // The new document's own work is autosaved beside it.
  await page.keyboard.press("Space");
  await box(page, "5,5", "2");
  await expect.poll(() => kept(page)).toEqual({ current: 3, offers: [2] });
  await page.reload();
  await loaded(page);
  await expect(hint(page)).toContainText("Restore unsaved work? 1 solid, 3 steps, saved just now. 1 older set of unsaved work is set aside too.");
  await hint(page).getByRole("button", { name: "Discard" }).click();
  await expect(hint(page)).toContainText("Restore unsaved work? 1 solid, 2 steps");
  await hint(page).getByRole("button", { name: "Restore" }).click();
  await expect(hint(page)).toContainText("Restored your unsaved work: 1 solid, 2 steps");
  await expect(vp).toHaveAttribute("data-parts", parts);
  await expect(page).toHaveTitle("• Untitled - Sawhorse");
});

for (const [units, other] of [
  ["frac-in", "mm"],
  ["mm", "frac-in"],
] as const) {
  test(`unsaved work that storage refuses to set aside stays this session's until an edit, and is offered after a reload (${units}) (#204)`, async ({ page }) => {
    const vp = await shelfOpen(page);
    await rectangleBeside(page);
    await setUnits(page, units);
    const parts = (await vp.getAttribute("data-parts"))!;
    await expect.poll(() => kept(page)).toEqual({ current: 2, offers: [] });
    await refuseSetAside(page);
    const timersDone = await autosaveTimers(page);
    /** The empty document is in the stock of `u`: made again in it when it was not (#58). Then
     * the autosave has had its turn. */
    const inStockOf = async (u: string) => {
      await expect.poll(async () => Math.abs((await kerf(page)) - METRIC_KERF) < 1e-9).toBe(u === "mm");
      await timersDone();
    };
    await loseModel(page);
    await inStockOf(units);
    expect(await kept(page)).toEqual({ current: 2, offers: [] });
    await expect(reminder(page)).toHaveCount(0);
    // Units changed by the person: made again in their stock.
    await setUnits(page, other);
    await inStockOf(other);
    expect(await kept(page)).toEqual({ current: 2, offers: [] });
    // The kernel stops again, with nothing done in the empty document.
    await loseModel(page);
    await inStockOf(other);
    expect(await kept(page)).toEqual({ current: 2, offers: [] });
    await page.reload();
    await loaded(page);
    await expect(hint(page)).toContainText("Restore unsaved work? 1 solid, 2 steps");
    await hint(page).getByRole("button", { name: "Restore" }).click();
    await expect(vp).toHaveAttribute("data-parts", parts);
  });
}

test("work done a moment before the model goes, not autosaved yet, is set aside whole, and the new document's beside it (#204)", async ({ page }) => {
  await shelfOpen(page);
  const timersDone = await autosaveTimers(page);
  await rectangleBeside(page);
  await failNextRebuild(page);
  await workerDies(page);
  await expect(hint(page)).toContainText("could not be rebuilt");
  await timersDone();
  await expect.poll(() => kept(page)).toEqual({ current: null, offers: [2] });
  await page.keyboard.press("Space");
  await box(page, "5,5", "2");
  await expect.poll(() => kept(page)).toEqual({ current: 3, offers: [2] });
});

test("a save asked for while the model is rebuilt writes nothing when it could not be (#204)", async ({ page }) => {
  await shelfOpen(page);
  await rectangleBeside(page);
  await hungImport(page);
  await failNextRebuild(page);
  await hold(page, "replay");
  await cancel(page);
  await expect.poll(() => held(page)).toEqual(["replay"]);
  await page.keyboard.press("Control+s");
  await letGo(page);
  await lost(page);
  // The save after it asks where, once; were the first to write, it would have done so by then.
  await savesAsUntitled(page);
  expect((await bridge(page)).written).toEqual([OTHER]);
});

test("a save whose dialog is up when the model goes writes that model, and its file is not the new document's (#204)", async ({ page }) => {
  await shelfOpen(page);
  await rectangleBeside(page);
  await setBridge(page, { saveHold: true });
  await page.keyboard.press("Control+Shift+s");
  await expect.poll(async () => (await bridge(page)).saves.length).toBe(1);
  await loseModel(page);
  await answerSave(page, `${MODELS}/copy.shz`);
  // Why the view is empty stays, and the save is said after it.
  await expect(hint(page)).toHaveText(/^Can't do that\. The kernel stopped \(cancelled by you\) and the model could not be rebuilt: op 2: that region no longer exists\. Saved copy\.shz \(\d+ KB\)\.Unsaved work set aside\. Click to restore or discard\.$/);
  expect(await solidsWritten(page)).toBe(1);
  await expect(page).toHaveTitle("Untitled - Sawhorse");
  await savesAsUntitled(page, 2);
  expect((await bridge(page)).written).toEqual([`${MODELS}/copy.shz`, OTHER]);
  expect(await solidsWritten(page)).toBe(0);
});

for (const full of [false, true]) {
  test(`a save in place that ${full ? "fails" : "ends"} after the model went says so after why the view is empty (#204)`, async ({ page }) => {
    await shelfOpen(page);
    await rectangleBeside(page);
    if (full) await setBridge(page, { saveFails: "the disk is full" });
    // The write to the disk is held until the model is gone.
    await page.evaluate(() => {
      type Invoke = (cmd: string, ...a: unknown[]) => Promise<unknown>;
      const w = window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke }; __write?: () => void };
      const real = w.__TAURI_INTERNALS__.invoke.bind(w.__TAURI_INTERNALS__);
      w.__TAURI_INTERNALS__.invoke = (cmd, ...a) => (cmd === "save_file_atomic" ? new Promise((done) => (w.__write = () => done(real(cmd, ...a)))) : real(cmd, ...a));
    });
    await page.keyboard.press("Control+s");
    await expect.poll(() => page.evaluate(() => !!(window as unknown as { __write?: () => void }).__write)).toBe(true);
    await failNextRebuild(page);
    await workerDies(page);
    await expect(hint(page)).toContainText("could not be rebuilt");
    await expect(page).toHaveTitle("Untitled - Sawhorse");
    await page.evaluate(() => (window as unknown as { __write(): void }).__write());
    const why = "^Can't do that\\. The kernel stopped \\(the kernel worker failed \\(boom\\)\\) and the model could not be rebuilt: op 2: that region no longer exists\\. ";
    await expect(hint(page)).toHaveText(new RegExp(why + (full ? "Could not save: .*the disk is full" : "Saved shelf\\.shz \\(\\d+ KB\\)\\.Unsaved work set aside")));
    await expect(page).toHaveTitle("Untitled - Sawhorse");
    expect((await bridge(page)).written).toEqual(full ? [] : [SHELF]);
    if (!full) expect(await solidsWritten(page)).toBe(1);
  });
}

for (const [way, ask] of [
  ["File > New", (page: Page) => fileMenu(page, "New")],
  ["File > Close", (page: Page) => fileMenu(page, "Close")],
  ["Open", (page: Page) => page.keyboard.press("Control+o")],
  ["closing the window", (page: Page) => closeWindow(page)],
] as [string, (page: Page) => Promise<void>][]) {
  test(`${way}: Save at the question about a model that has gone since saves nothing, and nothing goes ahead (#204)`, async ({ page }) => {
    const vp = await shelfOpen(page);
    await rectangleBeside(page);
    await hungImport(page);
    await failNextRebuild(page);
    await hold(page, "replay");
    await cancel(page);
    await expect.poll(() => held(page)).toEqual(["replay"]);
    await setBridge(page, { saveAs: OTHER });
    await ask(page);
    await expect(unsavedDialog(page)).toContainText("Save the changes to shelf.shz");
    await letGo(page);
    await lost(page);
    const hash = (await vp.getAttribute("data-hash"))!;
    await unsavedDialog(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(unsavedDialog(page)).toHaveCount(0);
    await expect.poll(() => kept(page)).toEqual({ current: null, offers: [2] });
    // Neither saved nor asked where, and the line is not New's, Close's or Open's.
    await expect(hint(page)).toContainText(NOT_REBUILT);
    const b = await bridge(page);
    expect([b.written, b.saves]).toEqual([[], []]);
    if (way === "closing the window") await expect.poll(async () => (await bridge(page)).said).toContain("keep");
    expect((await bridge(page)).ended).toBeNull();
    await expect(vp).toHaveAttribute("data-hash", hash);
    await expect(vp).toHaveAttribute("data-objects", "0");
    await expect(page).toHaveTitle("Untitled - Sawhorse");
  });
}

test("an import refused later is reported in its own words, not those of the restart before it (#203)", async ({ page }) => {
  await shelfOpen(page);
  await loseModel(page);
  await expect(report(page)).toContainText(NOT_REBUILT);
  await page.getByTestId("file-input").setInputFiles({ name: "bad.stl", mimeType: "model/stl", buffer: Buffer.from("not an STL file") });
  await expect(report(page)).toContainText("Could not import bad.stl");
  await expect(report(page)).not.toContainText("The kernel stopped");
});

test("a rebuild that works keeps the name, the file, the unsaved mark and the work; the import's report comes with it (#204, #203)", async ({ page }) => {
  const vp = await shelfOpen(page);
  await rectangleBeside(page);
  const hash = (await vp.getAttribute("data-hash"))!;
  await expect.poll(() => kept(page)).toEqual({ current: 2, offers: [] });
  await hungImport(page);
  await hold(page, "replay");
  await cancel(page);
  // While it is rebuilt the status line reads as it always did, and the report is not up yet.
  await expect(hint(page)).toHaveText(`Can't do that. ${UNCHANGED}`);
  await expect.poll(() => held(page)).toEqual(["replay"]);
  await expect(report(page)).toHaveCount(0);
  await letGo(page);
  await expect(hint(page)).toHaveText(`Can't do that. ${REBUILT}`);
  await expect(report(page).locator("li")).toHaveText([UNCHANGED]);
  await expect(vp).toHaveAttribute("data-hash", hash);
  await expect(page).toHaveTitle("• shelf - Sawhorse");
  await expect(reminder(page)).toHaveCount(0);
  expect(await kept(page)).toEqual({ current: 2, offers: [] });
  await page.keyboard.press("Control+s");
  await expect(hint(page)).toContainText("Saved shelf.shz");
  const b = await bridge(page);
  expect(b.written).toEqual([SHELF]);
  expect(b.saves).toEqual([]);
  expect(await solidsWritten(page)).toBe(1);
  await expect(page).toHaveTitle("shelf - Sawhorse");
});

test("an open stopped by its Cancel reports the same, the model rebuilt or not (#203)", async ({ page }) => {
  await shelfOpen(page);
  for (const works of [true, false]) {
    await hold(page, "openShz");
    await page.keyboard.press("Control+o");
    await expect.poll(() => held(page)).toEqual(["openShz"]);
    if (!works) await failNextRebuild(page);
    await cancel(page);
    await expect(report(page)).toContainText("Could not open shelf.shz");
    await expect(report(page).locator("li")).toHaveText(works ? UNCHANGED : new RegExp(`^${NOT_REBUILT.replace(/[()]/g, "\\$&")}`));
    await expect(page).toHaveTitle(works ? "shelf - Sawhorse" : "Untitled - Sawhorse");
    // The held request was for the worker that is gone.
    await page.evaluate(() => void ((window as unknown as Held).__kernel.held = []));
  }
});

test("nothing of the model that is gone is held: not the selection, nor Push/Pull's target (#204)", async ({ page }) => {
  const vp = await shelfOpen(page);
  await rectangleBeside(page);
  await page.keyboard.press("Space");
  await selectAt(page, [18, 3, 0], "region");
  await expect(vp).toHaveAttribute("data-selection", "1");
  await page.keyboard.press("p");
  await loseModel(page);
  await expect(vp).toHaveAttribute("data-selection", "0");
  await type(page, "3");
  await expect(hint(page)).toContainText("Click a face or a region first, then type the distance.");
  await expect(page.locator(".vp .hud")).toContainText("undo 0 · redo 0");
});

test("the document in its place has the stock of the units in force, as File > New makes it (#204, #58)", async ({ page }) => {
  const vp = await shelfOpen(page);
  await setUnits(page, "mm");
  await loseModel(page);
  await expect.poll(() => kerf(page)).toBeCloseTo(METRIC_KERF, 9);
  await expect(hint(page)).toContainText(NOT_REBUILT);
  await expect(page).toHaveTitle("Untitled - Sawhorse");
  const hash = (await vp.getAttribute("data-hash"))!;
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "New", exact: true }).click();
  await expect(hint(page)).toContainText("New model.");
  await expect(vp).toHaveAttribute("data-hash", hash);
});

test("plugins are told of the new document, and what one kept in the model that is gone is not saved in it (#204)", async ({ page }) => {
  await shelfOpen(page);
  const id = "org.example.notes";
  const files = {
    "plugin.json": JSON.stringify({ id, name: "Notes", version: "1.0.0", api: 1, description: "Keeps a note in the document.", author: "Sawhorse", license: "MIT", permissions: ["model.read", "storage"] }),
    "main.js": `import { events, storage } from "sawhorse";
events.on("documentOpened", (e) => console.log("opened=" + e.name));
storage.document.set("note", "of the shelf").then(() => console.log("kept"));`,
  };
  type Hooks = { __sawhorse: { plugins: { loadSession(f: Record<string, string>): Promise<string>; enable(id: string): Promise<void>; list(): { id: string; logs: string[] }[] } } };
  await page.evaluate((f) => (window as unknown as Hooks).__sawhorse.plugins.loadSession(f), files);
  await page.evaluate((x) => (window as unknown as Hooks).__sawhorse.plugins.enable(x), id);
  const logs = () => page.evaluate((x) => ((window as unknown as Hooks).__sawhorse.plugins.list().find((e) => e.id === x)?.logs ?? []).join("\n"), id);
  await expect.poll(logs).toContain("kept");
  await page.keyboard.press("Control+s");
  await expect(hint(page)).toContainText("Saved shelf.shz");
  expect(Object.keys(unzipSync(await savedBytes(page)))).toContain("plugin-data.json");
  await loseModel(page);
  await expect.poll(logs).toContain("opened=null");
  await savesAsUntitled(page);
  expect(Object.keys(unzipSync(await savedBytes(page)))).not.toContain("plugin-data.json");
});

test("a kernel given up on: Save is refused and the opened file is not written (#204)", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-01T12:00:00Z"));
  const vp = await shelfOpen(page);
  for (let i = 1; i <= 4; i++) {
    await page.evaluate(() => (window as unknown as { __sawhorse: Hook }).__sawhorse.kernelTest.failNextImport("panic"));
    await page.getByTestId("file-input").setInputFiles({ name: "box.stl", mimeType: "model/stl", buffer: Buffer.from("never read: the kernel fails first") });
    await expect.poll(() => page.evaluate(() => (window as unknown as { __sawhorse: Hook }).__sawhorse.kernelTest.restarts())).toBe(i);
    if (i < 4) await expect(hint(page)).toContainText("nothing was lost");
  }
  await expect(vp).toHaveAttribute("data-kernel", "error");
  await expect(report(page)).toContainText("reload the page");
  await page.keyboard.press("Control+s");
  await expect(hint(page)).toHaveText(/^Can't do that\. Could not save: The kernel failed 4 times in half a minute \(.+\); reload the page\.$/);
  expect((await bridge(page)).written).toEqual([]);
  // The model is still drawn, under its name.
  await expect(vp).toHaveAttribute("data-objects", "1");
  await expect(page).toHaveTitle("shelf - Sawhorse");
});

/** Unsaved work of an earlier visit (a 12 x 12 x 6 in box, 3 steps) on offer, and in this one a
 * 24 x 16 x 12 in box with an Undo and a Redo (5 steps). */
async function twoPieces(page: Page) {
  await holdable(page);
  await page.goto("/?io=basic&kerneltest=1");
  const vp = await loaded(page);
  await box(page);
  await expect.poll(() => kept(page)).toEqual({ current: 3, offers: [] });
  await page.reload();
  await loaded(page);
  await expect(hint(page)).toContainText("Restore unsaved work? 1 solid, 3 steps");
  await box(page, "24,16", "12");
  await page.keyboard.press("Control+z");
  await expect(vp).toHaveAttribute("data-objects", "0");
  await page.keyboard.press("Control+y");
  await expect(vp).toHaveAttribute("data-objects", "1");
  await expect.poll(() => kept(page)).toEqual({ current: 5, offers: [3] });
  return vp;
}
const restoreFromMenu = async (page: Page) => {
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: "Restore Unsaved Work" }).click();
};

test("Restore while the open model is rebuilt, which fails: the restored work is there, and the model that went is kept once (#204)", async ({ page }) => {
  const vp = await twoPieces(page);
  await hungImport(page);
  await failNextRebuild(page);
  await hold(page, "replay");
  await cancel(page);
  await expect.poll(() => held(page)).toEqual(["replay"]);
  await restoreFromMenu(page);
  // Restore has set the open model aside, and waits for the rebuild.
  await expect.poll(() => kept(page)).toEqual({ current: null, offers: [3, 5] });
  await letGo(page);
  await expect(hint(page)).toContainText("Restored your unsaved work: 1 solid, 3 steps");
  await expect(vp).toHaveAttribute("data-objects", "1");
  expect((await solids(page))[0].max.map((v) => Math.round(v))).toEqual([12, 12, 6]);
  await expect(reminder(page)).toHaveText("Unsaved work set aside. Click to restore or discard.");
  await expect.poll(() => kept(page)).toEqual({ current: 3, offers: [5] });
});

test("after a Restore that worked, a model that goes is set aside as any is, and is the first offered (#204)", async ({ page }) => {
  const vp = await twoPieces(page);
  await restoreFromMenu(page);
  await expect(hint(page)).toContainText("Restored your unsaved work: 1 solid, 3 steps");
  await expect.poll(() => kept(page)).toEqual({ current: 3, offers: [5] });
  await loseModel(page);
  await expect(reminder(page)).toHaveText("Unsaved work set aside (2). Click to restore or discard.");
  expect(await kept(page)).toEqual({ current: null, offers: [3, 5] });
  // The model that went a moment ago comes before the one set aside earlier.
  await restoreFromMenu(page);
  await expect(hint(page)).toContainText("Restored your unsaved work: 1 solid, 3 steps");
  await expect(vp).toHaveAttribute("data-objects", "1");
  await expect.poll(() => kept(page)).toEqual({ current: 3, offers: [5] });
});

test("Restore whose set-aside is refused after the open model went: nothing is asked or restored over it, and both pieces of work stay (#204)", async ({ page }) => {
  const vp = await twoPieces(page);
  await setUnits(page, "mm");
  await refuseSetAside(page);
  await hungImport(page);
  await failNextRebuild(page);
  await hold(page, "replay");
  await cancel(page);
  await expect.poll(() => held(page)).toEqual(["replay"]);
  // Storage is busy until the model is gone, so Restore's set-aside waits.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const w = window as unknown as { __free?: boolean };
        const req = indexedDB.open("sawhorse", 1);
        req.onsuccess = () => {
          const s = req.result.transaction("autosave", "readwrite").objectStore("autosave");
          const spin = () => {
            if (w.__free) req.result.close();
            else s.count().onsuccess = spin;
          };
          spin();
          resolve();
        };
      }),
  );
  await restoreFromMenu(page);
  await letGo(page);
  await lost(page);
  await page.evaluate(() => void ((window as unknown as { __free?: boolean }).__free = true));
  await expect.poll(() => kerf(page)).toBeCloseTo(METRIC_KERF, 9);
  expect(await kept(page)).toEqual({ current: 5, offers: [3] });
  await expect(unsavedDialog(page)).toHaveCount(0);
  await expect(hint(page)).toContainText(NOT_REBUILT);
  await expect(vp).toHaveAttribute("data-objects", "0");
  await expect(reminder(page)).toHaveText("Unsaved work set aside. Click to restore or discard.");
  await page.reload();
  await loaded(page);
  await expect(hint(page)).toContainText("Restore unsaved work? 1 solid, 5 steps, saved just now. 1 older set of unsaved work is set aside too.");
});

test("Restore while the open model is rebuilt, both of which fail: the model that went stays set aside (#204)", async ({ page }) => {
  const vp = await twoPieces(page);
  // The work on offer ends in a step that is refused.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const req = indexedDB.open("sawhorse", 1);
        req.onsuccess = () => {
          const tx = req.result.transaction("autosave", "readwrite");
          const s = tx.objectStore("autosave");
          const get = s.get("offered");
          get.onsuccess = () => s.put((get.result as string).replace(/\]$/, ',{"op":"extrude","sketch":1,"region":0,"distance":1}]'), "offered");
          tx.oncomplete = () => {
            req.result.close();
            resolve();
          };
        };
      }),
  );
  await hungImport(page);
  await failNextRebuild(page);
  await hold(page, "replay");
  await cancel(page);
  await expect.poll(() => held(page)).toEqual(["replay"]);
  await restoreFromMenu(page);
  await expect.poll(() => kept(page)).toEqual({ current: null, offers: [3, 5] });
  await letGo(page);
  await expect(hint(page)).toContainText("Could not restore the unsaved work: ");
  await expect(vp).toHaveAttribute("data-objects", "0");
  await page.keyboard.press("Space");
  await box(page, "5,5", "2");
  await expect.poll(() => kept(page)).toEqual({ current: 3, offers: [3, 5] });
  await expect(reminder(page)).toHaveText("Unsaved work set aside (2). Click to restore or discard.");
});

test("the kernel stops on a Restore and the open model cannot be rebuilt: both pieces of work are kept, once each (#204)", async ({ page }) => {
  const vp = await twoPieces(page);
  await failNextRebuild(page);
  await hold(page, "replay");
  await restoreFromMenu(page);
  await expect.poll(() => held(page)).toEqual(["replay"]);
  await expect.poll(() => kept(page)).toEqual({ current: null, offers: [3, 5] });
  // The worker dies on the log being restored.
  await page.evaluate(() => {
    const k = (window as unknown as Held).__kernel;
    k.hold = [];
    k.held = [];
    k.worker!.dispatchEvent(new ErrorEvent("error", { message: "boom" }));
  });
  await expect.poll(() => lastRestart(page)).toMatchObject({ rebuilt: false });
  await expect(vp).toHaveAttribute("data-objects", "0");
  await expect.poll(() => kept(page)).toEqual({ current: null, offers: [3, 5] });
  // The new document's work goes beside them.
  await page.keyboard.press("Space");
  await box(page, "5,5", "2");
  await expect.poll(() => kept(page)).toEqual({ current: 3, offers: [3, 5] });
  await expect(reminder(page)).toHaveText("Unsaved work set aside (2). Click to restore or discard.");
});

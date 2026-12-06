import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { answerUnsaved, box, clickAt, point, solids, type } from "./helpers";

// Lane 16, containment: a kernel that fails in the middle of an import (a Rust panic is a
// WebAssembly trap with the document borrowed: before, every later request was refused and
// Save stopped working) is replaced by a fresh worker that rebuilds the document from its
// log, and the app says so; a plugin that hangs or floods the app is stopped without
// touching another plugin or the document; and an autosave that cannot be read, or is too
// large, never blocks the start.

const requireKernel = !!process.env.REQUIRE_KERNEL;

async function ready(page: Page, url = "/?autosave=0&io=basic&kerneltest=1") {
  await page.goto(url);
  const vp = page.locator("main.vp");
  await expect(vp).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  if (!requireKernel && (await vp.getAttribute("data-kernel")) === "missing") test.skip(true, "kernel WASM not built");
  await expect(vp).toHaveAttribute("data-kernel", "ready");
  return vp;
}

/** A binary STL of one 20 mm box. */
function stlBox(): Buffer {
  const c = (i: number) => [i & 1 ? 20 : 0, (i & 2 ? 20 : 0) + 100, i & 4 ? 20 : 0];
  const tris: number[][][] = [];
  for (const q of [
    [0, 2, 3, 1],
    [4, 5, 7, 6],
    [0, 1, 5, 4],
    [2, 6, 7, 3],
    [1, 3, 7, 5],
    [0, 4, 6, 2],
  ])
    tris.push([c(q[0]), c(q[1]), c(q[2])], [c(q[0]), c(q[2]), c(q[3])]);
  const b = Buffer.alloc(84 + tris.length * 50);
  b.writeUInt32LE(tris.length, 80);
  tris.forEach((t, k) => t.forEach((v, j) => v.forEach((x, a) => b.writeFloatLE(x, 84 + k * 50 + 12 + j * 12 + a * 4))));
  return b;
}

type Hook = {
  kernelTest: { failNextImport(how?: string): void; restarts(): number };
  lastRestart?: { reason: string; error: string | null; rebuilt: boolean };
  plugins: { list(): { id: string; status: string; lastError: string | null; logs: string[] }[]; loadSession(f: Record<string, string>): Promise<string>; enable(id: string): Promise<void>; run(key: string): Promise<void> };
};
const hook = (page: Page) => page.evaluate(() => (window as unknown as { __sawhorse: Hook }).__sawhorse.kernelTest.restarts());

test("a kernel panic during an import leaves the open document intact: a fresh kernel rebuilds it and the app says so", async ({ page }) => {
  const vp = await ready(page);
  await box(page);
  const before = await solids(page);
  const volume = await vp.getAttribute("data-volume");
  expect(await hook(page)).toBe(0);

  await page.evaluate(() => (window as unknown as { __sawhorse: Hook }).__sawhorse.kernelTest.failNextImport("panic"));
  await page.getByTestId("file-input").setInputFiles({ name: "box.stl", mimeType: "model/stl", buffer: stlBox() });

  const hint = page.locator("#hint");
  await expect(hint).toContainText("The modeller stopped", { timeout: 30_000 });
  await expect(hint).toContainText("restarted from your last step: nothing was lost");
  expect(await hook(page)).toBe(1);
  const restart = await page.evaluate(() => (window as unknown as { __sawhorse: Hook }).__sawhorse.lastRestart);
  expect(restart).toMatchObject({ rebuilt: true, error: null });
  expect(restart?.reason).toMatch(/panic|unreachable|RuntimeError/i);
  // The document is exactly as it was, history included.
  expect(await solids(page)).toEqual(before);
  await expect(vp).toHaveAttribute("data-volume", volume ?? "");
  await page.keyboard.press("Control+z");
  await expect(vp).toHaveAttribute("data-objects", "0");
  await page.keyboard.press("Control+y");
  await expect(vp).toHaveAttribute("data-objects", "1");

  // The new kernel works: the same import, without the fault, comes in.
  await page.getByTestId("file-input").setInputFiles({ name: "box.stl", mimeType: "model/stl", buffer: stlBox() });
  await expect(vp).toHaveAttribute("data-objects", "2", { timeout: 15_000 });
  // And Save still works (it did not after a trap: every call on the poisoned document failed).
  const [download] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  expect(download.suggestedFilename()).toMatch(/\.shz$/);
});

// #155: a kernel that fails more than three times in half a minute is given up on. The import
// that met that used to be refused with "was restarted from your last step" just after the app
// had been told, so the status line ended on words that said the kernel was fine.
test("a kernel given up on leaves the status line saying to reload the page (#155)", async ({ page }) => {
  const vp = await ready(page);
  const state = () =>
    page.evaluate(() => {
      const s = (window as unknown as { __sawhorse: Hook & { refusals?: Record<string, number> } }).__sawhorse;
      return { restarts: s.kernelTest.restarts(), last: s.lastRestart ?? null, refused: Object.values(s.refusals ?? {}).reduce((a, n) => a + n, 0) };
    });
  // Four imports in a row, each failing inside the kernel. An import made while the kernel is
  // being restarted waits for it, so none of them waits here for the rebuild before it.
  for (let i = 1; i <= 4; i++) {
    await page.evaluate(() => (window as unknown as { __sawhorse: Hook }).__sawhorse.kernelTest.failNextImport("panic"));
    await page.getByTestId("file-input").setInputFiles({ name: "box.stl", mimeType: "model/stl", buffer: stlBox() });
    // The import's own refusal has been shown (it is what used to have the last word).
    await expect.poll(async () => (await state()).refused, { timeout: 30_000 }).toBe(i);
    expect((await state()).restarts).toBe(i);
  }
  const last = (await state()).last;
  expect(last).toMatchObject({ rebuilt: false });
  expect(last?.error).toMatch(/failed 4 times in half a minute/);
  await expect(vp).toHaveAttribute("data-kernel", "error");
  const hint = page.locator("#hint");
  await expect(hint).toContainText("reload the page");
  await expect(hint).not.toContainText("restarted from your last step");
  // The HUD over the model gives the give-up words themselves, not "Kernel error:" and the
  // status line's message.
  const hud = page.locator(".vp .hud span.err").first();
  const giveUp = /^The modeller failed 4 times in half a minute \(.+\); reload the page\.$/;
  await expect(hud).toHaveText(giveUp);
  // A later request (an Undo) is refused the same way: the kernel stays `error`, the status
  // line still says to reload, and no busy mark is left on.
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await state()).refused).toBe(5);
  await expect(vp).toHaveAttribute("data-kernel", "error");
  await expect(hint).toContainText("reload the page");
  await expect(hud).toHaveText(giveUp);
  await expect(hint).not.toHaveAttribute("data-busy");
  await expect(vp).not.toHaveAttribute("data-busy");
});

type Test = { kernelTest: { failNextImport(how?: string): void; restarts(): number; busySince(): number | null }; lastRestart?: { reason: string; error: string | null; rebuilt: boolean }; refusals?: Record<string, number> };
const sawhorse = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as { __sawhorse: Test }).__sawhorse;
    return { restarts: s.kernelTest.restarts(), busySince: s.kernelTest.busySince(), last: s.lastRestart ?? null, refused: Object.values(s.refusals ?? {}).reduce((a, n) => a + n, 0) };
  });
const failNextImport = (page: Page, how: string) => page.evaluate((h) => (window as unknown as { __sawhorse: Test }).__sawhorse.kernelTest.failNextImport(h), how);

// #162: Cancel on a long import restarts the kernel because the person asked, and that restart
// is not counted toward the limit; four Cancels within half a minute used to give the kernel up.
// The page's clock is held still (Playwright's clock: Date.now fixed, timers running), so every
// restart falls within one half minute however long the steps take. The import is kept running
// by the test hook (failNextImport("hang")) until it is cancelled.
test("four Cancels of a long import within half a minute leave the kernel working, and a fifth import comes in (#162)", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-01T12:00:00Z"));
  const vp = await ready(page);
  const hint = page.locator("#hint");
  for (let i = 1; i <= 4; i++) {
    await failNextImport(page, "hang");
    await page.getByTestId("file-input").setInputFiles({ name: "box.stl", mimeType: "model/stl", buffer: stlBox() });
    await expect(hint).toContainText("Importing box.stl");
    // The import is with the kernel (its wait has begun) and stays there until it is cancelled.
    await expect.poll(async () => (await sawhorse(page)).busySince).not.toBeNull();
    await hint.getByRole("button", { name: "Cancel" }).click();
    await expect.poll(async () => (await sawhorse(page)).restarts).toBe(i);
    // The import is refused and the model rebuilt from its log: the app says so last.
    await expect(hint).toContainText("The modeller stopped (cancelled by you) and was restarted from your last step: nothing was lost");
    expect((await sawhorse(page)).last).toEqual({ reason: "cancelled by you", error: null, rebuilt: true });
    expect((await sawhorse(page)).busySince).toBeNull();
    await expect(vp).toHaveAttribute("data-kernel", "ready");
  }
  // A fifth import runs to its end.
  await page.getByTestId("file-input").setInputFiles({ name: "box.stl", mimeType: "model/stl", buffer: stlBox() });
  await expect(vp).toHaveAttribute("data-objects", "1", { timeout: 15_000 });
  await expect(hint).toContainText("Imported box.stl");
  await expect(hint).not.toContainText("reload the page");
  await expect(vp).toHaveAttribute("data-kernel", "ready");
  expect((await sawhorse(page)).restarts).toBe(4);
});

// #163: once the kernel is given up on, File > Import and File > Open still take a file, and the
// kernel refuses it at once. The status line used to show "Importing box.stl…" (or "Opening…")
// with its Cancel from then on, as if the import were running; it now keeps what #155 left
// there, the words that say to reload the page.
for (const [what, name, report] of [
  ["an Import", "cube.stl", "Could not import cube.stl"],
  ["an Open", "shelf.shz", "Could not open shelf.shz"],
] as const) {
  test(`a kernel given up on: ${what} leaves the status line on the words to reload, with no Cancel (#163)`, async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-12-01T12:00:00Z"));
    const vp = await ready(page);
    const hint = page.locator("#hint");
    for (let i = 1; i <= 4; i++) {
      await failNextImport(page, "panic");
      await page.getByTestId("file-input").setInputFiles({ name: "box.stl", mimeType: "model/stl", buffer: stlBox() });
      await expect.poll(async () => (await sawhorse(page)).refused, { timeout: 30_000 }).toBe(i);
    }
    await expect(vp).toHaveAttribute("data-kernel", "error");
    const giveUp = /^Can't do that\. The modeller stopped \(.+\) and the model could not be rebuilt: The modeller failed 4 times in half a minute \(.+\); reload the page\.$/;
    await expect(hint).toHaveText(giveUp);
    const words = await hint.innerText();
    // File > Import or File > Open takes a file (through the page's file input, ?io=basic).
    await page.getByTestId("file-input").setInputFiles({ name, mimeType: "application/octet-stream", buffer: name.endsWith(".shz") ? Buffer.from("never read: the kernel is given up on") : stlBox() });
    // Refused at once: the refusal is counted and its report is up.
    await expect.poll(async () => (await sawhorse(page)).refused).toBe(5);
    await expect(page.getByText(report)).toBeVisible();
    // The status line's final words: still the give-up, with no Cancel.
    await expect(hint).toHaveText(words);
    await expect(hint.getByRole("button", { name: "Cancel" })).toHaveCount(0);
    await expect(vp).toHaveAttribute("data-kernel", "error");
    expect((await sawhorse(page)).restarts).toBe(4);
  });

  // The same with no kernel at all: a browser without Web Workers (createKernel gives none).
  // The line used to be left on "Importing…" (or "Opening…") with a Cancel that did nothing.
  test(`no Web Workers: ${what} leaves the status line as it was, with no Cancel (#163)`, async ({ page }) => {
    await page.addInitScript(() => {
      delete (window as unknown as { Worker?: unknown }).Worker;
    });
    await page.goto("/?autosave=0&io=basic");
    const vp = page.locator("main.vp");
    await expect(vp).toHaveAttribute("data-kernel", "missing");
    await expect(page.locator(".vp .hud span.err").first()).toHaveText("Web Workers are not available here.");
    const hint = page.locator("#hint");
    await expect(hint).toContainText("Select.");
    const words = await hint.innerText();
    await page.getByTestId("file-input").setInputFiles({ name, mimeType: "application/octet-stream", buffer: name.endsWith(".shz") ? Buffer.from("never read: there is no kernel") : stlBox() });
    // Refused at once: its report is up (set after the line would have been).
    await expect(page.getByText(report)).toBeVisible();
    await expect(hint).toHaveText(words);
    await expect(hint.getByRole("button", { name: "Cancel" })).toHaveCount(0);
    await expect(vp).toHaveAttribute("data-kernel", "missing");
  });
}

// Lane 107 (#158, #169): the Cancel on "Importing…" or "Opening…" belongs to that import or open.
// While the kernel runs it, it is stopped as above; while it waits (behind an edit, or behind the
// rebuild after an earlier Cancel), it is dropped and nothing else is touched; the status line
// then shows what it shows with no message. Before, the Cancel restarted the kernel whatever it
// was running: the edit it waited behind (#158), or the rebuild, which took the refusal for a
// worker lost and, at the second such Cancel, gave the model up for a new document (#169).

/** A binary STL of a sphere: 8 x 4^level triangles (level 6: 32,768, a few seconds to import). */
function stlSphere(level: number): Buffer {
  type V = number[];
  const p: V[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  let tris: V[][] = [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]].map((t) => t.map((i) => p[i]));
  const mid = (a: V, b: V): V => {
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    const l = Math.hypot(m[0], m[1], m[2]);
    return m.map((x) => x / l);
  };
  for (let i = 0; i < level; i++)
    tris = tris.flatMap(([a, b, c]) => {
      const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      return [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]];
    });
  const buf = Buffer.alloc(84 + tris.length * 50);
  buf.writeUInt32LE(tris.length, 80);
  tris.forEach((t, k) => t.forEach((v, j) => v.forEach((x, a) => buf.writeFloatLE(x * 40 + 300, 84 + k * 50 + 12 + j * 12 + a * 4))));
  return buf;
}

type Told = { kernelTest: { failNextImport(how?: string): void; stallNextEdit(ms: number): void; restarts(): number; busySince(): number | null }; lastRestart?: { reason: string; error: string | null; rebuilt: boolean } };
const told = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as { __sawhorse: Told }).__sawhorse;
    return { restarts: s.kernelTest.restarts(), busySince: s.kernelTest.busySince(), last: s.lastRestart ?? null };
  });
const stallNextEdit = (page: Page, ms: number) => page.evaluate((m) => (window as unknown as { __sawhorse: Told }).__sawhorse.kernelTest.stallNextEdit(m), ms);
const pickFile = (page: Page, name: string, buffer: Buffer) => page.getByTestId("file-input").setInputFiles({ name, mimeType: "application/octet-stream", buffer });
const RESTARTED = "The modeller stopped (cancelled by you) and was restarted from your last step: nothing was lost, and undo works as before.";

/** A model that takes a few seconds to rebuild (a sphere of 32,768 triangles), then a hung
 * import cancelled while the kernel runs it: the model is being rebuilt when this returns. */
async function rebuilding(page: Page) {
  const vp = await ready(page, "/?io=basic&kerneltest=1");
  const hint = page.locator("#hint");
  await pickFile(page, "sphere.stl", stlSphere(6));
  await expect(vp).toHaveAttribute("data-objects", "1", { timeout: 60_000 });
  const volume = await vp.getAttribute("data-volume");
  await failNextImport(page, "hang");
  await pickFile(page, "hung.stl", stlBox());
  await expect(hint).toContainText("Importing hung.stl");
  await expect.poll(async () => (await told(page)).busySince).not.toBeNull();
  await hint.getByRole("button", { name: "Cancel" }).click();
  await expect.poll(async () => (await told(page)).restarts).toBe(1);
  // The rebuild is running: the app has not been told it is done.
  expect((await told(page)).last).toBeNull();
  return { vp, hint, volume };
}

/** The status line's Cancel, clicked only if the app has not yet been told the rebuild is
 * done, in one turn of the page (no answer from the kernel can come between the look and the
 * click): true when it was clicked. */
const cancelDuringRebuild = (page: Page) =>
  page.evaluate(() => {
    if ((window as unknown as { __sawhorse: Told }).__sawhorse.lastRestart) return false;
    const b = Array.from(document.querySelectorAll<HTMLButtonElement>("#hint button")).find((x) => x.textContent === "Cancel");
    b?.click();
    return !!b;
  });

/** Imports picked and cancelled while the model is rebuilt: each is dropped, its line goes.
 * This rests on the rebuild of the sphere (seconds) outlasting a few picks (a moment each):
 * a Cancel is clicked only while the rebuild runs, so if the rebuild ever ends first the test
 * fails here, saying so; it never passes without clicking during the rebuild. */
async function cancelWhileRebuilt(page: Page, n: number) {
  const hint = page.locator("#hint");
  for (let i = 0; i < n; i++) {
    await pickFile(page, `b${i}.stl`, stlBox());
    await expect(hint).toContainText(`Importing b${i}.stl`);
    expect(await cancelDuringRebuild(page), `the rebuild was over before Cancel ${i + 1} could be clicked`).toBe(true);
    await expect(hint.getByRole("button", { name: "Cancel" })).toHaveCount(0);
    await expect(hint).not.toContainText("Importing");
  }
}

test("#169: two imports cancelled while the model is rebuilt after a Cancel are dropped: the model comes back, Undo works, and a reload offers it", async ({ page }) => {
  test.setTimeout(120_000);
  const { vp, hint, volume } = await rebuilding(page);
  await cancelWhileRebuilt(page, 2);
  // The rebuild finishes from the log: the sphere, and nothing of the imports.
  await expect(hint).toHaveText(`Can't do that. ${RESTARTED}`, { timeout: 60_000 });
  expect(await told(page)).toEqual({ restarts: 1, busySince: null, last: { reason: "cancelled by you", error: null, rebuilt: true } });
  await expect(vp).toHaveAttribute("data-objects", "1");
  await expect(vp).toHaveAttribute("data-volume", volume ?? "");
  await expect(vp).toHaveAttribute("data-kernel", "ready");
  // The hung import's own report is up (it was stopped); none for the two dropped.
  await expect(page.getByText("Could not import hung.stl")).toBeVisible();
  await expect(page.getByText(/Could not import b\d/)).toHaveCount(0);
  // Undo takes the sphere's import back, Redo brings it again: its history is the same.
  await page.keyboard.press("Control+z");
  await expect(vp).toHaveAttribute("data-objects", "0");
  // Each step is kept in the browser after it lands: the Undo's record first, then the Redo's.
  await expect.poll(() => keptSolids(page)).toBe(0);
  await page.keyboard.press("Control+y");
  await expect(vp).toHaveAttribute("data-objects", "1");
  await expect(vp).toHaveAttribute("data-volume", volume ?? "");
  await expect.poll(() => keptSolids(page)).toBe(1);
  // The unsaved work kept in the browser is that model: a reload offers it.
  await page.reload();
  await expect(vp).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  await expect(hint).toContainText("Restore unsaved work? 1 solid,", { timeout: 15_000 });
  await hint.getByRole("button", { name: "Restore" }).click();
  await expect(vp).toHaveAttribute("data-objects", "1", { timeout: 60_000 });
  await expect(vp).toHaveAttribute("data-volume", volume ?? "");
});

test("#169: five imports cancelled during one rebuild leave the kernel working, counted once; the next import comes in", async ({ page }) => {
  test.setTimeout(120_000);
  const { vp, hint, volume } = await rebuilding(page);
  await cancelWhileRebuilt(page, 5);
  await expect(hint).toHaveText(`Can't do that. ${RESTARTED}`, { timeout: 60_000 });
  expect(await told(page)).toEqual({ restarts: 1, busySince: null, last: { reason: "cancelled by you", error: null, rebuilt: true } });
  await expect(vp).toHaveAttribute("data-kernel", "ready");
  await expect(vp).toHaveAttribute("data-objects", "1");
  await expect(vp).toHaveAttribute("data-volume", volume ?? "");
  await pickFile(page, "box.stl", stlBox());
  await expect(hint).toContainText("Imported box.stl", { timeout: 30_000 });
  await expect(vp).toHaveAttribute("data-objects", "2");
  expect((await told(page)).restarts).toBe(1);
});

test("two imports picked during a rebuild, the second dropped: the line is cleared, not given to the first, which waits too; the first then runs with its line", async ({ page }) => {
  test.setTimeout(120_000);
  const { vp, hint, volume } = await rebuilding(page);
  await watchLine(page);
  await pickFile(page, "x.stl", stlBox());
  await pickFile(page, "y.stl", stlBox());
  await expect(hint).toContainText("Importing y.stl");
  expect(await cancelDuringRebuild(page), "the rebuild was over before the Cancel could be clicked").toBe(true);
  // The kernel runs neither: no import's line, no Cancel.
  await expect(hint.getByRole("button", { name: "Cancel" })).toHaveCount(0);
  await expect(hint).not.toContainText("Importing");
  // After the rebuild the first runs, its line up, and comes in.
  await expect(hint).toHaveText("Select. Imported x.stl: 1 solid.", { timeout: 60_000 });
  expect(await told(page)).toEqual({ restarts: 1, busySince: null, last: { reason: "cancelled by you", error: null, rebuilt: true } });
  expect((await linesSeen(page)).filter((t) => /Import/.test(t))).toEqual(["Select. Importing x.stl…Cancel", "Select. Importing y.stl…Cancel", "Select. Importing x.stl…Cancel", "Select. Imported x.stl: 1 solid."]);
  await expect(vp).toHaveAttribute("data-objects", "2");
  expect(Number(await vp.getAttribute("data-volume"))).toBeGreaterThan(Number(volume));
});

// Lane 107: the status line follows the import or open the kernel runs. A request that
// waited behind another one gets its own line and Cancel back when it starts; a Cancel that
// drops a waiting one gives the line back to the one running. No words are new: the lines are
// the two the app has always put up.

/** Every text the status line shows from now on, in order (repeats left out). */
async function watchLine(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __lines: string[] };
    w.__lines = [];
    const el = document.getElementById("hint")!;
    new MutationObserver(() => {
      const t = el.textContent ?? "";
      if (w.__lines.at(-1) !== t) w.__lines.push(t);
    }).observe(el, { childList: true, subtree: true, characterData: true });
  });
}
const linesSeen = (page: Page) => page.evaluate(() => (window as unknown as { __lines: string[] }).__lines);

test("a hung import, a second dropped behind it: the first's line and Cancel come back, and that Cancel stops it", async ({ page }) => {
  const vp = await ready(page);
  const hint = page.locator("#hint");
  await box(page);
  const volume = await vp.getAttribute("data-volume");
  await failNextImport(page, "hang");
  await pickFile(page, "a.stl", stlBox());
  await expect(hint).toContainText("Importing a.stl");
  await expect.poll(async () => (await told(page)).busySince).not.toBeNull();
  // The second waits behind the first (which runs until it is stopped); its Cancel drops it.
  await pickFile(page, "b.stl", stlBox());
  await expect(hint).toHaveText("Push. Importing b.stl…Cancel");
  await hint.getByRole("button", { name: "Cancel" }).click();
  // The line is the first's again, with its Cancel.
  await expect(hint).toHaveText("Push. Importing a.stl…Cancel");
  expect((await told(page)).restarts).toBe(0);
  await hint.getByRole("button", { name: "Cancel" }).click();
  await expect(hint).toHaveText(`Can't do that. ${RESTARTED}`);
  expect(await told(page)).toEqual({ restarts: 1, busySince: null, last: { reason: "cancelled by you", error: null, rebuilt: true } });
  await expect(vp).toHaveAttribute("data-objects", "1");
  await expect(vp).toHaveAttribute("data-volume", volume ?? "");
  await expect(page.getByText("Could not import a.stl")).toBeVisible();
  await expect(page.getByText(/b\.stl/)).toHaveCount(0);
});

test("two imports, no Cancel clicked: the second's line and Cancel come up when it starts, and its Cancel stops it", async ({ page }) => {
  test.setTimeout(120_000);
  const vp = await ready(page);
  const hint = page.locator("#hint");
  await watchLine(page);
  // The first takes seconds (a sphere of 32,768 triangles); the second is picked meanwhile and
  // waits for it. The test hook keeps the second running once it starts, until it is stopped
  // (set after the first was sent, so the first does not take it).
  await pickFile(page, "sphere.stl", stlSphere(6));
  await expect.poll(async () => (await told(page)).busySince).not.toBeNull();
  await failNextImport(page, "hang");
  await pickFile(page, "b.stl", stlBox());
  // The second's line, while the first is still importing (this rests on the sphere's import
  // outlasting a pick; were it over first, this fails: it never passes without the wait).
  expect(await page.evaluate(() => [document.getElementById("hint")!.textContent, document.querySelector("main.vp")!.getAttribute("data-objects")])).toEqual(["Select. Importing b.stl…Cancel", "0"]);
  await expect(vp).toHaveAttribute("data-objects", "1", { timeout: 60_000 });
  const volume = await vp.getAttribute("data-volume");
  // The second runs: its own line and Cancel are up.
  await expect(hint).toHaveText("Select. Importing b.stl…Cancel");
  await expect.poll(async () => (await told(page)).busySince).not.toBeNull();
  // The first's result was given to the line and replaced by the second's line in the same
  // turn, so it was never drawn; the report over the model says the first came in.
  expect((await linesSeen(page)).filter((t) => /Import/.test(t))).toEqual(["Select. Importing sphere.stl…Cancel", "Select. Importing b.stl…Cancel"]);
  await expect(page.getByText("Imported sphere.stl: 1 solid")).toBeVisible();
  await hint.getByRole("button", { name: "Cancel" }).click();
  await expect(hint).toHaveText(`Can't do that. ${RESTARTED}`, { timeout: 30_000 });
  expect(await told(page)).toEqual({ restarts: 1, busySince: null, last: { reason: "cancelled by you", error: null, rebuilt: true } });
  await expect(vp).toHaveAttribute("data-objects", "1");
  await expect(vp).toHaveAttribute("data-volume", volume ?? "");
});

/** A 6 x 6 in rectangle on the ground at (x, 0): one edit. (Select first: R in the Rect tool
 * switches to the Rotated Rectangle.) */
async function rectangleAt(page: Page, x: number) {
  await page.keyboard.press("Space");
  await page.keyboard.press("r");
  await clickAt(page, [x, 0, 0], "grid", 1, 1);
  await point(page, [x + 6, -6, 0]);
  await type(page, "6,6");
}

test("#158: Cancel on an import waiting behind a long edit drops the import; the edit lands, and Undo undoes it", async ({ page }) => {
  test.setTimeout(90_000);
  const vp = await ready(page);
  const hint = page.locator("#hint");
  await box(page);
  const parts = Number(await vp.getAttribute("data-parts"));
  // The edit keeps the kernel busy for 10 s (the test hook); the import waits behind it.
  await stallNextEdit(page, 10_000);
  await rectangleAt(page, 30);
  await expect.poll(async () => (await told(page)).busySince).not.toBeNull();
  await pickFile(page, "box.stl", stlBox());
  await expect(hint).toContainText("Importing box.stl");
  await hint.getByRole("button", { name: "Cancel" }).click();
  // The import's line goes; the line is what it is with no message: the edit is still running.
  await expect(hint).toHaveText(/^Rect\. (Working… \d+ s|Click two corners\. Type 24,12 for exact size\.)$/);
  await expect(hint.getByRole("button", { name: "Cancel" })).toHaveCount(0);
  expect((await told(page)).busySince).not.toBeNull();
  // The edit lands: the rectangle is there, nothing was restarted, nothing imported or refused.
  await expect(hint).toContainText(/Rectangle 6 \S 6 in on the ground/, { timeout: 30_000 });
  expect(await told(page)).toEqual({ restarts: 0, busySince: null, last: null });
  await expect(vp).toHaveAttribute("data-parts", String(parts + 1));
  await expect(vp).toHaveAttribute("data-objects", "1");
  await expect(page.getByText("Could not import")).toHaveCount(0);
  await expect(page.getByText("Imported box.stl")).toHaveCount(0);
  // Undo undoes the edit: the box as it was.
  await page.keyboard.press("Control+z");
  await expect(vp).toHaveAttribute("data-parts", String(parts));
  await expect(vp).toHaveAttribute("data-objects", "1");
});

test("#158: an Open dropped while it waits behind a long edit leaves the document as it was: its name, its unsaved mark, its unsaved work", async ({ page }) => {
  test.setTimeout(90_000);
  const vp = await ready(page, "/?io=basic&kerneltest=1");
  const hint = page.locator("#hint");
  await box(page);
  const [download] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  const saved = await readFile((await download.path())!);
  await expect(page).toHaveTitle("Untitled - Sawpeoko");
  await rectangleAt(page, 30);
  await expect(page).toHaveTitle("• Untitled - Sawpeoko");
  const parts = Number(await vp.getAttribute("data-parts"));
  // The unsaved work is kept in the browser (the save cleared what was kept before).
  await expect.poll(() => keptSteps(page)).toBeGreaterThan(0);
  const steps = await keptSteps(page);
  await stallNextEdit(page, 10_000);
  await rectangleAt(page, 50);
  await expect.poll(async () => (await told(page)).busySince).not.toBeNull();
  // Open over unsaved changes: the question comes first, then the line with its Cancel.
  await pickFile(page, "other.shz", saved);
  await answerUnsaved(page, "Discard Changes");
  await expect(hint).toContainText("Opening other.shz");
  await hint.getByRole("button", { name: "Cancel" }).click();
  await expect(hint.getByRole("button", { name: "Cancel" })).toHaveCount(0);
  await expect(hint).not.toContainText("Opening");
  // The edit lands in the same document, still unsaved, under the same name.
  await expect(hint).toContainText(/Rectangle 6 \S 6 in on the ground/, { timeout: 30_000 });
  expect(await told(page)).toEqual({ restarts: 0, busySince: null, last: null });
  await expect(vp).toHaveAttribute("data-parts", String(parts + 1));
  await expect(page).toHaveTitle("• Untitled - Sawpeoko");
  await expect(page.getByText("Could not open")).toHaveCount(0);
  // Its unsaved work is kept with the edit: a reload offers it, with both rectangles.
  await expect.poll(() => keptSteps(page)).toBeGreaterThan(steps);
  await page.reload();
  await expect(vp).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  await expect(hint).toContainText("Restore unsaved work? 1 solid,", { timeout: 15_000 });
  await hint.getByRole("button", { name: "Restore" }).click();
  await expect(vp).toHaveAttribute("data-parts", String(parts + 1), { timeout: 15_000 });
});

function plugin(id: string, main: string, extra: Record<string, unknown> = {}) {
  return {
    "plugin.json": JSON.stringify({ id, name: id.split(".").pop(), version: "1.0.0", api: 1, description: "containment", author: "Sawhorse", license: "MIT", permissions: ["ui", "storage", "model.write", "model.read"], ...extra }),
    "main.js": main,
  };
}

const steady = `import { ui, storage } from "sawhorse";
await ui.registerCommand({ id: "tick", async run() {
  const n = ((await storage.app.get("n")) ?? 0) + 1;
  await storage.app.set("n", n);
  console.log("tick " + n);
} });
`;

const hang = `import { ui, model } from "sawhorse";
await ui.registerCommand({ id: "hang", run() { for (;;) {} } });
await ui.registerCommand({ id: "flood", run() { for (;;) { ui.notify("x").catch(() => {}); } } });
`;

test("a plugin that hangs or floods the app is stopped; another plugin and the document are untouched", async ({ page }) => {
  test.setTimeout(90_000);
  const vp = await ready(page);
  await box(page);
  const before = await solids(page);
  const call = (fn: string, ...args: unknown[]) =>
    page.evaluate(
      ([f, a]) => {
        const p = (window as unknown as { __sawhorse: Hook }).__sawhorse.plugins as unknown as Record<string, (...x: unknown[]) => unknown>;
        return p[f as string](...(a as unknown[]));
      },
      [fn, args] as const,
    );
  const steadyId = (await call("loadSession", plugin("org.example.steady", steady, { contributes: { commands: [{ id: "tick", title: "Tick" }] } }))) as string;
  await call("enable", steadyId);
  const badId = (await call("loadSession", plugin("org.example.bad", hang, { contributes: { commands: [{ id: "hang", title: "Hang" }, { id: "flood", title: "Flood" }] } }))) as string;
  await call("enable", badId);
  const entry = (id: string) => page.evaluate((i) => (window as unknown as { __sawhorse: Hook }).__sawhorse.plugins.list().find((e) => e.id === i)!, id);
  await expect.poll(async () => (await entry(badId)).status).toBe("running");

  // Hang: its worker spins; the app is not blocked, and Stop ends it.
  void call("run", `${badId}/hang`);
  await call("run", `${steadyId}/tick`);
  await expect.poll(async () => (await entry(steadyId)).logs.some((l) => l.includes("tick 1"))).toBe(true);
  await page.getByRole("tab", { name: "Kitchen" }).click();
  await page.locator(`.plugin-row[data-plugin="${badId}"] [data-do="stop"]`).click();
  await expect.poll(async () => (await entry(badId)).status).toBe("stopped");
  await call("run", `${steadyId}/tick`);
  await expect.poll(async () => (await entry(steadyId)).logs.some((l) => l.includes("tick 2"))).toBe(true);

  // Flood: thousands of messages a second; the app stops it by itself.
  await page.locator(`.plugin-row[data-plugin="${badId}"] [data-do="reload"]`).click().catch(() => undefined);
  await call("enable", badId);
  await expect.poll(async () => (await entry(badId)).status).toBe("running");
  void call("run", `${badId}/flood`);
  await expect.poll(async () => (await entry(badId)).status, { timeout: 30_000 }).toBe("stopped");
  expect((await entry(badId)).lastError).toMatch(/messages in a second|not respond/);
  await call("run", `${steadyId}/tick`);
  await expect.poll(async () => (await entry(steadyId)).logs.some((l) => l.includes("tick 3"))).toBe(true);
  expect((await entry(steadyId)).status).toBe("running");

  // The document never changed.
  expect(await solids(page)).toEqual(before);
  await expect(vp).toHaveAttribute("data-objects", "1");
});

/** Write raw autosave records (as a broken or old browser profile would hold them). */
async function plant(page: Page, records: Record<string, unknown>) {
  await page.evaluate(
    (recs) =>
      new Promise<void>((resolve) => {
        const req = indexedDB.open("sawhorse", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("autosave");
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction("autosave", "readwrite");
          for (const [k, v] of Object.entries(recs)) tx.objectStore("autosave").put(v, k);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
        };
      }),
    records,
  );
}

/** Solids in this session's autosave record (null until the first save). */
function keptSolids(page: Page) {
  return page.evaluate(
    () =>
      new Promise<number | null>((resolve) => {
        const req = indexedDB.open("sawhorse", 1);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction("autosave", "readonly").objectStore("autosave").get("current-meta");
          get.onsuccess = () => {
            db.close();
            resolve((get.result?.solids as number | undefined) ?? null);
          };
          get.onerror = () => resolve(null);
        };
        req.onerror = () => resolve(null);
      }),
  );
}

/** Steps in this session's autosave record (0 until the first save). */
function keptSteps(page: Page) {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const req = indexedDB.open("sawhorse", 1);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction("autosave", "readonly").objectStore("autosave").get("current-meta");
          get.onsuccess = () => {
            db.close();
            resolve((get.result?.steps as number | undefined) ?? 0);
          };
          get.onerror = () => resolve(0);
        };
        req.onerror = () => resolve(0);
      }),
  );
}

test("an autosave that cannot be read, or is too large, never blocks the start: it is set aside and offered for discarding", async ({ page }) => {
  const vp = await ready(page, "/?io=basic");
  // Unreadable: a record that is not a record, a log that is not a log.
  await plant(page, { "current-meta": "garbage", current: 12345 });
  await page.reload();
  // After a reload the kernel loads again: wait for that as on the first load (lane 27: under
  // load it took more than the default 5 s), then for what the page says.
  await expect(vp).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  await expect(vp).toHaveAttribute("data-kernel", "ready");
  const hint = page.locator("#hint");
  await expect(hint).toContainText("cannot be read; it is set aside, not loaded");
  await expect(hint.getByRole("button", { name: "Restore" })).toHaveCount(0);
  // The app works while the offer stands: a box, and the record is still kept aside.
  await box(page);
  await expect(vp).toHaveAttribute("data-objects", "1");
  // Lane 64 (#94): once the box is autosaved, the next start offers it first (it is the newer
  // work) and the record that cannot be read after it, at once after a Discard.
  await expect.poll(() => keptSteps(page)).toBe(3);
  await page.reload();
  await expect(vp).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  await expect(hint).toContainText("Restore unsaved work? 1 solid, 3 steps, saved just now. 1 older set of unsaved work is set aside too.");
  await hint.getByRole("button", { name: "Discard" }).click();
  await expect(hint).toContainText("Unsaved work discarded. Unsaved work was kept in this browser, but the record kept in this browser cannot be read");
  await hint.getByRole("button", { name: "Discard" }).click();
  await expect(hint).toContainText("Unsaved work discarded");
  await expect(hint).not.toContainText("cannot be read");

  // Too large: 100 MB of history is offered for discarding only, never loaded.
  await plant(page, { "current-meta": { savedAt: Date.now(), solids: 3, steps: 9, bytes: 100 * 1024 * 1024, worth: true }, current: "[]" });
  await page.reload();
  await expect(vp).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  await expect(vp).toHaveAttribute("data-kernel", "ready");
  await expect(hint).toContainText("100 MB of history: too large to restore here");
  await expect(hint.getByRole("button", { name: "Restore" })).toHaveCount(0);
  await hint.getByRole("button", { name: "Discard" }).click();
  await expect(hint).toContainText("Unsaved work discarded");
});

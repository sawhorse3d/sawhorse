import { expect, test, type Page } from "@playwright/test";
import { box, clickAt, point, selectAt, solids, type } from "./helpers";
import { buildShz } from "./shz";

// #201: the kernel keeps every step in a log, and starts the log over from the model as it is
// when it has grown past its byte budget (large imports). Undo went on past that place while
// the log could not, and the regions of a sketch had other ids in a model rebuilt from it: a
// cancelled import, or Restore after a reload, then brought back another model or none. Here
// the log starts over by a test hook (?kerneltest=1) with the next edit, whatever its size.
const requireKernel = !!process.env.REQUIRE_KERNEL;

type Hook = {
  kernelTest: { startLogOver(): void; stallNextEdit(ms: number): void; failNextImport(how: string): void };
  selected(): { entities: { kind: string; region?: number }[]; lit: { regions: [number, number][] } };
  lastRestart?: { rebuilt: boolean; error: string | null };
};

async function loaded(page: Page) {
  const vp = page.locator("main.vp");
  await expect(vp).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  if (!requireKernel && (await vp.getAttribute("data-kernel")) === "missing") test.skip(true, "kernel WASM not built");
  await expect(vp).toHaveAttribute("data-kernel", "ready");
  return vp;
}

async function start(page: Page) {
  test.setTimeout(90_000);
  await page.goto("/?io=basic&kerneltest=1");
  return loaded(page);
}

const hud = (page: Page) => page.locator(".vp .hud");
const hint = (page: Page) => page.locator("#hint");
const hashOf = async (page: Page) => (await page.locator("main.vp").getAttribute("data-hash"))!;
const selected = (page: Page) => page.evaluate(() => (window as unknown as { __sawhorse: Hook }).__sawhorse.selected());

/** An edit that touches nothing drawn (the Styles pane's Endpoints switch), and with `over`
 * the one the log starts over with. */
async function styleEdit(page: Page, over = false) {
  const h = await hashOf(page);
  if (over) await page.evaluate(() => (window as unknown as { __sawhorse: Hook }).__sawhorse.kernelTest.startLogOver());
  await page.getByRole("tab", { name: "Styles" }).click();
  await page.getByRole("checkbox", { name: "Endpoints", exact: true }).click();
  await expect(page.locator("main.vp")).not.toHaveAttribute("data-hash", h);
}

/** A 6 x 6 in rectangle from (30, y) towards the front; the model then shows `parts` parts. */
async function rectangle(page: Page, y: number, parts: number) {
  await page.keyboard.press("Space");
  await page.keyboard.press("r");
  await clickAt(page, [30, y, 0], "grid", 1, 1);
  await point(page, [36, y - 6, 0]);
  await type(page, "6,6");
  await expect(page.locator("main.vp")).toHaveAttribute("data-parts", String(parts));
  await page.keyboard.press("Space");
}

/** A 12 x 12 x 6 in box at the origin, then rectangles at (30, 0) and (30, -12). */
async function boxAndTwoRectangles(page: Page) {
  await box(page);
  await rectangle(page, 0, 7);
  await rectangle(page, -12, 8);
}

/** Where the solids are, by their lowest corners (inches). */
const corners = async (page: Page) => (await solids(page)).map((s) => s.min.map((v) => Math.round(v))).sort((a, b) => a[0] - b[0] || a[1] - b[1]);

/** An import cancelled while the kernel works on it: the document is rebuilt from its log. */
async function cancelImport(page: Page) {
  await page.evaluate(() => {
    const s = (window as unknown as { __sawhorse: Hook }).__sawhorse;
    delete s.lastRestart;
    s.kernelTest.failNextImport("hang");
  });
  await page.getByTestId("file-input").setInputFiles({ name: "box.stl", mimeType: "model/stl", buffer: Buffer.from("never read: cancelled first") });
  await expect(hint(page)).toContainText("Importing box.stl");
  await hint(page).getByRole("button", { name: "Cancel" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __sawhorse: Hook }).__sawhorse.lastRestart ?? null), { timeout: 30_000 }).toMatchObject({ rebuilt: true, error: null });
}

/** Steps in this session's autosave record (0 until the first save). */
const autosaved = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const req = indexedDB.open("sawhorse", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("autosave");
        req.onsuccess = () => {
          const get = req.result.transaction("autosave", "readonly").objectStore("autosave").get("current-meta");
          get.onsuccess = () => {
            req.result.close();
            resolve((get.result?.steps as number | undefined) ?? 0);
          };
          get.onerror = () => resolve(0);
        };
        req.onerror = () => resolve(0);
      }),
  );

/** Reload once the log of `steps` entries is kept, and restore it. */
async function restoreAfterReload(page: Page, steps: number) {
  await expect.poll(() => autosaved(page)).toBe(steps);
  await page.reload();
  await loaded(page);
  await expect(hint(page)).toContainText("Restore unsaved work?");
  await hint(page).getByRole("button", { name: "Restore" }).click();
  await expect(hint(page)).toContainText("Restored your unsaved work");
}

test("a selected region is let go when the log starts over, and the board pulled next is the one restored (#201)", async ({ page }) => {
  const vp = await start(page);
  await boxAndTwoRectangles(page);
  await selectAt(page, [33, -3, 0], "region");
  await expect(vp).toHaveAttribute("data-selection", "1");
  const [old] = (await selected(page)).entities;
  // An edit of the log as it is keeps the selection.
  await styleEdit(page);
  expect((await selected(page)).entities).toEqual([old]);
  await styleEdit(page, true);
  await expect(vp).toHaveAttribute("data-selection", "0");
  await expect(hud(page)).toContainText("undo 6 · redo 0");
  // Nothing is left for a typed distance to push.
  await page.keyboard.press("p");
  await type(page, "3");
  await expect(hint(page)).toContainText("Click a face or a region first, then type the distance.");
  expect(await corners(page)).toEqual([[0, 0, 0]]);
  // The same rectangle picked again is that rectangle, by another id.
  await page.keyboard.press("Space");
  await selectAt(page, [33, -3, 0], "region");
  await expect(vp).toHaveAttribute("data-selection", "1");
  const [now] = (await selected(page)).entities;
  expect(now.kind).toBe("region");
  expect(now.region).not.toBe(old.region);
  expect((await selected(page)).lit.regions).toEqual([[1, now.region]]);
  await page.keyboard.press("p");
  await type(page, "3");
  await expect(vp).toHaveAttribute("data-objects", "2");
  const drawn = [[0, 0, 0], [30, -6, 0]];
  expect(await corners(page)).toEqual(drawn);
  const hash = await hashOf(page);
  await cancelImport(page);
  await expect(vp).toHaveAttribute("data-hash", hash);
  await restoreAfterReload(page, 2);
  await expect(vp).toHaveAttribute("data-hash", hash);
  expect(await corners(page)).toEqual(drawn);
});

test("a pull going on while the log starts over pulls no other board (#201)", async ({ page }) => {
  const vp = await start(page);
  // Regions 1, 2 and 3, and 1 pulled up. After the log starts over the kernel calls the two
  // left 1 and 2.
  for (const [k, y] of [0, -12, -24].entries()) await rectangle(page, y, k + 1);
  await selectAt(page, [33, -3, 0], "region");
  await page.keyboard.press("p");
  await type(page, "3");
  await expect(vp).toHaveAttribute("data-objects", "1");
  // Push/Pull holds the first of them, 2 still.
  await selectAt(page, [33, -15, 0], "region");
  await expect(hint(page)).toContainText("Pushing");
  await page.evaluate(() => (window as unknown as { __sawhorse: Hook }).__sawhorse.kernelTest.stallNextEdit(1_500));
  const hash = await hashOf(page);
  await page.evaluate(() => (window as unknown as { __sawhorse: Hook }).__sawhorse.kernelTest.startLogOver());
  await page.getByRole("tab", { name: "Styles" }).click();
  await page.getByRole("checkbox", { name: "Endpoints", exact: true }).click();
  await type(page, "3");
  // Still running: the pull waits behind it.
  await expect(vp).toHaveAttribute("data-hash", hash);
  await expect(hint(page)).toContainText("that region no longer exists", { timeout: 10_000 });
  await expect(vp).not.toHaveAttribute("data-hash", hash);
  expect(await corners(page)).toEqual([[30, -6, 0]]);
  await expect(hud(page)).toContainText("undo 5 · redo 0");
});

test("Undo and Redo past the place the log started over, then more work: a cancelled import and Restore bring it all back (#201)", async ({ page }) => {
  const vp = await start(page);
  await boxAndTwoRectangles(page);
  await styleEdit(page, true);
  await expect(hud(page)).toContainText("undo 5 · redo 0");
  // Back over it (the style, both rectangles) and forward again by one.
  for (const left of [4, 3, 2]) {
    await page.keyboard.press("Control+z");
    await expect(hud(page)).toContainText(`undo ${left} · redo ${5 - left}`);
  }
  await page.keyboard.press("Control+y");
  await expect(hud(page)).toContainText("undo 3 · redo 2");
  let hash = await hashOf(page);
  await cancelImport(page);
  await expect(vp).toHaveAttribute("data-hash", hash);
  // The rectangle that came back, pulled.
  await page.keyboard.press("Space");
  await selectAt(page, [33, -3, 0], "region");
  await page.keyboard.press("p");
  await type(page, "3");
  await expect(vp).toHaveAttribute("data-objects", "2");
  const drawn = [[0, 0, 0], [30, -6, 0]];
  expect(await corners(page)).toEqual(drawn);
  hash = await hashOf(page);
  await cancelImport(page);
  await expect(vp).toHaveAttribute("data-hash", hash);
  await restoreAfterReload(page, 2);
  await expect(vp).toHaveAttribute("data-hash", hash);
  expect(await corners(page)).toEqual(drawn);
  // The pull is the one step the log holds since.
  await expect(hud(page)).toContainText("undo 1 · redo 0");
});

// What a stroke on a solid encloses is a face of it, not a region: Push/Pull acts on it next.
const onTheTop: [what: string, draw: (page: Page) => Promise<void>, volume: number, faces: number][] = [
  [
    "a rectangle",
    async (page) => {
      await page.keyboard.press("r");
      await clickAt(page, [12, 0, 4], /.+/, 0, 0);
      await point(page, [9, 3, 4]);
      await type(page, "3,3");
    },
    12 * 8 * 4 + 3 * 3,
    9,
  ],
  [
    "an inward offset",
    async (page) => {
      await page.keyboard.press("f");
      await clickAt(page, [4, 0, 4], "on-edge", 0, -1);
      await point(page, [4, 3, 4]);
      await type(page, "1");
    },
    12 * 8 * 4 + 10 * 6,
    11,
  ],
];
for (const [what, draw, volume, faces] of onTheTop)
  test(`${what} drawn on a solid is what a typed distance pulls, after the log starts over as before (#201)`, async ({ page }) => {
    const vp = await start(page);
    await box(page, "12,8", "4");
    const drawAndPull = async () => {
      await page.keyboard.press("Space");
      await draw(page);
      await expect(vp).toHaveAttribute("data-parts", "7");
      await page.keyboard.press("p");
      await type(page, "1");
      await expect(hint(page)).toContainText("Pulled 1 in");
      await expect(vp).toHaveAttribute("data-parts", String(faces));
      const s = await solids(page);
      expect(s.map((o) => Math.round(o.volume * 1e6) / 1e6)).toEqual([volume]);
      expect(s[0].max.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([12, 8, 5]);
    };
    await drawAndPull();
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+z");
    await expect(vp).toHaveAttribute("data-parts", "6");
    await styleEdit(page, true);
    await drawAndPull();
  });

test("an opened file changed since is still marked unsaved after the log starts over (#201)", async ({ page }) => {
  const shz = await buildShz((apply) => {
    const { regions } = apply({ op: "add_rectangle", sketch: 1, x: 0, y: 0, w: 0.3, h: 0.2 }) as { regions: number[] };
    apply({ op: "extrude", sketch: 1, region: regions[0], distance: 0.1 });
  });
  const vp = await start(page);
  await page.getByTestId("file-input").setInputFiles({ name: "shelf.shz", mimeType: "application/octet-stream", buffer: shz });
  await expect(vp).toHaveAttribute("data-objects", "1");
  await expect(page).toHaveTitle("shelf - Sawhorse");
  // One entry long, as the log of the file just opened is.
  await styleEdit(page, true);
  await expect(page).toHaveTitle("• shelf - Sawhorse");
  await styleEdit(page);
  await page.keyboard.press("Control+z");
  await expect(hud(page)).toContainText("undo 1 · redo 1");
  await expect(page).toHaveTitle("• shelf - Sawhorse");
  // Back at the model the file holds there is nothing to save.
  await page.keyboard.press("Control+z");
  await expect(hud(page)).toContainText("undo 0 · redo 2");
  await expect(page).toHaveTitle("shelf - Sawhorse");
});

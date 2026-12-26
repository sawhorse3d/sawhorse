import { expect, test, type Page } from "@playwright/test";
import { strToU8, unzipSync, zipSync } from "fflate";
import { box, IN, setUnits } from "./helpers";
import { buildShz } from "./shz";

// #199: after Restore unsaved work, and after the kernel is rebuilt from its log, Undo stops
// at the document's start: the ground sketch, the metric set of a document made in a metric
// unit, or the opened file. The replay used to leave those steps on the undo stack, so one
// Undo more than the person's own steps took them away.
const requireKernel = !!process.env.REQUIRE_KERNEL;

async function loaded(page: Page) {
  const vp = page.locator("main.vp");
  await expect(vp).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  if (!requireKernel && (await vp.getAttribute("data-kernel")) === "missing") test.skip(true, "kernel WASM not built");
  await expect(vp).toHaveAttribute("data-kernel", "ready");
  return vp;
}

async function start(page: Page, url = "/?io=basic") {
  await page.goto(url);
  return loaded(page);
}

const hud = (page: Page) => page.locator(".vp .hud");
const hashOf = async (page: Page) => (await page.locator("main.vp").getAttribute("data-hash"))!;
const kerf = (page: Page) =>
  page.evaluate(async () => (await (window as unknown as { __sawhorse: { nest(): Promise<{ settings: { kerf: number } }> } }).__sawhorse.nest()).settings.kerf);

/** Steps in this session's autosave record (0 until the first save). */
const autosaved = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const req = indexedDB.open("sawhorse", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("autosave");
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

/** Reload once the log of `steps` entries is kept, and restore what is offered back. */
async function restoreAfterReload(page: Page, offer: string, steps: number) {
  await expect.poll(() => autosaved(page)).toBe(steps);
  await page.reload();
  await loaded(page);
  const hint = page.locator("#hint");
  await expect(hint).toContainText(`Restore unsaved work? ${offer}`);
  await hint.getByRole("button", { name: "Restore" }).click();
  await expect(hint).toContainText("Restored your unsaved work");
}

/** Undo with nothing left to undo: refused, and nothing in the document changes. */
async function undoDoesNothing(page: Page, redo: number, hash: string) {
  await expect(hud(page)).toContainText(`undo 0 · redo ${redo}`);
  await page.keyboard.press("Control+z");
  await expect(page.locator("#hint")).toContainText("nothing to undo");
  await expect(hud(page)).toContainText(`undo 0 · redo ${redo}`);
  expect(await hashOf(page)).toBe(hash);
}

test("restored work of two steps: undo reads 2, and the third Undo does nothing", async ({ page }) => {
  test.setTimeout(60_000);
  const vp = await start(page);
  const fresh = await hashOf(page);
  await box(page);
  await expect(hud(page)).toContainText("undo 2 · redo 0");
  const drawn = await hashOf(page);
  await restoreAfterReload(page, "1 solid, 3 steps", 3);
  await expect(vp).toHaveAttribute("data-hash", drawn);
  await expect(hud(page)).toContainText("undo 2 · redo 0");
  await page.keyboard.press("Control+z");
  await expect(hud(page)).toContainText("undo 1 · redo 1");
  await page.keyboard.press("Control+z");
  // A new document's model, not an empty one's: the ground sketch is there.
  await expect(vp).toHaveAttribute("data-hash", fresh);
  await undoDoesNothing(page, 2, fresh);
  // Both steps come back, and the work is what it was.
  await page.keyboard.press("Control+y");
  await page.keyboard.press("Control+y");
  await expect(vp).toHaveAttribute("data-hash", drawn);
  await expect(hud(page)).toContainText("undo 2 · redo 0");
});

test("restored metric work: Undo stops at the new metric document, the kerf still 3 mm", async ({ page }) => {
  test.setTimeout(60_000);
  const vp = await start(page);
  const inch = await hashOf(page);
  await setUnits(page, "mm");
  await expect.poll(() => kerf(page)).toBe(0.003);
  const fresh = await hashOf(page);
  expect(fresh).not.toBe(inch);
  await box(page, "285,600", "19");
  await expect(hud(page)).toContainText("undo 2 · redo 0");
  await restoreAfterReload(page, "1 solid, 4 steps", 4);
  await expect(hud(page)).toContainText("undo 2 · redo 0");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(vp).toHaveAttribute("data-hash", fresh);
  await undoDoesNothing(page, 2, fresh);
  expect(await kerf(page)).toBe(0.003);
});

test("an opened file with one edit, restored: Undo stops at the file, its solids kept", async ({ page }) => {
  test.setTimeout(60_000);
  const shz = await buildShz((apply) => {
    for (const x of [0, 0.5]) {
      const { regions } = apply({ op: "add_rectangle", sketch: 1, x, y: 0, w: 0.3, h: 0.2 }) as { regions: number[] };
      apply({ op: "extrude", sketch: 1, region: regions[0], distance: 0.1 });
    }
  });
  const vp = await start(page);
  await page.getByTestId("file-input").setInputFiles({ name: "two.shz", mimeType: "application/octet-stream", buffer: shz });
  await expect(vp).toHaveAttribute("data-objects", "2");
  await expect(hud(page)).toContainText("undo 0 · redo 0");
  const opened = await hashOf(page);
  // One edit: both solids deleted.
  await page.keyboard.press("Space");
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Delete");
  await expect(vp).toHaveAttribute("data-objects", "0");
  await expect(hud(page)).toContainText("undo 1 · redo 0");
  await restoreAfterReload(page, "0 solids, 2 steps", 2);
  await expect(hud(page)).toContainText("undo 1 · redo 0");
  await page.keyboard.press("Control+z");
  await expect(vp).toHaveAttribute("data-objects", "2");
  await undoDoesNothing(page, 1, opened);
  await expect(vp).toHaveAttribute("data-objects", "2");
});

/** #202: a `.shz` as another program might write it: the solid `id` of `shz` has no exact
 * shape in scene.json, and geometry.glb gives it as two boxes in one mesh, which cannot be
 * one solid. */
function withMesh(shz: Buffer, id: number): Buffer {
  const files = unzipSync(shz);
  const scene = JSON.parse(new TextDecoder().decode(files["scene.json"])) as { objects: { id: number; brep?: unknown }[] };
  const object = scene.objects.find((o) => o.id === id)!;
  expect(object.brep).toBeTruthy();
  delete object.brep;
  const at: number[] = [];
  for (const z of [0, 0.5]) {
    const p = (i: number) => [i & 1 ? 0.3 : 0, z + (i & 4 ? 0.1 : 0), i & 2 ? -0.2 : 0]; // Y up
    for (const [a, b, c, d] of [[0, 2, 3, 1], [0, 1, 5, 4], [1, 3, 7, 5], [3, 2, 6, 7], [2, 0, 4, 6], [4, 5, 7, 6]]) for (const i of [a, b, c, a, c, d]) at.push(...p(i));
  }
  const gltf = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, extras: { sawhorse: { object: id } } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: at.length / 3, type: "VEC3" }],
    bufferViews: [{ buffer: 0, byteLength: at.length * 4 }],
    buffers: [{ byteLength: at.length * 4, uri: `data:application/octet-stream;base64,${Buffer.from(new Float32Array(at).buffer).toString("base64")}` }],
  };
  return Buffer.from(zipSync({ ...files, "scene.json": strToU8(JSON.stringify(scene)), "geometry.glb": strToU8(JSON.stringify(gltf)) }));
}

test("an opened file with a solid given only as a mesh, restored: Undo stops at the file, that solid kept", async ({ page }) => {
  test.setTimeout(60_000);
  let id = 0;
  const shz = await buildShz((apply) => {
    for (const x of [0, 0.5]) {
      const { regions } = apply({ op: "add_rectangle", sketch: 1, x, y: 0, w: 0.3, h: 0.2 }) as { regions: number[] };
      ({ object: id } = apply({ op: "extrude", sketch: 1, region: regions[0], distance: 0.1 }) as { object: number });
    }
  });
  const vp = await start(page);
  await page.getByTestId("file-input").setInputFiles({ name: "mesh.shz", mimeType: "application/octet-stream", buffer: withMesh(shz, id) });
  // The exact solid, and the mesh's two boxes.
  await expect(vp).toHaveAttribute("data-objects", "3");
  await expect(hud(page)).toContainText("undo 0 · redo 0");
  const opened = await hashOf(page);
  await page.keyboard.press("Space");
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Delete");
  await expect(vp).toHaveAttribute("data-objects", "0");
  await expect(hud(page)).toContainText("undo 1 · redo 0");
  // The file is one step of the log, the Delete the other.
  await restoreAfterReload(page, "0 solids, 2 steps", 2);
  await expect(hud(page)).toContainText("undo 1 · redo 0");
  await page.keyboard.press("Control+z");
  await expect(vp).toHaveAttribute("data-objects", "3");
  await undoDoesNothing(page, 1, opened);
  await expect(vp).toHaveAttribute("data-objects", "3");
  // Undo still answers: the Delete is redone, and undone.
  await page.keyboard.press("Control+y");
  await expect(vp).toHaveAttribute("data-objects", "0");
  await page.keyboard.press("Control+z");
  await expect(vp).toHaveAttribute("data-hash", opened);
});

type Hook = { kernelTest: { failNextImport(how: string): void; restarts(): number }; lastRestart?: { rebuilt: boolean; error: string | null } };

/** An import that fails inside the kernel (?kerneltest=1): the document is rebuilt from its log. */
async function rebuild(page: Page, times: number) {
  await page.evaluate(() => {
    const s = (window as unknown as { __sawhorse: Hook }).__sawhorse;
    delete s.lastRestart;
    s.kernelTest.failNextImport("panic");
  });
  await page.getByTestId("file-input").setInputFiles({ name: "box.stl", mimeType: "model/stl", buffer: Buffer.from("never read: the kernel fails first") });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __sawhorse: Hook }).__sawhorse.lastRestart ?? null), { timeout: 30_000 }).toMatchObject({ rebuilt: true, error: null });
  expect(await page.evaluate(() => (window as unknown as { __sawhorse: Hook }).__sawhorse.kernelTest.restarts())).toBe(times);
  await expect(page.locator("#hint")).toContainText("restarted from your last step");
}

test("a kernel rebuilt under an untouched document has nothing to undo, and the units still choose its stock", async ({ page }) => {
  test.setTimeout(60_000);
  const vp = await start(page, "/?io=basic&autosave=0&kerneltest=1");
  const inch = await hashOf(page);
  await rebuild(page, 1);
  await expect(vp).toHaveAttribute("data-hash", inch);
  await expect(hud(page)).toContainText("undo 0 · redo 0");
  await expect(page).toHaveTitle("Untitled - Sawhorse");
  // Still untouched, so a units change makes it again in the metric set (#58).
  await setUnits(page, "mm");
  await expect.poll(() => kerf(page)).toBe(0.003);
  const metric = await hashOf(page);
  expect(metric).not.toBe(inch);
  // The same for the metric document, back to inches.
  await rebuild(page, 2);
  await expect(vp).toHaveAttribute("data-hash", metric);
  await expect(hud(page)).toContainText("undo 0 · redo 0");
  await setUnits(page, "frac-in");
  await expect.poll(() => kerf(page)).toBe(IN / 8);
  await expect(vp).toHaveAttribute("data-hash", inch);
  await expect(hud(page)).toContainText("undo 0 · redo 0");
  await expect(page).toHaveTitle("Untitled - Sawhorse");
});

test("a kernel rebuilt under two steps of work leaves two to undo", async ({ page }) => {
  test.setTimeout(60_000);
  const vp = await start(page, "/?io=basic&autosave=0&kerneltest=1");
  const fresh = await hashOf(page);
  await box(page);
  await expect(hud(page)).toContainText("undo 2 · redo 0");
  const drawn = await hashOf(page);
  await rebuild(page, 1);
  await expect(vp).toHaveAttribute("data-hash", drawn);
  await expect(hud(page)).toContainText("undo 2 · redo 0");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(vp).toHaveAttribute("data-hash", fresh);
  await undoDoesNothing(page, 2, fresh);
});

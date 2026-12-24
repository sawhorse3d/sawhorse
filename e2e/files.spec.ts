import { expect, test, type Page } from "@playwright/test";
import { FAMILIES, rng } from "../src/io/corpus/models";
import { buildShz, openShz } from "./shz";
import { answerUnsaved, IN, near, solids, unsavedDialog, type Solid, type V3 } from "./helpers";

// Lane 6: the File menu, import, export, save and open, drag-and-drop, on the production
// browser build. `?io=basic` uses the file input and downloads (the File System Access
// pickers are native dialogs Playwright cannot drive); the same handlers run behind both.
const requireKernel = !!process.env.REQUIRE_KERNEL;

async function ready(page: Page) {
  await page.goto("/?io=basic");
  const vp = page.locator("main.vp");
  await expect(vp).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  const state = await vp.getAttribute("data-kernel");
  if (!requireKernel && state === "missing") test.skip(true, "kernel WASM not built (run npm run wasm)");
  await expect(vp).toHaveAttribute("data-kernel", "ready");
  return vp;
}

/** A binary STL of axis boxes (millimetres), optionally missing its last two triangles (open). */
function stlBoxes(boxes: { at: [number, number, number]; size: [number, number, number] }[], open = false): Buffer {
  const tris: number[][][] = [];
  for (const { at, size } of boxes) {
    const c = (i: number) => [at[0] + (i & 1 ? size[0] : 0), at[1] + (i & 2 ? size[1] : 0), at[2] + (i & 4 ? size[2] : 0)];
    for (const q of [
      [0, 2, 3, 1],
      [4, 5, 7, 6],
      [0, 1, 5, 4],
      [2, 6, 7, 3],
      [1, 3, 7, 5],
      [0, 4, 6, 2],
    ])
      tris.push([c(q[0]), c(q[1]), c(q[2])], [c(q[0]), c(q[2]), c(q[3])]);
  }
  if (open) tris.splice(-2, 2);
  const b = Buffer.alloc(84 + tris.length * 50);
  b.write("test stl", 0);
  b.writeUInt32LE(tris.length, 80);
  tris.forEach((t, k) => t.forEach((v, j) => v.forEach((x, a) => b.writeFloatLE(x, 84 + k * 50 + 12 + j * 12 + a * 4))));
  return b;
}

async function pick(page: Page, name: string, buffer: Buffer, mimeType = "application/octet-stream") {
  await page.getByTestId("file-input").setInputFiles({ name, mimeType, buffer });
}

async function menu(page: Page, top: string, ...path: string[]) {
  await page.getByRole("button", { name: top, exact: true }).click();
  for (const [i, label] of path.entries()) {
    const item = page.getByRole("menuitem", { name: label, exact: true });
    if (i < path.length - 1) await item.hover();
    else await item.click();
  }
}

async function download(page: Page, action: () => Promise<void>) {
  const [d] = await Promise.all([page.waitForEvent("download"), action()]);
  const path = await d.path();
  const fs = await import("node:fs");
  return { name: d.suggestedFilename(), bytes: fs.readFileSync(path) };
}

test("the File menu: open, save, import, units and every export", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "File", exact: true }).click();
  const items = page.getByRole("menu", { name: "File" }).locator(":scope > button, :scope > .subwrap > button");
  await expect(items).toHaveText([/New/, /Open…\s*Ctrl\+O/, "Close", /Save\s*Ctrl\+S/, /Save As…/, /Import…\s*Ctrl\+I/, /Import units/, /Export/, /Print Sheets…/]);
  await page.getByRole("menuitem", { name: "Export", exact: true }).hover();
  await expect(page.getByRole("menu", { name: "Export" }).getByRole("menuitem")).toHaveText([
    "STL…",
    "3MF…",
    "glTF (GLB)…",
    "OBJ…",
    "DXF (3D)…",
    "DXF outline of selected face…",
    "SVG drawing of this view…",
    "SVG outline of selected face…",
    // Lane 12: a section plane's slice (greyed out until the model has a section plane).
    "Section slice (SVG)…",
    "Section slice (DXF)…",
    // Lane 12: every drawing sheet as one PDF (greyed out until there is a sheet).
    "Sheets (PDF)…",
  ]);
  await expect(page.getByRole("menuitem", { name: "Section slice (SVG)…" })).toBeDisabled();
  await expect(page.getByRole("menuitem", { name: "Sheets (PDF)…" })).toBeDisabled();
});

test("import an STL, export STL and 3MF, re-import the STL", async ({ page }) => {
  const vp = await ready(page);
  await pick(page, "blocks.stl", stlBoxes([{ at: [0, 0, 0], size: [100, 200, 50] }]));
  await expect(vp).toHaveAttribute("data-objects", "1");
  await expect(page.getByTestId("import-report")).toContainText("Imported blocks.stl: 1 solid");
  await expect(page.getByTestId("import-report")).toContainText("STL has no units; read as millimetres");
  const volume = Number(await vp.getAttribute("data-volume"));
  expect(volume).toBeCloseTo(0.001, 9);

  const stl = await download(page, () => menu(page, "File", "Export", "STL…"));
  expect(stl.name).toBe("Untitled.stl");
  expect(stl.bytes.readUInt32LE(80)).toBe(12);
  expect(stl.bytes.length).toBe(84 + 12 * 50);
  const tmf = await download(page, () => menu(page, "File", "Export", "3MF…"));
  expect(tmf.name).toBe("Untitled.3mf");
  expect(tmf.bytes.subarray(0, 2).toString()).toBe("PK");

  // Round trip: our STL comes back as the same box, beside the first.
  await pick(page, "again.stl", stl.bytes);
  await expect(vp).toHaveAttribute("data-objects", "2");
  expect(Number(await vp.getAttribute("data-volume"))).toBeCloseTo(0.002, 9);
  // One undo step per import.
  await page.keyboard.press("Control+z");
  await expect(vp).toHaveAttribute("data-objects", "1");
});

// Lane 34 (#47, #48): Sawhorse writes STL and OBJ in millimetres and says so inside the file,
// but the importer read them in File > Import units: with it on Inches, every export and
// import made a part 25.4 times bigger. Sawhorse's own files now come back at their size.
test("with Import units on Inches, an STL and an OBJ that Sawhorse exported come back at their size", async ({ page }) => {
  const vp = await ready(page);
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Import units", exact: true }).hover();
  await page.getByRole("menuitemcheckbox", { name: "Inches (STL, OBJ, unitless DXF)" }).click();
  expect(await page.evaluate(() => localStorage.getItem("sawhorse.importUnits"))).toBe("in");
  const rail: V3 = [48, 3.5, 1.5];
  const size = (s: Solid) => s.max.map((m, k) => m - s.min[k]) as V3;
  const volume = 48 * 3.5 * 1.5 * IN ** 3;

  // Another program's STL (a header that is not ours), its numbers in inches: the menu holds.
  await pick(page, "rail.stl", stlBoxes([{ at: [0, 0, 0], size: rail }]));
  await expect(vp).toHaveAttribute("data-objects", "1");
  await expect(page.getByTestId("import-report")).toContainText("STL has no units; read as inches (File > Import units)");
  near(size((await solids(page))[0]), rail);

  // Our STL, out and back in: 48 in long, not 48 x 25.4.
  const stl = await download(page, () => menu(page, "File", "Export", "STL…"));
  expect(stl.bytes.subarray(0, 35).toString("latin1")).toBe("Sawhorse binary STL; units mm; Z up");
  await pick(page, "rail-again.stl", stl.bytes);
  await expect(vp).toHaveAttribute("data-objects", "2");
  await expect(page.getByTestId("import-report")).toContainText("Sawhorse STL: read as millimetres, as its header says (File > Import units is for other STL files)");
  for (const s of await solids(page)) near(size(s), rail);
  expect(Number(await vp.getAttribute("data-volume"))).toBeCloseTo(2 * volume, 7);

  // Our OBJ of both rails, out and back in.
  const obj = await download(page, () => menu(page, "File", "Export", "OBJ…"));
  expect(obj.bytes.toString("utf8").split("\n")[0]).toBe("# Sawhorse OBJ; units mm; Z up");
  await pick(page, "rails.obj", obj.bytes);
  await expect(vp).toHaveAttribute("data-objects", "4");
  await expect(page.getByTestId("import-report")).toContainText("Sawhorse OBJ: read as millimetres, as its first line says (File > Import units is for other OBJ files)");
  for (const s of await solids(page)) near(size(s), rail);
  expect(Number(await vp.getAttribute("data-volume"))).toBeCloseTo(4 * volume, 7);
});

test("an open mesh comes in visible, is named in the HUD, and STL export refuses it by name", async ({ page }) => {
  const vp = await ready(page);
  await pick(page, "tray.stl", stlBoxes([{ at: [0, 0, 0], size: [50, 50, 20] }], true));
  await expect(page.getByTestId("import-report")).toContainText("kept as a mesh, not a solid: 4 open edges");
  await expect(vp).toHaveAttribute("data-objects", "0");
  await expect(page.locator(".hud")).toContainText("1 mesh not solid (imported)");
  expect(Number(await vp.getAttribute("data-triangles"))).toBe(10);
  await menu(page, "File", "Export", "STL…");
  await expect(page.locator(".vcb")).toContainText('Export refused: the imported mesh "tray" is not a solid (4 open edges)');
  // GLB still takes it.
  const glb = await download(page, () => menu(page, "File", "Export", "glTF (GLB)…"));
  expect(glb.bytes.subarray(0, 4).toString()).toBe("glTF");
  await menu(page, "Edit", "Delete Imported Meshes");
  await expect(page.locator(".hud")).not.toContainText("not solid");
});

test("save as .shz, start a new model, open the file again", async ({ page }) => {
  const vp = await ready(page);
  await pick(page, "parts.stl", stlBoxes([{ at: [0, 0, 0], size: [40, 40, 40] }, { at: [100, 0, 0], size: [20, 30, 10] }]));
  await expect(vp).toHaveAttribute("data-objects", "2");
  await expect(page).toHaveTitle("• Untitled - Sawhorse");
  const hash = await vp.getAttribute("data-hash");
  const saved = await download(page, () => page.keyboard.press("Control+s"));
  expect(saved.name).toBe("Untitled.shz");
  expect(saved.bytes.subarray(30, 38).toString()).toBe("mimetype");
  await expect(page).toHaveTitle("Untitled - Sawhorse");
  await menu(page, "File", "New");
  await expect(vp).toHaveAttribute("data-objects", "0");
  await pick(page, "parts.shz", saved.bytes);
  await expect(vp).toHaveAttribute("data-objects", "2");
  await expect(vp).toHaveAttribute("data-hash", hash!);
  await expect(page).toHaveTitle("parts - Sawhorse");
  // Nothing to undo in a freshly opened file.
  await expect(page.locator(".hud")).toContainText("undo 0");
});

// Lane 28: when Save's own file would not open as the same model (the read-back check, made
// to fail here through ?kerneltest=1), nothing is written, the status says what to do, and the
// work stays: the model, its undo, the unsaved mark. The next Ctrl+S saves it.
test("a save refused by its read-back check writes nothing and keeps the unsaved work", async ({ page }) => {
  await page.goto("/?io=basic&kerneltest=1");
  const vp = page.locator("main.vp");
  await expect(vp).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  if (!requireKernel && (await vp.getAttribute("data-kernel")) === "missing") test.skip(true, "kernel WASM not built (run npm run wasm)");
  await expect(vp).toHaveAttribute("data-kernel", "ready");
  await pick(page, "parts.stl", stlBoxes([{ at: [0, 0, 0], size: [40, 40, 40] }, { at: [100, 0, 0], size: [20, 30, 10] }]));
  await expect(vp).toHaveAttribute("data-objects", "2");
  const hash = await vp.getAttribute("data-hash");
  await expect(page).toHaveTitle("• Untitled - Sawhorse");
  const downloads: string[] = [];
  page.on("download", (d) => downloads.push(d.suggestedFilename()));
  await page.evaluate(() => (window as unknown as { __sawhorse: { kernelTest: { failNextSave(): void } } }).__sawhorse.kernelTest.failNextSave());
  await page.keyboard.press("Control+s");
  await expect(page.locator("#hint")).toHaveText(
    "Can't do that. Could not save: the saved copy would not have opened as the same model, so nothing was written; File > Export keeps the shapes. Please report this.",
  );
  expect(downloads).toEqual([]);
  // The work is all still there, unsaved, and undoable.
  await expect(page).toHaveTitle("• Untitled - Sawhorse");
  await expect(vp).toHaveAttribute("data-objects", "2");
  await expect(vp).toHaveAttribute("data-hash", hash!);
  await expect(page.locator(".hud")).toContainText("undo 1");
  // Export still writes the shapes.
  const stl = await download(page, () => menu(page, "File", "Export", "STL…"));
  expect(stl.bytes.length).toBeGreaterThan(84);
  // The next save writes the model, and it opens as the same one.
  const saved = await download(page, () => page.keyboard.press("Control+s"));
  await expect(page).toHaveTitle("Untitled - Sawhorse");
  await menu(page, "File", "New");
  await expect(vp).toHaveAttribute("data-objects", "0");
  await pick(page, "parts.shz", saved.bytes);
  await expect(vp).toHaveAttribute("data-hash", hash!);
});

test("over unsaved changes, Open and New wait for the answer: Cancel keeps the model, Discard Changes goes ahead", async ({ page }) => {
  // #120: the question is the app's own dialog (every answer on every path: e2e/unsaved.spec.ts).
  const natives: string[] = [];
  page.on("dialog", (d) => {
    natives.push(d.message());
    void d.dismiss();
  });
  const vp = await ready(page);
  await pick(page, "parts.stl", stlBoxes([{ at: [0, 0, 0], size: [40, 40, 40] }]));
  await expect(vp).toHaveAttribute("data-objects", "1");
  const saved = await download(page, () => page.keyboard.press("Control+s"));
  await expect(page).toHaveTitle("Untitled - Sawhorse");
  // An import adds to the model: unsaved changes.
  await pick(page, "more.stl", stlBoxes([{ at: [100, 0, 0], size: [20, 30, 10] }]));
  await expect(vp).toHaveAttribute("data-objects", "2");
  await expect(page).toHaveTitle("• Untitled - Sawhorse");

  // Open over them: asked, and nothing happens until the answer. Cancel keeps the model.
  await pick(page, "parts.shz", saved.bytes);
  await expect(unsavedDialog(page).locator(".question")).toHaveText("Save the changes to Untitled.shz?");
  await expect(vp).toHaveAttribute("data-objects", "2");
  await answerUnsaved(page, "Cancel");
  await expect(unsavedDialog(page)).toHaveCount(0);
  await expect(vp).toHaveAttribute("data-objects", "2");
  await expect(page).toHaveTitle("• Untitled - Sawhorse");

  // New over them: asked, and Cancel keeps the model.
  await menu(page, "File", "New");
  await answerUnsaved(page, "Cancel");
  await expect(unsavedDialog(page)).toHaveCount(0);
  await expect(vp).toHaveAttribute("data-objects", "2");

  // Discard Changes opens the file.
  await pick(page, "parts.shz", saved.bytes);
  await answerUnsaved(page, "Discard Changes");
  await expect(vp).toHaveAttribute("data-objects", "1");
  await expect(page).toHaveTitle("parts - Sawhorse");
  // The browser's own confirm was never used.
  expect(natives).toEqual([]);
});

test("the 3D view saved as SVG from inside a room has the edges that pass the eye (#218)", async ({ page }) => {
  // Four walls 2.4 m high, and a scene looking along them from inside.
  const shz = await buildShz((apply) => {
    apply({ op: "add_rectangle", sketch: 1, x: 0, y: 0, w: 4, h: 3 });
    apply({ op: "add_rectangle", sketch: 1, x: 0.2, y: 0.2, w: 3.6, h: 2.6 });
    apply({ op: "extrude", sketch: 1, region: 1, distance: 2.4 });
    apply({ op: "add_scene", scene: { name: "Inside", eye: [1, 1.5, 1.2], target: [3.8, 1.5, 1.2], up: [0, 0, 1], fov: 60, parallel: false } });
  });
  await openShz(page, shz, 1, "room.shz");
  await page.locator(".scenes").getByRole("tab", { name: "Inside" }).click();
  await expect(page.locator("#hint")).toContainText("Scene 'Inside'");
  const file = await download(page, () => menu(page, "File", "Export", "SVG drawing of this view…"));
  expect(file.name).toBe("room.svg");
  const svg = file.bytes.toString("utf8");
  const [w, h] = svg.match(/viewBox="0 0 (\S+) (\S+)"/)!.slice(1).map(Number);
  const lines = [...svg.matchAll(/M(\S+) (\S+?)L(\S+) ([\d.-]+)/g)].map((m) => m.slice(1).map(Number));
  const inside = (x: number, y: number) => x > 0 && x < w && y > 0 && y < h;
  // From each corner of the far wall, 2.8 m off, a line runs out to the edge of the picture.
  const k = h / 2 / Math.tan(Math.PI / 6) / 2.8;
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const [cx, cy] = [w / 2 + sx * 1.3 * k, h / 2 + sy * 1.2 * k];
    const from = lines.filter(([a, b, c, d]) => [[a, b, c, d], [c, d, a, b]].some(([x, y, u, v]) => Math.hypot(x - cx, y - cy) < 0.01 && !inside(u, v)));
    expect(from.length, `${cx} ${cy} in ${JSON.stringify(lines)}`).toBeGreaterThan(0);
  }
  await page.screenshot({ path: "test-results/view-svg-218.png" });
});

test("drag and drop: an SVG becomes sketch regions on the ground", async ({ page }) => {
  const vp = await ready(page);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100"><rect x="10" y="10" width="50" height="30"/><circle cx="80" cy="70" r="10"/></svg>`;
  const dt = await page.evaluateHandle((text) => {
    const d = new DataTransfer();
    d.items.add(new File([text], "plate.svg", { type: "image/svg+xml" }));
    return d;
  }, svg);
  await page.dispatchEvent("#app", "dragover", { dataTransfer: dt });
  await expect(page.locator(".drop-hint")).toBeVisible();
  await page.dispatchEvent("#app", "drop", { dataTransfer: dt });
  await expect(page.getByTestId("import-report")).toContainText("Imported plate.svg: 0 solids, strokes in 1 sketch");
  await expect(page.locator(".hud")).toContainText("Sketch: 2 regions");
  await expect(vp).toHaveAttribute("data-kernel", "ready");
});

test("a SketchUp file imports through openskp: the named Top and the Leg's instances as components", async ({ page }) => {
  const vp = await ready(page);
  const bytes = Buffer.from(FAMILIES.table(rng(7)).toBytes());
  await pick(page, "table.skp", bytes);
  await expect(page.getByTestId("import-report")).toContainText("Imported table.skp: 5 solids", { timeout: 15_000 });
  // Lane 15: the Top is placed once, but its definition is named, so it is a component too.
  await expect(page.getByTestId("import-report")).toContainText("5 component instances (2 components)");
  // The Outliner shows the legs as one component placed four times.
  await expect(page.locator(".outline li", { hasText: "component · 4 of 4" })).toBeVisible();
  await expect(vp).toHaveAttribute("data-objects", "5");
  await expect(vp).toHaveAttribute("data-watertight", "true");
});

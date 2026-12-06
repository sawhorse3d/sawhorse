import { expect, test, type Page } from "@playwright/test";
import { at, solids, type Solid, type V3 } from "./helpers";
import { drawRoom, placeAt, selectCabinet, start as kitchenStart } from "./kitchen";

// A base frame goes with the cabinet it stands under (plugins/cabinet-generator/follow.js): a
// tall pantry on its own ladder base moves with the Move tool, and one Ctrl+Z puts both back; a
// frame under two cabinets is refit when one of them is moved away. Each drives the app as a
// person would and reads the solids back (a frame's solids sit under 4 in, a cabinet's above).

const CABINET = "com.sawhorse3d.cabinet-generator";
const panel = `${CABINET}/cabinet`;
const rows = `${CABINET}/rows`;
const requireKernel = !!process.env.REQUIRE_KERNEL;

async function start(page: Page) {
  await page.goto("/?autosave=0&io=basic");
  const vp = page.locator("main.vp");
  await expect(vp).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  if (!requireKernel && (await vp.getAttribute("data-kernel")) === "missing") test.skip(true, "kernel WASM not built");
  await expect(vp).toHaveAttribute("data-kernel", "ready");
  await page.getByRole("tab", { name: "Kitchen" }).click();
  const row = page.locator(`.plugin-row[data-plugin="${CABINET}"]`);
  await row.locator('[data-do="enable"]').click();
  await page.getByRole("dialog", { name: "Enable Cabinet generator" }).getByRole("button", { name: "Enable" }).click();
  await expect(row).toHaveAttribute("data-status", "running", { timeout: 10_000 });
}

const hint = (page: Page) => page.locator("#hint");
const gen = (page: Page) => page.locator(`[data-panel="${panel}"] [data-action="generate"]`);
const action = (page: Page, p: string, id: string) => page.locator(`[data-panel="${p}"] [data-action="${id}"]`);
const status = (page: Page) => page.locator(`[data-panel="${panel}"] [data-note="status"]`);
const rowNote = (page: Page) => page.locator(`[data-panel="${rows}"] [data-note="row"]`);

async function choose(page: Page, id: string, value: string) {
  const head = page.locator(`[data-panel="${panel}"] [data-section="secSize"]`);
  if ((await head.getAttribute("aria-expanded")) !== "true") await head.click();
  await page.locator(`[data-panel="${panel}"] [data-field="${id}"]`).selectOption(value);
}
async function make(page: Page, n: number) {
  await gen(page).click();
  await expect(hint(page)).toContainText(`Made Cabinet ${n}`);
}
async function clickAt(page: Page, p: V3) {
  const [x, y] = await at(page, p);
  await page.mouse.click(x, y);
}
/** The frame's solids sit under 4 in (the frame is 4 in high); a cabinet's above. */
const frameSolids = (ss: Solid[]) => ss.filter((s) => s.max[2] <= 4 + 1e-3);
const cabSolids = (ss: Solid[]) => ss.filter((s) => s.min[2] >= 4 - 1e-3);
/** The least x of the cabinets, and of the frame, in inches. */
async function xs(page: Page) {
  const ss = await solids(page);
  return {
    cab: Math.min(...cabSolids(ss).map((s) => s.min[0])),
    frame: Math.min(...frameSolids(ss).map((s) => s.min[0])),
  };
}
/** A frame's extent along x, in inches, for the frames left of x = 30 (to tell the two apart). */
async function frameLeft(page: Page) {
  const ss = frameSolids(await solids(page));
  return Math.max(...ss.filter((s) => s.min[0] < 30).map((s) => s.max[0])) - Math.min(...ss.filter((s) => s.min[0] < 30).map((s) => s.min[0]));
}

/** Move the selection `d` in along red with the Move tool, typed, as move.spec does. */
async function moveRight(page: Page, from: V3, d: number) {
  await page.keyboard.press("m");
  const [x, y] = await at(page, from);
  await page.mouse.move(x, y, { steps: 3 });
  await page.mouse.click(x, y);
  const [x2, y2] = await at(page, [from[0] + d + 4, from[1], from[2]]);
  await page.mouse.move(x2, y2, { steps: 6 });
  await page.keyboard.type(String(d));
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Space");
}

test("a tall pantry on its own ladder base moves with the Move tool, and one Ctrl+Z puts both back", async ({ page }) => {
  await start(page);
  await choose(page, "base", "none");
  await make(page, 1);
  await clickAt(page, [12, 11.6, 34.5]);
  await expect(status(page)).toContainText("Cabinet 1 is selected");
  await action(page, rows, "makeBase").click();
  await expect(hint(page)).toContainText("Made Base frame 1");
  await page.waitForTimeout(1500);
  const before = await xs(page);
  // Select the cabinet alone and move it 30 in along red: its frame comes with it, one step.
  await clickAt(page, [12, 11.6, 34.5]);
  await moveRight(page, [12, 11.6, 34.5], 30);
  await expect.poll(async () => (await xs(page)).cab).toBeCloseTo(before.cab + 30, 3);
  await page.waitForTimeout(500);
  const moved = await xs(page);
  expect(moved.frame).toBeCloseTo(before.frame + 30, 3);
  // One undo takes both back.
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await xs(page)).cab).toBeCloseTo(before.cab, 3);
  const undone = await xs(page);
  expect(undone.frame).toBeCloseTo(before.frame, 3);
});

test("a frame under two cabinets is refit when one is moved away, and the moved one gets a frame of its own", async ({ page }) => {
  await start(page);
  await choose(page, "base", "none");
  await make(page, 1);
  await choose(page, "place", "apart");
  await make(page, 2);
  await page.keyboard.press("Control+a");
  await action(page, rows, "lineUp").click();
  await expect(hint(page)).toContainText("Lined up 2 cabinets");
  await page.waitForTimeout(1000);
  await clickAt(page, [12, 11.6, 34.5]);
  await expect(rowNote(page)).toContainText("Row of 2");
  await action(page, rows, "makeBase").click();
  await expect(hint(page)).toContainText("Made Base frame 1");
  await page.waitForTimeout(1500);
  const full = await frameLeft(page);
  expect(full).toBeCloseTo(48, 3);
  // Cabinet 2 (the right one, starting at 24 in) moved 30 in: it stands off the frame.
  await clickAt(page, [36, 11.6, 34.5]);
  await moveRight(page, [36, 11.6, 34.5], 30);
  await expect.poll(async () => frameLeft(page)).toBeCloseTo(24, 3);
  await page.waitForTimeout(800);
  expect(await frameLeft(page)).toBeCloseTo(24, 3);
  // The moved cabinet's own frame stands on the floor under it (its solids under 4 in, from x = 54 in on),
  // and the cabinet keeps its height: its bottom a frame high, not inside the frame.
  const ss = await solids(page);
  const own = frameSolids(ss).filter((s) => s.min[0] >= 54 - 1e-3);
  expect(own.length).toBeGreaterThan(0);
  expect(Math.min(...own.map((s) => s.min[2]))).toBeCloseTo(0, 3);
  expect(Math.min(...cabSolids(ss).filter((s) => s.min[0] >= 54 - 1e-3).map((s) => s.min[2]))).toBeCloseTo(4, 3);
  // One undo puts the cabinet back on the frame, and the frame back to 48 in.
  await page.keyboard.press("Control+z");
  await expect.poll(async () => frameLeft(page)).toBeCloseTo(48, 3);
});

test("a frame goes with the cabinet the room's Place tool puts on a run, and one Ctrl+Z puts both back", async ({ page }) => {
  // The room's Place is a plugin's own batch (not the Move tool): the frame must follow it too.
  await kitchenStart(page, true);
  await drawRoom(page, 60, 36);
  await choose(page, "base", "none");
  await make(page, 1);
  await selectCabinet(page, "Cabinet 1");
  await action(page, rows, "makeBase").click();
  await expect(hint(page)).toContainText("Made Base frame 1");
  await page.waitForTimeout(1500);
  const before = await xs(page);
  const stood = frameSolids(await solids(page));
  expect(Math.min(...stood.map((s) => s.min[2]))).toBeCloseTo(0, 3);
  // Carry Cabinet 1 to the wall at y = 0, its centre 40 in along it: it starts run A there, on its frame.
  await selectCabinet(page, "Cabinet 1");
  await placeAt(page, 40, 3);
  await expect.poll(async () => (await xs(page)).cab, { timeout: 10_000 }).toBeCloseTo(28, 2);
  await page.waitForTimeout(800);
  const placed = await solids(page);
  // The room keeps a record of each run as a thin solid on the floor: not the frame.
  const frame = frameSolids(placed).filter((s) => s.max[2] > 1);
  const cab = cabSolids(placed);
  expect(frame.length).toBe(stood.length);
  // The frame stands on the floor under the cabinet: same left edge, the cabinet's bottom on its top.
  expect(Math.min(...frame.map((s) => s.min[0]))).toBeCloseTo(28, 2);
  expect(Math.min(...frame.map((s) => s.min[2]))).toBeCloseTo(0, 3);
  expect(Math.min(...cab.map((s) => s.min[2]))).toBeCloseTo(Math.max(...frame.map((s) => s.max[2])), 3);
  // One undo takes both back.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await xs(page)).cab).toBeCloseTo(before.cab, 3);
  expect((await xs(page)).frame).toBeCloseTo(before.frame, 3);
});

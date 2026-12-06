import { expect, test, type Page } from "@playwright/test";
import { at, point, solids, type, type V3 } from "./helpers";

// Room layout, appliances: a tall run on a room wall, a refrigerator placed from the panel. It is a placeholder box in
// the model (inches, read back here), it is left out of the cut list with the rest of the room, and the status says so.

const ROOM = "com.sawhorse3d.room-layout";
const panel = `${ROOM}/room`;
const requireKernel = !!process.env.REQUIRE_KERNEL;

async function enable(page: Page, id: string, name: string) {
  const row = page.locator(`.plugin-row[data-plugin="${id}"]`);
  await row.locator('[data-do="enable"]').click();
  await page.getByRole("dialog", { name: `Enable ${name}` }).getByRole("button", { name: "Enable" }).click();
  await expect(row).toHaveAttribute("data-status", "running", { timeout: 10_000 });
}

async function start(page: Page) {
  await page.goto("/?autosave=0&io=basic");
  const vp = page.locator("main.vp");
  await expect(vp).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  if (!requireKernel && (await vp.getAttribute("data-kernel")) === "missing") test.skip(true, "kernel WASM not built");
  await expect(vp).toHaveAttribute("data-kernel", "ready");
  await page.getByRole("tab", { name: "Plugins" }).click();
  await enable(page, ROOM, "Room layout");
}

const action = (page: Page, p: string, id: string) => page.locator(`[data-panel="${p}"] [data-action="${id}"]`);
async function openSection(page: Page, id: string) {
  const head = page.locator(`[data-panel="${panel}"] [data-section="${id}"]`);
  if ((await head.getAttribute("aria-expanded")) !== "true") await head.click();
  await expect(head).toHaveAttribute("aria-expanded", "true");
}
type GNode = { id: number; kind: string; name: string | null; label: string; parent: number | null };
const graph = (page: Page) => page.evaluate(() => (window as unknown as { __sawhorse: { graph(): { nodes: GNode[] } } }).__sawhorse.graph());
const tops = async (page: Page) => (await graph(page)).nodes.filter((n) => n.parent === null).map((n) => n.name ?? n.label);
async function aim(page: Page, p: V3, shows: RegExp) {
  await point(page, p);
  const vcb = page.locator("#vcb");
  if (await vcb.evaluate((el) => el === document.activeElement)) await page.waitForTimeout(400);
  else await expect(vcb).toHaveValue(shows);
}
async function clickPt(page: Page, p: V3) {
  await point(page, p);
  const [x, y] = await at(page, p);
  await page.mouse.click(x, y);
}

/** Walls 42 x 30 in, typed, closed (as the room-layout spec draws it). */
async function drawRoom(page: Page) {
  await action(page, panel, "paint_wall").click();
  await clickPt(page, [0, 0, 0]);
  await aim(page, [20, 0, 0], /^20\b/);
  await type(page, "42");
  await aim(page, [42, 15, 0], /^15\b/);
  await type(page, "30");
  await aim(page, [20, 30, 0], /^22\b/);
  await type(page, "42");
  await clickPt(page, [0, 0, 0]);
  await expect.poll(() => tops(page)).toContain("Room");
  // Raised, as Draw walls made them before the painter: the specs here build on solid walls.
  await action(page, panel, "raise").click();
  await expect(action(page, panel, "unraise")).toBeVisible();
}

test("a refrigerator on a tall run is a placeholder box, never cut", async ({ page }) => {
  await start(page);
  await drawRoom(page);

  // A tall run, 40 in along wall 1 from 1 1/2 in in: the run the fridge goes on (a 36 in fridge and 1/2 in either side).
  await openSection(page, "runs");
  await page.locator(`[data-panel="${panel}"] [data-field="runKind"]`).selectOption("tall");
  await action(page, panel, "drawRun").click();
  await clickPt(page, [1.5, 1, 0]);
  await aim(page, [30, 1, 0], /\d/);
  await type(page, "40");

  // The refrigerator: the kind, then Add. It goes at the first space that holds it with its sides.
  await openSection(page, "appliances");
  await page.locator(`[data-panel="${panel}"] [data-field="appKind"]`).selectOption("refrigerator");
  await action(page, panel, "appAdd").click();
  const status = page.locator(`[data-panel="${panel}"] [data-section="appliances"]`);
  await expect(status).toContainText("Refrigerator");

  // Its box in the model (inches): 36 wide, 70 high, inside the room's 42 in wall and not a cabinet.
  const fridge = (await solids(page)).find((s) => Math.abs(s.max[0] - s.min[0] - 36) < 0.01 && Math.abs(s.max[2] - 70) < 0.01);
  expect(fridge, "the refrigerator's box").toBeTruthy();
  expect(fridge!.min[0]).toBeGreaterThan(0);
  expect(fridge!.max[0]).toBeLessThan(42);

  // Left out of the cut list with the room: nothing named Refrigerator, and the room is not counted.
  const list = await page.evaluate(async () => (await (window as unknown as { __sawhorse: { cutList(): Promise<{ rows: { name: string; included: boolean }[] }> } }).__sawhorse.cutList()).rows);
  expect(list.find((r) => r.name === "Room")?.included).toBe(false);
  expect(list.some((r) => /refrigerator/i.test(r.name))).toBe(false);
});

test("a refrigerator's style sets its doors, and the panel says the gap fits", async ({ page }) => {
  await start(page);
  await drawRoom(page);
  await openSection(page, "runs");
  await page.locator(`[data-panel="${panel}"] [data-field="runKind"]`).selectOption("tall");
  await action(page, panel, "drawRun").click();
  await clickPt(page, [1.5, 1, 0]);
  await aim(page, [30, 1, 0], /\d/);
  await type(page, "40");

  await openSection(page, "appliances");
  await page.locator(`[data-panel="${panel}"] [data-field="appKind"]`).selectOption("refrigerator");
  await page.locator(`[data-panel="${panel}"] [data-field="appRun"]`).selectOption("A");
  // The gap on the run: 40 in, and a 36 in fridge with 1/2 in either side (37 in) fits.
  await expect(page.locator(`[data-panel="${panel}"]`)).toContainText("Gap 40 in: fits a refrigerator (37 in with its sides).");
  await action(page, panel, "appAdd").click();

  // Its style starts as French door; a single door is one door across its width (36 in less the 1/8 in gaps).
  await expect(page.locator(`[data-panel="${panel}"] [data-field="appStyle"]`)).toHaveValue("french");
  if (process.env.SKETCH_SHOTS) {
    await page.getByRole("button", { name: "Iso", exact: true }).click();
    await page.keyboard.press("Shift+Z");
    const [x, y] = await at(page, [20, 15, 35]);
    await page.mouse.move(x, y);
    for (let k = 0; k < 3; k++) await page.mouse.wheel(0, -240);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${process.env.SKETCH_SHOTS}/fridge-french.png` });
    await page.getByRole("button", { name: "Top", exact: true }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${process.env.SKETCH_SHOTS}/fridge-top.png` });
  }
  await page.locator(`[data-panel="${panel}"] [data-field="appStyle"]`).selectOption("single");
  const singles = async () => (await solids(page)).filter((s) => Math.abs(s.max[0] - s.min[0] - 35.875) < 0.01 && s.min[2] > 1 && Math.abs(s.max[2] - 70) < 0.1);
  await expect.poll(async () => (await singles()).length).toBe(1);
});

test("a refrigerator's details change its drawing, and a value that cannot be is refused", async ({ page }) => {
  await start(page);
  await drawRoom(page);
  await openSection(page, "runs");
  await page.locator(`[data-panel="${panel}"] [data-field="runKind"]`).selectOption("tall");
  await action(page, panel, "drawRun").click();
  await clickPt(page, [1.5, 1, 0]);
  await aim(page, [30, 1, 0], /\d/);
  await type(page, "40");
  await openSection(page, "appliances");
  await page.locator(`[data-panel="${panel}"] [data-field="appKind"]`).selectOption("refrigerator");
  await page.locator(`[data-panel="${panel}"] [data-field="appRun"]`).selectOption("A");
  await action(page, panel, "appAdd").click();

  // A side-by-side: its freezer door a quarter of the width (9 in) less the 1/8 in gap, its other door the rest less the gap.
  await page.locator(`[data-panel="${panel}"] [data-field="appStyle"]`).selectOption("side");
  const freezer = page.locator(`[data-panel="${panel}"] [data-field="appFSideFreezer"]`);
  await freezer.fill("25");
  await freezer.press("Enter");
  const has = async (w: number) => (await solids(page)).some((s) => Math.abs(s.max[0] - s.min[0] - w) < 0.01 && Math.abs(s.max[2] - 69.9375) < 0.01);
  await expect.poll(() => has(8.875)).toBe(true);
  expect(await has(26.875)).toBe(true);

  // Zero is refused: the room keeps its doors, and the field goes back to the 25 saved.
  await freezer.fill("0");
  await freezer.press("Enter");
  await expect(freezer).toHaveValue("25");
  expect(await has(8.875)).toBe(true);
});

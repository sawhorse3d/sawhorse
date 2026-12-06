import { expect, test, type Page } from "@playwright/test";
import { at, floorShown, point, solids, type, type V3 } from "./helpers";

// Room layout: draw a room's walls on the floor, a run along one wall, make a cabinet with the
// cabinet generator and place it on the run. Reads the model back: the room's walls, the
// cabinet's place (back on the wall, at the run's left end) and its label, and an undo.

const ROOM = "com.sawhorse3d.room-layout";
const CABINET = "com.sawhorse3d.cabinet-generator";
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
  await page.getByRole("tab", { name: "Kitchen" }).click();
  await enable(page, ROOM, "Room layout");
}

const action = (page: Page, p: string, id: string) => page.locator(`[data-panel="${p}"] [data-action="${id}"]`);
async function openSection(page: Page, id: string) {
  const head = page.locator(`[data-panel="${panel}"] [data-section="${id}"]`);
  if ((await head.getAttribute("aria-expanded")) !== "true") await head.click();
  await expect(head).toHaveAttribute("aria-expanded", "true");
}
type GNode = { id: number; kind: string; name: string | null; label: string; parent: number | null; locked?: boolean };
const graph = (page: Page) => page.evaluate(() => (window as unknown as { __sawhorse: { graph(): { nodes: GNode[] } } }).__sawhorse.graph());
const tops = async (page: Page) => (await graph(page)).nodes.filter((n) => n.parent === null).map((n) => n.name ?? n.label);
/** Point the cursor and wait for the tool to have it: the value box shows the length to it,
 * unless it still has the keyboard from a length just typed (then it keeps what was typed, and
 * the tool is given a moment). */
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

/** Type into a field of the room panel and commit it. */
async function field(page: Page, id: string, value: string) {
  const input = page.locator(`[data-panel="${panel}"] [data-field="${id}"]`);
  await input.fill(value);
  await input.press("Enter");
}

/** Walls 42 x 30 in (small enough for the empty model's view), typed, closed. */
async function drawRoom(page: Page) {
  await action(page, panel, "paint_wall").click();
  await floorShown(page);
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
  // A room this small: closer, so the aims below are not a few pixels from its midpoints.
  await page.keyboard.press("Shift+Z");
}

test("draw a room, a run on it, and place a cabinet on the run, labelled", async ({ page }) => {
  await start(page);
  // 1. Walls.
  await drawRoom(page);
  // Four walls, standing outside the room's inside faces.
  const walls = (await solids(page)).filter((s) => s.max[2] > 90);
  expect(walls.length).toBe(4);
  for (const w of walls) {
    const inside = w.min[0] > 0.01 && w.max[0] < 41.99 && w.min[1] > 0.01 && w.max[1] < 29.99;
    expect(inside).toBe(false);
  }

  // 2. A 36 in base run from wall 1's start.
  await openSection(page, "runs");
  await action(page, panel, "drawRun").click();
  // Nearer the back wall than the side wall, and within the snap of the corner.
  await clickPt(page, [1.5, 1, 0]);
  await aim(page, [20, 1, 0], /^20\b/);
  await type(page, "36");
  await expect(page.locator(`[data-panel="${panel}"] [data-table="runTable"]`)).toContainText("A");

  // 3. A cabinet from the cabinet generator, then Place: it is selected, so Place carries it.
  await enable(page, CABINET, "Cabinet generator");
  await page.locator(`[data-panel="${CABINET}/cabinet"] [data-action="generate"]`).click();
  await expect.poll(async () => (await tops(page)).some((n) => /^Cabinet 1$/.test(n))).toBe(true);
  await openSection(page, "cabinets");
  await action(page, panel, "place").click();
  // Near the run's left end (facing wall 1 from the room, its left end is x = 36).
  await point(page, [27, 12, 0]);
  await point(page, [25, 12, 0]);
  await page.waitForTimeout(400);
  const [x, y] = await at(page, [25, 12, 0]);
  await page.mouse.click(x, y);
  await expect.poll(async () => (await tops(page)).find((n) => n.startsWith("A1 · "))).toBeTruthy();
  // The cabinet's parts: inside the room, back on the wall (y = 0), right side at x = 36.
  // (Not the run's countertop, on the cabinets at 34 1/2 in.)
  const parts = (await solids(page)).filter((s) => s.max[2] < 35 && s.max[2] > 1 && s.min[0] > -0.01 && s.max[0] < 42.01 && s.min[1] > -0.01);
  expect(parts.length).toBeGreaterThan(3);
  expect(Math.max(...parts.map((s) => s.max[0]))).toBeCloseTo(36, 2);
  expect(Math.min(...parts.map((s) => s.min[1]))).toBeCloseTo(0, 2);
  const status = page.locator(`[data-panel="${panel}"] [data-note="status"]`);
  await expect(status).toContainText("1 cabinet on 1 run");
  // The room is listed but not counted: the nesting takes the cabinet and never a wall.
  const list = await page.evaluate(async () => (await (window as unknown as { __sawhorse: { cutList(): Promise<{ rows: { name: string; included: boolean }[] }> } }).__sawhorse.cutList()).rows);
  expect(list.find((r) => r.name === "Room")?.included).toBe(false);
  expect(list.filter((r) => r.included).length).toBeGreaterThan(3);

  // Hide the walls: the cabinet shows inside the room.
  await page.keyboard.press("Escape");
  await page.locator(`[data-panel="${panel}"] [data-field="walls"]`).selectOption("hidden");
  await expect(page.locator(`[data-panel="${panel}"] [data-field="walls"]`)).toHaveValue("hidden");

  // 4. A door on the same wall, 24 to 34 in along it: the cabinet (12 to 36) stands in it, and
  // the check stops. (Clicked through the cabinet: the floor behind it is where the tool looks.)
  await openSection(page, "openings");
  await action(page, panel, "drawOpening").click();
  await clickPt(page, [24, 1, 0]);
  // Edges near the cursor may pull it half an inch: the width typed is what counts.
  await aim(page, [30, 1, 0], /^(5|6)\b/);
  await type(page, "10");
  await expect(status).toContainText("problem");
  await expect(page.locator(`[data-panel="${panel}"]`)).toContainText("A1 stands in the door on wall 1.");
  // The wall over the door is its own piece: wall 1 is now two pieces and a header.
  await expect.poll(async () => (await solids(page)).filter((s) => s.max[1] <= 0.01 && s.min[1] < -1).length).toBe(3);

  // Undo the door, the hidden walls, then the place: the panel follows the model.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect(status).toContainText("1 cabinet on 1 run");
  await page.keyboard.press("Control+z");
  await expect(page.locator(`[data-panel="${panel}"] [data-field="walls"]`)).toHaveValue("full");
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await tops(page)).some((n) => n.startsWith("A1 · "))).toBe(false);
});

test("a peninsula: a half wall, base runs back to back under one top, and uppers", async ({ page }) => {
  await start(page);
  await drawRoom(page);
  const status = page.locator(`[data-panel="${panel}"] [data-note="status"]`);
  const near = (v: number, want: number) => Math.abs(v - want) < 0.05;

  // A half wall 42 in high, 30 in long from the left wall's face, halfway across the room.
  await action(page, panel, "paint_half").click();
  await field(page, "halfHeight", "42");
  await clickPt(page, [0.5, 15, 0]);
  await aim(page, [20, 15, 0], /^(19|20)\b/);
  await type(page, "30");
  // The painter goes on until Escape: then the half wall is made.
  await page.keyboard.press("Escape");
  const half = async () => (await solids(page)).find((s) => near(s.min[0], 0) && near(s.max[0], 30) && near(s.min[1], 12.75) && near(s.max[1], 17.25));
  await expect.poll(async () => (await half())?.max[2]).toBeCloseTo(42, 2);

  // An 8 in deep base run on each face, from the left wall, 24 in long.
  await page.keyboard.press("Escape");
  await openSection(page, "runs");
  await field(page, "runDepth", "8");
  await action(page, panel, "drawRun").click();
  await clickPt(page, [1, 18, 0]);
  await aim(page, [20, 18, 0], /^20\b/);
  await type(page, "24");
  await clickPt(page, [1, 12, 0]);
  await aim(page, [20, 12, 0], /^20\b/);
  await type(page, "24");
  const runs = page.locator(`[data-panel="${panel}"] [data-table="runTable"]`);
  await expect(runs).toContainText("H1a");
  await expect(runs).toContainText("H1b");

  // One top over both: 8 + 1 past each face, the half wall between, on the cabinets' height.
  const top = async () => (await solids(page)).find((s) => near(s.min[2], 34.5) && near(s.max[2], 36));
  await expect.poll(async () => (await top())?.min[1]).toBeCloseTo(15 - 2.25 - 9, 2);
  const t = (await top())!;
  expect(t.max[1]).toBeCloseTo(15 + 2.25 + 9, 2);
  expect([t.min[0], t.max[0]].map((v) => Math.round(v * 100) / 100)).toEqual([0, 24]);

  // The half wall sticks up through it: one click lowers it to the cabinets.
  await expect(page.locator(`[data-panel="${panel}"]`)).toContainText(/H1 is 7(\.5| 1\/2) in higher than its base cabinets/);
  await action(page, panel, "fix0").click();
  await expect.poll(async () => (await half())?.max[2]).toBeCloseTo(34.5, 2);
  await expect(status).not.toContainText("problem");

  // A base run on the back wall's right end, then uppers over it in one click.
  await clickPt(page, [40.5, 1, 0]);
  await aim(page, [32, 1, 0], /^10\b/);
  await type(page, "12");
  await expect(runs).toContainText("C");
  await page.keyboard.press("Escape");
  await action(page, panel, "addUppers").click();
  // It says what it made and with which sizes (the uppers' own, not on screen while Base is the kind picked).
  await expect(page.locator("#hint")).toContainText("Uppers D 12 in: 12 in deep, 30 in high, bottoms 54 in above the floor. Fill it from the top of the Room panel, or leave it empty.");
  await expect(runs).toContainText("D");
  await expect(runs).toContainText("Uppers");
  await expect(action(page, panel, "addUppers")).toHaveCount(0);
});

test("under-cabinet lights: the BTF strip to start, the driver to pick, nothing planned without uppers", async ({ page }) => {
  await start(page);
  await drawRoom(page);
  const head = page.locator(`[data-panel="${panel}"] [data-section="lights"]`);
  await expect(head).toContainText("No uppers placed");
  await openSection(page, "lights");
  await expect(page.locator(`[data-panel="${panel}"] [data-field="lightStrip"]`)).toHaveValue("btf-ws2814");
  await expect(page.locator(`[data-panel="${panel}"] [data-field="driverAt"]`)).toHaveValue("");
  // Another strip: its numbers typed; a 12 V strip with no watts is refused until they are.
  await page.locator(`[data-panel="${panel}"] [data-field="lightStrip"]`).selectOption("other");
  await expect(page.locator(`[data-panel="${panel}"] [data-field="lightVolts"]`)).toHaveValue("24");
  await expect(page.locator(`[data-panel="${panel}"] [data-field="lightData"]`)).toBeVisible();
});

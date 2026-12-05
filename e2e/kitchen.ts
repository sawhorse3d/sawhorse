import { expect, test, type Page } from "@playwright/test";
import { at, floorShown, IN, point, solids, type as typeKeys, type Solid, type V3 } from "./helpers";

// Shared by the corner, run-fill and review specs: start the app with the cabinet generator (and
// the Room layout), drive the cabinet panel as a person does, and read cabinets back from the
// model (their transforms, and their parts by where they stand) in inches.

export const CABINET = "com.sawhorse3d.cabinet-generator";
export const ROOM = "com.sawhorse3d.room-layout";
export const panel = `${CABINET}/cabinet`;
export const rows = `${CABINET}/rows`;
export const roomPanel = `${ROOM}/room`;
const requireKernel = !!process.env.REQUIRE_KERNEL;

/** The cabinet panel's group each field is in: it must be open to reach the field. */
const SECTION_OF: Record<string, string> = {
  width: "secSize", height: "secSize", depth: "secSize", layout: "secLayout", shelves: "secLayout", drawers: "secLayout",
  blind: "secTrim", blindWidth: "secTrim", blindPanel: "secTrim", endLeft: "secTrim", endRight: "secTrim", fillerLeft: "secTrim", fillerRight: "secTrim",
};

export async function enable(page: Page, id: string, name: string) {
  await page.getByRole("tab", { name: "Plugins" }).click();
  const row = page.locator(`.plugin-row[data-plugin="${id}"]`);
  await row.locator('[data-do="enable"]').click();
  await page.getByRole("dialog", { name: `Enable ${name}` }).getByRole("button", { name: "Enable" }).click();
  await expect(row).toHaveAttribute("data-status", "running", { timeout: 10_000 });
}

/** The app with the cabinet generator running, and the Room layout too when asked. */
export async function start(page: Page, withRoom = false) {
  await page.goto("/?autosave=0&io=basic");
  const vp = page.locator("main.vp");
  await expect(vp).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  if (!requireKernel && (await vp.getAttribute("data-kernel")) === "missing") test.skip(true, "kernel WASM not built");
  await expect(vp).toHaveAttribute("data-kernel", "ready");
  if (withRoom) await enable(page, ROOM, "Room layout");
  await enable(page, CABINET, "Cabinet generator");
}

export const fld = (page: Page, p: string, id: string) => page.locator(`[data-panel="${p}"] [data-field="${id}"]`);
export const note = (page: Page, p: string, id: string) => page.locator(`[data-panel="${p}"] [data-note="${id}"]`);
export const action = (page: Page, p: string, id: string) => page.locator(`[data-panel="${p}"] [data-action="${id}"]`);
export const hint = (page: Page) => page.locator("#hint");

export async function openSection(page: Page, id: string, p = panel) {
  const head = page.locator(`[data-panel="${p}"] [data-section="${id}"]`);
  if ((await head.getAttribute("aria-expanded")) !== "true") await head.click();
  await expect(head).toHaveAttribute("aria-expanded", "true");
}
export async function pick(page: Page, id: string, value: string) {
  if (SECTION_OF[id]) await openSection(page, SECTION_OF[id]);
  await fld(page, panel, id).selectOption(value);
}
export async function type(page: Page, id: string, value: string) {
  if (SECTION_OF[id]) await openSection(page, SECTION_OF[id]);
  const input = fld(page, panel, id);
  await input.fill(value);
  await input.press("Enter");
}
/** Press Generate and wait for "Made <name>" in the hint line. */
export async function generate(page: Page, name: string) {
  await action(page, panel, "generate").click();
  await expect(hint(page)).toContainText(`Made ${name}`);
}
/** Click empty space: the next Generate makes a new cabinet against the last one. */
export async function empty(page: Page) {
  await page.keyboard.press("Escape");
  // A Room layout tool (Place, Run) stays on after its click: back to Select, or the click is the tool's.
  await page.locator('button.tool[data-tool="select"]').click();
  const vp = (await page.locator("main.vp").boundingBox())!;
  await page.mouse.click(vp.x + 40, vp.y + vp.height - 60);
  await expect(note(page, panel, "status")).toContainText("Adds");
}
/** Select a top-level cabinet by its Outliner row, and come back to the Plugins tab. */
export async function selectCabinet(page: Page, name: string) {
  await page.getByRole("tab", { name: "Outliner" }).click();
  await page.locator('.outline li[data-kind="instance"]', { hasText: name }).first().locator(".label").first().click();
  await page.getByRole("tab", { name: "Plugins" }).click();
}

export type Xform = { linear: V3[]; translation: V3 };
export type GNode = { id: number; kind: string; name: string | null; label: string; parent: number | null; xform: Xform };
export const graph = (page: Page) => page.evaluate(() => (window as unknown as { __sawhorse: { graph(): { nodes: GNode[] } } }).__sawhorse.graph());
export async function tops(page: Page): Promise<GNode[]> {
  return (await graph(page)).nodes.filter((n) => n.parent === null && n.kind === "instance");
}
export const topNames = async (page: Page) => (await tops(page)).map((n) => n.name ?? n.label).sort();
/** A top-level instance by its exact name, its transform in inches. */
export async function cab(page: Page, name: string) {
  const n = (await tops(page)).find((x) => (x.name ?? x.label) === name);
  if (!n) throw new Error(`no cabinet ${name} among ${(await topNames(page)).join(", ")}`);
  return { id: n.id, linear: n.xform.linear, t: n.xform.translation.map((v) => v / IN) as V3 };
}
/** A cabinet-local point in inches to the model's, through the cabinet's transform. */
export async function world(page: Page, name: string, p: V3): Promise<V3> {
  const c = await cab(page, name);
  return [0, 1, 2].map((r) => c.linear[r][0] * p[0] + c.linear[r][1] * p[1] + c.linear[r][2] * p[2] + c.t[r]) as V3;
}

export type CutRow = { name: string; qty: number; size: V3 };
export async function cutRows(page: Page): Promise<CutRow[]> {
  const list = await page.evaluate(async () => (await (window as unknown as { __sawhorse: { cutList(): Promise<{ rows: { name: string; qty: number; size: V3; included: boolean }[] }> } }).__sawhorse.cutList()).rows);
  return list.filter((r) => r.included).map((r) => ({ name: r.name, qty: r.qty, size: r.size.map((v) => v / IN) as V3 }));
}
export const q = (rs: CutRow[], name: string) => rs.filter((r) => r.name === name).reduce((n, r) => n + r.qty, 0);

const close = (a: number, b: number, tol = 1e-3) => Math.abs(a - b) <= tol;
/** The solids whose bounds are within a thousandth of an inch of `want`: [x0, y0, z0, x1, y1, z1], null to skip a number. */
export function boxed(all: Solid[], want: (number | null)[]): Solid[] {
  return all.filter((s) => [...s.min, ...s.max].every((v, k) => want[k] === null || close(v, want[k] as number)));
}
export async function solidsNow(page: Page) {
  return solids(page);
}
/** The overall bounds of every solid, in inches. */
export async function extentOf(page: Page) {
  const ss = await solids(page);
  return { min: [0, 1, 2].map((k) => Math.min(...ss.map((s) => s.min[k]))) as V3, max: [0, 1, 2].map((k) => Math.max(...ss.map((s) => s.max[k]))) as V3 };
}
export const near = (got: number, want: number, tol = 1e-3) => expect(Math.abs(got - want), `${got} vs ${want}`).toBeLessThan(tol);

// ---- the Room layout, as room-layout.spec.ts drives it -------------------------------------------

/** Point the cursor and wait for the tool to have it (the value box shows the length to it). */
async function aim(page: Page, p: V3, shows: RegExp) {
  await point(page, p);
  const vcb = page.locator("#vcb");
  if (await vcb.evaluate((el) => el === document.activeElement)) await page.waitForTimeout(400);
  else await expect(vcb).toHaveValue(shows);
}
export async function clickPt(page: Page, p: V3) {
  await point(page, p);
  const [x, y] = await at(page, p);
  await page.mouse.click(x, y);
}
export const roomAction = (page: Page, id: string) => action(page, roomPanel, id);
export async function openRoomSection(page: Page, id: string) {
  await openSection(page, id, roomPanel);
}
/** The Room layout's walls, `w` x `d` in from the origin, typed, closed: wall 1 runs along y = 0, wall 2 along x = w. */
export async function drawRoom(page: Page, w = 42, d = 30) {
  await roomAction(page, "paint_wall").click();
  await floorShown(page);
  await clickPt(page, [0, 0, 0]);
  await aim(page, [w / 2, 0, 0], new RegExp(`^${w / 2}\\b`));
  await typeKeys(page, String(w));
  await aim(page, [w, d / 2, 0], new RegExp(`^${d / 2}\\b`));
  await typeKeys(page, String(d));
  await aim(page, [w / 2, d, 0], new RegExp(`^${w / 2}\\b`));
  await typeKeys(page, String(w));
  await clickPt(page, [0, 0, 0]);
  await expect.poll(async () => (await graph(page)).nodes.filter((n) => n.parent === null).map((n) => n.name ?? n.label)).toContain("Room");
  // Raised, as Draw walls made them before the painter: the specs here build on solid walls.
  await roomAction(page, "raise").click();
  await expect(roomAction(page, "unraise")).toBeVisible();
  // A room this small: closer, so the aims below are not a few pixels from its midpoints.
  await page.keyboard.press("Shift+Z");
}
/** A base run along wall 1 from its corner end (x = 0), `length` typed: run A. Its left end, facing the wall, is x = length. */
export async function drawRunA(page: Page, length: string) {
  await openRoomSection(page, "runs");
  await roomAction(page, "drawRun").click();
  await clickPt(page, [1.5, 1, 0]);
  await aim(page, [20, 1, 0], /^20\b/);
  await typeKeys(page, length);
  await expect(page.locator(`[data-panel="${roomPanel}"] [data-table="runTable"]`)).toContainText("A");
}
/** Drop the selected cabinet on a run with the Place tool, the cursor over (x, y) in the model: the tool says "Click to put" once it has the spot. */
export async function placeAt(page: Page, x: number, y: number) {
  await openRoomSection(page, "cabinets");
  await roomAction(page, "place").click();
  await expect(async () => {
    await point(page, [x + 1, y, 0]);
    await point(page, [x, y, 0]);
    await expect(hint(page)).toContainText(/Click to put .* on run/, { timeout: 1500 });
  }).toPass({ timeout: 10_000 });
  const [px, py] = await at(page, [x, y, 0]);
  await page.mouse.click(px, py);
}
/** A run: click near a wall's end at `from`, aim along the wall to `toward` (the value box shows `shows`), type its length. */
export async function drawRun(page: Page, from: V3, toward: V3, shows: RegExp, length: string, letter: string) {
  await openRoomSection(page, "runs");
  await roomAction(page, "drawRun").click();
  await clickPt(page, from);
  await aim(page, toward, shows);
  await typeKeys(page, length);
  await expect(page.locator(`[data-panel="${roomPanel}"] [data-table="runTable"]`)).toContainText(letter);
}

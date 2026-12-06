import { expect, test, type Page } from "@playwright/test";
import { clickPt, cutRows, drawRoom, empty, fld, generate, panel, placeAt, roomAction, roomPanel, rows, selectCabinet, solidsNow, start, tops, type } from "./kitchen";
import { point, type as typeKeys } from "./helpers";

// Walls: Full, Low or Hidden, beside Snap. Low hides the full walls and draws 6 in stand-ins on a tag of their own; they
// are built with the room (every rebuild keeps them), gone with any other choice, and nothing reads them as walls or parts.

const walls = (page: Page) => fld(page, roomPanel, "walls");
const names = async (page: Page) => (await tops(page)).map((n) => n.name ?? n.label);
/** Every solid's bounds and volume to a ten-thousandth, sorted: ids change when the room is rebuilt. */
async function shape(page: Page) {
  return (await solidsNow(page)).map((s) => [...s.min, ...s.max, s.volume].map((v) => Math.round(v * 1e3 + 1e-4) / 1e3).join(",")).sort();
}
/** The Tags pane's rows: each tag and what it says (hidden or not, how many items). */
async function tagRows(page: Page) {
  await page.getByRole("tab", { name: "Tags" }).click();
  const list = await page.locator('[data-testid="tags"] li[data-tag]').evaluateAll((els) => els.map((e) => `${e.getAttribute("data-tag")}: ${e.querySelector(".k")?.textContent}`));
  await page.getByRole("tab", { name: "Kitchen" }).click();
  return list;
}
/** The stand-ins: the solids 6 in high (nothing else in a room of walls and runs is). */
const standIns = async (page: Page) => (await solidsNow(page)).filter((s) => Math.abs(s.max[2] - 6) < 1e-6 && s.min[2] === 0);
const choose = async (page: Page, mode: "full" | "low" | "hidden") => {
  await walls(page).selectOption(mode);
  await expect(walls(page)).toHaveValue(mode);
  await page.waitForTimeout(400);
};
/** Every row of the cut list, the room's too (listed, never counted), by what a row says: node ids change when the room is rebuilt. */
const cutAll = (page: Page) =>
  page.evaluate(async () => {
    const list = await (window as unknown as { __sawhorse: { cutList(): Promise<{ rows: { name: string; qty: number; size: number[]; included: boolean }[] }> } }).__sawhorse.cutList();
    return list.rows.map((r) => ({ name: r.name, qty: r.qty, size: r.size, included: r.included }));
  });
const clashes = (page: Page) => page.locator(`[data-panel="${rows}"] [data-note^="clash_"]`);

test("Low: the full walls are hidden, stand-ins are drawn, a cabinet is placed against a wall, the cut list is what it was", async ({ page }) => {
  test.setTimeout(180_000);
  await start(page, true);
  await drawRoom(page, 42, 30);
  await generate(page, "Cabinet 1");
  await expect(walls(page)).toHaveValue("full");
  const cutBefore = await cutAll(page);
  const before = await shape(page);
  expect(await tagRows(page)).toEqual(expect.arrayContaining([expect.stringMatching(/^Room walls: 4 items$/)]));

  await choose(page, "low");
  expect(await standIns(page)).toHaveLength(4);
  const tags = await tagRows(page);
  expect(tags.find((t) => t.startsWith("Room walls:"))).toMatch(/hidden/);
  expect(tags.find((t) => t.startsWith("Room walls (low):"))).toBe("Room walls (low): 4 items");
  // The stand-ins are in the Room group, left out of the cut list as the walls are: nothing in it changes.
  expect(await cutAll(page)).toEqual(cutBefore);
  expect((await shape(page)).length).toBe(before.length + 4);

  // A cabinet placed against a bare wall with Low chosen: run A starts, and the room is rebuilt with its stand-ins.
  await placeAt(page, 12, 3);
  await expect.poll(async () => (await names(page)).some((n) => n.startsWith("A1 · "))).toBe(true);
  await expect(walls(page)).toHaveValue("low");
  expect(await standIns(page)).toHaveLength(4);
  const after = await tagRows(page);
  expect(after.find((t) => t.startsWith("Room walls:"))).toMatch(/hidden/);
  expect(after.find((t) => t.startsWith("Room walls (low):"))).toBe("Room walls (low): 4 items");
  // Nothing in the cut list is a wall: the same rows as Full would give for this cabinet.
  const rowsLow = await cutRows(page);
  await choose(page, "full");
  expect(await cutRows(page)).toEqual(rowsLow);
  expect(await standIns(page)).toHaveLength(0);
});

test("Full, Low and Hidden and back leave the model as it was; Undo gives the walls back and the control says so", async ({ page }) => {
  test.setTimeout(180_000);
  await start(page, true);
  await drawRoom(page, 42, 30);
  await generate(page, "Cabinet 1");
  const before = await shape(page);
  const tagsBefore = await tagRows(page);

  // Full -> Hidden -> Full: only the tag changes.
  await choose(page, "hidden");
  expect(await shape(page)).toEqual(before);
  expect(await tagRows(page)).not.toEqual(tagsBefore);
  await choose(page, "full");
  expect(await shape(page)).toEqual(before);
  expect(await tagRows(page)).toEqual(tagsBefore);

  // Full -> Low -> Full: the stand-ins and their tag are gone, nothing else is different.
  await choose(page, "low");
  expect(await shape(page)).not.toEqual(before);
  await choose(page, "full");
  expect(await shape(page)).toEqual(before);
  expect(await tagRows(page)).toEqual(tagsBefore);

  // Low -> Hidden: the stand-ins and their tag go, the walls stay hidden.
  await choose(page, "low");
  await choose(page, "hidden");
  expect(await standIns(page)).toHaveLength(0);
  expect((await tagRows(page)).some((t) => t.startsWith("Room walls (low)"))).toBe(false);
  expect(await shape(page)).toEqual(before);

  // Undo after choosing Low: Full is back, and the control says Full.
  await choose(page, "full");
  await choose(page, "low");
  await page.keyboard.press("Escape");
  await page.locator("main.vp").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Control+z");
  await expect(walls(page)).toHaveValue("full");
  expect(await shape(page)).toEqual(before);
  expect(await tagRows(page)).toEqual(tagsBefore);
  // Redo: Low again.
  await page.keyboard.press("Control+Shift+z");
  await expect(walls(page)).toHaveValue("low");
  expect(await standIns(page)).toHaveLength(4);
});

test("with Low chosen, a wall moved is rebuilt with its stand-ins in one undo step", async ({ page }) => {
  test.setTimeout(180_000);
  await start(page, true);
  await drawRoom(page, 42, 30);
  await choose(page, "low");
  const maxY = async () => Math.max(...(await standIns(page)).map((s) => s.max[1]));
  expect(await maxY()).toBeCloseTo(30 + 4.5, 2);
  // Wall 2 (x = 42) made 36 long with the Pick tool: the room's far wall moves out to y = 36.
  await roomAction(page, "pick").click();
  await point(page, [42, 15, 0]);
  await clickPt(page, [42, 15, 0]);
  await expect(fld(page, roomPanel, "wallLength")).toHaveValue(/^30\b/);
  await typeKeys(page, "36");
  await expect.poll(maxY).toBeCloseTo(36 + 4.5, 2);
  expect(await standIns(page)).toHaveLength(4);
  await expect(walls(page)).toHaveValue("low");
  // One undo takes the move back, the stand-ins with it, and the room is still Low.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect.poll(maxY).toBeCloseTo(30 + 4.5, 2);
  await expect(walls(page)).toHaveValue("low");
});

test("a door that cannot open against a wall is still reported with the walls Full, Low or Hidden", async ({ page }) => {
  test.setTimeout(240_000);
  await start(page, true);
  await drawRoom(page, 42, 30);
  await fld(page, panel, "preset").selectOption("base");
  await type(page, "width", "24");
  await generate(page, "Base 1");
  await placeAt(page, 12, 3);
  await expect.poll(async () => (await names(page)).some((n) => n.startsWith("A1 · "))).toBe(true);
  await empty(page);
  for (const mode of ["full", "low", "hidden", "low", "full"] as const) {
    await choose(page, mode);
    await selectCabinet(page, "A1 · Base 1");
    await expect(clashes(page).first()).toContainText("Base 1: Door hits Wall 3 when opened");
    // The stand-ins are no wall: they never make a second report.
    await expect(clashes(page)).toHaveCount(1);
    await empty(page);
  }
});

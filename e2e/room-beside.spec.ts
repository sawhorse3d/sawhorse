import { expect, test, type Page } from "@playwright/test";
import { solids } from "./helpers";
import { action, drawRoom, drawRunA, empty, fld, generate, openRoomSection, placeAt, roomPanel, selectCabinet, start, tops, type as setField } from "./kitchen";

// An appliance beside a cabinet, from the top of the Room panel: with one placed cabinet selected, "Add refrigerator right of ..."
// puts the box against its side, lengthens the run to hold it, and one Ctrl+Z takes it all back. A side that cannot take it is
// gone: a side that cannot take it has no button, and the note says why when no button can go.

const panel = (page: Page) => page.locator(`[data-panel="${roomPanel}"]`);
/** Run A's length as the run table shows it (a bare number in the document's unit). */
const runLength = (page: Page) => panel(page).locator('[data-table="runTable"] tbody tr', { hasText: "Tall" }).locator("td").nth(3);
/** Run A's Left as the run table shows it: its length less its cabinets and its appliances with their clearances. */
const runLeft = (page: Page) => panel(page).locator('[data-table="runTable"] tbody tr', { hasText: "Tall" }).locator("td").nth(5);
const fridge = async (page: Page) => (await solids(page)).filter((s) => Math.abs(s.max[0] - s.min[0] - 36) < 0.01 && Math.abs(s.max[2] - 70) < 0.01);
/** The cabinet's own parts (the 84 in tall ones), as [lowest x, highest x]. */
const cabinetX = async (page: Page) => {
  const own = (await solids(page)).filter((s) => Math.abs(s.max[2] - 84) < 0.01);
  return [Math.min(...own.map((s) => s.min[0])), Math.max(...own.map((s) => s.max[0]))];
};
async function tall(page: Page, name: string, x: number) {
  await setField(page, "width", "25");
  await setField(page, "height", "84");
  await generate(page, name);
  await placeAt(page, x, 3);
  // On a run: its name has the run's label in front.
  await expect.poll(async () => (await tops(page)).some((n) => new RegExp(`^A\\d+ · ${name}$`).test(n.name ?? n.label))).toBe(true);
}

test("a refrigerator right of a placed pantry: its box against the cabinet, the run longer, one undo", async ({ page }) => {
  await start(page, true);
  await drawRoom(page, 120, 60);
  await tall(page, "Cabinet 1", 60);
  await selectCabinet(page, "Cabinet 1");
  await expect(panel(page).locator('[data-field="besideKind"]')).toHaveValue("refrigerator");
  const right = action(page, roomPanel, "besideRight");
  await expect(right).toHaveText("Add refrigerator right of Cabinet 1");
  await expect(right).toBeEnabled();
  await openRoomSection(page, "runs");
  await expect(runLength(page)).toHaveText("25 in");

  const [c0] = await cabinetX(page);
  await right.click();
  // Facing wall 1, right is toward x = 0: the box's high end is 1/2 in off the cabinet's low end, and it is 36 in wide.
  await expect.poll(async () => (await fridge(page)).length).toBe(1);
  const box = (await fridge(page))[0];
  expect(Math.abs(box.max[0] - (c0 - 0.5))).toBeLessThan(0.01);
  expect(Math.abs(box.min[1])).toBeLessThan(0.01);
  // The run was the cabinet's width; it is lengthened by the 37 in the refrigerator needs. The selection is still the cabinet.
  await expect(runLength(page)).toHaveText("62 in");
  // Left: 62 in less the 25 in cabinet less the 37 in the refrigerator takes (36 in and 1/2 in each side) is 0 in.
  await expect(runLeft(page)).toHaveText("0 in");
  await expect(action(page, roomPanel, "besideLeft")).toBeVisible();
  await expect(action(page, roomPanel, "besideRight")).toHaveCount(0);

  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await fridge(page)).length).toBe(0);
  await expect(runLength(page)).toHaveText("25 in");
  expect((await cabinetX(page))[0]).toBeCloseTo(c0, 3);
});

test("with a cabinet in the way on one side and the wall's end on the other, no kind fits and the block is gone", async ({ page }) => {
  await start(page, true);
  await drawRoom(page, 120, 60);
  // A tall run 60 in long from the wall's first end: both cabinets stand on it, side by side.
  await openRoomSection(page, "runs");
  await fld(page, roomPanel, "runKind").selectOption("tall");
  await drawRunA(page, "60");
  await tall(page, "Cabinet 1", 12);
  await empty(page);
  await tall(page, "Cabinet 2", 37);
  await selectCabinet(page, "Cabinet 1");
  // Nothing can stand beside Cabinet 1 (the wall's end is flush with it, Cabinet 2 stands against it): no button, no note, no select.
  await expect(panel(page).locator('[data-field="besideKind"]')).toHaveCount(0);
  await expect(action(page, roomPanel, "besideLeft")).toHaveCount(0);
  await expect(action(page, roomPanel, "besideRight")).toHaveCount(0);
  await expect(panel(page).locator('[data-note="besideWhy"]')).toHaveCount(0);
  expect(await fridge(page)).toHaveLength(0);
  // No cabinet selected, nothing shown.
  await empty(page);
  await expect(panel(page).locator('[data-field="besideKind"]')).toHaveCount(0);
});

test("two tall cabinets 36 in apart: the refrigerator does not fit with its sides, and one button adds it 35 in wide between them", async ({ page }) => {
  await start(page, true);
  await drawRoom(page, 120, 60);
  await openRoomSection(page, "runs");
  await fld(page, roomPanel, "runKind").selectOption("tall");
  await drawRunA(page, "100");
  // Cabinet 1 flush at the wall's first end (x 0 to 25), Cabinet 2 starting 36 in from it (x 61 to 86).
  await tall(page, "Cabinet 1", 12);
  await empty(page);
  await tall(page, "Cabinet 2", 73.5);
  const parts = (await solids(page)).filter((s) => Math.abs(s.max[2] - 84) < 0.01);
  const a = Math.max(...parts.filter((s) => s.max[0] <= 40).map((s) => s.max[0]));
  const b = Math.min(...parts.filter((s) => s.min[0] >= 40).map((s) => s.min[0]));
  expect(b - a).toBeCloseTo(36, 2);
  // Facing the wall, Cabinet 2 is the left one and Cabinet 1 stands 36 in to its right.
  await selectCabinet(page, "Cabinet 2");
  await expect(action(page, roomPanel, "besideRight")).toHaveCount(0);
  await expect(panel(page).locator('[data-note="besideWhy"]')).toContainText("Cabinet 1 stands 36 in right of Cabinet 2");
  const fit = action(page, roomPanel, "besideFit_right");
  await expect(fit).toHaveText("Add a 35 in refrigerator right of Cabinet 2");
  await fit.click();
  await expect.poll(async () => (await solids(page)).filter((s) => Math.abs(s.max[0] - s.min[0] - 35) < 0.01 && Math.abs(s.max[2] - 70) < 0.01).length).toBe(1);
  const box = (await solids(page)).find((s) => Math.abs(s.max[0] - s.min[0] - 35) < 0.01 && Math.abs(s.max[2] - 70) < 0.01)!;
  expect(box.min[0]).toBeCloseTo(a + 0.5, 2);
  expect(box.max[0]).toBeCloseTo(b - 0.5, 2);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await solids(page)).filter((s) => Math.abs(s.max[0] - s.min[0] - 35) < 0.01 && Math.abs(s.max[2] - 70) < 0.01).length).toBe(0);
  // Escape let go of the cabinet: select it again, and the offer is back.
  await selectCabinet(page, "Cabinet 2");
  await expect(action(page, roomPanel, "besideFit_right")).toBeVisible();
});

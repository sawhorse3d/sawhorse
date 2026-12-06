import { expect, test, type Page } from "@playwright/test";
import { solids } from "./helpers";
import { action, drawRoom, drawRunA, empty, fld, generate, openRoomSection, placeAt, roomPanel, selectCabinet, start, tops, type as setField } from "./kitchen";

// An appliance beside a cabinet, from the top of the Room panel: with one placed cabinet selected, "Add refrigerator right of ..."
// puts the box against its side, lengthens the run to hold it, and one Ctrl+Z takes it all back. A side that cannot take it is
// disabled, and the note says why when neither can.

const panel = (page: Page) => page.locator(`[data-panel="${roomPanel}"]`);
/** Run A's length as the run table shows it (a bare number in the document's unit). */
const runLength = (page: Page) => panel(page).locator('[data-table="runTable"] tbody tr', { hasText: "Tall" }).locator("td").nth(3);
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
  await expect(runLength(page)).toHaveText("25");

  const [c0] = await cabinetX(page);
  await right.click();
  // Facing wall 1, right is toward x = 0: the box's high end is 1/2 in off the cabinet's low end, and it is 36 in wide.
  await expect.poll(async () => (await fridge(page)).length).toBe(1);
  const box = (await fridge(page))[0];
  expect(Math.abs(box.max[0] - (c0 - 0.5))).toBeLessThan(0.01);
  expect(Math.abs(box.min[1])).toBeLessThan(0.01);
  // The run was the cabinet's width; it is lengthened by the 37 in the refrigerator needs. The selection is still the cabinet.
  await expect(runLength(page)).toHaveText("62");
  await expect(action(page, roomPanel, "besideLeft")).toBeVisible();
  await expect(action(page, roomPanel, "besideRight")).toBeDisabled();

  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await fridge(page)).length).toBe(0);
  await expect(runLength(page)).toHaveText("25");
  expect((await cabinetX(page))[0]).toBeCloseTo(c0, 3);
});

test("with a cabinet in the way on one side and the wall's end on the other, both buttons are disabled and the note says why", async ({ page }) => {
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
  await expect(action(page, roomPanel, "besideLeft")).toBeDisabled();
  await expect(action(page, roomPanel, "besideRight")).toBeDisabled();
  const why = panel(page).locator('[data-note="besideWhy"]');
  await expect(why).toContainText("Cabinet 2 stands against Cabinet 1");
  await expect(why).toContainText(/Wall 1 ends 0\b.* right of Cabinet 1/);
  expect(await fridge(page)).toHaveLength(0);
  // No cabinet selected, nothing shown.
  await empty(page);
  await expect(panel(page).locator('[data-field="besideKind"]')).toHaveCount(0);
});

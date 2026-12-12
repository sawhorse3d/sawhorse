import { expect, test, type Page } from "@playwright/test";
import { solids, type Solid, type V3 } from "./helpers";
import { applyProject } from "./project";
import { action, drawRoom, drawRun, empty, fld, generate, openRoomSection, panel, pick, placeAt, roomAction, roomPanel, start, topNames, type } from "./kitchen";

// A cabinet over the room's refrigerator, from the Cabinet panel's "Cabinet over the fridge": between the cabinets either side of the
// fridge (ours, on its wall), from an inch above the fridge up to the project's upper top (96 in ceiling, 3 in gap: 93 in), its back on
// the wall line, its depth the panel's (24 in to start). A depth change then rebuilds it in place. Inches, read back from the model.
// solids() reads bounds in inches (e2e/helpers.ts). Solids are told apart by their number (never reused), not their id.

/** Solids the screenshot's room rebuild made (its walls, taken down): not the cabinet's. */
const notOurs = new Set<number>();
/** The solids made after `after` (by number): the parts of what was made last. */
async function madeAfter(page: Page, after: number): Promise<Solid[]> {
  return (await solids(page)).filter((s) => s.number > after && !notOurs.has(s.number));
}
const topNumber = async (page: Page) => Math.max(0, ...(await solids(page)).map((s) => s.number));
/** The box round some solids, in inches: min and max per axis. */
function boxOf(ss: Solid[]): { min: V3; max: V3 } {
  return {
    min: [0, 1, 2].map((k) => Math.min(...ss.map((s) => s.min[k]))) as V3,
    max: [0, 1, 2].map((k) => Math.max(...ss.map((s) => s.max[k]))) as V3,
  };
}
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

test("a cabinet over the refrigerator fills the space between two pantries, and its depth rebuilds it in place", async ({ page }) => {
  test.setTimeout(600_000);
  await start(page, true);
  await drawRoom(page, 96, 30);
  await openRoomSection(page, "runs");
  await page.locator(`[data-panel="${roomPanel}"] [data-field="runKind"]`).selectOption("tall");
  await drawRun(page, [1.5, 1, 0], [60, 1, 0], /\d/, "90", "A");

  // Pantry 1 at the run's far end: the project's heights come once a cabinet is there (Project setup needs a cut list with parts).
  await fld(page, panel, "preset").selectOption("tall");
  const beforePantry1 = await topNumber(page);
  await generate(page, "Pantry 1");
  await placeAt(page, 78.5, 1);
  const pantry1Ids = (await madeAfter(page, beforePantry1)).map((x) => x.id);
  await applyProject(page, { carcass: "0.752", heights: true });

  // The refrigerator: the room puts it where it fits on the run, beside pantry 1.
  await openRoomSection(page, "appliances");
  await page.locator(`[data-panel="${roomPanel}"] [data-field="appKind"]`).selectOption("refrigerator");
  await roomAction(page, "appAdd").click();
  // Its box (36 in wide, 70 in high), once the room has been rebuilt with it.
  const fridgeBox = async () => (await solids(page)).find((s) => Math.abs(s.max[0] - s.min[0] - 36) < 0.01 && Math.abs(s.max[2] - 70) < 0.01);
  await expect.poll(fridgeBox, { message: "the refrigerator's box" }).toBeTruthy();
  const fridge = (await fridgeBox())!;

  // Pantry 2 on the run, centred half an inch past the fridge's left side (24 in wide: centred 12 in short of that).
  await empty(page);
  await fld(page, panel, "preset").selectOption("tall");
  await pick(page, "place", "apart");
  const beforePantry2 = await topNumber(page);
  await generate(page, "Pantry 2");
  await placeAt(page, fridge.min[0] - 0.5 - 12, 1);
  const pantry2Ids = (await madeAfter(page, beforePantry2)).map((x) => x.id);

  // The pantries stand either side of the fridge, a half inch off its sides (the clearance the room gives). Read where they stand now.
  const pantries = async () => ({
    p1: boxOf((await solids(page)).filter((x) => pantry1Ids.includes(x.id))),
    p2: boxOf((await solids(page)).filter((x) => pantry2Ids.includes(x.id))),
  });
  await expect.poll(async () => {
    const { p1, p2 } = await pantries();
    return near(p1.min[0], fridge.max[0] + 0.5, 0.2) && near(p2.max[0], fridge.min[0] - 0.5, 0.2);
  }, { message: "pantries either side of the fridge" }).toBe(true);
  const { p1: pantry1, p2: pantry2 } = await pantries();
  const gap = { left: pantry2.max[0], right: pantry1.min[0] };
  expect(gap.right - gap.left).toBeGreaterThan(36.5);
  expect(gap.right - gap.left).toBeLessThan(37.5);

  // Nothing of ours selected: the fridge's button is offered. Its depth is the panel's, 24 in to start.
  await empty(page);
  await page.locator(".cabinet-fridge > summary").click();
  await expect(action(page, panel, "overFridge")).toBeVisible();
  await expect(fld(page, panel, "overDepth")).toHaveValue(/^24\b/);
  const beforeOver = await topNumber(page);
  // The cabinet's own parts: made after this, and above the fridge (the room, built again for the cabinet's run, is made after it
  // too: its walls and floor marks start lower, and the run's mark on the wall is no wider than the cabinet).
  const overParts = async () => (await madeAfter(page, beforeOver)).filter((s) => s.min[2] > fridge.max[2] - 0.01);
  await action(page, panel, "overFridge").click();
  // It hangs on the wall with no run: the room makes its run and labels it, with no button pressed. (The status line is the
  // generator's "Made Wall" or the room's own step, whichever answers last: the name says both happened.)
  await expect.poll(async () => (await topNames(page)).some((n) => /^[A-Z]\d · Wall \d+$/.test(n))).toBe(true);
  const overName = (await topNames(page)).find((n) => /^[A-Z]\d · Wall \d+$/.test(n));
  expect(overName, "the cabinet over the fridge").toBeTruthy();

  // Its box in inches: between the pantries' inner faces, from 1 in above the fridge to 93 in (the upper top), its back on the wall.
  const over = boxOf(await overParts());
  expect(over.min[0]).toBeCloseTo(gap.left, 1);
  expect(over.max[0]).toBeCloseTo(gap.right, 1);
  expect(over.min[2]).toBeCloseTo(fridge.max[2] + 1, 2);
  expect(over.max[2]).toBeCloseTo(96 - 3, 2);
  expect(over.min[1]).toBeCloseTo(pantry1.min[1], 1);
  const depthBefore = over.max[1] - over.min[1];

  // A screenshot for the owner (FRIDGE_SHOTS=<folder>): the uppers out of the way, the room from the front, the cabinet over the fridge.
  if (process.env.FRIDGE_SHOTS) {
    const beforeShot = await topNumber(page);
    await openRoomSection(page, "room");
    await roomAction(page, "unraise").click();
    await expect.poll(async () => (await solids(page)).some((x) => x.number > beforeShot)).toBe(true);
    for (const x of await solids(page)) if (x.number > beforeShot) notOurs.add(x.number);
    // The cabinets face +Y (into the room from the near wall): seen from the Back view (looking along -Y), the View menu's.
    await page.getByRole("button", { name: "View", exact: true }).click();
    await page.getByRole("menuitem", { name: /^Back\b/ }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${process.env.FRIDGE_SHOTS}/fridge-over.png` });
  }

  // A depth of 12 in: rebuilt in place (its back stays on the wall, its width and height the same).
  await type(page, "depth", "12");
  await expect.poll(async () => {
    const now = boxOf(await overParts());
    return now.max[1] - now.min[1];
  }).toBeLessThan(depthBefore - 11);
  const shallow = boxOf(await overParts());
  expect(shallow.min[1]).toBeCloseTo(over.min[1], 1);
  expect(shallow.max[0] - shallow.min[0]).toBeCloseTo(over.max[0] - over.min[0], 1);
  expect(shallow.max[2] - shallow.min[2]).toBeCloseTo(over.max[2] - over.min[2], 1);
  // Rebuilt, it has its own name again (a rebuilt cabinet's run label comes back with Label cabinets, as on any run).
  const bare = overName!.replace(/^[A-Z]\d · /, "");
  expect((await topNames(page)).some((n) => n.endsWith(bare))).toBe(true);

  // With the screenshot, the walls' taking down is an undo step of its own between them: the undo steps are checked without it.
  if (process.env.FRIDGE_SHOTS) return;
  // Three undo steps: the depth change, the run the room made for it, then the making (each a step of its own, as made).
  await page.keyboard.press("Control+z");
  await expect.poll(async () => {
    const b = boxOf(await overParts());
    return b.max[1] - b.min[1];
  }).toBeGreaterThan(depthBefore - 1);
  await expect.poll(async () => await topNames(page)).toContain(overName);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => await topNames(page)).not.toContain(overName);
  await expect.poll(async () => (await topNames(page)).some((n) => /^Wall \d+$/.test(n))).toBe(true);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await topNames(page)).some((n) => /Wall \d+$/.test(n))).toBe(false);
});

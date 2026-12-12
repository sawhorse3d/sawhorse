import { expect, test } from "@playwright/test";
import { solids } from "./helpers";
import { applyProject } from "./project";
import { action, boxed, drawRoom, drawRunA, empty, fld, generate, note, panel, pick, placeAt, roomPanel, rows, selectCabinet, start, topNames, type } from "./kitchen";

// "Uppers over it": select one cabinet of a row of three base cabinets and one wall cabinet per base cabinet is made over the
// row, the same widths and places, at the project's upper bottom (54 in) and height (to 93 in), in one undo step. They stand on
// their own run after Room fits the row, so the status reads 6 cabinets on 2 runs.
//
// Room 96 x 30 in. Run A: 72 in along wall 1 (y = 0), its left end (facing the wall) at x = 72, so the row grows toward x = 0:
// Base 1 (24 in) from x = 48 to 72, Base 2 (18 in) 30 to 48, Base 3 (30 in) 0 to 30, their backs on y = 0.

const room = (page: import("@playwright/test").Page) => page.locator(`[data-panel="${roomPanel}"]`);

test("Uppers over it makes an upper per base cabinet, joints in line, in one undo step; the room then makes the run for them", async ({ page }) => {
  test.setTimeout(600_000);
  await start(page, true);
  await drawRoom(page, 96, 30);
  await drawRunA(page, "72");
  await fld(page, panel, "preset").selectOption("base");
  await type(page, "width", "24");
  await generate(page, "Base 1");
  await placeAt(page, 60, 12);
  // The project's heights come once a cabinet is there (Project setup needs a cut list with parts).
  await applyProject(page, { carcass: "0.752", heights: true });

  await empty(page);
  await pick(page, "place", "right");
  await type(page, "width", "18");
  // Room can replace the generator's hint as soon as the top is fitted. Wait for the row itself.
  await action(page, panel, "generate").click();
  await expect.poll(() => topNames(page)).toEqual(["A1 · Base 1", "A2 · Base 2"]);
  await empty(page);
  await type(page, "width", "30");
  await action(page, panel, "generate").click();
  await expect.poll(() => topNames(page)).toEqual(["A1 · Base 1", "A2 · Base 2", "A3 · Base 3"]);

  // Select the middle one: the Rows panel offers uppers for the whole row.
  await selectCabinet(page, "Base 2");
  await expect(action(page, rows, "overGo_uppers")).toBeVisible();
  await expect(note(page, rows, "overRow")).toContainText(/^Uppers over this row: 72 in, 12 in deep, 39 in high, from 54 in\.$/);
  await expect(fld(page, rows, "overDepth_uppers")).toHaveValue(/^12\b/);
  const before = (await solids(page)).length;
  await action(page, rows, "overGo_uppers").click();
  await expect.poll(async () => (await topNames(page)).length).toBe(6);
  // They hang on wall 1 with no run: the room makes run B for them and labels them, with no button pressed.
  await expect.poll(async () => (await topNames(page)).filter((n) => /^B\d · Wall \d$/.test(n)).length).toBe(3);

  // Their side panels (39 in tall, from 54 in up): the outer edges are the bases' joints, 0, 30, 48 and 72 in; 12 in deep from the wall.
  const sides = (await solids(page)).filter((s) => s.min[2] > 53.9 && s.max[2] < 93.1 && s.max[0] - s.min[0] < 1);
  expect(sides.length).toBeGreaterThanOrEqual(6);
  expect(boxed(sides, [null, null, 54, null, null, 93]).length).toBeGreaterThanOrEqual(6);
  const lefts = new Set(sides.map((s) => Math.round(s.min[0])));
  const rights = new Set(sides.map((s) => Math.round(s.max[0])));
  for (const x of [0, 30, 48]) expect(lefts.has(x), `a side starts at ${x}`).toBe(true);
  for (const x of [30, 48, 72]) expect(rights.has(x), `a side ends at ${x}`).toBe(true);
  expect(Math.min(...sides.map((s) => s.min[1]))).toBeCloseTo(0, 2);
  expect(Math.max(...sides.map((s) => s.max[1]))).toBeCloseTo(12, 2);
  expect((await solids(page)).length).toBeGreaterThan(before);

  await expect(room(page)).not.toContainText("have no run");
  await expect(room(page)).toContainText("6 cabinets on 2 runs");
  await expect.poll(async () => (await topNames(page)).filter((n) => /^B\d · Wall \d$/.test(n)).length).toBe(3);

  // The mirror: select an upper, and Base under it is refused where the bases already stand, in one line.
  await selectCabinet(page, "Wall 2");
  await expect(note(page, rows, "overRow")).toContainText(/already stands where Base \d would go/);
  await expect(action(page, rows, "overGo_base")).toHaveCount(0);

  // One undo takes the run away; the next takes the three uppers (one step).
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect(room(page)).toContainText("3 cabinets stand on no run");
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await topNames(page)).filter((n) => /Wall \d$/.test(n)).length).toBe(0);
  await expect.poll(async () => (await topNames(page)).length).toBe(3);
});

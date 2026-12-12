import { expect, test, type Page } from "@playwright/test";
import { at, point, type as typeKeys } from "./helpers";
import { boxed, clickPt, drawRoom, drawRun, empty, fld, generate, openRoomSection, panel, pick, placeAt, roomAction, roomPanel, solidsNow, start, topNames, type } from "./kitchen";

// The owner's peninsula: a line out from a wall with no thickness, a 24 in run on one face (from 27 in out) and a 12 in
// run on the other (extended to the wall); two 24 in drawer bases and two 24 wide, 11 1/4 deep bases back to back, and a 27 in
// wide, 34 1/2 in deep base at the wall end whose doors are in line with the 12 in cabinets' doors and whose box passes
// the line into the void behind the kitchen-side corner. Room 100 x 90 in; the line at x = 50 from wall 1 (y = 0), 80 in
// long, so face b is x > 50 (the 24 in run A, its left end 27 in out) and face a x < 50 (the 12 in run B, its left end the far end).

const T = 23 / 32;
const FRONT = 11.25 + T; // the 12 in cabinets' fronts, from the line
const room = (page: Page) => page.locator(`[data-panel="${roomPanel}"]`);
/** Cabinet parts only: standing on the floor, no higher than a base (not the walls, the marks or the top). */
const parts = async (page: Page) => (await solidsNow(page)).filter((s) => s.max[2] > 1 && s.max[2] <= 34.51 && s.min[2] < 34.4);
async function setRun(page: Page, id: string, from: string, length: string, depth: string) {
  await openRoomSection(page, "runs");
  await fld(page, roomPanel, "editRun").selectOption(id);
  for (const [f, v] of [["runFrom", from], ["runLength", length], ["runEditDepth", depth]] as const) {
    // A rebuild in flight can swallow an edit: type it again until the panel keeps it.
    await expect(async () => {
      const input = fld(page, roomPanel, f);
      await input.fill(v);
      await input.press("Enter");
      await expect(input).toHaveValue(new RegExp(`^${v.replace(".", "\\.")}`), { timeout: 1500 });
    }).toPass({ timeout: 15_000 });
  }
}

/** Place the selected cabinet where the cursor is, and wait until it is on a run (named by its place): a view that refits while it is made can
 * leave the first try off the run, so the Place tool is started again. */
async function put(page: Page, x: number, y: number, name: string) {
  await expect(async () => {
    // The view is fitted to the cabinets made apart, beside the room: zoom out until the cursor's spot is on the canvas.
    const cv = (await page.locator("#cv").boundingBox())!;
    for (let k = 0; k < 8; k++) {
      const [px, py] = await at(page, [x, y, 0]);
      if (px > cv.x + 30 && px < cv.x + cv.width - 30 && py > cv.y + 30 && py < cv.y + cv.height - 30) break;
      await page.mouse.move(cv.x + cv.width / 2, cv.y + cv.height / 2);
      await page.mouse.wheel(0, 300);
      await page.waitForTimeout(250);
    }
    await placeAt(page, x, y);
    await expect.poll(async () => (await topNames(page)).some((n) => new RegExp(`^[A-Z]{1,2}\\d+ · ${name}$`).test(n)), { timeout: 3000 }).toBe(true);
  }).toPass({ timeout: 40_000 });
}

test("an invisible wall, back to back runs, and a deep cabinet that passes the line", async ({ page }) => {
  test.setTimeout(420_000);
  await start(page, true);
  // Zoom out first: the starting view does not reach a 100 x 90 in room.
  const vp = (await page.locator("main.vp").boundingBox())!;
  await page.mouse.move(vp.x + vp.width / 2, vp.y + vp.height / 2);
  for (let k = 0; k < 6; k++) await page.mouse.wheel(0, 400);
  await drawRoom(page, 100, 90);

  // The line: from wall 1 at x = 50, 80 in out. A mark on the floor, nothing solid.
  await roomAction(page, "paint_line").click();
  await clickPt(page, [50, 0.5, 0]);
  await point(page, [50, 40, 0]);
  await expect(page.locator("#vcb")).toHaveValue(/^(39|40)\b/);
  await typeKeys(page, "80");
  // The painter goes on until Escape: then the invisible wall is made.
  await page.keyboard.press("Escape");
  const flat = async () => (await solidsNow(page)).filter((s) => s.max[2] > 0 && s.max[2] < 0.1 && s.max[1] - s.min[1] > 70 && s.max[0] - s.min[0] < 0.2);
  await expect.poll(async () => (await flat()).length, { message: JSON.stringify(await solidsNow(page)) }).toBe(1);
  const mark = (await flat())[0];
  expect(mark.min[0]).toBeCloseTo(50, 1);
  expect(mark.max[1]).toBeCloseTo(80, 1);

  // Run A (24 in deep) on the +x face from 27 in out, run B (12 in deep) on the -x face from the wall: drawn roughly, then set.
  await drawRun(page, [52, 30, 0], [52, 50, 0], /^(19|20)\b/, "48", "A");
  await drawRun(page, [48, 30, 0], [48, 50, 0], /^(19|20)\b/, "50", "B");
  // An edit typed while the room is rebuilding can be dropped: set both again until the strips on the floor are where they should be.
  await expect(async () => {
    await setRun(page, "A", "27", "48", "24");
    // Draw only the shelf row. Placing the deep box must extend it to the wall.
    await setRun(page, "B", "27", "48", "12");
    await expect.poll(async () => {
      const strips = (await solidsNow(page)).filter((x) => x.max[2] > 0 && x.max[2] < 0.1 && x.max[0] - x.min[0] > 5);
      return [boxed(strips, [50, 27, null, 74, 75, null]).length, boxed(strips, [38, 27, null, 50, 75, null]).length];
    }, { timeout: 4000 }).toEqual([1, 1]);
  }).toPass({ timeout: 90_000 });
  // The walls are 96 in high and hide the floor from the camera, and the cursor snaps to them: hide them, as a person would to work inside.
  await fld(page, roomPanel, "walls").selectOption("hidden");
  await expect(fld(page, roomPanel, "walls")).toHaveValue("hidden");

  // Two 24 in wide, 11 1/4 in deep Bases on B, then the deep one at the wall end: 27 wide, 34 1/2 in all (33 25/32 and its door).
  // These first: the 24 in cabinets on the other face would stand between the camera and these spots and hide them from the cursor.
  await fld(page, panel, "preset").selectOption("base");
  await type(page, "width", "24");
  await type(page, "depth", "11.25");
  await generate(page, "Base 1");
  await put(page, 44, 63, "Base 1");
  await empty(page);
  await pick(page, "place", "apart");
  await generate(page, "Base 2");
  await put(page, 44, 39, "Base 2");
  await empty(page);
  await pick(page, "place", "apart");
  await type(page, "width", "27");
  await type(page, "depth", "33.78125");
  await generate(page, "Base 3");
  await put(page, 44, 13.5, "Base 3");

  // Two 24 in Drawer bases on A.
  await empty(page);
  await pick(page, "place", "apart");
  await fld(page, panel, "preset").selectOption("drawers");
  await type(page, "width", "24");
  await generate(page, "Drawer base 4");
  await put(page, 62, 39, "Drawer base 4");
  await empty(page);
  await pick(page, "place", "apart");
  await type(page, "width", "24");
  await generate(page, "Drawer base 5");
  await put(page, 62, 63, "Drawer base 5");

  // Label them: a run each way, in order along it.
  await openRoomSection(page, "cabinets");
  await roomAction(page, "relabel").click();
  await expect.poll(async () => (await topNames(page)).join("; ")).toBe("A1 · Drawer base 4; A2 · Drawer base 5; B1 · Base 1; B2 · Base 2; B3 · Base 3");

  // The check shows no problem: no error, nothing deeper than its run, nothing in a wall.
  await expect(room(page)).toContainText(/No problems\. 5 cabinets on 2 runs/);
  await expect(room(page)).not.toContainText(/deeper than|in wall|stands in|in each other|overlap: move one|not square/);

  const ss = await parts(page);
  const inY = (lo: number, hi: number) => ss.filter((s) => s.min[1] >= lo - 0.01 && s.max[1] <= hi + 0.01);
  // Backs meet on the line: A's parts start at x = 50, B's end at x = 50.
  expect(Math.min(...inY(27, 75).filter((s) => s.min[0] > 49.99).map((s) => s.min[0]))).toBeCloseTo(50, 3);
  expect(Math.max(...inY(27, 75).filter((s) => s.max[0] < 50.01).map((s) => s.max[0]))).toBeCloseTo(50, 3);
  // A's doors/fronts are 23 1/4 + 23/32 in out, B's 11 1/4 + 23/32.
  expect(Math.max(...inY(27, 75).map((s) => s.max[0]))).toBeCloseTo(50 + 23.25 + T, 3);
  const b12 = Math.min(...inY(27, 75).map((s) => s.min[0]));
  expect(b12).toBeCloseTo(50 - FRONT, 3);
  // The deep cabinet (y 0 to 27): its doors in the plane of the 12 in cabinets' doors, its box 22 17/32 in past the line.
  const deep = inY(0, 27);
  expect(deep.length).toBeGreaterThan(8);
  expect(Math.min(...deep.map((s) => s.min[0]))).toBeCloseTo(b12, 3);
  expect(Math.max(...deep.map((s) => s.max[0]))).toBeCloseTo(50 + 34.5 - FRONT, 3);
  expect(34.5 - FRONT).toBeCloseTo(22 + 17 / 32, 9);

  // One top, front to front: x from B's front less the 1 in overhang to A's front and the overhang, y along the whole peninsula.
  const tops = (await solidsNow(page)).filter((s) => Math.abs(s.min[2] - 34.5) < 0.01 && Math.abs(s.max[2] - 36) < 0.01);
  expect(tops.length).toBe(1);
  expect(boxed(tops, [50 - 13, 0, 34.5, 50 + 25, 75, 36]).length, JSON.stringify(tops.map((t) => [...t.min, ...t.max]))).toBe(1);
  expect(Math.min(...ss.map((s) => s.min[0]))).toBeGreaterThanOrEqual(50 - 13 - 0.01);
  expect(Math.max(...ss.map((s) => s.max[0]))).toBeLessThanOrEqual(50 + 25 + 0.01);
});

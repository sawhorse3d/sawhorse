import { expect, test, type Page } from "@playwright/test";
import { boxed, drawRoom, drawRun, drawRunA, empty, fld, generate, openRoomSection, panel, pick, placeAt, roomAction, roomPanel, selectCabinet, solidsNow, start, topNames, type } from "./kitchen";

// A cabinet the Cabinet generator makes "Right of" (or round a corner from) one already on a wall is built
// in the model's axes, already turned to match it, under an identity transform. The Room layout must read its
// parts, not the transform alone: it is on its run, labelled, square, and Place keeps its doors to the room.
//
// Room 60 x 48 in. Run A: 36 in along wall 1 (y = 0), its left end (facing the wall) at x = 36, its right end at the
// corner x = 0, so a row grows toward x = 0. A cabinet on it has its back on y = 0 (turned half a turn from the
// model's own axes, whose front is at y = 0 and back at higher y): 23 1/4 in deep, its doors 23/32 in beyond y = 23 1/4.

const T = 23 / 32;
const room = (page: Page) => page.locator(`[data-panel="${roomPanel}"]`);
/** The room's "Label cabinets": what a person does when the check says labels are out of date. */
async function label(page: Page) {
  await openRoomSection(page, "cabinets");
  await roomAction(page, "relabel").click();
}
/** Every solid's bounds to a thousandth, sorted: ids change when a cabinet is rebuilt. */
async function shape(page: Page) {
  return (await solidsNow(page)).map((s) => [...s.min, ...s.max].map((v) => Math.round(v * 1e3 + 1e-4) / 1e3).join(",")).sort(); // 1e-4: a sixteenth (12.0625) is a tie, and float noise tips it
}

test("a cabinet made Right of one on a wall is read by its parts: on its run, labelled, square; Place keeps its doors to the room; one round a corner is on the next run", async ({ page }) => {
  test.setTimeout(300_000);
  await start(page, true);
  await drawRoom(page, 60, 48);
  await drawRunA(page, "36");
  await fld(page, panel, "preset").selectOption("base");
  await type(page, "width", "12");

  // Base 1, made apart and Placed on run A: x from 24 to 36, its back on the wall.
  await generate(page, "Base 1");
  await placeAt(page, 30, 12);
  await expect.poll(async () => await topNames(page)).toEqual(["A1 · Base 1"]);
  expect(boxed(await solidsNow(page), [36 - T, 0, 0, 36, 23.25, 34.5]).length).toBe(1);

  // Base 2 Right of Base 1: built turned like it, in the model's axes, under an identity transform (x from 12 to 24).
  await empty(page);
  await pick(page, "place", "right");
  await generate(page, "Base 2");
  expect(boxed(await solidsNow(page), [24 - T, 0, 0, 24, 23.25, 34.5]).length).toBe(1);
  // The room reads it as it stands: on run A, after A1, and nothing is "not square"; the leftover counts both (36 - 24).
  await expect(room(page)).toContainText(/Run A: 12( in)? left over/);
  await expect(room(page)).toContainText("Cabinet labels are out of date: A2.");
  await expect(room(page)).not.toContainText(/not square|faces the wall/);
  await label(page);
  await expect.poll(async () => await topNames(page)).toEqual(["A1 · Base 1", "A2 · Base 2"]);
  await expect(room(page)).not.toContainText("labels are out of date");

  // Place on Base 2 and drop it on the run where it stands (x from 12 to 24): nothing moves, and its doors still face the room.
  await selectCabinet(page, "Base 2");
  const before = await shape(page);
  await placeAt(page, 18, 12);
  await expect.poll(async () => await topNames(page)).toEqual(["A1 · Base 1", "A2 · Base 2"]);
  // Generating beside a cabinet leaves the old top. Place fits it across
  // both 12 in boxes (36 - 2 × 12 = 12), with every other solid unchanged.
  // Waiting for the new span prevents a read before the placement commits.
  const oldTop = "24,0,34.5,36,25,36";
  expect(before).toContain(oldTop);
  const fitted = before.map((bounds) => bounds === oldTop ? "12,0,34.5,36,25,36" : bounds).sort();
  await expect.poll(() => shape(page)).toEqual(fitted);
  // Its parts stretch from the wall (y = 0) out to its doors, 23/32 in past the carcass front (y = 23 1/4): not the other way round.
  const mine = (await solidsNow(page)).filter((x) => x.min[0] >= 11.99 && x.max[0] <= 24.01 && x.max[2] > 1);
  expect(Math.min(...mine.map((x) => x.min[1]))).toBeCloseTo(0, 3);
  expect(Math.max(...mine.map((x) => x.max[1]))).toBeGreaterThan(23.25 + 0.25);
  expect(boxed(await solidsNow(page), [12, 0, 0, 12 + T, 23.25, 34.5]).length).toBe(1);
  await expect(room(page)).not.toContainText(/not square|faces the wall/);
  await expect(room(page)).toContainText(/Run A: 12( in)? left over/);

  // Base 3 Right of Base 2 fills the row to the corner; then a second run on wall 4 (x = 0), 46 in from the corner.
  await empty(page);
  await generate(page, "Base 3");
  await expect(room(page)).not.toContainText(/not square|faces the wall/);
  await label(page);
  await expect.poll(async () => await topNames(page)).toEqual(["A1 · Base 1", "A2 · Base 2", "A3 · Base 3"]);
  await drawRun(page, [0.3, 0.9, 0], [0.3, 20, 0], /^(19|20)\b/, "46", "B");

  // Base 4 round the corner from the row: turned a quarter more, in the model's axes, with its back on wall 4 (x = 0).
  await empty(page);
  await pick(page, "place", "cornerRight");
  await generate(page, "Base 4");
  await expect(room(page)).not.toContainText(/not square|faces the wall/);
  await label(page);
  await expect.poll(async () => (await topNames(page)).join("; ")).toMatch(/B1 · Base 4/);
  expect((await topNames(page)).filter((n) => /^A\d · /.test(n)).length).toBe(3);
  await expect(room(page)).not.toContainText(/not square|faces the wall/);
  // Its back is on x = 0: a 23/32 in carcass side flush to the wall, the whole cabinet 23 1/4 in deep.
  expect(boxed(await solidsNow(page), [0, null, 0, 23.25, null, 34.5]).length).toBeGreaterThan(0);
});

test("Add Base 2 to run A: a cabinet made apart stands on the run after the others, facing the room, labelled; one undo takes it off", async ({ page }) => {
  test.setTimeout(240_000);
  await start(page, true);
  await drawRoom(page, 60, 48);
  await drawRunA(page, "36");
  await fld(page, panel, "preset").selectOption("base");
  await type(page, "width", "12");
  await generate(page, "Base 1");
  await placeAt(page, 30, 12);
  await expect.poll(async () => await topNames(page)).toEqual(["A1 · Base 1"]);

  // Base 2 made apart, selected: the Room panel offers it a place on run A.
  await empty(page);
  await pick(page, "place", "apart");
  await generate(page, "Base 2");
  await openRoomSection(page, "cabinets");
  const add = room(page).getByRole("button", { name: "Add Base 2 to run A" });
  await expect(add).toHaveCount(1);
  await add.click();
  // Run A's left end (facing it) is x = 36: A1 is x 24 to 36, so the first free space is x 12 to 24, back on the wall, doors to the room.
  await expect.poll(async () => await topNames(page)).toEqual(["A1 · Base 1", "A2 · Base 2"]);
  expect(boxed(await solidsNow(page), [24 - T, 0, 0, 24, 23.25, 34.5]).length).toBe(1);
  expect(boxed(await solidsNow(page), [12, 0, 0, 12 + T, 23.25, 34.5]).length).toBe(1);
  const mine = (await solidsNow(page)).filter((x) => x.min[0] >= 11.99 && x.max[0] <= 24.01 && x.max[2] > 1 && x.max[2] < 35);
  expect(Math.min(...mine.map((x) => x.min[1]))).toBeCloseTo(0, 3);
  expect(Math.max(...mine.map((x) => x.max[1]))).toBeGreaterThan(23.5);
  await expect(add).toHaveCount(0);

  // One undo step takes it off the run again.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect.poll(async () => await topNames(page)).toEqual(["A1 · Base 1", "Base 2"]);
  expect(boxed(await solidsNow(page), [24 - T, 0, 0, 24, 23.25, 34.5]).length).toBe(0);
});

test("a farmhouse sink's apron stands in front of its cabinet, and the countertop stops where it would without it, open over the bowl", async ({ page }) => {
  test.setTimeout(240_000);
  await start(page, true);
  await drawRoom(page, 60, 48);
  await drawRunA(page, "36");
  await fld(page, panel, "preset").selectOption("farmhouse");
  await generate(page, "Sink base 1");
  await placeAt(page, 18, 12);
  await expect.poll(async () => await topNames(page)).toEqual(["A1 · Sink base 1"]);
  await expect(room(page)).not.toContainText(/not square|faces the wall|past the run/);
  // The top was drawn before the sink was there: placing the sink opens it over the bowl in the same step, with nothing left to press.
  const slab = async () => (await solidsNow(page)).filter((x) => Math.abs(x.min[2] - 34.5) < 0.01 && x.max[2] < 37);
  await expect(room(page)).not.toContainText("The countertops do not match");
  await expect(room(page).getByRole("button", { name: "Fit the countertops to the cabinets" })).toHaveCount(0);
  await openRoomSection(page, "tops");
  // The apron is out at 25 1/2 in; the top ends at the run's 24 in and its 1 in overhang.
  const all = await solidsNow(page);
  expect(Math.max(...all.filter((x) => x.max[2] < 34.6 && x.max[0] <= 60.01).map((x) => x.max[1]))).toBeCloseTo(25.5, 2);
  const [top] = await slab();
  expect(top.max[1]).toBeCloseTo(25, 3);
  // It is open at the front over the sink's bowl: less than the whole 36 x 25 x 1 1/2 in slab, by 30 1/2 in across.
  const gone = 36 * 25 * 1.5 - top.volume;
  expect(gone / (30.5 * 1.5)).toBeGreaterThan(15);
  expect(gone / (30.5 * 1.5)).toBeLessThan(23);
  await expect(room(page)).toContainText("6.2 sq ft");
  if (process.env.SKETCH_SHOTS) {
    await page.getByRole("button", { name: "Top", exact: true }).click();
    await page.keyboard.press("Shift+Z");
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${process.env.SKETCH_SHOTS}/sink-top.png` });
  }
});

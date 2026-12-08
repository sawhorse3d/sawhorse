import { expect, test, type Page } from "@playwright/test";
import { solids } from "./helpers";
import { action, drawRoom, drawRunA, fld, generate, hint, near, note, panel, roomPanel, selectCabinet, start, topNames } from "./kitchen";
import { applyProject, clearModel } from "./project";

// Free space on a run that has cabinets is filled where the room says it is left over (docs/ONE-FLOW.md, F3): the line has a
// button, the button asks the same question as for an empty run, and the cabinets are made in the space. Room 96 x 30 in; run A is
// 57 in along wall 1 (y = 0) from x = 0, so its left end, facing the wall, is x = 57, and its right end is at wall 4: a fill keeps
// 1/2 in there to scribe (fillrun.js scribeRoom). A1 stands x 28 3/4 to 57, A2 x 1/2 to 28 3/4.

const room = (page: Page) => page.locator(`[data-panel="${roomPanel}"]`);
const line = (page: Page) => note(page, roomPanel, "fillRun");
const fill = (page: Page, count: number) => action(page, roomPanel, `fillRun_${count}`);
const gap = (page: Page) => room(page).locator('[data-action^="gap"]');
const names = async (page: Page) => (await topNames(page)).filter((n) => n !== "Room");
const remove = async (page: Page, name: string) => {
  await selectCabinet(page, name);
  await page.keyboard.press("Delete");
  await expect.poll(() => names(page)).not.toContain(name);
};
/** The extent of the parts standing in x from `x0` to `x1` out to 25 in from the wall, in inches: the cabinet there (not the run's strip, the walls, or a countertop or ladder rail that runs on past it). `raised`: only what is off the floor, so a ladder's cross pieces are not counted. */
async function standing(page: Page, x0: number, x1: number, raised = false) {
  const ss = (await solids(page)).filter((s) => s.min[1] > -0.01 && s.max[1] < 25 && s.min[0] > x0 - 0.01 && s.max[0] < x1 + 0.01 && s.max[2] - s.min[2] > 0.2 && (!raised || s.min[2] > 0.2));
  expect(ss.length, `parts between x = ${x0} and ${x1}`).toBeGreaterThan(5);
  const at = (k: number, f: (...v: number[]) => number, side: "min" | "max") => f(...ss.map((s) => s[side][k]));
  return { x: [at(0, Math.min, "min"), at(0, Math.max, "max")], z: [at(2, Math.min, "min"), at(2, Math.max, "max")] };
}

test("space left on a run is filled from its own line: the cabinets stand in it, labelled by place, the countertop fitted", async ({ page }) => {
  test.setTimeout(300_000);
  await start(page, true);
  await drawRoom(page, 96, 30);
  await drawRunA(page, "57");
  await fill(page, 2).click();
  await expect.poll(() => names(page)).toEqual(["A1 · Base 1", "A2 · Base 2"]);
  // No space: no button.
  await expect(gap(page)).toHaveCount(0);

  // The right-hand cabinet goes: the room says what is left, with the button, and asks nothing yet.
  await remove(page, "A2 · Base 2");
  await expect(room(page)).toContainText("Run A: 28 3/4 in left over at its right end.");
  await expect(room(page)).not.toContainText("select a cabinet of that row");
  await expect(gap(page)).toHaveText("Fill the 28 3/4 in");
  await expect(line(page)).toHaveCount(0);

  // The button asks the question an empty run asks, for that space.
  await gap(page).click();
  await expect(line(page)).toHaveText("Run A: 28 3/4 in free at its right end (1/2 in kept at the wall). Fill with:");
  await expect(fill(page, 1)).toHaveText("1 × 28 1/4 in");
  await expect(fill(page, 2)).toHaveText("2 × 14 1/8 in");
  await fill(page, 2).click();
  await expect.poll(() => names(page)).toEqual(["A1 · Base 1", "A2 · Base 2", "A3 · Base 3"]);
  await expect(hint(page)).toContainText("Run A: 2 cabinets, 14 1/8 in each.");
  for (const [lo, hi] of [[14.625, 28.75], [0.5, 14.625]]) {
    const c = await standing(page, lo, hi);
    near(c.x[0], lo, 0.01);
    near(c.x[1], hi, 0.01);
  }
  // Nothing left to say: the space is taken, the countertop was fitted in the same press, and the question is gone.
  await expect(note(page, roomPanel, "status")).toHaveText("No problems. 3 cabinets on 1 run.");
  await expect(room(page)).not.toContainText("left over");
  await expect(room(page)).not.toContainText("countertops do not match");
  await expect(line(page)).toHaveCount(0);

  // Space at the left end: the new cabinets are A1 and A2, and the two that were there are labelled A3 and A4 in the same press.
  await remove(page, "A1 · Base 1");
  // That end meets no wall: filled to the end, as before.
  await expect(room(page)).toContainText("Run A: 28 1/4 in left over at its left end.");
  await gap(page).click();
  await expect(line(page)).toHaveText("Run A: 28 1/4 in free at its left end. Fill with:");
  await fill(page, 2).click();
  await expect.poll(() => names(page)).toEqual(["A1 · Base 1", "A2 · Base 4", "A3 · Base 2", "A4 · Base 3"]);
  await expect(note(page, roomPanel, "status")).toHaveText("No problems. 4 cabinets on 1 run.");
  await expect(room(page)).not.toContainText("labels are out of date");

  // Leave it empty puts the question away; the line and its button stay.
  await remove(page, "A4 · Base 3");
  await gap(page).click();
  await expect(line(page)).toHaveText("Run A: 14 5/8 in free at its right end (1/2 in kept at the wall). Fill with:");
  await fill(page, 0).click();
  await expect(line(page)).toHaveCount(0);
  await expect(gap(page)).toHaveText("Fill the 14 5/8 in");
  expect(await names(page)).toEqual(["A1 · Base 1", "A2 · Base 4", "A3 · Base 2"]);
});

test("on a ladder project the new cabinets stand on the ladder that is there: no second ladder", async ({ page }) => {
  test.setTimeout(300_000);
  await start(page, true);
  await fld(page, panel, "preset").selectOption("base");
  await generate(page, "Base 1");
  await applyProject(page, { carcass: "0.752", base: "frame", heights: true });
  await clearModel(page);
  await drawRoom(page, 96, 30);
  await drawRunA(page, "57");
  await fill(page, 2).click();
  await expect.poll(() => names(page)).toEqual(["A1 · Base 1", "A2 · Base 2", "Base frame 1"]);
  const floor = (await standing(page, 28.5, 57, true)).z[0];
  expect(floor).toBeGreaterThan(3);

  // The ladder still runs the whole 57 in after A2 is deleted: the new cabinets stand on it, not in it.
  await remove(page, "A2 · Base 2");
  await gap(page).click();
  await fill(page, 2).click();
  await expect.poll(() => names(page)).toEqual(["A1 · Base 1", "A2 · Base 2", "A3 · Base 3", "Base frame 1"]);
  await expect(hint(page)).toContainText("Run A: 2 cabinets, 14 1/8 in each, on Base frame 1.");
  for (const [lo, hi] of [[14.625, 28.75], [0.5, 14.625]]) near((await standing(page, lo, hi, true)).z[0], floor, 0.01);
  await expect(note(page, roomPanel, "status")).toHaveText("No problems. 3 cabinets on 1 run.");
});

test("an empty run says so with the same button, once the question at the top is put away", async ({ page }) => {
  test.setTimeout(240_000);
  await start(page, true);
  await drawRoom(page, 96, 30);
  await drawRunA(page, "57");
  // Just drawn: the question is at the top, and the room does not say it a second time.
  await expect(line(page)).toHaveText("Run A is empty · 57 in (1/2 in kept at the wall). Fill with:");
  await expect(gap(page)).toHaveCount(0);
  await fill(page, 0).click();
  await expect(line(page)).toHaveCount(0);
  await expect(room(page)).toContainText("Run A is empty: 57 in.");
  await expect(gap(page)).toHaveText("Fill the 57 in");
  // The button asks again, and the fill is the one an empty run always had.
  await gap(page).click();
  await expect(line(page)).toHaveText("Run A is empty · 57 in (1/2 in kept at the wall). Fill with:");
  await fill(page, 2).click();
  await expect.poll(() => names(page)).toEqual(["A1 · Base 1", "A2 · Base 2"]);
  await expect(room(page)).not.toContainText("is empty");
  await expect(gap(page)).toHaveCount(0);
});

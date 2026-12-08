import { expect, test, type Page } from "@playwright/test";
import { solids } from "./helpers";
import { action, cab, drawRoom, drawRunA, fld, generate, hint, near, note, openRoomSection, panel, roomPanel, start, topNames } from "./kitchen";
import { applyProject, clearModel } from "./project";

// A run just drawn asks what to fill it with, and the cabinets are made on it (docs/ONE-FLOW.md, F2): the Room layout asks the
// Cabinet generator (plugin.ask) for what fits, and for the cabinets once a button is pressed. Room 96 x 30 in; run A is a 57 in run
// along wall 1 (y = 0) from x = 0, so its left end, facing the wall, is x = 57 and a cabinet's origin (its left, front, bottom corner)
// stands at its left side with its front 23 1/4 in out from the wall. A base cabinet is 23 1/4 in deep, an upper 12 in.

const line = (page: Page) => note(page, roomPanel, "fillRun");
const fill = (page: Page, count: number) => action(page, roomPanel, `fillRun_${count}`);
const undo = async (page: Page) => {
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
};
/** The extent of the parts standing in x from `x0` to `x1` and out to 25 in from the wall (y = 0), in inches: the cabinet there. The run's strip (2 mm) and the walls (behind y = 0) are not. */
async function standing(page: Page, x0: number, x1: number) {
  const ss = (await solids(page)).filter((s) => s.min[1] > -0.01 && s.max[1] < 25 && s.min[0] > x0 - 0.01 && s.max[0] < x1 + 0.01 && s.max[2] - s.min[2] > 0.2);
  expect(ss.length, `parts between x = ${x0} and ${x1}`).toBeGreaterThan(5);
  const at = (k: number, f: (...v: number[]) => number, side: "min" | "max") => f(...ss.map((s) => s[side][k]));
  return { x: [at(0, Math.min, "min"), at(0, Math.max, "max")], y: [at(1, Math.min, "min"), at(1, Math.max, "max")], z: [at(2, Math.min, "min"), at(2, Math.max, "max")] };
}
const names = async (page: Page) => (await topNames(page)).filter((n) => n !== "Room");

test("a base run asks: 1, 2 or 3 across; two make A1 and A2 on the run, backs on the wall, and one undo takes them back", async ({ page }) => {
  test.setTimeout(240_000);
  await start(page, true);
  await drawRoom(page, 96, 30);
  await drawRunA(page, "57");
  // The line and the buttons, each width as the planner would make it.
  await expect(line(page)).toHaveText("Run A is empty · 57 in (1/2 in kept at the wall). Fill with:");
  // The run's right end is at wall 4: 1/2 in is kept there to scribe, so 56 1/2 in is filled, each width on 1/16 in.
  await expect(fill(page, 1)).toHaveText("1 × 56 1/2 in");
  await expect(fill(page, 2)).toHaveText("2 × 28 1/4 in");
  await expect(fill(page, 3)).toHaveText("3 × 18 13/16 in");
  await expect(fill(page, 0)).toHaveText("Leave it empty");
  expect(await names(page)).toEqual([]);

  await fill(page, 2).click();
  await expect.poll(() => names(page)).toEqual(["A1 · Base 1", "A2 · Base 2"]);
  await expect(hint(page)).toContainText(/Run A: 2 cabinets, 28 1\/4( in)? each\./);
  // The first at the run's left end (x from 28 3/4 to 57), the next beside it (1/2 to 28 3/4: the 1/2 in at wall 4 is kept to
  // scribe); both with their backs on the wall (y = 0) and on the floor.
  for (const [lo, hi] of [[28.75, 57], [0.5, 28.75]]) {
    const c = await standing(page, lo, hi);
    near(c.x[0], lo, 0.01);
    near(c.x[1], hi, 0.01);
    near(c.y[0], 0, 0.01);
    near(c.z[0], 0, 0.01);
  }
  // The run still stands, now full: the line is gone, and the room is content with the cabinets.
  await expect(line(page)).toHaveCount(0);
  await expect(note(page, roomPanel, "status")).toContainText("2 cabinets on 1 run");
  // One undo takes both cabinets (no ladder here); the run is still there and asks again.
  await undo(page);
  await expect.poll(() => names(page)).toEqual([]);
  await expect(line(page)).toHaveText("Run A is empty · 57 in (1/2 in kept at the wall). Fill with:");

  // One cabinet, the whole run.
  await fill(page, 1).click();
  await expect.poll(() => names(page)).toEqual(["A1 · Base 1"]);
  await expect(hint(page)).toContainText(/Run A: 1 cabinet, 56 1\/2( in)?\./);
  // From x = 0.4: the countertop runs on to the wall over the 1/2 in kept, and is not the cabinet.
  const one = await standing(page, 0.4, 57);
  near(one.x[0], 0.5, 0.01);
  near(one.x[1], 57, 0.01);
});

test("on a project with a ladder base the row is put on one: two undo steps, the ladder first", async ({ page }) => {
  test.setTimeout(300_000);
  await start(page, true);
  // Project setup needs a cabinet with parts to make a cut list from: a ladder base and the heights, then a clean model.
  await fld(page, panel, "preset").selectOption("base");
  await generate(page, "Base 1");
  await applyProject(page, { carcass: "0.752", base: "frame", heights: true });
  await clearModel(page);
  await drawRoom(page, 96, 30);
  await drawRunA(page, "57");
  await expect(line(page)).toHaveText("Run A is empty · 57 in (1/2 in kept at the wall). Fill with:");
  await fill(page, 2).click();
  await expect.poll(() => names(page)).toEqual(["A1 · Base 1", "A2 · Base 2", "Base frame 1"]);
  await expect(hint(page)).toContainText(/Run A: 2 cabinets, 28 1\/4( in)? each, on Base frame 1\./);
  // Standing on the ladder: their bottoms are at its top, the project's 3 1/2 in.
  near((await cab(page, "A1 · Base 1")).t[2], 3.5);
  near((await cab(page, "A2 · Base 2")).t[2], 3.5);
  // The ladder is its own step: one undo takes it and puts the cabinets back on the floor, a second takes the cabinets.
  await undo(page);
  await expect.poll(() => names(page)).toEqual(["A1 · Base 1", "A2 · Base 2"]);
  near((await cab(page, "A1 · Base 1")).t[2], 0);
  await undo(page);
  await expect.poll(() => names(page)).toEqual([]);
  await expect(line(page)).toHaveText("Run A is empty · 57 in (1/2 in kept at the wall). Fill with:");
});

test("an uppers run is filled at the run's bottom, with no ladder, even on a ladder project, and is made as deep as its cabinets", async ({ page }) => {
  test.setTimeout(300_000);
  await start(page, true);
  await fld(page, panel, "preset").selectOption("base");
  await generate(page, "Base 1");
  await applyProject(page, { carcass: "0.752", base: "frame", heights: true });
  await clearModel(page);
  await drawRoom(page, 96, 30);
  await openRoomSection(page, "runs");
  await fld(page, roomPanel, "runKind").selectOption("wall");
  await drawRunA(page, "57");
  await expect(line(page)).toHaveText("Run A is empty · 57 in (1/2 in kept at the wall). Fill with:");
  await fill(page, 2).click();
  await expect.poll(() => names(page)).toEqual(["A1 · Wall 1", "A2 · Wall 2"]);
  // Hung at the run's bottom (54 in to start), 12 in deep with their backs on the wall; nothing under them.
  for (const [lo, hi] of [[28.75, 57], [0.5, 28.75]]) {
    const c = await standing(page, lo, hi);
    near(c.x[0], lo, 0.01);
    near(c.x[1], hi, 0.01);
    near(c.y[0], 0, 0.01);
    near(c.y[1], 12, 0.8);
    near(c.z[0], 54, 0.01);
  }
  // The run was drawn 12 in deep and a wall cabinet is 12 in and its door: the run is made as deep as they are in the same press,
  // so the room has nothing to warn about.
  await expect(hint(page)).toContainText("Run A: 2 cabinets, 28 1/4 in each. Run A is 12 3/4 in deep now, as they are.");
  await expect(hint(page)).not.toContainText("Base frame");
  await expect(note(page, roomPanel, "status")).toHaveText("No problems. 2 cabinets on 1 run.");
  await expect(page.locator(`[data-panel="${roomPanel}"]`)).not.toContainText("deeper than run");
  // Two steps back: the run's depth (the room then says what is deeper than it, with its button), then the cabinets.
  await undo(page);
  await expect(note(page, roomPanel, "status")).toHaveText("2 things to check. 2 cabinets on 1 run.");
  await expect(page.locator(`[data-panel="${roomPanel}"]`)).toContainText("A1 is 12 3/4 in deep, deeper than run A (12 in).");
  expect(await names(page)).toEqual(["A1 · Wall 1", "A2 · Wall 2"]);
  await undo(page);
  await expect.poll(() => names(page)).toEqual([]);
});

test("Leave it empty puts the line away, and the run stays", async ({ page }) => {
  test.setTimeout(240_000);
  await start(page, true);
  await drawRoom(page, 96, 30);
  await drawRunA(page, "57");
  await expect(line(page)).toBeVisible();
  await fill(page, 0).click();
  await expect(line(page)).toHaveCount(0);
  await expect(fill(page, 0)).toHaveCount(0);
  expect(await names(page)).toEqual([]);
  // The run is still in the table.
  await openRoomSection(page, "runs");
  await expect(page.locator(`[data-panel="${roomPanel}"] [data-table="runTable"]`)).toContainText("A");
});

test("a wall of base and wall cabinets is one flow at the top of the panel: fill, Add uppers over run A, fill", async ({ page }) => {
  test.setTimeout(300_000);
  await start(page, true);
  await drawRoom(page, 96, 30);
  await drawRunA(page, "57");
  await fill(page, 2).click();
  await expect.poll(() => names(page)).toEqual(["A1 · Base 1", "A2 · Base 2"]);
  // The base run is filled: the same place asks about uppers.
  const next = note(page, roomPanel, "fillNext");
  await expect(next).toHaveText("Run A is filled. Uppers over it?");
  await expect(action(page, roomPanel, "fillRun_uppers")).toHaveText("Add uppers over run A");
  await action(page, roomPanel, "fillRun_uppers").click();
  await expect(hint(page)).toContainText("Uppers B 57 in:");
  // The uppers run asks what to fill it with, as a drawn run does.
  await expect(next).toHaveCount(0);
  await expect(line(page)).toHaveText("Run B is empty · 57 in (1/2 in kept at the wall). Fill with:");
  await fill(page, 2).click();
  await expect.poll(() => names(page)).toEqual(["A1 · Base 1", "A2 · Base 2", "B1 · Wall 1", "B2 · Wall 2"]);
  await expect(note(page, roomPanel, "status")).toHaveText("No problems. 4 cabinets on 2 runs.");
  // Nothing more is asked: uppers are not offered over uppers, nor twice over run A.
  await expect(next).toHaveCount(0);
  await expect(line(page)).toHaveCount(0);
});

test("No uppers puts the question away; the Runs group still has the button", async ({ page }) => {
  test.setTimeout(240_000);
  await start(page, true);
  await drawRoom(page, 96, 30);
  await drawRunA(page, "57");
  await fill(page, 1).click();
  await expect.poll(() => names(page)).toEqual(["A1 · Base 1"]);
  await expect(note(page, roomPanel, "fillNext")).toHaveText("Run A is filled. Uppers over it?");
  await action(page, roomPanel, "fillRun_nouppers").click();
  await expect(note(page, roomPanel, "fillNext")).toHaveCount(0);
  expect(await names(page)).toEqual(["A1 · Base 1"]);
  await openRoomSection(page, "runs");
  await expect(action(page, roomPanel, "addUppers")).toBeVisible();
});

test("the shop's standard widths are offered first: 36 in + 20 1/2 in makes a 36 at the run's left end and a 20 1/2 beside it", async ({ page }) => {
  test.setTimeout(240_000);
  await start(page, true);
  await drawRoom(page, 96, 30);
  await drawRunA(page, "57");
  await expect(line(page)).toHaveText("Run A is empty · 57 in (1/2 in kept at the wall). Fill with:");
  const pack = (k: number) => action(page, roomPanel, `fillRun_p${k}`);
  // 56 1/2 in of it, the 1/2 in at wall 4 kept to scribe.
  await expect(pack(0)).toHaveText("36 in + 20 1/2 in");
  await expect(pack(1)).toHaveText("30 in + 26 1/2 in");
  // The equal widths are still there, after them.
  await expect(fill(page, 2)).toHaveText("2 × 28 1/4 in");
  await pack(0).click();
  await expect.poll(() => names(page)).toEqual(["A1 · Base 1", "A2 · Base 2"]);
  await expect(hint(page)).toContainText("Run A: 2 cabinets, 36 in + 20 1/2 in.");
  // Facing wall 1 the run's left end is x = 57: the 36 in cabinet is x 21 to 57, the 20 1/2 in one x 1/2 to 21.
  for (const [lo, hi] of [[21, 57], [0.5, 21]]) {
    const c = await standing(page, lo, hi);
    near(c.x[0], lo, 0.01);
    near(c.x[1], hi, 0.01);
    near(c.y[0], 0, 0.01);
    near(c.z[0], 0, 0.01);
  }
  await expect(note(page, roomPanel, "status")).toHaveText("No problems. 2 cabinets on 1 run.");
  // One undo takes both (no ladder here), and the run asks again.
  await undo(page);
  await expect.poll(() => names(page)).toEqual([]);
  await expect(pack(0)).toHaveText("36 in + 20 1/2 in");
});

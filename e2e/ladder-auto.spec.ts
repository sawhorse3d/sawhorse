import { expect, test, type Page } from "@playwright/test";
import { solids } from "./helpers";
import { action, empty, fld, generate, hint, near, note, panel, rows, selectCabinet, start, topNames } from "./kitchen";
import { applyProject, clearModel } from "./project";

// On a project whose cabinets stand on a ladder base (Project setup), Generate puts a new floor cabinet's row on one at once
// (docs/ONE-FLOW.md, F4): no second press on "Put the row on a ladder base". The cabinet stays the one the panel edits, the ladder
// is its own undo step, a cabinet beside the row lengthens the ladder, and an upper never gets one. A project with toe kicks is
// as it was.

const undo = async (page: Page) => {
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
};
/** Where the cabinets' own solids start, in inches: the lowest bottom that is not on the floor (the ladder's parts are), and the
 * x extent of everything. */
async function stand(page: Page) {
  const ss = await solids(page);
  const up = ss.filter((s) => s.min[2] > 1e-3);
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return { bottom: Math.min(...up.map((s) => s.min[2])), top: Math.max(...ss.map((s) => s.max[2])), floor: Math.min(...ss.map((s) => s.min[2])), x: [r(Math.min(...ss.map((s) => s.min[0]))), r(Math.max(...ss.map((s) => s.max[0])))] };
}
/** A ladder-base project with its heights, and a clean model. */
async function ladderProject(page: Page) {
  await start(page);
  await fld(page, panel, "preset").selectOption("base");
  await generate(page, "Base 1");
  await applyProject(page, { carcass: "0.752", base: "frame", heights: true });
  await clearModel(page);
}

test("a ladder project: Generate makes the cabinet and its ladder, the cabinet stays selected, and the next one lengthens the ladder", async ({ page }) => {
  test.setTimeout(300_000);
  await ladderProject(page);
  await fld(page, panel, "preset").selectOption("base");
  await action(page, panel, "generate").click();
  await expect.poll(() => topNames(page), { timeout: 20_000 }).toHaveLength(2);
  const [first] = (await topNames(page)).filter((n) => !n.startsWith("Base frame"));
  expect(await topNames(page)).toEqual([first, "Base frame 1"].sort());
  await expect(hint(page)).toContainText(`Made ${first} on Base frame 1. ${first} is selected, so changes now apply to it`);
  // It stands on the ladder: its bottom at the ladder's top, the project's 3 1/2 in.
  const one = await stand(page);
  near(one.bottom, 3.5);
  near(one.floor, 0);
  // Still the cabinet the panel edits, and its row is on the frame.
  await expect(note(page, panel, "status")).toContainText(`${first} is selected`);
  await expect(note(page, rows, "row")).toContainText("on Base frame 1");
  await expect(action(page, rows, "makeBase")).toHaveCount(0);

  // A second cabinet, right of it: the ladder is fitted under both.
  await empty(page);
  await action(page, panel, "generate").click();
  await expect(hint(page)).toContainText(/Base frame 1 now runs under /, { timeout: 20_000 });
  const second = (await topNames(page)).find((n) => !n.startsWith("Base frame") && n !== first)!;
  expect(await topNames(page)).toEqual([first, second, "Base frame 1"].sort());
  // Both stand on it, and it runs under both: twice the first one's length.
  const two = await stand(page);
  near(two.bottom, 3.5);
  near(two.floor, 0);
  expect(two.x).toEqual([one.x[0], one.x[0] + 2 * (one.x[1] - one.x[0])]);
  await selectCabinet(page, second);
  await expect(note(page, rows, "row")).toContainText("Row of 2");
  await expect(note(page, rows, "baseOff")).toHaveCount(0);
});

test("the ladder is its own undo step: one Ctrl+Z takes it and sets the cabinet on the floor, a second takes the cabinet", async ({ page }) => {
  test.setTimeout(300_000);
  await ladderProject(page);
  await fld(page, panel, "preset").selectOption("base");
  await action(page, panel, "generate").click();
  await expect(hint(page)).toContainText(" on Base frame 1.", { timeout: 20_000 });
  const first = (await topNames(page)).find((n) => !n.startsWith("Base frame"))!;
  const on = await stand(page);
  near(on.bottom, 3.5);
  await undo(page);
  await expect.poll(() => topNames(page)).toEqual([first]);
  // On the floor again: its top is the ladder's 3 1/2 in lower.
  const off = await stand(page);
  near(off.floor, 0);
  near(on.top - off.top, 3.5);
  await undo(page);
  await expect.poll(() => topNames(page)).toEqual([]);
});

test("an upper gets no ladder on a ladder project, and says nothing about one", async ({ page }) => {
  test.setTimeout(300_000);
  await ladderProject(page);
  await fld(page, panel, "preset").selectOption("wall");
  await action(page, panel, "generate").click();
  await expect(hint(page)).toContainText("It is selected, so changes now apply to it", { timeout: 20_000 });
  await page.waitForTimeout(1500);
  expect((await topNames(page)).filter((n) => n.startsWith("Base frame"))).toEqual([]);
  await expect(hint(page)).not.toContainText("ladder");
});

test("a project with toe kicks, and no project at all: Generate makes no ladder", async ({ page }) => {
  test.setTimeout(300_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("base");
  await generate(page, "Base 1");
  await page.waitForTimeout(1000);
  expect(await topNames(page)).toEqual(["Base 1"]);
  await applyProject(page, { carcass: "0.752", base: "toekick" });
  await clearModel(page);
  await fld(page, panel, "preset").selectOption("base");
  await action(page, panel, "generate").click();
  await expect(hint(page)).toContainText("It is selected, so changes now apply to it", { timeout: 20_000 });
  await page.waitForTimeout(1000);
  expect((await topNames(page)).filter((n) => n.startsWith("Base frame"))).toEqual([]);
});

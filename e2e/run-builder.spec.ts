import { expect, test, type Page } from "@playwright/test";
import { point, type as typeKeys } from "./helpers";
import { action, cab, clickPt, drawRoom, drawRunA, enable, fld, generate, near, note, panel, ROOM, roomPanel, solidsNow, start, topNames } from "./kitchen";
import { applyProject, clearModel } from "./project";

const run = (page: Page, id: string) => action(page, roomPanel, "fillRun_" + id);
// The generator bakes placement into each panel. Measure actual sides, not the instance transform.
async function checkSides(page: Page, joints: number[], z: number, depth: number) {
  const panels = (await solidsNow(page)).filter(s => Math.abs(s.min[1]) < .001 && Math.abs(s.min[2] - z) < .001 &&
    Math.abs(s.max[1] - depth) < .001 && s.max[2] - z > 10 && s.max[0] - s.min[0] < 1);
  const edges = panels.map(s => Math.round(s.min[0] * 100) / 100).sort((a,b) => a-b);
  expect(edges).toHaveLength((joints.length - 1) * 2);
  const ordered = panels.sort((a,b) => a.min[0] - b.min[0]);
  for (let i = 0; i < joints.length - 1; i++) {
    near(ordered[2 * i].min[0], joints[i], .01);
    near(ordered[2 * i + 1].max[0], joints[i + 1], .01);
  }
}
const status = (page: Page) => note(page, roomPanel, "status");
const tops = async (page: Page) => (await solidsNow(page)).filter(s => Math.abs(s.min[2] - 34.5) < .01 && s.max[2] < 37);
test.beforeEach(() => test.setTimeout(150_000));

test("Run from the toolbar measures a clear 56 in and builds two pairs without scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 620 });
  await start(page, true);
  await drawRoom(page, 96, 48);
  await page.getByRole("button", { name: "Edit", exact: true }).first().click();
  await page.getByRole("group", { name: "Cabinet tools" }).getByRole("button", { name: "Run", exact: true }).click();
  await clickPt(page, [20, 1, 0]);
  await point(page, [40, 1, 0]);
  await expect(page.locator("#vcb")).toHaveValue(/^20\b/);
  await typeKeys(page, "56");
  await expect(run(page, "mode_both")).toBeInViewport({ ratio: 1 });
  await expect(run(page, "2")).toBeInViewport({ ratio: 1 });
  await expect(run(page, "2")).toContainText("2 × 28 in");
  await run(page, "mode_both").click();
  await expect(run(page, "mode_both")).toHaveAttribute("aria-pressed", "true");
  await expect(note(page, roomPanel, "fillDepth")).toHaveText("Lowers 23 1/4 in deep · Uppers 12 in deep");
  expect(await topNames(page)).toEqual([]);
  await run(page, "2").click();
  await expect(status(page)).toHaveText("No problems. 4 cabinets on 2 runs.");
  await expect.poll(() => topNames(page)).toEqual(["A1 · Base 1", "A2 · Base 2", "B1 · Wall 1", "B2 · Wall 2"]);
  await checkSides(page, [20, 48, 76], 0, 23.25);
  await checkSides(page, [20, 48, 76], 54, 12);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect.poll(() => topNames(page)).toHaveLength(4);
  await page.keyboard.press("Control+z");
  await expect.poll(() => topNames(page)).toEqual([]);
  await expect(run(page, "2")).toBeInViewport();
});

test("upper-only replaces the empty lower run and removes the preview countertop", async ({ page }) => {
  await start(page, true);
  await drawRoom(page, 96, 48);
  await drawRunA(page, "56");
  await expect(run(page, "mode_wall")).toBeInViewport();
  expect(await tops(page)).toHaveLength(1);
  await run(page, "mode_wall").click();
  await expect(run(page, "mode_wall")).toHaveAttribute("aria-pressed", "true");
  await expect(run(page, "2")).toContainText("2 × 27 3/4 in");
  await run(page, "2").click();
  await expect(status(page)).toHaveText("No problems. 2 cabinets on 1 run.");
  expect(await topNames(page)).toEqual(["A1 · Wall 1", "A2 · Wall 2"]);
  expect(await tops(page)).toHaveLength(0);
});

test("a user can mirror unequal lowers in one press with the same wall allowance", async ({ page }) => {
  await start(page, true);
  await drawRoom(page, 96, 48);
  await drawRunA(page, "56");
  await run(page, "p0").click();
  await expect(run(page, "match")).toBeInViewport();
  await run(page, "match").click();
  await expect(status(page)).toHaveText("No problems. 4 cabinets on 2 runs.");
  await checkSides(page, [.5, 20, 56], 0, 23.25);
  await checkSides(page, [.5, 20, 56], 54, 12);
});

test("both on a ladder project keeps the uppers off the ladder", async ({ page }) => {
  await start(page, true);
  await fld(page, panel, "preset").selectOption("base");
  await generate(page, "Base 1");
  await applyProject(page, { carcass: "0.752", base: "frame", heights: true });
  await clearModel(page);
  await drawRoom(page, 96, 48);
  await drawRunA(page, "56");
  await run(page, "mode_both").click();
  await expect(run(page, "mode_both")).toHaveAttribute("aria-pressed", "true");
  await run(page, "2").click();
  await expect(status(page)).toHaveText("No problems. 4 cabinets on 2 runs.");
  expect(await topNames(page)).toContain("Base frame 1");
  near((await cab(page, "A1 · Base 1")).t[2], 3.5);
  await checkSides(page, [.5, 28.25, 56], 54, 12);
});

test("Room alone offers to enable Cabinet generator without losing the measurement", async ({ page }) => {
  await page.goto("/?autosave=0&io=basic");
  await expect(page.locator("main.vp")).toHaveAttribute("data-kernel", "ready");
  await enable(page, ROOM, "Room layout");
  await drawRoom(page, 96, 48);
  await drawRunA(page, "56");
  const enableButton = page.getByRole("button", { name: "Enable Cabinet generator…" });
  await expect(enableButton).toBeInViewport();
  await enableButton.click();
  await page.getByRole("dialog", { name: "Enable Cabinet generator" }).getByRole("button", { name: "Enable" }).click();
  await expect(run(page, "2")).toBeInViewport();
  await expect(run(page, "2")).toContainText("2 × 27 3/4 in");
});

test("measuring inside a longer empty run uses only the marked stretch", async ({ page }) => {
  await start(page, true);
  await drawRoom(page, 96, 48);
  await drawRunA(page, "86");
  await run(page, "0").click();
  await clickPt(page, [20, 1, 0]);
  await point(page, [40, 1, 0]);
  await expect(page.locator("#vcb")).toHaveValue(/^20\b/);
  await typeKeys(page, "56");
  await expect(note(page, roomPanel, "fillRun")).toHaveText("Run A · 56 in free in the measured stretch");
  await run(page, "mode_both").click();
  await expect(run(page, "2")).toHaveText("Build 2 × 28 in per row");
  await run(page, "2").click();
  await expect(status(page)).toHaveText("No problems. 4 cabinets on 2 runs.");
  await checkSides(page, [20, 48, 76], 0, 23.25);
  await checkSides(page, [20, 48, 76], 54, 12);
});

import { expect, test, type Page } from "@playwright/test";
import { action, drawRoom, empty, fld, generate, hint, panel, placeAt, roomPanel, selectCabinet, start, tops } from "./kitchen";
import { at, solids, type V3 } from "./helpers";

// Right-click a face and the selected cabinet goes against it: a wall's face (its back on it, at the clicked place) or the side of
// another cabinet (beside it, on its run). One undo step; nothing selected, or a face a back does not go on, says so and changes nothing.

const LINE = "Put the cabinet against this face";
const menu = (page: Page) => page.getByRole("menu", { name: "View actions" });
const names = async (page: Page) => (await tops(page)).map((n) => n.name ?? n.label);
/** The countertop over the room's base runs (1 1/2 in, from the cabinets' height): its x range is the cabinets'. */
const top = async (page: Page) => (await solids(page)).find((s) => Math.abs(s.min[2] - 34.5) < 1e-3 && Math.abs(s.max[2] - 36) < 1e-3);

/** Right-click a point (inches) in the model and choose the room's line in the menu. */
async function rightClick(page: Page, p: V3) {
  const [x, y] = await at(page, p);
  await page.mouse.click(x, y, { button: "right" });
  await expect(menu(page)).toBeVisible();
  await menu(page).getByRole("menuitem", { name: LINE }).click();
  await expect(menu(page)).toHaveCount(0);
}
const iso = async (page: Page) => {
  await page.getByRole("button", { name: "Iso", exact: true }).click();
  await page.waitForTimeout(500);
};

test("right-click a wall's face: the selected cabinet's back goes on it at that place, labelled, on a run; one undo", async ({ page }) => {
  test.setTimeout(180_000);
  await start(page, true);
  await drawRoom(page, 96, 60);
  await generate(page, "Cabinet 1");
  await empty(page);
  await iso(page);
  // The far wall (y = 60) from inside, over the near walls' tops.
  const onWall: V3 = [48, 60, 88];

  // Nothing selected: the menu has the room's line, and choosing it says what to do; nothing moves.
  const [x, y] = await at(page, onWall);
  await page.mouse.click(x, y, { button: "right" });
  await expect(menu(page).getByRole("menuitem", { name: `${LINE} (Room layout)` })).toBeVisible();
  await menu(page).getByRole("menuitem", { name: LINE }).click();
  await expect(hint(page)).toContainText("Select one cabinet first, then right-click the face it goes against.");
  expect(await names(page)).toContain("Cabinet 1");
  expect(await top(page)).toBeUndefined();

  // Selected: it goes against that wall, centred on the click (36 to 60 in along), as Place would put it.
  await selectCabinet(page, "Cabinet 1");
  await page.locator('button.tool[data-tool="select"]').click();
  await rightClick(page, onWall);
  await expect.poll(() => names(page)).toContain("A1 · Cabinet 1");
  await expect(hint(page)).toContainText("Run A: 24 in on wall 3.");
  await expect.poll(async () => (await top(page))?.min[0]).toBeCloseTo(36, 2);
  const t = (await top(page))!;
  expect(t.max[0]).toBeCloseTo(60, 2);
  expect(t.min[1]).toBeCloseTo(60 - 24.3, 1);
  await expect(page.locator("main.vp")).toHaveAttribute("data-selection", "1");

  // One undo takes it back: unlabelled, no run, no top.
  await page.keyboard.press("Control+z");
  await expect.poll(() => names(page)).toContain("Cabinet 1");
  expect(await names(page)).not.toContain("A1 · Cabinet 1");
  expect(await top(page)).toBeUndefined();
});

test("right-click the side of a cabinet on a run: the selected cabinet stands beside it, backs in line, the run longer", async ({ page }) => {
  test.setTimeout(180_000);
  await start(page, true);
  await drawRoom(page, 96, 60);
  await generate(page, "Cabinet 1");
  // Cabinet 1 against wall 1 at 24 to 48 in: run A. Cabinet 2 is made where Cabinet 1 was, at 0 to 24 in with its back on wall 1:
  // the room lengthens run A to hold it (48 in), with no button pressed.
  await placeAt(page, 36, 3);
  await expect.poll(() => names(page)).toContain("A1 · Cabinet 1");
  await empty(page);
  // The room can replace the generator's message with its own in the same frame.
  // Wait for both labelled cabinets and the fitted top before picking a face.
  await action(page, panel, "generate").click();
  await expect.poll(async () => (await names(page)).sort()).toEqual(["A1 · Cabinet 1", "A2 · Cabinet 2"]);
  await expect.poll(async () => (await top(page))?.min[0]).toBeCloseTo(0, 2);
  await expect.poll(async () => (await top(page))?.max[0]).toBeCloseTo(48, 2);
  // With the walls hidden Cabinet 1's side is in sight from the right (+x).
  await fld(page, roomPanel, "walls").selectOption("hidden");
  await page.getByRole("button", { name: "Right", exact: true }).click();
  await page.waitForTimeout(500);
  await selectCabinet(page, "Cabinet 2");
  await page.locator('button.tool[data-tool="select"]').click();
  // Cabinet 1's side at x = 48, 12 in from the wall, 17 in up.
  await rightClick(page, [48, 12, 17]);
  await expect.poll(async () => (await names(page)).some((n) => /^A\d · Cabinet 2$/.test(n))).toBe(true);
  // The run is lengthened to hold it at 48 to 72 in, and keeps the 24 in it left (the room says what is free there).
  await expect(hint(page)).toContainText("Run A: 72 in on wall 1.");
  // Side to side: the cabinets' top runs 24 to 72 in along the wall, its back on the wall.
  await expect.poll(async () => (await top(page))?.max[0]).toBeCloseTo(72, 2);
  const t = (await top(page))!;
  expect(t.min[0]).toBeCloseTo(24, 2);
  expect(t.min[1]).toBeCloseTo(0, 2);
  await expect(page.locator("main.vp")).toHaveAttribute("data-selection", "1");

  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await top(page))?.max[0]).toBeCloseTo(48, 2);
  expect((await names(page)).some((n) => /^A\d · Cabinet 2$/.test(n))).toBe(true);
});

test("with the walls Low, a right-click on a stand-in's face works as the wall's; with them Hidden there is no face to click", async ({ page }) => {
  test.setTimeout(180_000);
  await start(page, true);
  await drawRoom(page, 96, 60);
  await generate(page, "Cabinet 1");
  await fld(page, roomPanel, "walls").selectOption("low");
  await expect(fld(page, roomPanel, "walls")).toHaveValue("low");
  await page.waitForTimeout(400);
  await selectCabinet(page, "Cabinet 1");
  await page.locator('button.tool[data-tool="select"]').click();
  await iso(page);
  // The far wall's low stand-in (6 in high), its inside face, 3 in up.
  await rightClick(page, [48, 60, 3]);
  await expect.poll(() => names(page)).toContain("A1 · Cabinet 1");
  await expect.poll(async () => (await top(page))?.min[0]).toBeCloseTo(36, 2);
  await expect(hint(page)).toContainText("Run A: 24 in on wall 3.");

  // Hidden: nothing there to click, so a right-click in the air has no line of the room's.
  await fld(page, roomPanel, "walls").selectOption("hidden");
  await page.waitForTimeout(400);
  const [x, y] = await at(page, [10, 59, 80]);
  await page.mouse.click(x, y, { button: "right" });
  await expect(menu(page)).toBeVisible();
  await expect(menu(page).getByRole("menuitem", { name: LINE })).toHaveCount(0);
});

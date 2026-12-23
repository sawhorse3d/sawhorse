import { expect, test, type Page } from "@playwright/test";
import { at, box, clickAt, hover, point, type } from "./helpers";

// Tape measure, guides and dimensions (lane 3).
const requireKernel = !!process.env.REQUIRE_KERNEL;
type V3 = [number, number, number];

async function ready(page: Page) {
  await page.goto("/");
  const vp = page.locator("main.vp");
  await expect(vp).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  if (!requireKernel && (await vp.getAttribute("data-kernel")) === "missing") test.skip(true, "kernel WASM not built");
  await expect(vp).toHaveAttribute("data-kernel", "ready");
  return vp;
}

async function click(page: Page, p: V3, dx = 0, dy = 0) {
  const [x, y] = await at(page, p, dx, dy);
  await page.mouse.move(x, y, { steps: 2 });
  await page.mouse.click(x, y);
}

test("measure, place a guide from an edge, snap to its crossing, dimension, erase the guide", async ({ page }) => {
  const vp = await ready(page);
  await page.keyboard.press("r");
  await page.keyboard.type("24,16");
  await page.keyboard.press("Enter");
  await page.keyboard.press("p");
  await page.keyboard.type("12");
  await page.keyboard.press("Enter");
  // #170: wait for the extrude itself; data-watertight is "true" already while the model is only a sketch.
  await expect(vp).toHaveAttribute("data-objects", "1");
  await expect(vp).toHaveAttribute("data-watertight", "true");

  // Measure the top's right edge: 16 in.
  await page.keyboard.press("t");
  await click(page, [24, 0, 12]);
  await click(page, [24, 16, 12]);
  await expect(page.locator("#hint")).toContainText("Distance 16 in");

  // A guide 4 in down from the top front edge, across the front face.
  await click(page, [6, 0, 12], 0, 1);
  await expect(page.locator("#hint")).toContainText("Guide from this edge");
  const [mx, my] = await at(page, [6, 0, 7]);
  await page.mouse.move(mx, my, { steps: 3 });
  await page.keyboard.type("4");
  await page.keyboard.press("Enter");
  await expect(page.locator("#hint")).toContainText("Guide 4 in from the edge");

  // The guide crosses the front-left vertical edge at (0, 0, 8): an intersection snap.
  await page.keyboard.press("r");
  const [ix, iy] = await at(page, [0, 0, 8], 2, 1);
  await page.mouse.move(ix, iy, { steps: 2 });
  await expect(vp).toHaveAttribute("data-inference", "intersection");
  await page.keyboard.press("Escape");

  // A dimension on the top front edge, placed above it.
  await page.keyboard.press("d");
  await click(page, [0, 0, 12]);
  await click(page, [24, 0, 12]);
  await click(page, [12, 0, 16]);
  await expect(page.locator(".vp .vlabel.dim")).toHaveText("24");
  await expect(page.locator("#hint")).toContainText("Dimension 24 in");

  // Select the guide and delete it; Edit > Delete Guides is then disabled.
  await page.keyboard.press("Space");
  await click(page, [16, 0, 8]);
  await expect(page.locator("#hint")).toContainText("Selected a guide");
  await page.keyboard.press("Delete");
  await expect(page.locator("#hint")).toContainText("Erased 1 item");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: /Delete Guides/ })).toBeDisabled();
});

// #212: a guide point on an edge is never nearer the cursor than the edge.
const hint = (page: Page) => page.locator("#hint");
/** Edit > Delete Guides is offered exactly while the model has a guide. */
async function guides(page: Page, any: boolean) {
  const edit = page.getByRole("button", { name: "Edit", exact: true });
  await edit.click();
  const m = page.getByRole("menuitem", { name: /Delete Guides/ });
  if (any) await expect(m).toBeEnabled();
  else await expect(m).toBeDisabled();
  // Not Escape, which would also close the open component.
  await edit.click();
  await expect(m).toHaveCount(0);
}

/** The Tape: from the corner at the origin's top, a guide point 4 in along the top front edge. */
async function guidePointOnEdge(page: Page) {
  await page.keyboard.press("t");
  await clickAt(page, [0, 0, 6], "endpoint");
  await point(page, [9, 0, 6]);
  await type(page, "4");
  await expect(hint(page)).toContainText("Guide point 4 in along");
}

type Graph = { context: number | null; nodes: { id: number }[] };
const graph = (page: Page) => page.evaluate(() => (window as unknown as { __sawhorse: { graph(): Graph } }).__sawhorse.graph());

test("a guide point on an edge of a closed component: a click selects it, Delete erases it and one Undo brings it back; the Eraser takes it and leaves the edge (#212)", async ({ page }) => {
  const vp = await ready(page);
  await box(page);
  await page.keyboard.press("Space");
  await hover(page, [6, 6, 6], "face", 1, -1, "data-hover");
  await page.mouse.click(...(await at(page, [6, 6, 6], 1, -1)));
  await expect(vp).toHaveAttribute("data-selection", "1");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: /Make Component/ }).click();
  const name = page.getByRole("dialog", { name: "Make Component" }).getByLabel("Name");
  await name.fill("Side");
  await name.press("Enter");
  await expect.poll(async () => (await graph(page)).nodes.length).toBe(1);
  await guidePointOnEdge(page);

  // Select: 2 in along from the point the edge is the component's; on it, the point.
  const P: V3 = [4, 0, 6];
  await page.keyboard.press("Space");
  await page.keyboard.press("Escape");
  await hover(page, [2, 0, 6], "node", 0, 0, "data-hover");
  await hover(page, P, "guide", 0, -2, "data-hover");
  await page.mouse.click(...(await at(page, P, 0, -2)));
  await expect(hint(page)).toContainText("Selected a guide. Delete erases it.");
  await expect(vp).toHaveAttribute("data-selection", "1");
  await page.keyboard.press("Delete");
  await expect(hint(page)).toContainText("Erased 1 item");
  await guides(page, false);
  expect((await graph(page)).nodes).toHaveLength(1);
  await expect(vp).toHaveAttribute("data-objects", "1");
  await page.keyboard.press("Control+z");
  await expect(hint(page)).toContainText("Undone");
  await guides(page, true);
  expect((await graph(page)).nodes).toHaveLength(1);

  // A right-click takes it too: the menu has a guide's one command.
  await hover(page, P, "guide", 0, -2, "data-hover");
  await page.mouse.click(...(await at(page, P, 0, -2)), { button: "right" });
  const menu = page.getByRole("menu", { name: "View actions" });
  await expect(menu.getByRole("menuitem")).toHaveText([/^Delete/]);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  // A double-click there opens the component, as on the rest of its edge.
  await page.keyboard.press("Escape");
  await hover(page, P, "guide", 0, -2, "data-hover");
  await page.mouse.dblclick(...(await at(page, P, 0, -2)));
  await expect.poll(async () => (await graph(page)).context).not.toBeNull();

  // The Eraser, inside the open component: the point goes, the solid's edge stays.
  await page.keyboard.press("e");
  await hover(page, [2, 0, 6], "edge", 0, 0, "data-hover");
  await hover(page, P, "guide", 0, -2, "data-hover");
  await page.mouse.click(...(await at(page, P, 0, -2)));
  await expect(hint(page)).toContainText("Erased 1 item");
  await guides(page, false);
  await expect(vp).toHaveAttribute("data-objects", "1");
  await hover(page, P, "edge", 0, -2, "data-hover");
});

test("with a guide point on an edge the Tape still takes the edge there, and the Eraser with Ctrl still softens it (#212)", async ({ page }) => {
  await ready(page);
  await box(page);
  await guidePointOnEdge(page);
  // The Eraser with Ctrl, on the point: the edge under it, which can be softened as before.
  const P: V3 = [4, 0, 6];
  await page.keyboard.press("e");
  await page.keyboard.down("Control");
  await hover(page, P, "edge", 0, -2, "data-hover");
  await page.mouse.click(...(await at(page, P, 0, -2)));
  await page.keyboard.up("Control");
  await expect(hint(page)).toContainText("Softened and smoothed 1 edge");
  await page.keyboard.press("Control+z");
  await expect(hint(page)).toContainText("Undone");
  // The Tape, a little way along from the point: a guide line parallel to the edge.
  await page.keyboard.press("t");
  await clickAt(page, [4.75, 0, 6], "on-edge", 0, 0);
  await expect(hint(page)).toContainText("Guide from this edge");
  await point(page, [4.75, 0, 3]);
  await type(page, "2");
  await expect(hint(page)).toContainText("Guide 2 in from the edge");
});

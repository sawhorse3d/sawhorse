import { expect, test, type Page } from "@playwright/test";

// Rotate (lane 4): the protractor locked by an arrow key, centre / start / typed angle, a
// typed angle after the turn, Ctrl copies with x3 around a centre (four parts in a ring),
// and turning part of a solid (the top face about its front edge: a wedge; a twist that
// would bend the sides is refused, typed).
import { IN, at, box, clickAt, hover, near, point, ready, selectAt, setUnits, solids, type, type V3 } from "./helpers";

test("turn a board a quarter about its corner, then change the angle", async ({ page }) => {
  const vp = await ready(page);
  await box(page, "24,4", "2");
  await page.keyboard.press("q");
  await page.keyboard.press("ArrowUp");
  const hint = page.locator("#hint");
  await expect(hint).toContainText("Protractor locked level");
  await clickAt(page, [0, 0, 0], "endpoint", 1, 1);
  await clickAt(page, [24, 0, 0], "endpoint", -1, 1);
  await point(page, [0, 20, 0]);
  await type(page, "90");
  await expect(hint).toContainText("Turned solid 1 90° about the blue axis");
  let s = await solids(page);
  near(s[0].min, [-4, 0, 0]);
  near(s[0].max, [0, 24, 2]);
  // Typed after the turn: it becomes 45 degrees.
  await type(page, "45");
  await expect(hint).toContainText("Turned solid 1 45° about the blue axis");
  s = await solids(page);
  near(s[0].max, [24 * Math.SQRT1_2, (24 + 4) * Math.SQRT1_2, 2]);
  await expect(vp).toHaveAttribute("data-watertight", "true");
});

test("Ctrl copies a turn; x3 makes a ring of four about a centre", async ({ page }) => {
  const vp = await ready(page);
  await box(page, "2,2", "2");
  // Select the post first: the centre of the ring is off the solid.
  await page.keyboard.press("Space");
  await selectAt(page, [1, 1, 2], "face");
  const [x, y] = await at(page, [1, 1, 2], 1, -1);
  await page.mouse.dblclick(x, y);
  await expect(page.locator("#hint")).toContainText("Selected solid 1");
  await page.keyboard.press("q");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Control");
  await clickAt(page, [10, 10, 0], "grid", 0, 0);
  await clickAt(page, [0, 0, 0], "endpoint", -1, 1);
  await point(page, [20, 0, 0]);
  await type(page, "90");
  const hint = page.locator("#hint");
  await expect(hint).toContainText("Copied solid 1 turned 90° about the blue axis");
  await type(page, "x3");
  await expect(hint).toContainText("Array: 3 turned copies of solid 1, 90° apart");
  await expect(vp).toHaveAttribute("data-objects", "4");
  const s = await solids(page);
  const boxes = s.map((x) => [x.min[0], x.min[1]].map((v) => Math.round(v) + 0));
  expect(boxes).toEqual([
    [0, 0],
    [18, 0],
    [18, 18],
    [0, 18],
  ]);
});

test("turn the top face about its front edge into a wedge; a twist is refused", async ({ page }) => {
  const vp = await ready(page);
  await box(page, "12,12", "6");
  await page.keyboard.press("Space");
  await selectAt(page, [6, 6, 6], "face");
  await expect(page.locator("#hint")).toContainText("Selected face 2 of solid 1");
  await page.keyboard.press("q");
  // A twist about the blue axis would bend every side: refused, typed.
  await page.keyboard.press("ArrowUp");
  await clickAt(page, [0, 0, 6], /endpoint|midpoint/, 1, 1);
  await clickAt(page, [12, 0, 6], "endpoint", -1, 1);
  await point(page, [12, 6, 6]);
  await type(page, "10");
  const hint = page.locator("#hint");
  await expect(hint).toContainText("would bend face");
  // About the front edge (the protractor upright, facing red): a wedge.
  await page.keyboard.press("ArrowRight");
  await expect(hint).toContainText("Protractor locked upright, facing red");
  await clickAt(page, [0, 0, 6], /endpoint|midpoint/, 1, 1);
  await clickAt(page, [0, 12, 6], "endpoint", 1, -1);
  await point(page, [0, 12, 3]);
  await type(page, "10");
  await expect(hint).toContainText("Turned face 2 of solid 1 -10° about the red axis");
  const s = await solids(page);
  // The side profile (y, z): (0,0) (12,0) (12 cos 10, 6 - 12 sin 10) (0,6), times 12 wide.
  const a = (10 * Math.PI) / 180;
  const pts = [
    [0, 0],
    [12, 0],
    [12 * Math.cos(a), 6 - 12 * Math.sin(a)],
    [0, 6],
  ];
  let area = 0;
  for (let k = 0; k < 4; k++) area += pts[k][0] * pts[(k + 1) % 4][1] - pts[(k + 1) % 4][0] * pts[k][1];
  expect(s[0].volume).toBeCloseTo((Math.abs(area) / 2) * 12, 4);
  await expect(vp).toHaveAttribute("data-watertight", "true");
});

test("an angle typed after Undo undoes nothing more (#76)", async ({ page }) => {
  const vp = await ready(page);
  await box(page, "24,4", "2");
  await page.keyboard.press("q");
  await page.keyboard.press("ArrowUp");
  const hint = page.locator("#hint");
  await expect(hint).toContainText("Protractor locked level");
  await clickAt(page, [0, 0, 0], "endpoint", 1, 1);
  await clickAt(page, [24, 0, 0], "endpoint", -1, 1);
  await point(page, [0, 20, 0]);
  await type(page, "90");
  await expect(hint).toContainText("Turned solid 1 90° about the blue axis");
  await page.keyboard.press("Control+z");
  await expect(hint).toContainText("Undone");
  // Before, Rotate began with an Undo of its own and took the Push/Pull that made the board.
  await type(page, "45");
  await expect(hint).toContainText("Turn something first");
  await expect(vp).toHaveAttribute("data-objects", "1");
  const s = await solids(page);
  near(s[0].min, [0, 0, 0]);
  near(s[0].max, [24, 4, 2]);
});

// Lane 131 (#231): the centre on a corner of a sketch with nothing selected turns what a click
// right beside the corner picks: the shape there, or the line where there is no shape. Each is
// held against the same turn with that shape or line selected first: the corners read back
// from the model, and the model's hash.

/** The regions' outer rings in inches (`window.__sawhorse.regions()`). */
async function rings(page: Page): Promise<V3[][]> {
  const all = await page.evaluate(() => (window as unknown as { __sawhorse: { regions(): Promise<{ rings: V3[][] }[]> } }).__sawhorse.regions());
  return all.map((r) => r.rings[0].map((p) => p.map((x) => x / IN) as V3));
}

/** The rings hold exactly these corners (inches), in any order. */
function corners(ring: V3[], want: V3[]) {
  expect(ring).toHaveLength(want.length);
  for (const p of want) expect(Math.min(...ring.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]))), `${JSON.stringify(p)} in ${JSON.stringify(ring)}`).toBeLessThan(1e-6);
}

/** `p` turned `deg` about `c` on the ground. */
function turned(p: V3, c: V3, deg: number): V3 {
  const [k, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  const [x, y] = [p[0] - c[0], p[1] - c[1]];
  return [c[0] + x * k - y * s, c[1] + x * s + y * k, p[2]];
}

const hash = (page: Page) => page.locator("main.vp").getAttribute("data-hash");

/** Where the pointer goes, in pixels from `p`, to be `px` pixels off it toward `to` (inches). */
async function toward(page: Page, p: V3, to: V3, px = 4): Promise<[number, number]> {
  const [a, b] = [await at(page, p), await at(page, to)];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return [((b[0] - a[0]) / l) * px, ((b[1] - a[1]) / l) * px];
}

/**
 * Turn 30 degrees with the centre on the corner `c`, the pointer a little toward `side`, and
 * nothing selected; then undo it, select what is at `inside` and turn that the same way: the
 * status line says the same and the model comes out the same. Leaves the second turn done.
 */
async function sameAsSelecting(page: Page, c: V3, side: V3, inside: V3, kind: "region" | "edge" | "curve", what: RegExp) {
  const vp = page.locator("main.vp");
  const hint = page.locator("#hint");
  const start = await hash(page);
  const turn = async () => {
    await page.keyboard.press("q");
    await clickAt(page, c, "endpoint", ...(await toward(page, c, side)));
    await expect(hint).toContainText(/Turning .* about the blue axis: click where the angle starts/);
    await type(page, "30");
    await expect(hint).toContainText(/Turned .* 30° about the blue axis/);
    return hint.textContent();
  };
  await page.keyboard.press("Space");
  await page.keyboard.press("Escape");
  await expect(vp).toHaveAttribute("data-selection", "0");
  const said = await turn();
  expect(said).toMatch(what);
  const after = await hash(page);
  expect(after).not.toBe(start);
  await expect(vp).toHaveAttribute("data-selection", "0");
  await page.keyboard.press("Control+z");
  await expect(vp).toHaveAttribute("data-hash", start!);
  await page.keyboard.press("Space");
  await selectAt(page, inside, kind);
  await expect(vp).toHaveAttribute("data-selection", "1");
  expect(await turn()).toBe(said);
  await expect(vp).toHaveAttribute("data-hash", after!);
}

test("the centre on a corner of a rectangle with nothing selected turns the rectangle (#231)", async ({ page }) => {
  const vp = await ready(page);
  await setUnits(page, "mm");
  const hint = page.locator("#hint");
  await page.keyboard.press("r");
  await type(page, "1000, 600");
  await expect(vp).toHaveAttribute("data-parts", "1");
  const flat = await hash(page);
  const [w, d] = [1000 / 25.4, 600 / 25.4];
  await page.keyboard.press("q");
  await expect(vp).toHaveAttribute("data-selection", "0");
  await clickAt(page, [0, 0, 0], "endpoint");
  await expect(hint).toContainText("Turning region 1 about the blue axis: click where the angle starts.");
  await clickAt(page, [w, 0, 0], "endpoint");
  await type(page, "30");
  await expect(hint).toContainText("Turned region 1 30° about the blue axis.");
  const square: V3[] = [[0, 0, 0], [w, 0, 0], [w, d, 0], [0, d, 0]];
  corners((await rings(page))[0], square.map((p) => turned(p, [0, 0, 0], 30)));
  // Typed after the turn: 45 degrees from where it was, still one step.
  await type(page, "45");
  await expect(hint).toContainText("Turned region 1 45° about the blue axis.");
  corners((await rings(page))[0], square.map((p) => turned(p, [0, 0, 0], 45)));
  await page.keyboard.press("Control+z");
  await expect(vp).toHaveAttribute("data-hash", flat!);
  // The pointer past the corner, outside the rectangle, and inside it.
  await sameAsSelecting(page, [w, d, 0], [2 * w, 2 * d, 0], [w / 2, d / 3, 0], "region", /Turned region 1 30°/);
  corners((await rings(page))[0], square.map((p) => turned(p, [w, d, 0], 30)));
  await page.keyboard.press("Control+z");
  await expect(vp).toHaveAttribute("data-hash", flat!);
  await sameAsSelecting(page, [w, d, 0], [0, 0, 0], [w / 2, d / 3, 0], "region", /Turned region 1 30°/);
});

test("the centre on a corner two rectangles share turns the one under the pointer (#231)", async ({ page }) => {
  const vp = await ready(page);
  await page.keyboard.press("r");
  await type(page, "20,16");
  await expect(vp).toHaveAttribute("data-parts", "1");
  await clickAt(page, [20, 0, 0], "endpoint");
  await point(page, [30, 10, 0]);
  await type(page, "24,16");
  await expect(vp).toHaveAttribute("data-parts", "2");
  const flat = await hash(page);
  const left: V3[] = [[0, 0, 0], [20, 0, 0], [20, 16, 0], [0, 16, 0]];
  const right: V3[] = [[20, 0, 0], [44, 0, 0], [44, 16, 0], [20, 16, 0]];
  await sameAsSelecting(page, [20, 0, 0], [30, 10, 0], [34, 6, 0], "region", /Turned region 2 30°/);
  corners((await rings(page)).find((r) => r.some((p) => p[0] > 30))!, right.map((p) => turned(p, [20, 0, 0], 30)));
  await page.keyboard.press("Control+z");
  await expect(vp).toHaveAttribute("data-hash", flat!);
  await sameAsSelecting(page, [20, 0, 0], [10, 10, 0], [8, 6, 0], "region", /Turned region 1 30°/);
  corners((await rings(page)).find((r) => r.some((p) => p[0] < 1))!, left.map((p) => turned(p, [20, 0, 0], 30)));
});

test("the centre on the end of a drawn line with no shape there turns the nearer line (#231)", async ({ page }) => {
  const vp = await ready(page);
  await page.keyboard.press("l");
  await clickAt(page, [0, 0, 0], /grid|endpoint|axis/);
  await point(page, [20, 0, 0]);
  await expect(vp).toHaveAttribute("data-inference", "axis-x");
  await type(page, "24");
  await expect(page.locator("#hint")).toContainText("Line 24 in on the ground");
  await point(page, [24, 14, 0]);
  await expect(vp).toHaveAttribute("data-inference", "axis-y");
  await type(page, "18");
  await expect(page.locator("#hint")).toContainText("Line 18 in on the ground");
  await page.keyboard.press("Escape");
  const start = await hash(page);
  // The point in the middle, the pointer beside one line and then the other; then an end.
  for (const [c, side, inside] of [
    [[24, 0, 0], [0, 0, 0], [8, 0, 0]],
    [[24, 0, 0], [24, 18, 0], [24, 12, 0]],
    [[24, 18, 0], [30, 24, 0], [24, 12, 0]],
  ] as [V3, V3, V3][]) {
    await sameAsSelecting(page, c, side, inside, "edge", /Turned a sketch edge 30°/);
    await page.keyboard.press("Control+z");
    await expect(vp).toHaveAttribute("data-hash", start!);
  }
});

test("two quick clicks on a rectangle's corners start the turn, and Move still drags a corner (#231)", async ({ page }) => {
  const vp = await ready(page);
  const hint = page.locator("#hint");
  await page.keyboard.press("r");
  await type(page, "30,20");
  await expect(vp).toHaveAttribute("data-parts", "1");
  const flat = await hash(page);
  await page.keyboard.press("q");
  await hover(page, [0, 0, 0], "endpoint");
  const [a, b] = [await at(page, [0, 0, 0], 1, -1), await at(page, [30, 0, 0], 1, -1)];
  // The second click does not wait for anything the first one shows.
  await page.mouse.click(a[0], a[1]);
  await page.mouse.click(b[0], b[1]);
  await expect(hint).toContainText("Now click where the angle ends");
  await type(page, "30");
  await expect(hint).toContainText("Turned region 1 30° about the blue axis.");
  const square: V3[] = [[0, 0, 0], [30, 0, 0], [30, 20, 0], [0, 20, 0]];
  corners((await rings(page))[0], square.map((p) => turned(p, [0, 0, 0], 30)));
  await page.keyboard.press("Control+z");
  await expect(vp).toHaveAttribute("data-hash", flat!);
  // Move, nothing selected, from the same kind of corner: that corner alone goes.
  await page.keyboard.press("m");
  await expect(vp).toHaveAttribute("data-selection", "0");
  await clickAt(page, [30, 0, 0], "endpoint");
  await expect(hint).toContainText("Moving a sketch point");
  await page.keyboard.press("ArrowRight");
  await point(page, [36, 0, 0]);
  // On the red line through the corner, as locked (which is through the other corner too).
  await expect(vp).toHaveAttribute("data-inference", /axis-x|from-point/);
  await type(page, "6");
  await expect(hint).toContainText("Moved a sketch point 6 in along +red");
  corners((await rings(page))[0], [[0, 0, 0], [36, 0, 0], [30, 20, 0], [0, 20, 0]]);
});

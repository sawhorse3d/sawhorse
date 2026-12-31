import { expect, test, type Page } from "@playwright/test";
import { at, hover, setUnits, type } from "./helpers";

// Draw tools (lane 3): Line chains that close into regions, typed lengths, Rect across a
// face (a dado strip), Rotated Rect, Circle / Polygon with typed segments and sides, Arc
// with a typed radius, and a line cut across a face from edge to edge.
const requireKernel = !!process.env.REQUIRE_KERNEL;
type V3 = [number, number, number];
const IN = 0.0254;

async function ready(page: Page, url = "/") {
  await page.goto(url);
  const vp = page.locator("main.vp");
  await expect(vp).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  if (!requireKernel && (await vp.getAttribute("data-kernel")) === "missing") test.skip(true, "kernel WASM not built");
  await expect(vp).toHaveAttribute("data-kernel", "ready");
  return vp;
}

/** Click a world point, in inches (the inference snaps it exactly: grid, endpoint, edge...). */
async function click(page: Page, p: V3, dx = 0.6, dy = -0.4) {
  const [x, y] = await at(page, p, dx, dy);
  await page.mouse.move(x, y, { steps: 2 });
  await page.mouse.click(x, y);
}

test("Line chains close into a region; typed lengths are exact", async ({ page }) => {
  const vp = await ready(page);
  await page.getByRole("button", { name: "Top", exact: true }).click();
  await page.keyboard.press("l");
  for (const p of [
    [0, 0, 0],
    [12, 0, 0],
    [12, 8, 0],
    [0, 8, 0],
    [0, 0, 0],
  ] as V3[])
    await click(page, p);
  await expect(vp).toHaveAttribute("data-parts", "1");
  await expect(page.locator("#hint")).toContainText("a face formed");
  // A new chain: start on the grid, point along red, type 6 1/2.
  await click(page, [20, 0, 0]);
  const [x, y] = await at(page, [24, 0, 0], 0, 2);
  await page.mouse.move(x, y, { steps: 2 });
  await expect(vp).toHaveAttribute("data-inference", "axis-x");
  await page.keyboard.type("6 1/2");
  await page.keyboard.press("Enter");
  await expect(page.locator("#hint")).toContainText("Line 6 1/2 in on the ground");
  await page.keyboard.press("Escape");
});

test("Rect across a board's face cuts a dado strip; push it in", async ({ page }) => {
  const vp = await ready(page);
  // A board 24 x 6 x 3/4 lying flat.
  await page.keyboard.press("r");
  await page.keyboard.type("24,6");
  await page.keyboard.press("Enter");
  await page.keyboard.press("p");
  await page.keyboard.type("3/4");
  await page.keyboard.press("Enter");
  await expect(vp).toHaveAttribute("data-parts", "6");
  await page.getByRole("button", { name: "Top", exact: true }).click();
  // A 3/4 in strip across the top, from the front edge to the back edge, at x = 8 in:
  // first corner on the front edge, then type 3/4, 6 (toward +x, +y).
  await page.keyboard.press("r");
  await click(page, [8, 0, 0.75], 0, 1);
  await expect(page.locator("#hint")).toContainText("First corner set on face 2 of solid 1");
  const [x, y] = await at(page, [9, 3, 0.75]);
  await page.mouse.move(x, y, { steps: 2 });
  await page.keyboard.type("3/4, 6");
  await page.keyboard.press("Enter");
  await expect(page.locator("#hint")).toContainText("Rectangle 3/4 × 6 in on face 2 of solid 1");
  await expect(vp).toHaveAttribute("data-parts", "8");
  // Push the strip 3/8 in down: a dado.
  await page.keyboard.press("p");
  await click(page, [8.375, 3, 0.75], 0, 0);
  await page.keyboard.type("-3/8");
  await page.keyboard.press("Enter");
  await expect(page.locator("#hint")).toContainText("Pushed 3/8 in");
  await expect(vp).toHaveAttribute("data-watertight", "true");
  const v = Number(await vp.getAttribute("data-volume")) / IN ** 3;
  expect(v).toBeCloseTo(24 * 6 * 0.75 - 0.75 * 6 * 0.375, 6);
});

test("Rect drawn square on the ground in the iso view stays a square, not a line up blue (#9, #23)", async ({ page }) => {
  const vp = await ready(page);
  await page.getByRole("button", { name: "Iso", exact: true }).click();
  await expect(vp).toHaveAttribute("data-view", "iso");
  await page.keyboard.press("r");
  await click(page, [0, 0, 0]);
  // From the iso eye the square's far corner lies over the blue axis through the first
  // corner on screen; the blue line took it and stood the rectangle up as "0, 12".
  const [x, y] = await at(page, [12, 12, 0]);
  await page.mouse.move(x, y, { steps: 4 });
  await expect(vp).not.toHaveAttribute("data-inference", "axis-z");
  await page.mouse.click(x, y);
  await expect(page.locator("#hint")).toContainText("Rectangle 12 × 12 in on the ground");
});

test("A second rect started level with a corner the cursor rested on stays on the ground, not up blue through that corner (#9)", async ({ page }) => {
  const vp = await ready(page);
  await page.getByRole("button", { name: "Iso", exact: true }).click();
  await expect(vp).toHaveAttribute("data-view", "iso");
  // A 16 x 10 in rectangle from the origin; rest on its corner at (16, 10) in.
  await page.keyboard.press("r");
  await page.keyboard.type("16,10");
  await page.keyboard.press("Enter");
  await expect(page.locator("#hint")).toContainText("Rectangle 16 × 10 in on the ground");
  const [cx, cy] = await at(page, [16, 10, 0]);
  await page.mouse.move(cx, cy, { steps: 2 });
  await expect(vp).toHaveAttribute("data-inference", "endpoint");
  // The second rectangle's first corner at x = 16 in, in front of the first: taken on the
  // green line through the corner rested on (a from point, about 6 in in front).
  await click(page, [16, -6, 0]);
  await expect(page.locator("#hint")).toContainText("First corner set on the ground");
  // The far corner taken 2 px beside the blue line through the corner rested on, 8 in up:
  // that line lifted it, and the plane x = 16 in through the first corner held it.
  const [x, y] = await at(page, [16, 10, 8], 2, 0);
  await page.mouse.move(x, y, { steps: 4 });
  await page.mouse.click(x, y);
  await expect(page.locator("#hint")).toContainText(/Rectangle .* in on the ground/);
});

// #230: sizes typed with no corner clicked. The plane each arrow key locks, and the corners
// (mm) of 600, 300 on it, the ones a click on the origin and the same sizes give.
const LOCKS: { name: string; key: string | null; normal: V3; corners: V3[]; where: string }[] = [
  { name: "nothing locked", key: null, normal: [0, 0, 1], corners: [[0, 0, 0], [600, 0, 0], [600, 300, 0], [0, 300, 0]], where: "on the ground" },
  { name: "the level plane locked", key: "ArrowUp", normal: [0, 0, 1], corners: [[0, 0, 0], [600, 0, 0], [600, 300, 0], [0, 300, 0]], where: "on the ground" },
  { name: "the plane facing red locked", key: "ArrowRight", normal: [1, 0, 0], corners: [[0, 0, 0], [0, 600, 0], [0, 600, 300], [0, 0, 300]], where: "on a vertical plane" },
  { name: "the plane facing green locked", key: "ArrowLeft", normal: [0, 1, 0], corners: [[0, 0, 0], [-600, 0, 0], [-600, 0, 300], [0, 0, 300]], where: "on a vertical plane" },
];
type Region = { rings: V3[][]; normal: V3 | null };
/** Every region in view once the queued edits have landed: its plane's normal, and its corners in mm, sorted. */
const drawn = async (page: Page) => {
  const all = await page.evaluate(() => (window as unknown as { __sawhorse: { regions(): Promise<Region[]> } }).__sawhorse.regions());
  return all.map((r) => ({ normal: r.normal!.map((x) => Math.abs(Math.round(x))), corners: sorted(r.rings[0].map((p) => p.map((x) => Math.round(x * 1e9) / 1e6) as V3)) }));
};
const sorted = (ps: V3[]) => ps.map((p) => p.map((x) => x + 0).join(", ")).sort();
const shape = (l: { normal: V3; corners: V3[] }) => ({ normal: l.normal, corners: sorted(l.corners) });

/** A new model in mm, Rectangle chosen and the plane locked with `key`. Autosave is off: a test
 * that opens the app twice would be offered its first rectangle back, on the status line it reads. */
async function rectLocked(page: Page, key: string | null) {
  const vp = await ready(page, "/?autosave=0");
  await setUnits(page, "mm");
  await page.keyboard.press("r");
  await expect(page.locator("#hint")).toContainText("Rectangle: click two corners");
  if (key) {
    await page.keyboard.press(key);
    await expect(page.locator("#hint")).toContainText("Drawing plane locked");
  }
  return vp;
}

for (const l of LOCKS) {
  test(`Rect typed before any click, ${l.name}: what a click on the origin and the same sizes draw (#230)`, async ({ page }) => {
    const run = async (first: () => Promise<void>) => {
      const vp = await rectLocked(page, l.key);
      const empty = await vp.getAttribute("data-hash");
      await first();
      await type(page, "600, 300");
      await expect(page.locator("#hint")).toContainText(`Rectangle 600 × 300 mm ${l.where}`);
      expect(await drawn(page)).toEqual([shape(l)]);
      await expect(vp).not.toHaveAttribute("data-hash", empty!);
      return { words: await page.locator("#hint").textContent(), hash: await vp.getAttribute("data-hash") };
    };
    const typed = await run(async () => {});
    const clicked = await run(async () => {
      await hover(page, [0, 0, 0], "grid", 0, 0);
      const [x, y] = await at(page, [0, 0, 0]);
      await page.mouse.click(x, y);
      await expect(page.locator("#hint")).toContainText(`First corner set ${l.where}`);
    });
    expect(typed).toEqual(clicked);
  });
}

test("Rect typed with a plane locked: the cursor on the ground does not turn it, one Undo takes it away, and the lock stays until its arrow is pressed again (#230)", async ({ page }) => {
  const red = LOCKS[2];
  const vp = await rectLocked(page, red.key);
  const empty = await vp.getAttribute("data-hash");
  // The cursor rests on the ground, on the far side of the origin from where the sizes run.
  await hover(page, [-12, -12, 0], "grid", 0, 0);
  await type(page, "600, 300");
  await expect(page.locator("#hint")).toContainText("Rectangle 600 × 300 mm on a vertical plane");
  expect(await drawn(page)).toEqual([shape(red)]);
  await page.keyboard.press("Control+z");
  await expect(vp).toHaveAttribute("data-hash", empty!);
  expect(await drawn(page)).toEqual([]);
  // Still locked: the next sizes stand up too, a negative one the other way.
  await type(page, "-600, 300");
  await expect(page.locator("#hint")).toContainText("Rectangle 600 × 300 mm on a vertical plane");
  const back = shape({ normal: red.normal, corners: [[0, 0, 0], [0, -600, 0], [0, -600, 300], [0, 0, 300]] });
  expect(await drawn(page)).toEqual([back]);
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#hint")).toContainText("Drawing plane: the face under the cursor, or level.");
  await type(page, "200, 100");
  await expect(page.locator("#hint")).toContainText("Rectangle 200 × 100 mm on the ground");
  const all = await drawn(page);
  expect(all).toHaveLength(2);
  expect(all).toContainEqual(back);
  expect(all.map((r) => r.normal)).toContainEqual([0, 0, 1]);
});

test("Rotated rectangle, circle and polygon with typed counts, arc with a typed radius", async ({ page }) => {
  const vp = await ready(page);
  await page.getByRole("button", { name: "Top", exact: true }).click();
  // Circle: 48 segments, radius 3 in.
  await page.keyboard.press("c");
  await page.keyboard.type("48s");
  await page.keyboard.press("Enter");
  await expect(page.locator("#hint")).toContainText("48 segments");
  await click(page, [-10, 0, 0]);
  const [cx, cy] = await at(page, [-8, 0, 0]);
  await page.mouse.move(cx, cy, { steps: 2 });
  await page.keyboard.type("3");
  await page.keyboard.press("Enter");
  await expect(page.locator("#hint")).toContainText("Circle r 3 in, 48 segments on the ground");
  await expect(vp).toHaveAttribute("data-parts", "1");
  // C again: Polygon, 6 sides by default.
  await page.keyboard.press("c");
  await expect(page.locator("#hint")).toContainText("Polygon (6 sides)");
  await click(page, [10, 0, 0]);
  await click(page, [12, 0, 0]);
  await expect(page.locator("#hint")).toContainText("Polygon r 2 in, 6 sides");
  await expect(vp).toHaveAttribute("data-parts", "2");
  // R twice: Rotated Rectangle on its first edge (0,10) -> (4,14), width typed.
  await page.keyboard.press("r");
  await page.keyboard.press("r");
  await expect(page.locator("#hint")).toContainText("Rotated Rectangle");
  await click(page, [0, 10, 0]);
  await click(page, [4, 14, 0]);
  const [rx, ry] = await at(page, [0, 14, 0]);
  await page.mouse.move(rx, ry, { steps: 2 });
  await page.keyboard.type("2");
  await page.keyboard.press("Enter");
  await expect(page.locator("#hint")).toContainText("Rotated rectangle");
  await expect(vp).toHaveAttribute("data-parts", "3");
  // Arc from (0,-10) to (6,-10) with a 3 in radius (a half circle), then close the chord.
  await page.keyboard.press("a");
  await click(page, [0, -10, 0]);
  await click(page, [6, -10, 0]);
  const [ax, ay] = await at(page, [3, -12, 0]);
  await page.mouse.move(ax, ay, { steps: 2 });
  await page.keyboard.type("3r");
  await page.keyboard.press("Enter");
  await expect(page.locator("#hint")).toContainText("Arc r 3 in, 12 segments");
  await page.keyboard.press("l");
  await click(page, [0, -10, 0]);
  await click(page, [6, -10, 0]);
  await expect(vp).toHaveAttribute("data-parts", "4");
});

test("a line across a solid's face from edge to edge splits it; a dangling line waits", async ({ page }) => {
  const vp = await ready(page);
  await page.keyboard.press("r");
  await page.keyboard.type("24,16");
  await page.keyboard.press("Enter");
  await page.keyboard.press("p");
  await page.keyboard.type("4");
  await page.keyboard.press("Enter");
  await expect(vp).toHaveAttribute("data-parts", "6");
  await page.getByRole("button", { name: "Top", exact: true }).click();
  await page.keyboard.press("l");
  await click(page, [10, 0, 4], 0, 1);
  await click(page, [10, 8, 4], 0.3, 0.3);
  await expect(page.locator("#hint")).toContainText("carry on to an edge");
  await expect(vp).toHaveAttribute("data-parts", "6");
  await click(page, [10, 16, 4], 0, -1);
  await expect(page.locator("#hint")).toContainText("Cut on face 2 of solid 1");
  await expect(vp).toHaveAttribute("data-parts", "7");
  await expect(vp).toHaveAttribute("data-watertight", "true");
});

test("Undo drops a line half drawn: a length typed then draws nothing from where the undone line ended", async ({ page }) => {
  const vp = await ready(page);
  await page.getByRole("button", { name: "Top", exact: true }).click();
  await page.keyboard.press("l");
  await click(page, [0, 0, 0]);
  await click(page, [12, 0, 0]);
  const hint = page.locator("#hint");
  await expect(hint).toContainText("Line 12 in");
  // The chain waits at the line's far end for the next point. Undo takes the line away, and
  // the chain with it.
  await page.keyboard.press("Control+z");
  await expect(hint).toContainText("Undone");
  const hash = await vp.getAttribute("data-hash");
  const [x, y] = await at(page, [12, 8, 0]);
  await page.mouse.move(x, y, { steps: 2 });
  await page.keyboard.type("6");
  await page.keyboard.press("Enter");
  // Without the app resetting the tool, the chain outlived the Undo and this drew a 6 in line
  // up from (12, 0, 0), where nothing is any more.
  await expect(hint).toContainText("Click where the line starts");
  await expect(vp).toHaveAttribute("data-hash", hash!);
});

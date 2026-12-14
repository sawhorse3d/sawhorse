import { expect, test, type Page } from "@playwright/test";
import { at, hover, IN, type V3 } from "./helpers";

// #75: Rectangle, Circle and Line draw with a press, a drag and a release: the press is the
// first point, the release the next one, exactly as a click at each would place them. A
// release closer than 12 px (SLIP_PX, src/lib/gesture.ts) to its press is a click at the
// press. Every point here is a grid point of the empty ground in the Top view, so the click
// and the drag have one answer; each wait is for a settled state (an inference shown, a
// status line, a hash), never a fixed time.
const requireKernel = !!process.env.REQUIRE_KERNEL;

const hint = (page: Page) => page.locator("#hint");
const vp = (page: Page) => page.locator("main.vp");
type Region = { rings: V3[][] };
const regions = (page: Page) => page.evaluate(() => (window as unknown as { __sawhorse: { regions(): Promise<Region[]> } }).__sawhorse.regions());

/** A fresh model in the Top view, saved by download (`io=basic`), autosave off. */
async function fresh(page: Page) {
  await page.goto("/?autosave=0&io=basic");
  await expect(vp(page)).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  if (!requireKernel && (await vp(page).getAttribute("data-kernel")) === "missing") test.skip(true, "kernel WASM not built");
  await expect(vp(page)).toHaveAttribute("data-kernel", "ready");
  await page.getByRole("button", { name: "Top", exact: true }).click();
  await expect(vp(page)).toHaveAttribute("data-view", "top");
}

const GRID = /^grid$/;
const A: V3 = [2, 3, 0];
const B: V3 = [14, 11, 0];
const C: V3 = [14, 3, 0];
const m = (p: V3): V3 => [p[0] * IN, p[1] * IN, p[2] * IN];

/** Click at `a` then at `b`, each once the cursor shows the grid point there. */
async function clickPair(page: Page, a: V3, b: V3) {
  await hover(page, a, GRID, 0, 0);
  await page.mouse.down();
  await page.mouse.up();
  await expect(hint(page)).toContainText(/set|started/);
  await hover(page, b, GRID, 0, 0);
  await page.mouse.down();
  await page.mouse.up();
}

/** Press at `a` (once the cursor shows the grid point there), drag to `b`, release there. */
async function dragPair(page: Page, a: V3, b: V3, beforeUp?: () => Promise<void>) {
  await hover(page, a, GRID, 0, 0);
  await page.mouse.down();
  const [x, y] = await at(page, b);
  await page.mouse.move(x, y, { steps: 10 });
  await expect(vp(page)).toHaveAttribute("data-inference", GRID);
  if (beforeUp) await beforeUp();
  await page.mouse.up();
}

async function save(page: Page): Promise<Buffer> {
  const [d] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  const fs = await import("node:fs");
  return fs.readFileSync((await d.path())!);
}

/** Every rectangle corner `p` (inches) is a corner of some region. */
async function hasCorner(page: Page, p: V3) {
  const q = m(p);
  const rs = await regions(page);
  return rs.some((r) => r.rings[0].some((c) => Math.hypot(c[0] - q[0], c[1] - q[1], c[2] - q[2]) < 1e-9));
}

const SHAPES: { key: string; name: string; done: RegExp; live: RegExp }[] = [
  { key: "r", name: "Rectangle", done: /Rectangle 12 × 8 in on the ground/, live: /^12 × 8$/ },
  { key: "c", name: "Circle", done: /Circle r ~ 14 7\/16 in, 24 segments on the ground/, live: /^r ~ 14 7\/16$/ },
  { key: "l", name: "Line", done: /Line ~ 14 7\/16 in on the ground/, live: /^~ 14 7\/16$/ },
];

for (const s of SHAPES) {
  test(`${s.name}: a drag gives the status line, the model and the saved file of the click pair at the same points`, async ({ page }) => {
    // The click pair.
    await fresh(page);
    await page.keyboard.press(s.key);
    await clickPair(page, A, B);
    await expect(hint(page)).toContainText(s.done);
    const words = await hint(page).textContent();
    await regions(page); // the edit queue has settled
    const hash = await vp(page).getAttribute("data-hash");
    await page.keyboard.press("Escape");
    const bytes = await save(page);

    // The drag, in a fresh model.
    await fresh(page);
    const empty = await vp(page).getAttribute("data-hash");
    await page.keyboard.press(s.key);
    await dragPair(page, A, B, async () => {
      // While the button is down: the preview from the press, with its measurement.
      await expect(page.locator(".vp .vlabel.live")).toHaveText(s.live);
      await expect(vp(page)).toHaveAttribute("data-hash", empty!);
    });
    await expect(hint(page)).toContainText(s.done);
    expect(await hint(page).textContent()).toBe(words);
    await regions(page);
    await expect(vp(page)).toHaveAttribute("data-hash", hash!);
    await page.keyboard.press("Escape");
    const dragged = await save(page);
    // The .shz bytes, byte for byte.
    expect(dragged.equals(bytes), `${dragged.length} bytes against ${bytes.length}`).toBe(true);
  });
}

test("Line: after a drag one more click draws on from the release, and the chain closes as after clicks", async ({ page }) => {
  await fresh(page);
  await page.keyboard.press("l");
  await dragPair(page, A, B);
  await expect(hint(page)).toContainText(/Line ~ 14 7\/16 in on the ground/);
  // C is straight down the green axis from the release.
  await hover(page, C, /^axis-y$/, 0, 0);
  await page.mouse.down();
  await page.mouse.up();
  await expect(hint(page)).toContainText(/Line 8 in on the ground/);
  await hover(page, A, /^endpoint$/, 0, 0);
  await page.mouse.down();
  await page.mouse.up();
  await expect(hint(page)).toContainText(/Line 12 in on the ground: a face formed/);
  const rs = await regions(page);
  expect(rs).toHaveLength(1);
  for (const p of [A, B, C]) expect(await hasCorner(page, p), JSON.stringify(p)).toBe(true);
});

test("Rectangle: a drag shorter than 12 px places the first corner at the press, and a click finishes it", async ({ page }) => {
  await fresh(page);
  const empty = await vp(page).getAttribute("data-hash");
  await page.keyboard.press("r");
  await hover(page, A, GRID, 0, 0);
  const [x, y] = await at(page, A);
  await page.mouse.down();
  await page.mouse.move(x + 6, y + 6, { steps: 3 });
  await page.mouse.up();
  await expect(hint(page)).toContainText("First corner set on the ground. Click the opposite corner, or type width, depth.");
  await expect(hint(page)).not.toHaveClass(/err/);
  expect(await regions(page)).toEqual([]);
  await expect(vp(page)).toHaveAttribute("data-hash", empty!);
  await hover(page, B, GRID, 0, 0);
  await page.mouse.down();
  await page.mouse.up();
  await expect(hint(page)).toContainText(/Rectangle 12 × 8 in on the ground/);
  expect(await hasCorner(page, A)).toBe(true);
  expect(await hasCorner(page, B)).toBe(true);
});

test("Rectangle: with a first corner clicked, a drag finishes it at the release", async ({ page }) => {
  await fresh(page);
  await page.keyboard.press("r");
  await hover(page, A, GRID, 0, 0);
  await page.mouse.down();
  await page.mouse.up();
  await expect(hint(page)).toContainText("First corner set");
  // Pressed off the corner's axis lines, released at B.
  await dragPair(page, [9, 6, 0], B);
  await expect(hint(page)).toContainText(/Rectangle 12 × 8 in on the ground/);
  expect(await regions(page)).toHaveLength(1);
  expect(await hasCorner(page, A)).toBe(true);
  expect(await hasCorner(page, B)).toBe(true);
});

test("one Undo takes a drag-drawn rectangle away and one Redo brings it back", async ({ page }) => {
  await fresh(page);
  const empty = await vp(page).getAttribute("data-hash");
  await page.keyboard.press("r");
  await dragPair(page, A, B);
  await expect(hint(page)).toContainText(/Rectangle 12 × 8 in/);
  await regions(page);
  const drawn = await vp(page).getAttribute("data-hash");
  await page.keyboard.press("Control+z");
  await expect(vp(page)).toHaveAttribute("data-hash", empty!);
  await expect(vp(page)).toHaveAttribute("data-can-undo", "false");
  expect(await regions(page)).toEqual([]);
  await page.keyboard.press("Control+y");
  await expect(vp(page)).toHaveAttribute("data-hash", drawn!);
  expect(await regions(page)).toHaveLength(1);
});

test("Rectangle: sizes typed after a drag-drawn rectangle do what they do after a click-drawn one", async ({ page }) => {
  const run = async (draw: () => Promise<void>) => {
    await fresh(page);
    await page.keyboard.press("r");
    await draw();
    await expect(hint(page)).toContainText(/Rectangle 12 × 8 in/);
    await page.keyboard.type("8,6");
    await page.keyboard.press("Enter");
    await expect(hint(page)).toContainText(/Rectangle 8 × 6 in/);
    await regions(page);
    return { words: await hint(page).textContent(), hash: await vp(page).getAttribute("data-hash"), n: (await regions(page)).length };
  };
  const clicked = await run(() => clickPair(page, A, B));
  const dragged = await run(() => dragPair(page, A, B));
  expect(dragged).toEqual(clicked);
});

test("Esc while the button is down draws nothing, and a click then starts afresh", async ({ page }) => {
  await fresh(page);
  const empty = await vp(page).getAttribute("data-hash");
  await page.keyboard.press("r");
  await dragPair(page, A, B, async () => {
    await expect(page.locator(".vp .vlabel.live")).toHaveText("12 × 8");
    await page.keyboard.press("Escape");
    await expect(page.locator(".vp .vlabel.live")).toHaveCount(0);
  });
  // The release has reached the tool once a later hover has come back through the same queue.
  await hover(page, C, GRID, 0, 0);
  expect(await regions(page)).toEqual([]);
  await expect(vp(page)).toHaveAttribute("data-hash", empty!);
  await expect(hint(page)).not.toContainText("Rectangle 12");
  await page.mouse.down();
  await page.mouse.up();
  await expect(hint(page)).toContainText("First corner set");
});

test("a drag in the Front view of an empty model draws nothing and shows the words a click there gets", async ({ page }) => {
  await fresh(page);
  const empty = await vp(page).getAttribute("data-hash");
  await page.getByRole("button", { name: "Front", exact: true }).click();
  await expect(vp(page)).toHaveAttribute("data-view", "front");
  for (const key of ["r", "c", "l"]) {
    await page.keyboard.press(key);
    const b = (await page.locator("#cv").boundingBox())!;
    const [x, y] = [b.x + b.width * 0.4, b.y + b.height * 0.3];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 30, { steps: 8 });
    await page.mouse.up();
    await expect(hint(page), key).toHaveText("Can't do that. Nothing to draw on there: click the ground or a face, or use Top or Iso.");
    await page.keyboard.press("Escape");
  }
  expect(await regions(page)).toEqual([]);
  await expect(vp(page)).toHaveAttribute("data-hash", empty!);
});

test("Arc keeps to clicks: a drag places nothing and shows the words it shows today", async ({ page }) => {
  await fresh(page);
  await page.keyboard.press("a");
  await dragPair(page, A, B);
  await expect(hint(page)).toHaveText("Can't do that. Click, move, then click again. A drag does not draw.");
  expect(await regions(page)).toEqual([]);
});

test("Line: a release exactly 12 px from its press draws, as the click pair at the same pixels does", async ({ page }) => {
  // Whole pixels, so the press and the release are exactly SLIP_PX apart.
  const press = async () => {
    await hover(page, A, GRID, 0, 0);
    const [x, y] = await at(page, A);
    return [Math.round(x), Math.round(y)] as const;
  };
  await fresh(page);
  await page.keyboard.press("l");
  const [x, y] = await press();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.up();
  await expect(hint(page)).toContainText("Line started");
  await page.mouse.move(x + 12, y, { steps: 3 });
  await page.mouse.down();
  await page.mouse.up();
  await expect(hint(page)).toContainText(/Line 1 in on the ground/);
  const words = await hint(page).textContent();
  await regions(page);
  const hash = await vp(page).getAttribute("data-hash");

  await fresh(page);
  const empty = await vp(page).getAttribute("data-hash");
  await page.keyboard.press("l");
  const [x2, y2] = await press();
  expect([x2, y2]).toEqual([x, y]);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 6, y, { steps: 2 });
  await page.mouse.move(x + 12, y, { steps: 2 });
  await page.mouse.up();
  await expect(hint(page)).toContainText(/Line 1 in on the ground/);
  expect(await hint(page).textContent()).toBe(words);
  await regions(page);
  await expect(vp(page)).not.toHaveAttribute("data-hash", empty!);
  await expect(vp(page)).toHaveAttribute("data-hash", hash!);
});

test("Rectangle: a value refused while the button is down leaves the drag going, and the release draws the click pair's rectangle", async ({ page }) => {
  await fresh(page);
  await page.keyboard.press("r");
  await clickPair(page, A, B);
  await expect(hint(page)).toContainText(/Rectangle 12 × 8 in on the ground/);
  const words = await hint(page).textContent();
  await regions(page);
  const hash = await vp(page).getAttribute("data-hash");

  await fresh(page);
  const empty = await vp(page).getAttribute("data-hash");
  await page.keyboard.press("r");
  await dragPair(page, A, B, async () => {
    await page.keyboard.type("5");
    await page.keyboard.press("Enter");
    await expect(hint(page)).toContainText("two sizes separated by a comma");
    await expect(hint(page)).toHaveClass(/err/);
    await expect(vp(page)).toHaveAttribute("data-hash", empty!);
    // Move on and come back: the preview still runs from the press.
    const [x, y] = await at(page, C);
    await page.mouse.move(x, y, { steps: 5 });
    const [bx, by] = await at(page, B);
    await page.mouse.move(bx, by, { steps: 5 });
    await expect(vp(page)).toHaveAttribute("data-inference", GRID);
    await expect(page.locator(".vp .vlabel.live")).toHaveText("12 × 8");
  });
  await expect(hint(page)).toContainText(/Rectangle 12 × 8 in on the ground/);
  expect(await hint(page).textContent()).toBe(words);
  await regions(page);
  await expect(vp(page)).toHaveAttribute("data-hash", hash!);
});

test("Rectangle: within 12 px of the press the preview holds the press's point, after the cursor has been out past it", async ({ page }) => {
  // 8 px across and 8 down is 11.3 px from the press: past the 10 px within which a point
  // snaps, inside SLIP_PX, so only the hold keeps the press's point.
  const outAndBack = async (p: V3, far: string, back: RegExp, done: RegExp) => {
    await hover(page, p, GRID, 0, 0);
    const [x, y] = await at(page, p);
    await page.mouse.down();
    const [bx, by] = await at(page, B);
    await page.mouse.move(bx, by, { steps: 8 });
    await expect(vp(page)).toHaveAttribute("data-inference", GRID);
    await expect(page.locator(".vp .vlabel.live")).toHaveText(far);
    await page.mouse.move(x + 8, y + 8, { steps: 8 });
    await expect(page.locator(".vp .vlabel.live")).toHaveText(back);
    await page.mouse.up();
    await expect(hint(page)).toContainText(done);
  };
  // A fresh drag: back inside, the rectangle from the press to the press.
  await fresh(page);
  await page.keyboard.press("r");
  await outAndBack(A, "12 × 8", /^0 × (~ )?0$/, /First corner set/);
  await expect(hint(page)).not.toHaveClass(/err/);
  expect(await regions(page)).toEqual([]);
  // A first corner clicked at A, a drag pressed at [9, 6]: back inside, the rectangle to the
  // press, and the release draws that one.
  await fresh(page);
  await page.keyboard.press("r");
  await hover(page, A, GRID, 0, 0);
  await page.mouse.down();
  await page.mouse.up();
  await expect(hint(page)).toContainText("First corner set");
  await outAndBack([9, 6, 0], "12 × 8", /^7 × 3$/, /Rectangle 7 × 3 in on the ground/);
  expect(await regions(page)).toHaveLength(1);
  expect(await hasCorner(page, A)).toBe(true);
  expect(await hasCorner(page, [9, 6, 0])).toBe(true);
});

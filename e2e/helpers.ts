import { expect, test, type Page } from "@playwright/test";

// Shared helpers for the lane-4 specs (move, rotate, scale, offset, follow-me): every
// click waits for the inference it should land on, positions are given in inches, and
// results are read back from window.__sawhorse.solids() (bounds and volumes per solid).
const requireKernel = !!process.env.REQUIRE_KERNEL;
export type V3 = [number, number, number];
export const IN = 0.0254;

export async function ready(page: Page) {
  await page.goto("/?autosave=0");
  const vp = page.locator("main.vp");
  await expect(vp).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  if (!requireKernel && (await vp.getAttribute("data-kernel")) === "missing") test.skip(true, "kernel WASM not built");
  await expect(vp).toHaveAttribute("data-kernel", "ready");
  return vp;
}

/**
 * Lane 24: pick the document's units from the chip's picker (the chip used to cycle). The
 * chip is hidden while a factor or a count is being typed (Scale, Segments), so the picker
 * is opened from Edit > Units > Choose… when the chip is not there.
 */
export async function setUnits(page: Page, units: "frac-in" | "in" | "ft-in" | "mm" | "cm" | "m") {
  const chip = page.locator(".vcb button.units");
  if (await chip.count()) await chip.click();
  else {
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByRole("menuitem", { name: "Units" }).click();
    await page.getByRole("menuitem", { name: "Choose…" }).click();
  }
  const picker = page.getByTestId("unit-picker");
  await picker.locator(`button[data-unit="${units}"]`).click();
  await expect(picker).toHaveCount(0);
}

/**
 * The page point over world point `p` (inches). Lane 110 (#170): read in one look, once the
 * view has taken the canvas's size. When the status line wraps to two lines or back (a tool
 * chosen, a message), the canvas's box changes at once, but the view takes the new size only
 * when the page's ResizeObserver runs, up to a frame later; a point read in between mixed the
 * new box with the old size and was off by several pixels (the Eraser's drag in
 * curves.spec.ts then started 8 px low and crossed a circle's centre).
 */
export async function at(page: Page, p: V3, dx = 0, dy = 0): Promise<[number, number]> {
  const m: V3 = [p[0] * IN, p[1] * IN, p[2] * IN];
  const xy = await page.evaluate(async (m) => {
    const w = window as unknown as { __sawhorse: { worldToScreen(p: V3): [number, number] } };
    const cv = document.getElementById("cv") as HTMLCanvasElement;
    // three.js sizes the drawing buffer to floor(CSS size x pixel ratio) (src/viewport/engine.ts).
    const sized = () => {
      const r = cv.getBoundingClientRect();
      const k = Math.min(window.devicePixelRatio || 1, 2);
      return cv.width === Math.floor(r.width * k) && cv.height === Math.floor(r.height * k) ? r : null;
    };
    for (let i = 0; i < 600; i++) {
      const r = sized();
      if (r) {
        const s = w.__sawhorse.worldToScreen(m);
        return [r.x + s[0], r.y + s[1]];
      }
      await new Promise((f) => requestAnimationFrame(() => f(null)));
    }
    throw new Error("the view never took the canvas's size");
  }, m);
  return [xy[0] + dx, xy[1] + dy];
}

/**
 * The colour drawn over world point `p` (inches), from a finished frame of the view as it is
 * now. Lane 110 (#170): a pixel read straight away could come from a drawing buffer that a
 * resize had just cleared (it reads 0, 0, 0 until the next frame is drawn) or from the frame
 * before a camera change was drawn. This waits until the canvas's size and the camera the
 * last frame was drawn with (`data-camera`) both match the view's, two frames running, so
 * the frame read was drawn after both.
 */
export async function framePixel(page: Page, p: V3): Promise<[number, number, number]> {
  return settledPixel(page, { world: [p[0] * IN, p[1] * IN, p[2] * IN] });
}

/**
 * The colour drawn over part `part` (an index into `window.__sawhorse.parts()`), at the
 * screen point `partScreenCenter` gives for it, from a finished frame of the view as it is
 * now: the same wait as `framePixel`, for a spec that reads a colour where a part shows on
 * the screen rather than over a world point. Lane 111 (#170). The point and the colour are
 * read in one look, after the wait.
 */
export async function partPixel(page: Page, part: number): Promise<[number, number, number]> {
  return settledPixel(page, { part });
}

/** `framePixel` and `partPixel`: one wait, then the point and its colour in one look. */
async function settledPixel(page: Page, where: { world: V3 } | { part: number }): Promise<[number, number, number]> {
  return page.evaluate(async (where) => {
    type Cam = { eye: number[]; zoom: number };
    const w = window as unknown as {
      __sawhorse: { worldToScreen(p: V3): [number, number]; partScreenCenter(part: number): [number, number] | null; pixel(x: number, y: number): [number, number, number]; camera(): Cam };
    };
    const cv = document.getElementById("cv") as HTMLCanvasElement;
    const vp = document.querySelector("main.vp")!;
    const settled = () => {
      const r = cv.getBoundingClientRect();
      const k = Math.min(window.devicePixelRatio || 1, 2);
      const c = w.__sawhorse.camera();
      return cv.width === Math.floor(r.width * k) && cv.height === Math.floor(r.height * k) && vp.getAttribute("data-camera") === `${c.eye.join(",")}@${c.zoom}`;
    };
    let held = false;
    for (let i = 0; i < 600; i++) {
      await new Promise((f) => requestAnimationFrame(() => f(null)));
      const now = settled();
      if (now && held) {
        const xy = "world" in where ? w.__sawhorse.worldToScreen(where.world) : w.__sawhorse.partScreenCenter(where.part);
        if (!xy) throw new Error("the part is not on the screen");
        return w.__sawhorse.pixel(xy[0], xy[1]);
      }
      held = now;
    }
    throw new Error("the view was never drawn at its size and camera");
  }, where);
}

/**
 * Move to a point (inches) and wait for the inference the click should land on. The view
 * may refit right after an edit (it grows to fit new solids), so the screen position is
 * recomputed and the cursor nudged until the inference shows.
 */
export async function hover(page: Page, p: V3, kind: string | RegExp, dx = 1, dy = -1, attr = "data-inference") {
  await expect(async () => {
    const [x, y] = await at(page, p, dx, dy);
    await page.mouse.move(x + 3, y + 2);
    await page.mouse.move(x, y, { steps: 2 });
    await expect(page.locator("main.vp")).toHaveAttribute(attr, kind, { timeout: 800 });
  }).toPass({ timeout: 10_000 });
}

/** Click a point with the Select tool once the entity of `kind` is under the cursor. */
export async function selectAt(page: Page, p: V3, kind: string, dx = 1, dy = -1) {
  await hover(page, p, kind, dx, dy, "data-hover");
  const [x, y] = await at(page, p, dx, dy);
  await page.mouse.click(x, y);
}

export async function clickAt(page: Page, p: V3, kind: string | RegExp, dx = 1, dy = -1) {
  await hover(page, p, kind, dx, dy);
  const [x, y] = await at(page, p, dx, dy);
  await page.mouse.click(x, y);
}

export async function point(page: Page, p: V3) {
  const [x, y] = await at(page, p);
  await page.mouse.move(x, y, { steps: 4 });
}

export async function type(page: Page, text: string) {
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

export type Solid = { id: number; number: number; min: V3; max: V3; volume: number };
export async function solids(page: Page): Promise<Solid[]> {
  const all = await page.evaluate(() => (window as unknown as { __sawhorse: { solids(): Solid[] } }).__sawhorse.solids());
  return all.map((s) => ({ ...s, min: s.min.map((m) => m / IN) as V3, max: s.max.map((m) => m / IN) as V3, volume: s.volume / IN ** 3 }));
}

export function near(a: V3, b: V3, tol = 1e-4) {
  for (let k = 0; k < 3; k++) expect(Math.abs(a[k] - b[k]), `${JSON.stringify(a)} vs ${JSON.stringify(b)}`).toBeLessThan(tol);
}

/** A 12 x 12 x 6 in box at the origin. */
export async function box(page: Page, size = "12,12", h = "6") {
  await page.keyboard.press("r");
  await type(page, size);
  await page.keyboard.press("p");
  await type(page, h);
  await expect(page.locator("#hint")).toContainText("Extruded");
}


/** The question over unsaved changes (#120): the app's own dialog, in both builds. */
export function unsavedDialog(page: Page) {
  return page.locator("dialog.unsaved-dialog");
}

export type UnsavedAnswer = "Save" | "Discard Changes" | "Cancel";

/** Wait for the question over unsaved changes, with its three answers, and press one. */
export async function answerUnsaved(page: Page, answer: UnsavedAnswer) {
  const d = unsavedDialog(page);
  await expect(d.getByRole("button")).toHaveText(["Save", "Discard Changes", "Cancel"]);
  await d.getByRole("button", { name: answer, exact: true }).click();
}

/**
 * For a spec that is not about the question: Discard Changes is pressed, in the page itself,
 * as soon as the question comes up, on this page load and every later one (what the specs
 * did with `page.on("dialog", (d) => d.accept())` when the question was the browser's own).
 */
export async function discardWhenAsked(page: Page) {
  const install = () => {
    const press = () => {
      document.querySelectorAll<HTMLButtonElement>("dialog.unsaved-dialog button").forEach((b) => {
        if (b.textContent?.trim() === "Discard Changes") b.click();
      });
    };
    new MutationObserver(press).observe(document, { childList: true, subtree: true });
    press();
  };
  await page.addInitScript(install);
  await page.evaluate(install);
}

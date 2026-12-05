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
 * Choose the 1/4 in compression bit as the profile bit in CNC setup before the page loads (the
 * shop is kept in local storage), unless one is chosen: CNC exports are refused without one.
 */
export async function chooseProfileBit(page: Page) {
  await page.addInitScript(() => {
    try {
      if (!localStorage.getItem("sawhorse.cam.shop")) localStorage.setItem("sawhorse.cam.shop", JSON.stringify({ version: 1, profileTool: "seed-compression" }));
    } catch {
      /* no storage: the test says so */
    }
  });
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

export async function at(page: Page, p: V3, dx = 0, dy = 0): Promise<[number, number]> {
  const box = await page.locator("#cv").boundingBox();
  const m: V3 = [p[0] * IN, p[1] * IN, p[2] * IN];
  const xy = await page.evaluate((m) => (window as unknown as { __sawhorse: { worldToScreen(p: V3): [number, number] } }).__sawhorse.worldToScreen(m), m);
  return [box!.x + xy[0] + dx, box!.y + xy[1] + dy];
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

/** Whether a point (inches) is inside the canvas. */
export async function onScreen(page: Page, p: V3) {
  const box = (await page.locator("#cv").boundingBox())!;
  const [x, y] = await at(page, p);
  return x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height;
}

/** An empty room's wall tool opens on 12 ft of floor: wait for the view to have moved before clicking in it. */
export async function floorShown(page: Page) {
  await expect.poll(() => onScreen(page, [140, 0, 0])).toBe(true);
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

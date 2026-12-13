import { expect, test, type Page } from "@playwright/test";
import { at, ready } from "./helpers";

// A tool key that waits for an edit, then a value typed for the new tool (alpha.3 fix pass).
//
// "r", "12,12", Enter draws a rectangle; "p" right after it has to wait for that edit (Push/Pull
// must see the rectangle), so the switch happens later, outside the key's own event. If the
// next keys ("6", Enter) arrive before React has rendered that switch, the render they cause
// must not hand the keyboard back to the old tool: the 6 belongs to Push/Pull. On a loaded CI
// runner this lost the 6 to Rect ("Rect takes two sizes separated by a comma") in move.spec
// and containment.spec. Here the timing is forced: the kernel's reply is held, then released,
// the switch runs, and "6" and Enter are dispatched in the same task, before React's render
// of the switch could run.

declare global {
  interface Window {
    __kernelHold: { on: boolean; held: (() => void)[] };
  }
}

async function holdKernelReplies(page: Page) {
  await page.addInitScript(() => {
    const Real = window.Worker;
    window.__kernelHold = { on: false, held: [] };
    class HeldWorker extends Real {
      constructor(url: string | URL, opts?: WorkerOptions) {
        super(url, opts);
        if (opts?.name !== "sawhorse-kernel") return;
        let handler: ((e: MessageEvent) => void) | null = null;
        // The client sets onmessage; replies go through here so the test can hold them.
        Object.defineProperty(this, "onmessage", { configurable: true, get: () => handler, set: (f) => (handler = f) });
        this.addEventListener("message", (e) => {
          const deliver = () => handler?.call(this, e as MessageEvent);
          if (window.__kernelHold.on) window.__kernelHold.held.push(deliver);
          else deliver();
        });
      }
    }
    window.Worker = HeldWorker as typeof Worker;
  });
}

test("a value typed right after a tool key that waited for an edit goes to the new tool", async ({ page }) => {
  await holdKernelReplies(page);
  await ready(page);
  await page.keyboard.press("r");
  await page.keyboard.type("12,12");
  await page.evaluate(() => (window.__kernelHold.on = true));
  await page.keyboard.press("Enter");
  // The rectangle's edit is with the kernel, its reply held: "p" has to wait for it.
  await expect.poll(() => page.evaluate(() => window.__kernelHold.held.length)).toBeGreaterThan(0);
  await page.keyboard.press("p");
  await page.evaluate(async () => {
    const tick = async (n: number) => {
      for (let i = 0; i < n; i++) await Promise.resolve();
    };
    const key = (target: EventTarget, k: string) => target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
    // One task from here on: microtasks run, React's scheduled render of the switch does not.
    window.__kernelHold.on = false;
    for (const deliver of window.__kernelHold.held.splice(0)) deliver();
    await tick(500); // the edit lands, then the waiting "p" switches to Push/Pull
    key(document.activeElement ?? document.body, "6");
    await tick(50); // the 6's own (synchronous) render
    key(document.getElementById("vcb")!, "Enter");
  });
  const hint = page.locator("#hint");
  await expect(hint).toContainText("Extruded");
  await expect(hint).toContainText("6");
  await expect(page.locator(".rail button[data-tool=\"pushpull\"]")).toHaveAttribute("aria-pressed", "true");
  const vol = await page.evaluate(() => (window as unknown as { __sawhorse: { solids(): { volume: number }[] } }).__sawhorse.solids().map((s) => s.volume));
  expect(vol).toHaveLength(1);
  expect(vol[0] / 0.0254 ** 3).toBeCloseTo(12 * 12 * 6, 3);
});

// #170: a click made while a tool key waits for an edit. "p", "12", Enter extrudes a box; "r"
// pressed while that edit is with the kernel waits for it, and the move onto the top and the
// click there are made meanwhile. The move waited behind the key and reached the Rectangle
// after the click had set its first corner; worked out from that corner, its point came back
// a rounding off it (here below and left of it), and "8,6" then ran the rectangle -red and
// -green, to the top's two edges at the origin: pushed 12 in down, an L-shaped solid of 8 faces and
// genus 0, as in the CI run of 2026-12-09 at 95a69ed. Slowly the move comes first, the
// cursor is on the corner itself, and the rectangle runs +red, +green.
test("a click made while a tool key waits for an edit: typed sizes run as after a slow click", async ({ page }) => {
  await holdKernelReplies(page);
  const vp = await ready(page);
  const hint = page.locator("#hint");
  await page.keyboard.press("r");
  await page.keyboard.type("24,16");
  await page.keyboard.press("Enter");
  await expect(hint).toContainText("Rectangle 24");
  await page.keyboard.press("p");
  await page.keyboard.type("12");
  await page.evaluate(() => (window.__kernelHold.on = true));
  await page.keyboard.press("Enter");
  // The extrude's edit is with the kernel, its reply held: "r" waits for it.
  await expect.poll(() => page.evaluate(() => window.__kernelHold.held.length)).toBeGreaterThan(0);
  await page.keyboard.press("r");
  const a = await at(page, [8, 5, 12]);
  await page.mouse.click(a[0], a[1]);
  await page.evaluate(() => {
    window.__kernelHold.on = false;
    for (const deliver of window.__kernelHold.held.splice(0)) deliver();
  });
  // The click has been taken (and the move before it), then the sizes are typed.
  await expect(hint).toContainText("First corner set");
  await page.keyboard.type("8,6");
  await page.keyboard.press("Enter");
  await expect(hint).toContainText("8 in along +red and 6 in along +green");
  await page.keyboard.press("p");
  await page.keyboard.type("-12");
  await page.keyboard.press("Enter");
  await expect(hint).toContainText("Pushed 12 in. 1 solid(s): 10 faces, 24 edges, 16 vertices, genus 1, watertight.");
  await expect.poll(async () => Number(await vp.getAttribute("data-volume")) / 0.0254 ** 3).toBeCloseTo(24 * 16 * 12 - 8 * 6 * 12, 4);
});

// #170, the second form: every key of the push test typed while the kernel's replies are held,
// so that "r" comes while "p" still waits for the first rectangle and the Rectangle is still
// the active tool, and Enter is pressed once both switches have happened. "r" was taken as the
// active tool's own key and not marked as the tool to come, so "8,6", typed before either
// switch, was not kept for the Rectangle: a switch put the Rectangle's default sizes (24, 16)
// in the box and Enter drew 24 by 16 from the click.
test("sizes typed after a tool key that came while another tool key waited go to the later tool", async ({ page }) => {
  await holdKernelReplies(page);
  const vp = await ready(page);
  const hint = page.locator("#hint");
  await page.evaluate(() => (window.__kernelHold.on = true));
  await page.keyboard.press("r");
  await page.keyboard.type("24,16");
  await page.keyboard.press("Enter");
  // The rectangle's edit is with the kernel, its reply held: "p" and what follows wait for it.
  await expect.poll(() => page.evaluate(() => window.__kernelHold.held.length)).toBeGreaterThan(0);
  await page.keyboard.press("p");
  await page.keyboard.type("12");
  await page.keyboard.press("Enter");
  await page.keyboard.press("r");
  const a = await at(page, [8, 5, 12]);
  await page.mouse.click(a[0], a[1]);
  await page.keyboard.type("8,6");
  // The replies released: both switches happen, the click is taken; then Enter.
  await page.evaluate(() => {
    window.__kernelHold.on = false;
    for (const deliver of window.__kernelHold.held.splice(0)) deliver();
  });
  await expect(page.locator('.rail button[data-tool="rect"]')).toHaveAttribute("aria-pressed", "true");
  await expect(hint).toContainText("First corner set");
  await page.keyboard.press("Enter");
  await expect(hint).toContainText("8 in along +red and 6 in along +green");
  await page.keyboard.press("p");
  await page.keyboard.type("-12");
  await page.keyboard.press("Enter");
  await expect(hint).toContainText("Pushed 12 in. 1 solid(s): 10 faces, 24 edges, 16 vertices, genus 1, watertight.");
  await expect.poll(async () => Number(await vp.getAttribute("data-volume")) / 0.0254 ** 3).toBeCloseTo(24 * 16 * 12 - 8 * 6 * 12, 4);
});

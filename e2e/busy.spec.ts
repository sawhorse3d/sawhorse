import { expect, test, type Page } from "@playwright/test";

// #144: nothing on screen said a long edit was running. Once a request has waited about a
// second for the kernel's answer, the status line says "Working… N s" and the cursor over the
// model shows busy; both go when it answers, and the step's own words come back. Nothing is
// blocked. The long edit is made with the test hook (?kerneltest=1): the worker is busy for a
// set time before it runs the next edit, as it is during a large one.
import { box, clickAt, hover, point, type } from "./helpers";

type Hook = {
  __sawhorse: { kernelTest: { stallNextEdit(ms: number): void; busySince(): number | null } };
  __hints: { at: number; text: string }[];
};

async function open(page: Page) {
  await page.goto("/?kerneltest=1&autosave=0");
  const vp = page.locator("main.vp");
  await expect(vp).toHaveAttribute("data-kernel", "ready", { timeout: 15_000 });
  // Every text the status line shows, in order, with when it showed.
  await page.evaluate(() => {
    const w = window as unknown as Hook;
    w.__hints = [];
    const el = document.getElementById("hint")!;
    new MutationObserver(() => w.__hints.push({ at: Date.now(), text: el.textContent ?? "" })).observe(el, { childList: true, subtree: true, characterData: true });
  });
  return vp;
}

const hints = (page: Page) => page.evaluate(() => (window as unknown as Hook).__hints);
const cursor = (page: Page) => page.locator("#cv").evaluate((c) => (c as HTMLCanvasElement).style.cursor);
const stall = (page: Page, ms: number) => page.evaluate((ms) => (window as unknown as Hook).__sawhorse.kernelTest.stallNextEdit(ms), ms);
const WORKING = /^Rect\. Working… (\d+) s$/;

/** The status line, the marks and the cursor, read in one go (no answer can come between). */
const look = (page: Page) =>
  page.evaluate(() => {
    const hint = document.getElementById("hint")!;
    const cv = document.getElementById("cv") as HTMLCanvasElement;
    return { text: hint.textContent ?? "", hintBusy: hint.getAttribute("data-busy"), vpBusy: document.querySelector("main.vp")!.getAttribute("data-busy"), cursor: cv.style.cursor };
  });

/** Wait for a look taken while the status line says Working, and return it. These tests wait
 * for states, not for times: on a loaded machine a timer can fire late, so the first count
 * shown can be 2 s, and a move can take longer than the edit. */
async function whileWorking(page: Page, working = WORKING) {
  let seen: Awaited<ReturnType<typeof look>> | null = null;
  await expect.poll(async () => working.test((seen = await look(page)).text), { intervals: [50], timeout: 10_000 }).toBe(true);
  return seen!;
}

/** Each Working the status line showed, with its count, and when (page clock). */
async function counts(page: Page) {
  return (await hints(page)).flatMap((h) => {
    const m = WORKING.exec(h.text);
    return m ? [{ at: h.at, n: Number(m[1]) }] : [];
  });
}

/** The count only goes up, and is never ahead of the clock: each one shown at least that many
 * whole seconds after the wait began, the first no sooner than a second after it. */
function honest(seen: { at: number; n: number }[], since: number) {
  expect(seen.length).toBeGreaterThan(0);
  expect(seen[0].at - since).toBeGreaterThanOrEqual(1_000);
  for (const [i, c] of seen.entries()) {
    expect(c.n).toBeGreaterThanOrEqual(1);
    expect(c.n).toBeLessThanOrEqual(Math.floor((c.at - since) / 1_000));
    if (i > 0) expect(c.n).toBeGreaterThanOrEqual(seen[i - 1].n);
  }
}

/** A rectangle on the ground at (30, 0), typed 6,6: one edit. */
async function rectangle(page: Page) {
  await page.keyboard.press("r");
  await clickAt(page, [30, 0, 0], "grid", 1, 1);
  await point(page, [36, -6, 0]);
  await type(page, "6,6");
}

test("a long edit says Working and how long, and shows a busy cursor, until it answers (#144)", async ({ page }) => {
  const vp = await open(page);
  const hint = page.locator("#hint");
  await box(page);
  await stall(page, 3_600);
  await rectangle(page);
  // While it says Working: both marks and the busy cursor, in the same look.
  expect(await whileWorking(page)).toEqual({ text: expect.stringMatching(WORKING), hintBusy: "true", vpBusy: "true", cursor: "progress" });
  // When the edit's wait began, as the client has it.
  const since = (await page.evaluate(() => (window as unknown as Hook).__sawhorse.kernelTest.busySince()))!;
  // It answers: the step's own words, the cursor and the marks gone, the rectangle there.
  await expect(hint).toContainText(/Rectangle 6 \S 6 in on the ground/, { timeout: 15_000 });
  await expect(vp).not.toHaveAttribute("data-busy");
  await expect(hint).not.toHaveAttribute("data-busy");
  expect(await cursor(page)).not.toBe("progress");
  await expect(vp).toHaveAttribute("data-parts", "7");
  // Nothing said before a second of waiting; then whole seconds counting up, at least two.
  const seen = await counts(page);
  honest(seen, since);
  expect(new Set(seen.map((c) => c.n)).size).toBeGreaterThanOrEqual(2);
});

test("a move over the model during a long edit: the count goes on, and the step's words follow it (#144)", async ({ page }) => {
  const vp = await open(page);
  const hint = page.locator("#hint");
  await box(page);
  // The cursor at every move over the model, with the status line at that moment.
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown> & { __moves: { text: string; cursor: string }[] };
    w.__moves = [];
    const cv = document.getElementById("cv") as HTMLCanvasElement;
    cv.addEventListener("pointermove", () => w.__moves.push({ text: document.getElementById("hint")!.textContent ?? "", cursor: cv.style.cursor }));
  });
  await stall(page, 3_000);
  await rectangle(page);
  await whileWorking(page);
  const since = (await page.evaluate(() => (window as unknown as Hook).__sawhorse.kernelTest.busySince()))!;
  // Moves over the box send picks, which wait behind the edit.
  for (const p of [[6, 6, 6], [3, 3, 6], [9, 3, 6], [6, 0, 3]] as [number, number, number][]) await point(page, p);
  await expect(hint).toContainText(/Rectangle 6 \S 6 in on the ground/, { timeout: 15_000 });
  await expect(vp).not.toHaveAttribute("data-busy");
  // Every move made while it said Working had the busy cursor, and there was at least one.
  const moves = await page.evaluate(() => (window as unknown as { __moves: { text: string; cursor: string }[] }).__moves);
  const during = moves.filter((m) => WORKING.test(m.text));
  expect(during.length).toBeGreaterThan(0);
  expect(during.map((m) => m.cursor)).toEqual(during.map(() => "progress"));
  // Up, never back (a pick that waited behind the edit is not counted from when it was sent),
  // and never ahead of the clock.
  honest(await counts(page), since);
  // After the last Working, the step's own words, and no Working again.
  const seen = (await hints(page)).map((h) => h.text);
  const last = seen.findLastIndex((t) => t.includes("Working"));
  expect(seen[last + 1]).toMatch(/Rectangle 6 \S 6 in on the ground/);
});

test("a tool with a cursor of its own (Paint): the busy cursor while its edit runs, its own after (#144)", async ({ page }) => {
  const vp = await open(page);
  await box(page);
  await page.getByRole("tab", { name: "Materials" }).click();
  await page.getByRole("option", { name: "Navy" }).click();
  await expect(page.locator(".tool[data-tool='paint']")).toHaveAttribute("aria-pressed", "true");
  await hover(page, [6, 6, 6], "face", 1, -1, "data-hover");
  expect(await cursor(page)).toBe("crosshair");
  await stall(page, 3_600);
  await clickAt(page, [6, 6, 6], /.*/);
  const l = await whileWorking(page, /^Paint\. Working… (\d+) s$/);
  expect(l.cursor).toBe("progress");
  await expect(page.locator("#hint")).toContainText(/Painted .*Navy/, { timeout: 15_000 });
  await expect(vp).not.toHaveAttribute("data-busy");
  expect(await cursor(page)).toBe("crosshair");
});

test("an edit that answers within a second shows no mark at all (#144)", async ({ page }) => {
  const vp = await open(page);
  const hint = page.locator("#hint");
  await box(page);
  await rectangle(page);
  await expect(hint).toContainText(/Rectangle 6 \S 6 in on the ground/);
  await expect(vp).toHaveAttribute("data-parts", "7");
  expect((await hints(page)).filter((h) => h.text.includes("Working"))).toEqual([]);
  await expect(vp).not.toHaveAttribute("data-busy");
});

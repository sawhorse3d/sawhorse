import { expect, test, type Page } from "@playwright/test";
import { setUnits } from "./helpers";
import { cutRows, empty, fld, generate, note, openSection, panel, selectCabinet, solidsNow, start, type } from "./kitchen";

// A side laminated by hand, driven in the cabinet panel as a person does: a cabinet's typed width is its
// finished width with the laminate in it, so the carcass is narrower by the laminate and stands in from a
// laminated left face, and nothing stands beside the cabinet for it. Worked from first principles in
// src/plugins/cabinet-laminate.test.ts: a Base is 24 in wide, a 3/4 in sheet is 23/32 in, 0.9 mm is
// 0.9 / 25.4 in; the carcass front is the plane y = 0 and the fronts stand 23/32 in in front of it.

const IN = 0.0254;
const T = 23 / 32;
const L = 0.9 / 25.4;
const undoDepth = async (page: Page) => Number(/undo (\d+)/.exec(await page.locator(".vp .hud").innerText())?.[1]);
const section = (id: string) => (page: Page) => page.locator(`[data-panel="${panel}"] [data-section="${id}"]`);
const trimHead = section("secTrim");
const close = (got: number, want: number, tol = 2e-4) => expect(Math.abs(got - want), `${got} vs ${want}`).toBeLessThan(tol);

/** The two side solids of the cabinet whose left face is at or beyond `from`: thin in x (23/32 in), tall. */
async function carcass(page: Page, from = -1e9, to = 1e9) {
  const sides = (await solidsNow(page)).filter((s) => Math.abs(s.max[0] - s.min[0] - T) < 1e-3 && s.max[2] - s.min[2] > 20 && s.min[0] >= from - 1e-6 && s.max[0] <= to + 1e-6);
  expect(sides.length, "two sides").toBe(2);
  const [a, b] = sides.sort((p, q) => p.min[0] - q.min[0]);
  return { x0: a.min[0], x1: b.max[0], sides: [a, b] };
}
const bottomOf = async (page: Page) => (await cutRows(page)).find((r) => r.name === "Bottom")!.size;
const hand = (page: Page) => page.locator(`[data-panel="${panel}"] [data-table="holes"] tbody tr`).filter({ hasText: "laminate its outer face" });

test("laminated by hand: the carcass is the typed width less the laminate, in from a laminated left face; the next cabinet stands at the typed width; the thickness is typed", async ({ page }) => {
  test.setTimeout(150_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("base");

  // 1. A Base 24 in wide: the Size group says its finished size (fractions, as the document writes them).
  await openSection(page, "secSize");
  // The depth is the box 23 1/4 plus the doors 23/32 (checked in the model below): the document's 1/16 rounding
  // would say "~ 24", so the line is exact where it would round.
  await expect(note(page, panel, "finishedSize")).toHaveText("Finished: 24 in wide, 34 1/2 in tall, 23 31/32 in deep with the doors");
  await generate(page, "Base 1");
  const plain = await carcass(page);
  const all0 = await solidsNow(page);
  close(plain.sides[0].max[1] - plain.sides[0].min[1], 23.25);
  close(Math.min(...all0.map((s) => s.min[1])), -T);
  close(23.25 + T, 23 + 31 / 32);
  close(plain.x0, 0);
  close(plain.x1, 24);
  const bottom0 = await bottomOf(page);
  const solids0 = (await solidsNow(page)).length;
  const depth0 = await undoDepth(page);

  // 2. Right side laminated by hand: 24 in less 0.9 mm, from x = 0; the Bottom 0.9 mm shorter; no new solid.
  await openSection(page, "secTrim");
  await expect(trimHead(page)).toContainText("Nothing beside it");
  await fld(page, panel, "endRight").selectOption("laminate");
  await expect(fld(page, panel, "endLaminate")).toBeVisible();
  await expect.poll(async () => (await carcass(page)).x1, { timeout: 8000 }).toBeLessThan(24 - 0.03);
  const right = await carcass(page);
  close(right.x0, 0);
  close(right.x1, 24 - L);
  expect(Math.abs(right.x1 * IN - (24 * IN - 0.9e-3))).toBeLessThan(1e-6);
  const bottom1 = await bottomOf(page);
  close(bottom1[1], bottom0[1] - L);
  close(bottom1[2], bottom0[2]);
  expect((await solidsNow(page)).length).toBe(solids0);
  // The Bottom solid itself: from side to side, 0.9 mm shorter.
  // The Bottom solid itself (it sits in blind dados, d into each side): 0.9 mm shorter, its left end where it was
  // and its right end d past the Right side's inner face, which is 0.9 mm in.
  const d = (bottom0[1] - (24 - 2 * T)) / 2;
  const bs = (await solidsNow(page)).filter((s) => Math.abs(s.max[2] - s.min[2] - T) < 1e-3 && Math.abs(s.min[2] - 4) < 1e-3 && Math.abs(s.max[1] - s.min[1] - 23.25) < 1e-3);
  expect(bs.length, "one bottom solid").toBe(1);
  close(bs[0].min[0], T - d);
  close(bs[0].max[0], 24 - L - T + d);
  close(bs[0].max[0] - bs[0].min[0], bottom1[1]);
  // Cuts and holes: the hand row for the right side, and no left one.
  await openSection(page, "secCuts");
  await expect(hand(page)).toHaveCount(1);
  await expect(hand(page)).toContainText("Right side: laminate its outer face by hand");
  await expect(hand(page)).toContainText("Hand");
  await expect(hand(page)).toContainText("includes it");
  // The closed summary, and the read-out's note.
  await expect(trimHead(page)).toContainText(/right laminate 0\.035 in/i);
  await openSection(page, "secSize");
  await expect(note(page, panel, "finishedSize")).toHaveText("Finished: 24 in wide (laminate included), 34 1/2 in tall, 23 31/32 in deep with the doors");
  expect(await undoDepth(page)).toBe(depth0 + 1);
  // One undo step takes the laminate off: the 24 in carcass again.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await carcass(page)).x1, { timeout: 8000 }).toBeCloseTo(24, 3);
  expect(await undoDepth(page)).toBe(depth0);
  close((await carcass(page)).x0, 0);
  close((await bottomOf(page))[1], bottom0[1]);
  await openSection(page, "secCuts");
  await expect(hand(page)).toHaveCount(0);

  // 3. The left side instead: the carcass starts 0.9 mm in and ends where the plain right face was.
  // (an undo leaves nothing selected: pick the cabinet again to edit it)
  await selectCabinet(page, "Base 1");
  await openSection(page, "secTrim");
  await expect(fld(page, panel, "endRight")).toHaveValue("none");
  await fld(page, panel, "endLeft").selectOption("laminate");
  await expect.poll(async () => (await carcass(page)).x0, { timeout: 8000 }).toBeGreaterThan(0.03);
  const left = await carcass(page);
  close(left.x0, L);
  close(left.x1, 24);
  await openSection(page, "secCuts");
  await expect(hand(page)).toHaveCount(1);
  await expect(hand(page)).toContainText("Left side: laminate its outer face by hand");
  await expect(trimHead(page)).toContainText(/left laminate 0\.035 in/i);
  // Back to the right side only, for the row.
  await openSection(page, "secTrim");
  await fld(page, panel, "endLeft").selectOption("none");
  await fld(page, panel, "endRight").selectOption("laminate");
  await expect.poll(async () => (await carcass(page)).x1, { timeout: 8000 }).toBeLessThan(24 - 0.03);
  close((await carcass(page)).x0, 0);

  // 4. A second Base right of it: its left side's outer face is the typed 24 in from the first's left face,
  //    so the laminate has its 0.9 mm between the two carcasses.
  await empty(page);
  await openSection(page, "secLayout").catch(() => undefined);
  await expect(fld(page, panel, "place")).toHaveValue("right");
  await generate(page, "Base 2");
  const second = await carcass(page, 23.9);
  close(second.x0, 24);
  const first = await carcass(page, -1e9, 24);
  close(first.x1, 24 - L);
  close(second.x0 - first.x1, L);
  // (the new cabinet starts from the panel's own settings: a plain 24 in Base, the laminate not carried over)
  close(second.x1 - second.x0, 24);

  // 5. A thickness typed in millimetres: 1.5 mm, the carcass 24 in less 1.5 mm (a cabinet re-opened by its row).
  await selectCabinet(page, "Base 1");
  await openSection(page, "secTrim");
  await type(page, "endLaminate", "1.5 mm");
  await expect.poll(async () => (await carcass(page, -1e9, 24)).x1, { timeout: 8000 }).toBeLessThan(24 - 0.05);
  const thick = await carcass(page, -1e9, 24);
  close(thick.x0, 0);
  close(thick.x1, 24 - 1.5 / 25.4);
  await expect(trimHead(page)).toContainText(/right laminate 0\.059 in/i);

  // The same cabinet in a millimetre document says it in millimetres: the summary 1.5 mm, the line in mm.
  await openSection(page, "secSize");
  await setUnits(page, "mm");
  await expect(trimHead(page)).toContainText(/right laminate 1\.5 mm/i);
  await expect(note(page, panel, "finishedSize")).toHaveText("Finished: 609.6 mm wide (laminate included), 876.3 mm tall, 608.81 mm deep with the doors");
});

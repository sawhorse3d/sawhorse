import { expect, test, type Page } from "@playwright/test";
import { action, boxed, cab, cutRows, empty, extentOf, fld, generate, near, note, panel, pick, q, rows, selectCabinet, solidsNow, start, topNames, type } from "./kitchen";

// The blind corner base, going round its corner, the warning for a cabinet in front of a plain
// base, and the dead corner: driven in the cabinet generator's panel as a person does, and read
// back from the model (transforms, and parts by where they stand), in inches. The numbers are
// worked from first principles in src/plugins/cabinet-blind.test.ts and cabinet-deadcorner.test.ts:
// a 3/4 in sheet is 23/32 in, a gap is 1/8 in, and the corner filler is 3 in to start.

const T = 23 / 32;
const sixteenths = (n: number) => n / 16;
const undo = async (page: Page) => {
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
};
/** What a model looks like: each solid's bounds to a ten-thousandth, sorted (ids change on a rebuild). */
async function shape(page: Page) {
  return (await solidsNow(page))
    .map((s) => [...s.min, ...s.max].map((v) => Math.round(v * 1e4) / 1e4).join(","))
    .sort();
}
const rowChecks = (page: Page) => note(page, rows, "rowChecks");

test("blind corner base: one door, a panel and a stile of the right size and place; rebuilt in place; refused layouts change nothing; the Base preset has none", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("blind");
  await generate(page, "Blind base 1");
  expect(await topNames(page)).toEqual(["Blind base 1"]);

  // The cut list: exactly one Door, a Blind panel and a Blind stile, at the sizes worked out by hand.
  const cuts = await cutRows(page);
  expect(cuts.filter((r) => /door/i.test(r.name)).map((r) => [r.name, r.qty])).toEqual([["Door", 1]]);
  expect(q(cuts, "Blind panel")).toBe(1);
  expect(q(cuts, "Blind stile")).toBe(1);
  const size = (name: string) => cuts.find((r) => r.name === name)!.size;
  // Thickness, width, length: the door is 15 5/8 in wide, the panel 8 in, the stile 4 in; the sheet is 23/32 in.
  near(size("Door")[0], T);
  near(size("Door")[1], 15.625);
  near(size("Blind panel")[1], 8);
  near(size("Blind stile")[1], 4);

  // Across the cabinet (it stands at the origin, its left side at x = 0, its carcass front at y = 0).
  // Door 1/16 to 42 - 26 1/4 - 1/16 = 15 11/16; panel from 15 13/16 for 8 in; stile from 15 13/16 for 4 in.
  const ss = await solidsNow(page);
  const door = boxed(ss, [0.0625, -T, 4.0625, 15.6875, 0, 34.4375]);
  const panelSolid = boxed(ss, [15.8125, -T, 4.0625, 23.8125, 0, 34.4375]);
  const stile = boxed(ss, [15.8125, 0, 4 + T, 19.8125, T, 34.5 - T]);
  expect([door.length, panelSolid.length, stile.length]).toEqual([1, 1, 1]);
  expect(15.8125).toBe(15 + sixteenths(13));
  expect(19.8125).toBe(19 + sixteenths(13));
  expect((await extentOf(page)).max[0]).toBeCloseTo(42, 3);

  // Blind width 20 in: the cabinet is rebuilt in place (still one cabinet), the door now 42 - 20 - 1/8 = 21 7/8 in wide.
  await type(page, "blindWidth", "20");
  await expect.poll(async () => boxed(await solidsNow(page), [0.0625, -T, 4.0625, 21.9375, 0, 34.4375]).length).toBe(1);
  expect(boxed(await solidsNow(page), [22.0625, -T, 4.0625, 30.0625, 0, 34.4375]).length).toBe(1);
  expect(boxed(await solidsNow(page), [22.0625, 0, 4 + T, 26.0625, T, 34.5 - T]).length).toBe(1);
  expect(await topNames(page)).toEqual(["Blind base 1"]);
  expect((await extentOf(page)).max[0]).toBeCloseTo(42, 3);
  near((await cutRows(page)).find((r) => r.name === "Door")!.size[1], 21.875);

  // A layout the blind base refuses (Drawers): the panel says what to change, and the model stays as it was.
  const before = await shape(page);
  await pick(page, "layout", "drawers");
  await expect(note(page, panel, "status")).toContainText("A blind corner base takes the Doors layout");
  await expect(note(page, panel, "status")).toContainText("keeps its last good build");
  await page.waitForTimeout(800);
  expect(await shape(page)).toEqual(before);
  expect(q(await cutRows(page), "Blind panel")).toBe(1);

  // The Base preset afterwards: the same cabinet, rebuilt with no blind parts at all.
  await fld(page, panel, "preset").selectOption("base");
  await expect.poll(async () => q(await cutRows(page), "Blind panel")).toBe(0);
  const base = await cutRows(page);
  expect(q(base, "Blind stile")).toBe(0);
  expect(base.filter((r) => /door/i.test(r.name)).length + q(base, "Left side")).toBeGreaterThan(0);
  // (The preset names it again: "Base 1".)
  expect(await topNames(page)).toEqual(["Base 1"]);
  await expect(page.locator(`[data-panel="${panel}"] [data-section="secTrim"]`)).not.toContainText(/blind/i);
});

test("a new cabinet from the Base preset after a blind base has no blind parts (the draft's Blind corner is reset)", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("blind");
  await generate(page, "Blind base 1");
  await empty(page);
  await fld(page, panel, "preset").selectOption("base");
  await expect(page.locator(`[data-panel="${panel}"] [data-section="secTrim"]`)).not.toContainText(/blind/i);
  // The preset keeps the number the name had ("Blind base 2" -> "Base 2").
  await generate(page, "Base 2");
  const cuts = await cutRows(page);
  // One blind panel and one stile in the model: the first cabinet's, none on the second.
  expect(q(cuts, "Blind panel")).toBe(1);
  expect(q(cuts, "Blind stile")).toBe(1);
  expect(q(cuts, "Left side")).toBe(2);
  expect(await topNames(page)).toEqual(["Base 2", "Blind base 1"]);
  
});

test("round the corner of a blind base: the filler strip is ticked, 3 in less the fronts wide, its side 3 in in front of the carcass; no warning; one undo", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("blind");
  await generate(page, "Blind base 1");
  await empty(page);
  await pick(page, "place", "cornerRight");
  await expect(fld(page, panel, "stripOn")).toBeChecked();
  await fld(page, panel, "preset").selectOption("base");
  await expect(fld(page, panel, "stripOn")).toBeChecked();
  await expect(note(page, panel, "status")).toContainText("around the corner from Blind base 1's row");
  await generate(page, "Base 2");
  expect(await topNames(page)).toEqual(["Base 2", "Blind base 1"]);

  // A Left filler 3 in less the door's 23/32 in: 2 9/32 in wide.
  const cuts = await cutRows(page);
  expect(q(cuts, "Left filler")).toBe(1);
  const filler = cuts.find((r) => r.name === "Left filler")!;
  near(filler.size[1], 3 - T);
  near(filler.size[0], T);
  expect(3 - T).toBeCloseTo(2 + 9 / 32, 9);

  // Both cabinets stand at the origin of the model (a new cabinet's parts are made where they stand, its
  // instance has no transform of its own), so their geometry is read from the parts. The anchor's carcass
  // front is the plane y = 0 (its fronts at negative y), its right end x = 42. The new cabinet is turned a
  // quarter, its back on the next wall (x = 42), so its carcass front plane is x = 42 - 23 1/4 = 18.75, and
  // its Left side (the near one) has its outer face 3 in in front of the anchor's carcass front: y = -3.
  expect((await cab(page, "Blind base 1")).t).toEqual([0, 0, 0]);
  const ss = await solidsNow(page);
  expect(boxed(ss, [18.75, -3 - T, 0, 42, -3, 34.5]).length).toBe(1);
  // The strip runs from that face to the blind panel's face (y = -23/32), flush with the new carcass front.
  expect(boxed(ss, [18.75, -3, null, 18.75 + T, -T, null]).length).toBe(1);
  // Nothing of the new cabinet (every solid reaching more than 1 in in front of the anchor) is nearer the anchor than
  // the strip: they all stop at the blind panel's face, y = -23/32.
  expect(Math.max(...ss.filter((s) => s.min[1] < -1).map((s) => s.max[1]))).toBeCloseTo(-T, 3);

  // The Rows panel shows no corner warning, for either cabinet.
  await selectCabinet(page, "Blind base 1");
  await expect(note(page, rows, "row")).toContainText("Row of 1: Blind base 1");
  await expect(rowChecks(page)).toHaveText("");
  await selectCabinet(page, "Base 2");
  await expect(note(page, rows, "row")).toContainText("Row of 1: Base 2");
  await expect(rowChecks(page)).toHaveText("");

  // One Undo removes the cabinet and its strip.
  await undo(page);
  await expect.poll(() => topNames(page)).toEqual(["Blind base 1"]);
  expect(q(await cutRows(page), "Left filler")).toBe(0);
});

test("a plain 42 in base with a cabinet round its corner: the warning names both and the blind width it needs", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("base");
  await type(page, "width", "42");
  await generate(page, "Base 1");
  await empty(page);
  await pick(page, "place", "cornerRight");
  // Not blind there: the strip is not ticked.
  await expect(fld(page, panel, "stripOn")).not.toBeChecked();
  await type(page, "width", "24");
  await generate(page, "Base 2");
  expect(await topNames(page)).toEqual(["Base 1", "Base 2"]);
  await selectCabinet(page, "Base 1");
  const warn = rowChecks(page);
  await expect(warn).toContainText("Base 2 stands round the corner in front of Base 1's fronts");
  await expect(warn).toContainText("Base 1 is not blind at its right end");
  // 26 1/4 in: Base 2's 23 1/4 in depth plus the 3 in corner filler (the plugin writes it as the document does).
  await expect(warn).toContainText("blind width of at least 26 1/4 in (Base 2's depth plus the corner filler)");
  // Selected the other way round, the cabinet turned has nothing in front of its own fronts.
  await selectCabinet(page, "Base 2");
  await expect(rowChecks(page)).toHaveText("");

  // Under the warning, one button: Base 1 is rebuilt blind (right end in the corner) with that width, in one undo step.
  await selectCabinet(page, "Base 1");
  await expect(warn).toContainText("Base 1 is not blind at its right end");
  const fix = page.locator(`[data-panel="${rows}"] [data-action^="blind_"]`);
  await expect(fix).toHaveCount(1);
  await expect(fix).toHaveText("Make Base 1 blind: right end in the corner");
  // Before: no panel, no stile.
  expect(q(await cutRows(page), "Blind panel")).toBe(0);
  await fix.click();
  // After: one Door 15 5/8 in wide, a Blind panel 8 in and a Blind stile 4 in (the numbers of the Blind corner preset), the warning and the button gone.
  await expect.poll(async () => boxed(await solidsNow(page), [0.0625, -T, 4.0625, 15.6875, 0, 34.4375]).length).toBe(1);
  expect(boxed(await solidsNow(page), [15.8125, -T, 4.0625, 23.8125, 0, 34.4375]).length).toBe(1);
  expect(boxed(await solidsNow(page), [15.8125, 0, 4 + T, 19.8125, T, 34.5 - T]).length).toBe(1);
  const cuts = await cutRows(page);
  expect(q(cuts, "Blind panel")).toBe(1);
  expect(q(cuts, "Blind stile")).toBe(1);
  expect(await topNames(page)).toEqual(["Base 1", "Base 2"]);
  await selectCabinet(page, "Base 1");
  await expect(rowChecks(page)).toHaveText("");
  await expect(fix).toHaveCount(0);
  // One Undo: the plain base and its warning are back.
  await undo(page);
  await selectCabinet(page, "Base 1");
  await expect(warn).toContainText("Base 1 is not blind at its right end");
  await expect(fix).toHaveCount(1);
  expect(q(await cutRows(page), "Blind panel")).toBe(0);
});

test("dead corner: both fillers and the new cabinet in one undo step, redone in one; the left one is the mirror", async ({ page }) => {
  test.setTimeout(180_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("base");
  await generate(page, "Base 1");
  const alone = await shape(page);
  // A Base is 24 in wide, 23 1/4 in deep, at the origin: read from the model, not guessed.
  const W = (await extentOf(page)).max[0];
  near(W, 24);
  await empty(page);
  await pick(page, "place", "deadRight");
  await expect(fld(page, panel, "filler")).toHaveValue(/^3/);
  await expect(note(page, panel, "status")).toContainText("at a dead corner, right of Base 1's row");
  await generate(page, "Base 2");
  expect(await topNames(page)).toEqual(["Base 1", "Base 2"]);
  const both = await shape(page);

  const cuts = await cutRows(page);
  // The anchor: a Right filler 3 in wide; the new cabinet: a Left filler 3 in + 23/32 in wide.
  expect(q(cuts, "Right filler")).toBe(1);
  expect(q(cuts, "Left filler")).toBe(1);
  near(cuts.find((r) => r.name === "Right filler")!.size[1], 3);
  near(cuts.find((r) => r.name === "Left filler")!.size[1], 3 + T);
  const ss = await solidsNow(page);
  // The new cabinet is turned a quarter: its carcass front plane is 3 in beyond the anchor's right side (x = 27),
  // its back at x = 27 + 23 1/4, and its near (Left) side's outer face is 3 in in front of the anchor's carcass front (y = -3).
  expect(boxed(ss, [W + 3, -3 - T, 0, W + 3 + 23.25, -3, 34.5]).length).toBe(1);
  // Nothing of the new cabinet's carcass is nearer to the anchor than x = W + 3: the strips meet at a right
  // angle: the anchor's from x = W to W + 3, y = 0 to 23/32; the new one's from x = W + 3 to W + 3 + 23/32,
  // y = -3 to 23/32: no gap and no overlap.
  expect(boxed(ss, [W, 0, null, W + 3, T, null]).length).toBe(1);
  expect(boxed(ss, [W + 3, -3, null, W + 3 + T, T, null]).length).toBe(1);

  // One Undo: both changes gone. One Redo: both back.
  await undo(page);
  await expect.poll(() => topNames(page)).toEqual(["Base 1"]);
  expect(q(await cutRows(page), "Right filler")).toBe(0);
  expect(q(await cutRows(page), "Left filler")).toBe(0);
  expect(await shape(page)).toEqual(alone);
  await page.keyboard.press("Control+y");
  await expect.poll(() => topNames(page)).toEqual(["Base 1", "Base 2"]);
  expect(q(await cutRows(page), "Right filler")).toBe(1);
  expect(q(await cutRows(page), "Left filler")).toBe(1);
  expect(await shape(page)).toEqual(both);
});

test("dead corner on the left is the mirror, in one undo step", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("base");
  await generate(page, "Base 1");
  const alone = await shape(page);
  await empty(page);
  await pick(page, "place", "deadLeft");
  await generate(page, "Base 2");
  expect(await topNames(page)).toEqual(["Base 1", "Base 2"]);
  const cuts = await cutRows(page);
  near(cuts.find((r) => r.name === "Left filler")!.size[1], 3);
  near(cuts.find((r) => r.name === "Right filler")!.size[1], 3 + T);
  const ss = await solidsNow(page);
  // Anchor's strip: x from -3 to 0, y from 0 to 23/32; the new one's: x from -3 - 23/32 to -3, y from -3 to 23/32.
  expect(boxed(ss, [-3, 0, null, 0, T, null]).length).toBe(1);
  expect(boxed(ss, [-3 - T, -3, null, -3, T, null]).length).toBe(1);
  // The new cabinet is turned the other way: its carcass front plane is 3 in beyond the anchor's left side
  // (x = -3), its back at x = -3 - 23 1/4, and its near (Right) side's outer face is 3 in in front: y = -3.
  expect(boxed(ss, [-3 - 23.25, -3 - T, 0, -3, -3, 34.5]).length).toBe(1);
  await undo(page);
  await expect.poll(() => topNames(page)).toEqual(["Base 1"]);
  expect(q(await cutRows(page), "Left filler")).toBe(0);
  expect(q(await cutRows(page), "Right filler")).toBe(0);
  expect(await shape(page)).toEqual(alone);
});

test("dead corner refused: an end panel on the anchor's right side says so and changes nothing; the left one is open", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("base");
  await pick(page, "endRight", "panel");
  await generate(page, "Base 1");
  await empty(page);
  await fld(page, panel, "preset").selectOption("base");
  await pick(page, "place", "deadRight");
  const before = await shape(page);
  await expect(note(page, panel, "status")).toContainText("Base 1's right side already has an end panel, filler or opening");
  await expect(action(page, panel, "generate")).toBeDisabled();
  await page.waitForTimeout(300);
  expect(await shape(page)).toEqual(before);
  expect(await topNames(page)).toEqual(["Base 1"]);
  // A new cabinet starts without end pieces, so put the panel on its right side again: that is its near side at the left corner.
  await pick(page, "place", "deadLeft");
  await pick(page, "endRight", "panel");
  await expect(note(page, panel, "status")).toContainText("The dead corner takes the new cabinet's right side");
  await pick(page, "endRight", "none");
  await expect(note(page, panel, "status")).toContainText("at a dead corner, left of Base 1's row");
  await expect(action(page, panel, "generate")).toBeEnabled();
});

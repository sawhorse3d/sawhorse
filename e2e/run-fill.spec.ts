import { expect, test, type Page } from "@playwright/test";
import { action, boxed, cutRows, drawRoom, drawRunA, empty, fld, generate, hint, near, note, panel, pick, placeAt, rows, selectCabinet, solidsNow, start, topNames, type } from "./kitchen";

// Fill what is left on a run: a row on a Room layout run says how much is left over at each end and
// offers what fits (Filler, Scribe filler, Make X wider, New cabinet). Room then refits the slab. Run A is a
// 36 in base run along wall 1 (y = 0), its left end (facing the wall) at x = 36 and its right end at
// x = 0, so a row grows toward x = 0. Cabinets are 23 1/4 in deep with their backs on the wall and a
// 23/32 in carcass; a filler is flush with the carcass front (y = 23 1/4), 23/32 thick.

const T = 23 / 32;
const undo = async (page: Page) => {
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
};
/** Every solid's bounds to a ten-thousandth, sorted: ids change when a cabinet is rebuilt. */
async function shape(page: Page) {
  return (await solidsNow(page)).map((s) => [...s.min, ...s.max].map((v) => Math.round(v * 1e4) / 1e4).join(",")).sort();
}
/** `after` less `before`, as a multiset: what was added (and what went missing, under `lost`). */
function diff(before: string[], after: string[]) {
  const rest = [...after];
  const lost: string[] = [];
  for (const b of before) {
    const i = rest.indexOf(b);
    if (i < 0) lost.push(b);
    else rest.splice(i, 1);
  }
  return { added: rest, lost };
}
const line = (page: Page, side: "left" | "right") => note(page, rows, `fill_${side}`);
const fill = (page: Page, side: "left" | "right", what: string) => action(page, rows, `fill_${side}_${what}`);
const fillButtons = (page: Page, side: "left" | "right") => page.locator(`[data-panel="${rows}"] [data-action^="fill_${side}_"]`);
const ids = async (page: Page, side: "left" | "right") => (await fillButtons(page, side).evaluateAll((els) => els.map((e) => e.getAttribute("data-action")))).map((a) => (a ?? "").replace(`fill_${side}_`, ""));

/** Room, a 36 in run, and a row of two on it: the first `w1` wide with its left side `gapLeft` in from the run's left end. */
async function rowOfTwo(page: Page, w1: string, w2: string, gapLeft: number) {
  await start(page, true);
  await drawRoom(page);
  await drawRunA(page, "36");
  await fld(page, panel, "preset").selectOption("base");
  await type(page, "width", w1);
  await generate(page, "Base 1");
  // The cursor is over the cabinet's middle: the run's left end is x = 36.
  await placeAt(page, 36 - gapLeft - Number(w1) / 2, 12);
  await expect.poll(async () => await topNames(page)).toEqual(["A1 · Base 1"]);
  await empty(page);
  // Made apart and Placed too, as the first: a cabinet made "Right of" a Placed one is built turned, in the model's axes, and the
  // Place tool would then turn it again (see the report). It goes against the first: the cursor over its middle.
  await pick(page, "place", "apart");
  await type(page, "width", w2);
  await generate(page, "Base 2");
  await placeAt(page, 36 - gapLeft - Number(w1) - Number(w2) / 2, 12);
  await expect.poll(async () => await topNames(page)).toEqual(["A1 · Base 1", "A2 · Base 2"]);
}

test("fill what is left on a run: a filler at each end, then a wider cabinet; the slab follows without moving the other cabinet", async ({ page }) => {
  test.setTimeout(240_000);
  // 4 in from the run's left end, then 12 + 12 in: 4 in left over at the left end, 36 - 4 - 24 = 8 in at the right.
  await rowOfTwo(page, "12", "12", 4);
  // Both cabinets stand where they should: A1 from x = 20 to 32, Base 2 from 8 to 20.
  expect(boxed(await solidsNow(page), [32 - T, 0, 0, 32, 23.25, 34.5]).length).toBe(1);
  expect(boxed(await solidsNow(page), [8, 0, 0, 8 + T, 23.25, 34.5]).length).toBe(1);
  await expect(line(page, "left")).toHaveText(/^Run A: 4( in)? left over at the left end$/);
  await expect(line(page, "right")).toHaveText(/^Run A: 8( in)? left over at the right end$/);
  // An 8 in gap: a filler, a scribe filler and a wider end cabinet; no end panel (not 23/32 in) and no new cabinet (under 9 in).
  expect(await ids(page, "right")).toEqual(["filler", "scribe", "wider"]);
  expect(await ids(page, "left")).toEqual(["filler", "scribe", "wider"]);
  await expect(fill(page, "right", "wider")).toHaveText("Make A2 · Base 2 8 in wider");
  await expect(fill(page, "left", "wider")).toHaveText("Make A1 · Base 1 4 in wider");
  const start0 = await shape(page);
  const top = "8,0,34.5,32,25,36";
  const afterFit = async (slab: string) => {
    await expect.poll(() => shape(page)).toContain(slab);
    const changes = diff(start0, await shape(page));
    expect(changes.lost).toContain(top);
    return { lost: changes.lost.filter((s) => s !== top), added: changes.added.filter((s) => s !== slab) };
  };
  const undoFitAndEdit = async () => {
    await undo(page);
    await expect.poll(() => shape(page)).toContain(top);
    await undo(page);
    await expect.poll(() => shape(page)).toEqual(start0);
  };

  // Right end, Filler: Base 2 gets a Right filler exactly 8 in wide, at x from 0 to 8; the line is gone; the left stays.
  await fill(page, "right", "filler").click();
  await expect.poll(async () => (await cutRows(page)).filter((r) => r.name === "Right filler").length).toBe(1);
  near((await cutRows(page)).find((r) => r.name === "Right filler")!.size[1], 8);
  await expect(line(page, "right")).toHaveCount(0);
  await expect(line(page, "left")).toHaveText(/^Run A: 4( in)? left over at the left end$/);
  let d = await afterFit("0,0,34.5,32,25,36");
  expect(d.lost).toEqual([]);
  expect(d.added.length).toBe(1);
  expect(boxed(await solidsNow(page), [0, 23.25 - T, null, 8, 23.25, null]).length).toBe(1);
  // Undo the slab, then the filler.
  await undoFitAndEdit();
  await expect.poll(async () => (await cutRows(page)).filter((r) => r.name === "Right filler").length).toBe(0);
  expect(await shape(page)).toEqual(start0);
  await selectCabinet(page, "Base 2");
  await expect(line(page, "right")).toHaveText(/^Run A: 8( in)? left over at the right end$/);

  // Left end, Filler: A1 grows toward the run's left end, so the row has to move along itself by the filler's
  // width to stay where it stands. Every carcass stays where it stood; only the 4 in Left filler is added.
  await fill(page, "left", "filler").click();
  await expect.poll(async () => (await cutRows(page)).filter((r) => r.name === "Left filler").length).toBe(1);
  near((await cutRows(page)).find((r) => r.name === "Left filler")!.size[1], 4);
  await expect(line(page, "left")).toHaveCount(0);
  await expect(line(page, "right")).toHaveText(/^Run A: 8( in)? left over at the right end$/);
  d = await afterFit("8,0,34.5,36,25,36");
  expect(d.lost).toEqual([]);
  expect(d.added.length).toBe(1);
  // The strip is at x from 32 to 36 (the run's left end), flush with the carcass front.
  expect(boxed(await solidsNow(page), [32, 23.25 - T, null, 36, 23.25, null]).length).toBe(1);
  expect(boxed(await solidsNow(page), [32 - T, 0, 0, 32, 23.25, 34.5]).length).toBe(1);
  expect(boxed(await solidsNow(page), [8, 0, 0, 8 + T, 23.25, 34.5]).length).toBe(1);
  await undoFitAndEdit();
  await expect.poll(async () => (await cutRows(page)).filter((r) => r.name === "Left filler").length).toBe(0);
  expect(await shape(page)).toEqual(start0);
  await selectCabinet(page, "Base 2");

  // Right end, Make Base 2 wider: 12 + 8 = 20 in, so the row ends at the run's end (x = 0); A1 has not moved.
  await expect(line(page, "right")).toHaveText(/^Run A: 8( in)? left over at the right end$/);
  await fill(page, "right", "wider").click();
  await expect(line(page, "right")).toHaveCount(0);
  expect(boxed(await solidsNow(page), [0, 0, 0, T, 23.25, 34.5]).length).toBe(1);
  expect(boxed(await solidsNow(page), [20 - T, 0, 0, 20, 23.25, 34.5]).length).toBe(1);
  expect(boxed(await solidsNow(page), [32 - T, 0, 0, 32, 23.25, 34.5]).length).toBe(1);
  d = await afterFit("0,0,34.5,32,25,36");
  // Only Base 2's own parts differ (all at x below 20); A1's did not change.
  expect(d.lost.every((s) => Number(s.split(",")[3]) <= 20.0001)).toBe(true);
  expect(d.added.every((s) => Number(s.split(",")[3]) <= 20.0001)).toBe(true);
  const cabinetSolids = (await solidsNow(page)).filter((s) => s.max[2] < 35 && s.max[2] > 1);
  near(Math.min(...cabinetSolids.map((s) => s.min[0])), 0);
  await undoFitAndEdit();
});

test("a 12 in gap offers a new cabinet: it sets the width and Place, and generates nothing", async ({ page }) => {
  test.setTimeout(240_000);
  // 14 + 10 in from the run's left end: 12 in left over at the right end, none at the left.
  await rowOfTwo(page, "14", "10", 0);
  await expect(line(page, "right")).toHaveText(/^Run A: 12( in)? left over at the right end$/);
  await expect(line(page, "left")).toHaveCount(0);
  expect(await ids(page, "right")).toEqual(["filler", "scribe", "wider", "new"]);
  await expect(fill(page, "right", "new")).toHaveText("New cabinet, 12 in wide");
  // The panel starts from the draft: a Base 10 in wide.
  const before = await shape(page);
  // (Back on the Select tool: the Place tool's own status would replace the message in the hint line.)
  await page.locator('button.tool[data-tool="select"]').click();
  await fill(page, "right", "new").click();
  await expect(hint(page)).toContainText(/Where it goes: right of A2 · Base 2's row, the width 12( in)?\. Generate to add it\./);
  await expect(fld(page, panel, "width")).toHaveValue(/^12/);
  await expect(fld(page, panel, "place")).toHaveValue("right");
  await expect(note(page, panel, "status")).toContainText("Adds");
  // Nothing was made.
  expect(await topNames(page)).toEqual(["A1 · Base 1", "A2 · Base 2"]);
  expect(await shape(page)).toEqual(before);
  // Generate adds it, 12 in wide, filling the run to its end.
  await action(page, panel, "generate").click();
  await expect.poll(() => topNames(page)).toEqual(["A1 · Base 1", "A2 · Base 2", "A3 · Base 3"]);
  expect(boxed(await solidsNow(page), [0, 0, 0, T, 23.25, 34.5]).length).toBe(1);
  const cabinetSolids = (await solidsNow(page)).filter((s) => s.max[2] < 35 && s.max[2] > 1);
  near(Math.min(...cabinetSolids.map((s) => s.min[0])), 0);
});

test("a narrow cabinet: the Rows panel draws its row (the base frame's picture stays inside the panel's 2048 px a side)", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("base");
  for (const [k, [w, name]] of [["12", "Base 1"], ["9", "Base 2"]].entries()) {
    if (k > 0) {
      await empty(page);
      await pick(page, "place", "apart");
    }
    await type(page, "width", w);
    await generate(page, name);
    // Not "Can't do that. Cabinet generator: body[..].src is 1280 x 2314 pixels; at most 2048 on a side".
    await expect(hint(page)).not.toContainText("Can't do that");
    await expect(note(page, rows, "row")).toContainText(`Row of 1: ${name} · ${w} in long`);
    const pic = page.locator(`[data-panel="${rows}"] [data-field="ladderPic"] , [data-panel="${rows}"] img`).first();
    await expect(pic).toBeVisible();
    const side = await pic.evaluate((el) => Math.max((el as HTMLImageElement).naturalWidth, (el as HTMLImageElement).naturalHeight));
    expect(side).toBeGreaterThan(1);
    expect(side).toBeLessThanOrEqual(2048);
  }
});

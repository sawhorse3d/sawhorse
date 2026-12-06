import { expect, test, type Page } from "@playwright/test";
import { boxed, drawRoom, drawRun, empty, fld, generate, hint, panel, pick, placeAt, roomPanel, solidsNow, start, topNames, type } from "./kitchen";

// Pack run at a corner. An L of two base runs in a 60 x 48 in room: run A along wall 1 (y = 0) from the
// corner at x = 0, 54 in long; run B along wall 4 (x = 0) from the same corner, 40 in long. Facing wall 4
// from inside, its left end is y = 0, the corner: run B's cabinets pack from there. A blind corner base
// (36 in wide, 23 1/4 in deep, doors 23/32 in proud) stands at run A's corner end, x = 0 to 36, so its box
// reaches y = 23 31/32 in and takes the corner square out of run B.

const T = 23 / 32;
const FACE = 23.25 + T; // the corner cabinet's door face, in front of its back on the wall at y = 0
const room = (page: Page) => page.locator(`[data-panel="${roomPanel}"]`);
const pack = (page: Page, run: string) => room(page).getByRole("button", { name: `Close gaps in run ${run}` });
async function shape(page: Page) {
  return (await solidsNow(page)).map((s) => [...s.min, ...s.max].map((v) => Math.round(v * 1e4) / 1e4)).sort((a, b) => a.join().localeCompare(b.join()));
}
const diff = (before: number[][], after: number[][]) => {
  const rest = [...after];
  const lost: number[][] = [];
  for (const b of before) {
    const i = rest.findIndex((a) => a.join() === b.join());
    if (i < 0) lost.push(b);
    else rest.splice(i, 1);
  }
  return { added: rest, lost };
};

test("Pack run at a corner: the run starts past the corner cabinet's box, the corner cabinet never moves, the space ends up at the free end", async ({ page }) => {
  test.setTimeout(240_000);
  await start(page, true);
  await drawRoom(page, 60, 48);
  await drawRun(page, [1.5, 1, 0], [30, 1, 0], /^(2[7-9]|3[0-2])\b/, "54", "A");
  await drawRun(page, [0.3, 0.9, 0], [0.3, 20, 0], /^(19|20)\b/, "40", "B");
  await expect(page.locator(`[data-panel="${roomPanel}"] [data-table="runTable"]`)).toContainText(/B\s*Base/);

  // The blind corner base at run A's corner end (x = 0 to 36).
  await fld(page, panel, "preset").selectOption("blind");
  await type(page, "width", "36");
  await generate(page, "Blind base 1");
  await placeAt(page, 18, 14);
  await expect.poll(async () => await topNames(page)).toEqual(["A1 · Blind base 1"]);
  expect(boxed(await solidsNow(page), [0, 0, 0, T, 23.25, 34.5]).length).toBe(1);

  // A Base 12 in wide on run B, at its far end (y = 28 to 40): 4 1/32 in further from the corner than it should be.
  await empty(page);
  await fld(page, panel, "preset").selectOption("base");
  await pick(page, "place", "apart");
  await type(page, "width", "12");
  await generate(page, "Base 2");
  await placeAt(page, 12, 34);
  await expect.poll(async () => (await topNames(page)).join("; ")).toMatch(/B1 · Base 2/);
  expect(boxed(await solidsNow(page), [0, 28, 0, 23.25, 28 + T, 34.5]).length).toBe(1);
  // The corner cabinet's box ends at its door face: the gap to B1 is 28 - 23 31/32 = 4 1/32 in.
  const blind = (await solidsNow(page)).filter((s) => s.min[1] < 24 && s.max[2] > 1 && s.max[2] < 35 && s.min[0] < 36.1 && s.max[0] < 36.1);
  expect(Math.max(...blind.map((s) => s.max[1]))).toBeCloseTo(FACE, 4);

  // The check says where, and offers Pack run B. Run A has space at its free end and nothing that moves: no Pack.
  await expect(room(page)).toContainText(/Run B: 4( in)? left over between the corner and B1/);
  await expect(room(page)).toContainText(/Run A: 18( in)? left over at its left end/);
  await expect(pack(page, "B")).toHaveCount(1);
  await expect(pack(page, "A")).toHaveCount(0);

  // Pack run B: B1 ends up against the corner cabinet's box (y from 23 31/32), not at the run's start (y = 0).
  const before = await shape(page);
  await pack(page, "B").click();
  await expect(hint(page)).toContainText("Run B packed: 4 in left at its right end.");
  await expect(pack(page, "B")).toHaveCount(0);
  const cab = (await solidsNow(page)).filter((s) => s.min[0] >= -0.001 && s.max[0] <= 23.26 && s.min[1] > 20 && s.max[2] > 1 && s.max[2] < 35 && s.min[1] < 40);
  expect(boxed(await solidsNow(page), [0, FACE, 0, 23.25, FACE + T, 34.5]).length).toBe(1);
  expect(Math.min(...cab.filter((s) => s.min[1] > 23).map((s) => s.min[1]))).toBeCloseTo(FACE, 4);
  const d = diff(before, await shape(page));
  // Only B1 moved, 4 1/32 in toward the corner: the corner cabinet's parts are all still where they were.
  expect(d.lost.length).toBe(d.added.length);
  expect(d.lost.length).toBeGreaterThan(8);
  expect(d.lost.every((s) => s[1] >= 27.99 && s[0] < 23.3)).toBe(true);
  // Each of B1's parts moved 28 - 23 31/32 = 4 1/32 in toward the corner, along y only: shifted back, they are the old ones.
  const slide = 28 - FACE;
  const back = d.added.map((s) => [s[0], s[1] + slide, s[2], s[3], s[4] + slide, s[5]]).sort((a, b) => a.join().localeCompare(b.join()));
  const was = [...d.lost].sort((a, b) => a.join().localeCompare(b.join()));
  expect(back.length).toBe(was.length);
  back.forEach((b, k) => b.forEach((v, c) => expect(Math.abs(v - was[k][c]), `part ${k} number ${c}`).toBeLessThan(2e-3)));
  expect(Math.max(...d.added.map((s) => s[4]))).toBeCloseTo(FACE + 12, 3); // B1's far end: 23 31/32 + 12
  // The space is at B's free end now.
  await expect(room(page)).toContainText(/Run B: 4( in)? left over at its right end/);
  await expect(room(page)).not.toContainText("between the corner");

  // Run A: a Base at its free (left) end, 6 in off the corner cabinet. Pack run A closes the 6 in against it and leaves
  // the corner cabinet where it is (it is held: it stands in run B's way).
  await empty(page);
  await generate(page, "Base 3");
  await placeAt(page, 48, 12);
  await expect.poll(async () => (await topNames(page)).some((n) => /^A1 · Base 3$/.test(n))).toBe(true);
  expect(boxed(await solidsNow(page), [54 - T, 0, 0, 54, 23.25, 34.5]).length).toBe(1);
  await expect(room(page)).toContainText(/Run A: 6( in)? left over between A1 and A2/);
  await expect(pack(page, "A")).toHaveCount(1);
  const beforeA = await shape(page);
  await pack(page, "A").click();
  await expect(pack(page, "A")).toHaveCount(0);
  await expect(room(page)).toContainText(/Run A: 6( in)? left over at its left end/);
  const all = diff(beforeA, await shape(page));
  // The countertop over run A follows its cabinets in the same step (its solids start at the run's 34 1/2 in), so the room has
  // nothing to say about it. The rest of what changed is cabinet parts.
  const part = (s: number[]) => s[2] < 34.49;
  const da = { lost: all.lost.filter(part), added: all.added.filter(part) };
  expect(all.lost.some((s) => !part(s))).toBe(true);
  await expect(room(page)).not.toContainText("The countertops do not match");
  // Base 3 moved 6 in toward the corner cabinet (x from 36 to 48); every part of the corner cabinet and of B1 stayed.
  expect(da.lost.length).toBe(da.added.length);
  expect(da.lost.length).toBeGreaterThan(8);
  expect(da.lost.every((s) => s[0] >= 41.99)).toBe(true);
  expect(da.added.every((s) => s[0] >= 35.99 && s[3] <= 48.01)).toBe(true);
  expect(boxed(await solidsNow(page), [36, 0, 0, 36 + T, 23.25, 34.5]).length).toBe(1);
  expect(boxed(await solidsNow(page), [35.28125, 0, 0, 36, 23.25, 34.5]).length).toBe(1);
});

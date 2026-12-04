import { expect, test, type Page } from "@playwright/test";

// Share sheets (Nesting), driven as a person would: a Base with a drawer over doors on 4 x 4
// plywood with CNC spacing. Off to start, the doors (Door plywood) and the drawer front (Drawer
// front plywood) are on sheets of their own. Ticked, parts on one stock share its sheets: the
// doors and the drawer front on one, fewer sheets, nothing left on no stock, no part turned that
// was not before. Unticked, the nesting is the one by material again.

const CABINET = "com.sawhorse3d.cabinet-generator";
const panel = `${CABINET}/cabinet`;
const requireKernel = !!process.env.REQUIRE_KERNEL;

async function start(page: Page) {
  await page.goto("/?autosave=0&io=basic");
  const vp = page.locator("main.vp");
  await expect(vp).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  if (!requireKernel && (await vp.getAttribute("data-kernel")) === "missing") test.skip(true, "kernel WASM not built");
  await expect(vp).toHaveAttribute("data-kernel", "ready");
  await page.getByRole("tab", { name: "Plugins" }).click();
  const row = page.locator(`.plugin-row[data-plugin="${CABINET}"]`);
  await row.locator('[data-do="enable"]').click();
  await page.getByRole("dialog", { name: "Enable Cabinet generator" }).getByRole("button", { name: "Enable" }).click();
  await expect(row).toHaveAttribute("data-status", "running", { timeout: 10_000 });
}

interface Nest {
  settings: { share?: boolean };
  pieces: { index: number; stock: string; material?: string | null; placements: { tag: string; name: string; turned: boolean; grain: string }[] }[];
  unplaced: { tag: string }[];
}
const nest = (page: Page): Promise<Nest> => page.evaluate(async () => (await (window as unknown as { __sawhorse: { nest(): Promise<unknown> } }).__sawhorse.nest()) as never);
const sheetsOf = (n: Nest, is: RegExp) => [...new Set(n.pieces.filter((p) => p.placements.some((q) => is.test(q.name))).map((p) => p.index))];
// A pair of doors is "Left door" and "Right door"; one is "Door".
const DOOR = /^(Door|Left door|Right door)$/;
const FRONT = /^Drawer front$/;
const ways = (n: Nest) => Object.fromEntries(n.pieces.flatMap((p) => p.placements.filter((q) => q.grain !== "none").map((q) => [q.tag, q.turned])));

test("share sheets: off, the doors and the drawer front are apart; on, they share a sheet with grain kept; off again, apart", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page);
  await page.locator(`[data-panel="${panel}"] [data-field="preset"]`).selectOption("mixed");
  await page.locator(`[data-panel="${panel}"] [data-action="generate"]`).click();
  await expect(page.locator("#hint")).toContainText("Made Base");
  await page.getByRole("tab", { name: "Cut list" }).click();
  await page.getByRole("button", { name: "Nesting ›" }).click();
  const section = page.getByTestId("nesting");
  await section.getByRole("button", { name: "Stock…" }).click();
  const dlg = page.getByRole("dialog", { name: "Stock" });
  await dlg.getByRole("button", { name: /Use 4 × 4 plywood/ }).click();
  await dlg.getByRole("button", { name: "Done" }).click();
  await section.getByRole("button", { name: "CNC spacing" }).click();

  const box = section.locator('[data-field="share"]');
  await expect(box).not.toBeChecked();
  await expect(page.getByTestId("nest-share")).toHaveCount(0);
  await expect.poll(async () => (await nest(page)).pieces.length).toBeGreaterThan(0);
  const apart = await nest(page);
  expect(apart.unplaced).toEqual([]);
  expect(sheetsOf(apart, DOOR).length).toBeGreaterThan(0);
  expect(sheetsOf(apart, FRONT)).toHaveLength(1);
  expect(sheetsOf(apart, DOOR)).not.toContain(sheetsOf(apart, FRONT)[0]);
  expect(apart.pieces.every((p) => !!p.material)).toBe(true);

  await box.click();
  await expect(box).toBeChecked();
  await expect(page.getByTestId("nest-share")).toHaveText("Sheets shared across materials. Grain kept.");
  await expect.poll(async () => (await nest(page)).settings.share).toBe(true);
  const shared = await nest(page);
  expect(shared.unplaced).toEqual([]);
  expect(sheetsOf(shared, FRONT)).toHaveLength(1);
  expect(sheetsOf(shared, DOOR)).toContain(sheetsOf(shared, FRONT)[0]);
  expect(shared.pieces.length).toBeLessThan(apart.pieces.length);
  expect(ways(shared)).toEqual(ways(apart));
  // The diagrams follow: as many sheets drawn as nested.
  await expect(section.locator("figure.nest-piece")).toHaveCount(shared.pieces.length);

  await box.click();
  await expect(box).not.toBeChecked();
  await expect.poll(async () => (await nest(page)).pieces.length).toBe(apart.pieces.length);
});

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { inflateSync } from "node:zlib";
import { expect, test, type Download, type Page } from "@playwright/test";

// Carbide Create files (src/nesting/c2dJob.ts), driven as a person would: a Base cabinet from the
// Cabinet generator, nested on 4 x 4 plywood with CNC spacing and Finish on the saw; a profile
// bit chosen in CNC setup; then Carbide Create files, which saves a .c2d for each router sheet
// with its toolpaths set up, and one run sheet. Each file is opened here with real SQLite.

const CABINET = "com.sawhorse3d.cabinet-generator";
const requireKernel = !!process.env.REQUIRE_KERNEL;

async function start(page: Page) {
  // io=basic: saves become downloads Playwright can read.
  await page.goto("/?autosave=0&io=basic");
  const vp = page.locator("main.vp");
  await expect(vp).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  if (!requireKernel && (await vp.getAttribute("data-kernel")) === "missing") test.skip(true, "kernel WASM not built");
  await expect(vp).toHaveAttribute("data-kernel", "ready");
}

/** Files the page downloads while `click` runs, in order, as bytes. */
async function downloads(page: Page, count: number, click: () => Promise<void>): Promise<{ name: string; bytes: Buffer }[]> {
  const got: Download[] = [];
  const done = new Promise<void>((resolve) => {
    const on = (d: Download) => {
      got.push(d);
      if (got.length === count) {
        page.off("download", on);
        resolve();
      }
    };
    page.on("download", on);
  });
  await click();
  await done;
  return Promise.all(got.map(async (d) => ({ name: d.suggestedFilename(), bytes: readFileSync((await d.path())!) })));
}

/** A .c2d's toolpaths as real SQLite reads them, in list order, and whether the file is sound. */
function toolpaths(bytes: Buffer): { ok: string; paths: { name: string; type: string; enabled: boolean; tool: string }[]; thickness: string } {
  const dir = mkdtempSync(path.join(tmpdir(), "c2d-e2e-"));
  try {
    const file = path.join(dir, "sheet.c2d");
    writeFileSync(file, bytes);
    const db = new DatabaseSync(file);
    const ok = String(db.prepare("PRAGMA integrity_check").get()!.integrity_check);
    const rows = db.prepare("SELECT data FROM items WHERE type = 'toolpath' ORDER BY id").all();
    const thickness = String(db.prepare("SELECT value FROM params WHERE key = 'thickness'").get()!.value);
    db.close();
    const paths = rows.map((r) => JSON.parse(inflateSync(r.data as Uint8Array).toString("utf8")) as { name: string; type: string; enabled: boolean; tool: { name: string } }).map((j) => ({ name: j.name, type: j.type, enabled: j.enabled, tool: j.tool.name }));
    return { ok, paths, thickness };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("Carbide Create files: a .c2d for each router sheet with its toolpaths set up, then the run sheet", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page);
  await page.getByRole("tab", { name: "Plugins" }).click();
  const plugin = page.locator(`.plugin-row[data-plugin="${CABINET}"]`);
  await plugin.locator('[data-do="enable"]').click();
  await page.getByRole("dialog", { name: "Enable Cabinet generator" }).getByRole("button", { name: "Enable" }).click();
  await expect(plugin).toHaveAttribute("data-status", "running", { timeout: 10_000 });
  const panel = `${CABINET}/cabinet`;
  await page.locator(`[data-panel="${panel}"] [data-field="preset"]`).selectOption("base");
  await page.locator(`[data-panel="${panel}"] [data-action="generate"]`).click();
  await expect(page.locator("#hint")).toContainText("Made Base", { timeout: 20_000 });
  await page.getByRole("tab", { name: "Cut list" }).click();
  await page.getByRole("button", { name: "Nesting ›" }).click();
  const section = page.getByTestId("nesting");
  await section.getByRole("button", { name: "Stock…" }).click();
  const dlg = page.getByRole("dialog", { name: "Stock" });
  await dlg.getByRole("button", { name: /Use 4 × 4 plywood/ }).click();
  await dlg.getByRole("button", { name: "Done" }).click();
  await section.getByRole("button", { name: "CNC spacing" }).click();
  // The setting is kept in the model: the box is ticked once the kernel has taken it.
  const finish = section.locator('[data-field="finish-saw"]');
  await finish.click();
  await expect(finish).toBeChecked({ timeout: 10_000 });
  const row = page.locator('[data-testid="nesting"] > .btnrow');
  const button = row.getByRole("button", { name: "Carbide Create files" });
  await expect(button).toBeEnabled();

  // CNC setup: the 1/4 in down-cut is the profile bit.
  await section.locator('[data-action="cnc-setup"]').click();
  const setup = page.getByRole("dialog", { name: "CNC setup" });
  await setup.getByRole("tab", { name: "Bits" }).click();
  await setup.getByRole("combobox", { name: "Outlines" }).selectOption("seed-downcut");
  await setup.getByRole("button", { name: "Done" }).click();
  await expect(row).not.toHaveAttribute("data-blocked", "true");

  const n = (await page.evaluate(async () => (await (window as unknown as { __sawhorse: { nest(): Promise<unknown> } }).__sawhorse.nest()) as never)) as { pieces: { saw?: boolean }[] };
  const sheets = n.pieces.filter((p) => !p.saw).length;
  expect(sheets).toBeGreaterThan(1);
  const files = await downloads(page, sheets + 1, async () => {
    await button.click();
    // The sheets' thickness is asked once, with the bit warnings: "Yes, cut" saves.
    await page.getByRole("dialog", { name: "The nesting has problems" }).getByRole("button", { name: "Yes, cut" }).click();
  });
  const c2ds = files.slice(0, sheets);
  const run = files[sheets];
  expect(c2ds.every((f) => / CNC\.c2d$/.test(f.name))).toBe(true);
  expect(run.name).toMatch(/ run sheet \d{4}-\d\d-\d\d\.txt$/);
  const text = run.bytes.toString("utf8");
  let cut = 0;
  for (const f of c2ds) {
    expect(f.bytes.subarray(0, 15).toString("latin1")).toBe("SQLite format 3");
    const { ok, paths, thickness } = toolpaths(f.bytes);
    expect(ok, f.name).toBe("ok");
    expect(Number(thickness)).toBeGreaterThan(5);
    // Every sheet scores its outlines; only the outline's own toolpath is off, and it is last.
    expect(paths.some((p) => p.enabled && /Score the outlines - outside/.test(p.name) && p.type === "contour")).toBe(true);
    for (const [i, p] of paths.entries()) {
      expect(p.name.startsWith(`${i + 1}. `), p.name).toBe(true);
      expect(p.enabled, p.name).toBe(!/OFF - Outlines/.test(p.name));
      if (p.enabled) expect(text).toContain(`[ ] ${p.name}`);
    }
    expect(text).toContain(`File: ${f.name}`);
    cut += paths.filter((p) => p.enabled).length;
  }
  // The sides' sheet: holes with the end mill, then the dados with the down-cut.
  const sides = c2ds.map((f) => toolpaths(f.bytes).paths).find((p) => p.some((x) => /^\d+\. Holes 5 mm/.test(x.name)))!;
  expect(sides.find((p) => /Holes 5 mm/.test(p.name))).toMatchObject({ type: "pocket_toolpath", tool: "1/8 in end mill" });
  expect(sides.find((p) => /Dados and grooves - pocket 6\.35 mm deep/.test(p.name))).toMatchObject({ type: "pocket_toolpath", tool: "1/4 in down-cut" });
  expect(cut).toBeGreaterThan(sheets);
  expect(text).toContain("STOP: the router is done. Finish on the saw.");
  expect(text).toContain("ASSEMBLY: every part by cabinet");
  await expect(page.locator("#hint")).toContainText(`Saved ${sheets} Carbide Create files, toolpaths set up`);
  await expect(page.locator("#hint")).toContainText("Saved the run sheet as");
});

import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { IN } from "./helpers";
import { CABINET, cutRows, empty, enable, extentOf, fld, openSection, panel, rows, selectCabinet, start } from "./kitchen";
import { applyProject, clearModel, cutRowsM, generateAny, nestNow, type ProjectAnswers } from "./project";

// Project setup's answers in the running app: two carcass sheets, a ladder base, a laminate facing, the
// cabinets that differ from the project and their one-click fixes, and the project saved in the .shz.
// Driven as a person does: Cut list > Nesting > Project setup…, the cabinet panel's groups, the buttons in
// Rows and base frames. Numbers are the pure modules' own (src/plugins/project-*.test.ts, differ), worked by
// hand: a 3/4 in sheet measured 0.780 in, 0.709 in; a base is 34 1/2 in tall with a 4 in kick; a 0.9 mm band
// cuts each blank 2 x 0.9 mm = 0.0709 in short each way.

const T1 = 0.78;
const T2 = 0.709;
const KICK = 4;
const BAND = 0.9 / 25.4; // inches

/** The app with the cabinet generator, a first cabinet made (the Nesting section opens on a cut list with something in it), the project applied, the model emptied. */
async function projectStart(page: Page, a: ProjectAnswers, keep = false) {
  await start(page);
  if (keep) await fld(page, panel, "preset").selectOption("base");
  await generateAny(page);
  await applyProject(page, a);
  if (!keep) await clearModel(page);
}
const sheetOptions = (page: Page) => fld(page, panel, "sheet").evaluate((e: HTMLSelectElement) => Array.from(e.options).map((o) => ({ value: o.value, text: o.textContent ?? "", on: o.selected })));
const part = (rs: Awaited<ReturnType<typeof cutRowsM>>, name: string, material?: RegExp) => rs.filter((r) => r.name === name && (!material || material.test(r.material ?? "")));

test("two carcass sheets: both in the stock library, a Sheet select, each cabinet's parts named for its sheet and nested on it", async ({ page }) => {
  test.setTimeout(150_000);
  await projectStart(page, { carcass: "0.780", name: "Laminated birch", more: [{ name: "Baltic birch", thickness: "0.709" }] });
  await fld(page, panel, "preset").selectOption("base");
  await openSection(page, "secMaterials");
  // Sheet: both, and "Typed by hand"; the named main sheet is the one a new cabinet starts on.
  const opts = await sheetOptions(page);
  expect(opts.map((o) => o.text)).toEqual(["Laminated birch · 0.780 in", "Baltic birch · 0.709 in", "Typed by hand"]);
  expect(opts.find((o) => o.on)!.text).toBe("Laminated birch · 0.780 in");

  await fld(page, panel, "sheet").selectOption({ label: "Baltic birch · 0.709 in" });
  await expect(fld(page, panel, "thickness")).toHaveValue(/0\.709/);
  const baltic = await generateAny(page);
  // Its sides and door say their sheet and are 0.709 in thick.
  let cuts = await cutRowsM(page);
  for (const side of ["Left side", "Right side"]) {
    const r = part(cuts, side, /^Cabinet plywood · Baltic birch$/);
    expect(r.length, `${side} in Baltic birch`).toBe(1);
    expect(r[0].size[0]).toBeCloseTo(T2, 3);
  }
  const door = part(cuts, "Door", /^Door plywood · Baltic birch$/);
  expect(door.length).toBe(1);
  expect(door[0].size[0]).toBeCloseTo(T2, 3);

  // A second base on the laminated sheet.
  await empty(page);
  await fld(page, panel, "preset").selectOption("base");
  await openSection(page, "secMaterials");
  await fld(page, panel, "sheet").selectOption({ label: "Laminated birch · 0.780 in" });
  const lam = await generateAny(page);
  expect(lam).not.toBe(baltic);
  cuts = await cutRowsM(page);
  for (const side of ["Left side", "Right side"]) {
    const r = part(cuts, side, /^Cabinet plywood · Laminated birch$/);
    expect(r.length, `${side} in Laminated birch`).toBe(1);
    expect(r[0].size[0]).toBeCloseTo(T1, 3);
    expect(part(cuts, side, /Baltic birch/)[0].size[0]).toBeCloseTo(T2, 3);
  }
  expect(part(cuts, "Door", /^Door plywood · Laminated birch$/)[0].size[0]).toBeCloseTo(T1, 3);

  // The stock library has both sheets at their caliper thicknesses.
  const n = await nestNow(page);
  const lib = n.library.stocks;
  const st = (name: string) => lib.find((s) => s.name === name);
  expect(st("4 x 4 sheet, 3/4 (Laminated birch)")!.thickness / IN).toBeCloseTo(T1, 4);
  expect(st("4 x 4 sheet, 3/4 (Baltic birch)")!.thickness / IN).toBeCloseTo(T2, 4);
  // The nesting: every Baltic birch part is on the Baltic birch sheet, every laminated one on the laminated sheet, none mixed; nothing left unplaced.
  // (The 1/4 in backs are the one thing unplaced: this project measured no back sheet, and nothing is assumed.)
  expect((n.unplaced as unknown as { material: string; reason: string }[]).filter((u) => u.material !== "Back plywood")).toEqual([]);
  const ofSheet = (re: RegExp) => n.pieces.filter((p) => re.test(p.material ?? ""));
  expect(ofSheet(/Baltic birch/).length).toBeGreaterThan(0);
  expect(ofSheet(/Laminated birch/).length).toBeGreaterThan(0);
  for (const p of ofSheet(/Baltic birch/)) expect(p.stock).toBe("4 x 4 sheet, 3/4 (Baltic birch)");
  for (const p of ofSheet(/Laminated birch/)) expect(p.stock).toBe("4 x 4 sheet, 3/4 (Laminated birch)");
  // And the sheets: no piece of the other stock carries a birch part.
  for (const p of n.pieces.filter((x) => /\((Baltic|Laminated) birch\)/.test(x.stock))) expect(p.material ?? "").toMatch(new RegExp(/\(Baltic birch\)/.test(p.stock) ? "Baltic birch" : "Laminated birch"));
});

test("ladder base: a new Base has no toe kick and is 30 1/2 in tall, with the project's help line", async ({ page }) => {
  test.setTimeout(120_000);
  await projectStart(page, { carcass: "0.752", base: "frame" });
  await fld(page, panel, "preset").selectOption("base");
  await openSection(page, "secSize");
  await expect(page.locator(`[data-panel="${panel}"]`).getByText("Project: ladder base, no toe kicks.")).toBeVisible();
  await expect(fld(page, panel, "base")).toHaveValue("none");
  await expect(fld(page, panel, "height")).toHaveValue(/^30( 1\/2|\.5)/);
  await generateAny(page);
  const cuts = await cutRowsM(page);
  expect(cuts.filter((r) => r.name === "Toe kick")).toEqual([]);
  for (const side of ["Left side", "Right side"]) {
    const r = part(cuts, side);
    expect(r.length).toBe(1);
    expect(r[0].size[2]).toBeCloseTo(34.5 - KICK, 3);
  }
});

test("laminate facing: a new Base has one 0.9 mm band, its door cut 2 x 0.9 mm short each way, the laminate by the metre", async ({ page }) => {
  test.setTimeout(120_000);
  await projectStart(page, { carcass: "0.752", facing: { thickness: "0.9 mm", name: "Laminate" } });
  await fld(page, panel, "preset").selectOption("base");
  await openSection(page, "secBand");
  await expect(fld(page, panel, "band")).toBeChecked();
  await expect(fld(page, panel, "bandCount")).toHaveValue("1");
  await expect(fld(page, panel, "band1Size")).toHaveValue("custom");
  const doorRow = page.locator(`[data-panel="${panel}"] [data-table="bandRows"] tbody tr`).filter({ hasText: /^Door/ });
  await expect(doorRow).toContainText("all four");
  // A new project's cabinets take Sizes to 1/32 in: the door is cut 23 25/32 x 30 9/32 in, a whole 1/32 in (its 23.875 x 30.375 in
  // outline less its two bands, rounded down), and finished 1.8 mm (0.071 in) more each way.
  const [cw, cl] = [23 + 25 / 32, 30 + 9 / 32];
  await expect(doorRow).toContainText(`${(cw + 2 * BAND).toFixed(3)} × ${(cl + 2 * BAND).toFixed(3)} in`);
  await expect(doorRow).toContainText(`${cw.toFixed(3)} × ${cl.toFixed(3)} in`);
  await generateAny(page);
  const door = part(await cutRowsM(page), "Door");
  expect(door.length).toBe(1);
  expect(door[0].size[1]).toBeCloseTo(cw, 3);
  expect(door[0].size[2]).toBeCloseTo(cl, 3);
  // The shopping list has the laminate by the metre.
  await page.getByRole("tab", { name: "Cut list" }).click();
  await page.locator(".cutlist .btnrow").getByRole("button", { name: "Shopping list ›" }).click();
  const band = page.locator("[data-testid=shopping] li[data-shop-row]", { hasText: "Laminate" });
  await expect(band.first()).toBeVisible();
  await expect(band.first()).toContainText(/Needs \d+\.\d+ m/);
});

test("not the project's: a toe kick under a ladder base, edges that are not the facing: each one click, one undo", async ({ page }) => {
  test.setTimeout(150_000);
  // A Base with a toe kick, made before the project says ladder base and a laminate facing.
  await projectStart(page, { carcass: "0.752", base: "frame", facing: { thickness: "0.9 mm", name: "Laminate" } }, true);
  const name = /^(Base \d+)/;
  const lines = page.locator(`[data-panel="${rows}"] [data-note^="diff_"]`);
  const kickBtn = page.locator(`[data-panel="${rows}"] [data-action^="fix_"][data-action$="_kick"]`);
  const faceBtn = page.locator(`[data-panel="${rows}"] [data-action^="fix_"][data-action$="_facing"]`);
  await selectCabinet(page, "Base");
  await expect(lines.filter({ hasText: ": has a toe kick" })).toHaveCount(1);
  await expect(lines.filter({ hasText: ": edges are not the laminate facing" })).toHaveCount(1);
  expect(((await lines.first().textContent()) ?? "")).toMatch(name);
  await expect(kickBtn).toHaveText("Remove its toe kick");
  await expect(faceBtn).toHaveText("Use the laminate facing");

  const top0 = (await extentOf(page)).max[2];
  let cuts = await cutRows(page);
  expect(cuts.some((r) => r.name === "Toe kick")).toBe(true);
  expect(cuts.find((r) => r.name === "Left side")!.size[2]).toBeCloseTo(34.5, 3);

  await kickBtn.click();
  await expect.poll(async () => (await cutRows(page)).some((r) => r.name === "Toe kick")).toBe(false);
  cuts = await cutRows(page);
  expect(cuts.find((r) => r.name === "Left side")!.size[2]).toBeCloseTo(34.5 - KICK, 3);
  expect(cuts.find((r) => r.name === "Right side")!.size[2]).toBeCloseTo(34.5 - KICK, 3);
  // The top of its box is where it was.
  expect((await extentOf(page)).max[2]).toBeCloseTo(top0, 3);
  await expect(lines.filter({ hasText: ": has a toe kick" })).toHaveCount(0);
  await expect(kickBtn).toHaveCount(0);
  await expect(lines.filter({ hasText: ": edges are not the laminate facing" })).toHaveCount(1);

  // One Undo puts it back: the kick, the sides, the line.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await cutRows(page)).some((r) => r.name === "Toe kick")).toBe(true);
  expect((await cutRows(page)).find((r) => r.name === "Left side")!.size[2]).toBeCloseTo(34.5, 3);
  expect((await extentOf(page)).max[2]).toBeCloseTo(top0, 3);
  await expect(lines.filter({ hasText: ": has a toe kick" })).toHaveCount(1);

  // The facing: banding on at 0.9 mm, the door cut short by the band.
  await faceBtn.click();
  await expect(lines.filter({ hasText: ": edges are not the laminate facing" })).toHaveCount(0);
  await expect.poll(async () => (await cutRowsM(page)).find((r) => r.name === "Door")?.size[1] ?? 0).toBeCloseTo(23.875 - 2 * BAND, 3);
  const door = (await cutRowsM(page)).find((r) => r.name === "Door")!;
  expect(door.size[2]).toBeCloseTo(30.375 - 2 * BAND, 3);
  await openSection(page, "secBand");
  await expect(fld(page, panel, "band")).toBeChecked();
  await expect(fld(page, panel, "band1Thick")).toHaveValue(/^0\.035|^0\.9/);
  // Undo it too: the banding goes, the line is back.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await cutRowsM(page)).find((r) => r.name === "Door")?.size[1] ?? 0).toBeCloseTo(23.875, 3);
  await expect(lines.filter({ hasText: ": edges are not the laminate facing" })).toHaveCount(1);
});

test("saved with the document: the .shz carries the project (the app's own copy removed, a new document has none, the saved one has both sheets)", async ({ page }) => {
  test.setTimeout(150_000);
  await projectStart(page, { carcass: "0.780", name: "Laminated birch", more: [{ name: "Baltic birch", thickness: "0.709" }] });
  await fld(page, panel, "preset").selectOption("base");
  await generateAny(page);
  const [d] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  const saved = readFileSync((await d.path())!);
  expect(d.suggestedFilename()).toBe("Untitled.shz");
  // The plugin's copy in this device's store (what a new document starts from) is taken out, and the app restarted: only the file has the project now.
  await page.evaluate((id) => {
    const key = `sawhorse.plugin.${id}`;
    const v = JSON.parse(localStorage.getItem(key) ?? "{}");
    delete v.project;
    localStorage.setItem(key, JSON.stringify(v));
  }, CABINET);
  await page.goto("/?autosave=0&io=basic");
  await expect(page.locator("main.vp")).toHaveAttribute("data-kernel", "ready", { timeout: 15_000 });
  await page.getByRole("tab", { name: "Kitchen" }).click();
  // The plugin comes back as it was left (it may still be starting): enable it only if the row offers Enable.
  const row = page.locator(`.plugin-row[data-plugin="${CABINET}"]`);
  await expect(row.locator('[data-do="enable"], [data-do="disable"]').first()).toBeVisible();
  if (await row.locator('[data-do="enable"]').count()) await enable(page, CABINET, "Cabinet generator");
  await expect(row).toHaveAttribute("data-status", "running", { timeout: 10_000 });
  await fld(page, panel, "preset").selectOption("base");
  await openSection(page, "secMaterials");
  await expect(fld(page, panel, "thickness")).toBeVisible();
  await expect(fld(page, panel, "sheet")).toHaveCount(0);
  // Open the saved file: the project comes with it.
  await page.getByTestId("file-input").setInputFiles({ name: "Untitled.shz", mimeType: "application/vnd.sawhorse.shz", buffer: saved });
  await expect(page.locator("main.vp")).toHaveAttribute("data-objects", /[1-9]/, { timeout: 15_000 });
  await page.getByRole("tab", { name: "Kitchen" }).click();
  await empty(page);
  await openSection(page, "secMaterials");
  await expect(fld(page, panel, "sheet")).toHaveCount(1, { timeout: 10_000 });
  expect((await sheetOptions(page)).map((o) => o.text)).toEqual(["Laminated birch · 0.780 in", "Baltic birch · 0.709 in", "Typed by hand"]);
});

test("pulls from the project: a cabinet made before with other pulls is listed, and Use the project's pulls changes only it, in one undo", async ({ page }) => {
  test.setTimeout(150_000);
  // A base made before the project sets pulls (its doors pulled 3 in apart, the panel's start); the project says 4 in.
  await projectStart(page, { carcass: "0.752", pulls: { baseSpacing: "4" } }, true);
  const lines = page.locator(`[data-panel="${rows}"] [data-note^="diff_"]`);
  const pullBtn = page.locator(`[data-panel="${rows}"] [data-action^="fix_"][data-action$="_pulls"]`);
  await selectCabinet(page, "Base");
  await expect(lines.filter({ hasText: "door pulls not the project's" })).toHaveCount(1);
  await expect(pullBtn).toHaveText("Use the project's pulls");
  await pullBtn.click();
  await expect(lines.filter({ hasText: "door pulls not the project's" })).toHaveCount(0);
  await expect(pullBtn).toHaveCount(0);
  // One Undo puts the old pulls back, with the line.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect(lines.filter({ hasText: "door pulls not the project's" })).toHaveCount(1);
});

import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { expect, test, type Page } from "@playwright/test";
import { drawRoom, drawRunA, empty, fld, generate, panel, pick, placeAt, start, topNames, type } from "./kitchen";

// File > Export > Build plans (PDF)…: one .zip (a save is a download here) holding the job folder's
// Plans/Install plan.pdf and Plans/Assembly sheets.pdf, for a room with a base run and two cabinets on
// it (the kitchen review-export.spec.ts builds). The PDFs are written uncompressed (src/cutlist/pdf.ts),
// so their text is read straight from the content streams.

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** The text a PDF's pages show, one string per page, from its `(…) Tj` operators (octal escapes are WinAnsi bytes). */
function pdfPages(bytes: Uint8Array): string[] {
  const src = Buffer.from(bytes).toString("latin1");
  const un = (s: string) => s.replace(/\\(\d{3}|.)/g, (_, e: string) => (/^\d{3}$/.test(e) ? String.fromCharCode(parseInt(e, 8)) : e));
  return [...src.matchAll(/<<[^>]*>>\s*stream\n([\s\S]*?)\nendstream/g)]
    .map((m) => m[1])
    .filter((c) => c.includes(" Tj"))
    .map((c) => [...c.matchAll(/\(((?:[^()\\]|\\.)*)\) Tj/g)].map((t) => un(t[1])).join(" "));
}

async function exportPlans(page: Page) {
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    (async () => {
      await page.getByRole("button", { name: "File", exact: true }).click();
      await page.getByRole("menuitem", { name: "Export", exact: true }).hover();
      await page.getByRole("menuitem", { name: "Build plans (PDF)…", exact: true }).click();
    })(),
  ]);
  return { zip: d.suggestedFilename(), files: unzipSync(new Uint8Array(readFileSync((await d.path())!))) };
}

test("build plans: one .zip with the install plan and the assembly sheets, both PDFs, naming the wall, both cabinets and the diagonal check", async ({ page }) => {
  test.setTimeout(240_000);
  await start(page, true);
  await drawRoom(page);
  await drawRunA(page, "36");
  await fld(page, panel, "preset").selectOption("base");
  await type(page, "width", "12");
  await generate(page, "Base 1");
  await placeAt(page, 30, 12);
  await expect.poll(async () => await topNames(page)).toEqual(["A1 · Base 1"]);
  await empty(page);
  await pick(page, "place", "apart");
  await generate(page, "Base 2");
  await placeAt(page, 18, 12);
  await expect.poll(async () => await topNames(page)).toEqual(["A1 · Base 1", "A2 · Base 2"]);

  const out = await exportPlans(page);
  const folder = `Untitled ${today()}`;
  expect(out.zip).toBe(`${folder}.zip`);
  expect(Object.keys(out.files)).toEqual([`${folder}/Plans/Install plan.pdf`, `${folder}/Plans/Assembly sheets.pdf`]);
  const install = out.files[`${folder}/Plans/Install plan.pdf`];
  const assembly = out.files[`${folder}/Plans/Assembly sheets.pdf`];
  expect(Buffer.from(install.subarray(0, 4)).toString()).toBe("%PDF");
  expect(Buffer.from(assembly.subarray(0, 4)).toString()).toBe("%PDF");

  // The install plan (uncompressed content): a page per wall with cabinets (one wall here), "Wall" and both labels and names.
  const ip = pdfPages(install);
  expect(ip.length).toBeGreaterThanOrEqual(1);
  const itext = ip.join("\n");
  expect(itext).toContain("Wall");
  for (const t of ["A1", "A2", "Base 1", "Base 2"]) expect(itext, `install plan has ${t}`).toContain(t);
  // The assembly sheets: a page per cabinet, each with its name and the diagonal both corners should read.
  const ap = pdfPages(assembly);
  expect(ap.length).toBe(2);
  expect(ap[0]).toContain("Base 1");
  expect(ap[1]).toContain("Base 2");
  for (const p of ap) expect(p).toContain("Both diagonals should read the same");
  // 12 in wide, 34 1/2 in tall: the diagonal across the back, sqrt(12^2 + 34.5^2) = 36.527 in (927.8 mm), to the plan's own printed digits.
  expect(ap[0]).toMatch(/Both diagonals should read the same: 9\d\d\.\d mm \(36\.\d{3} in\)/);
  // The status line names the zip.
  // The install plan says what is left over on the run, as the room check does.
  expect(itext).toContain("12 left over");
  await expect(page.getByText(`Saved in ${folder}.zip`, { exact: false }).first()).toBeVisible();
});

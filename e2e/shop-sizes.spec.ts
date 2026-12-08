import { expect, test } from "@playwright/test";
import { cutRows, fld, generate, openSection, panel, start, type } from "./kitchen";

// Sizes to 1/32 in, driven in the cabinet panel as a person does: on a caliper-measured 0.752 in sheet a Base's
// bottom is 22.9566 in long and its back 23.0585 in wide; ticked, the cut list says 22 15/16 and 23 1/32, every
// part's length and width a whole 1/32 in. Worked in src/fit/shopsizes.test.ts, with the fit report.

const onStep = (v: number) => Math.abs(v * 32 - Math.round(v * 32)) < 1e-4;
/** A part's width and length, the shorter first (the cut list orders them). */
const face = (size: number[]) => [Math.min(size[1], size[2]), Math.max(size[1], size[2])];

test("Sizes to 1/32 in: the cut list's lengths and widths are whole 32nds, the bottom 22 15/16 in, the back 23 1/32 in", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("base");
  await openSection(page, "secMaterials");
  await type(page, "thickness", "0.752");
  await generate(page, "Base 1");
  const before = await cutRows(page);
  const bottom0 = face(before.find((r) => r.name === "Bottom")!.size);
  expect(bottom0[0]).toBeCloseTo(22.9566, 3);
  expect(before.some((r) => !onStep(r.size[1]) || !onStep(r.size[2]))).toBe(true);

  await openSection(page, "secMaterials");
  const box = fld(page, panel, "shopOn");
  await expect(box).toBeVisible();
  await expect(box).not.toBeChecked();
  // The plugin answers after the click: check() would read the box before it does.
  await box.click();
  await expect(box).toBeChecked();
  await expect.poll(async () => face((await cutRows(page)).find((r) => r.name === "Bottom")!.size)[0], { timeout: 10_000 }).toBeCloseTo(22 + 15 / 16, 6);
  const after = await cutRows(page);
  expect(face(after.find((r) => r.name === "Back")!.size)[0]).toBeCloseTo(23 + 1 / 32, 6);
  for (const r of after) expect([r.name, onStep(r.size[1]) && onStep(r.size[2])]).toEqual([r.name, true]);
  // The same parts, none longer.
  expect(after.map((r) => r.name).sort()).toEqual(before.map((r) => r.name).sort());
  for (const r of after) {
    const [a, b] = [face(r.size), face(before.find((x) => x.name === r.name)!.size)];
    expect(a[0]).toBeLessThanOrEqual(b[0] + 1e-9);
    expect(a[1]).toBeLessThanOrEqual(b[1] + 1e-9);
  }
});

import { expect, test } from "@playwright/test";
import { clickAt, IN, point, type } from "./helpers";
import { drawRoom, generate, hint, placeAt, roomPanel, selectCabinet, start, tops } from "./kitchen";

// A cabinet lifted off the floor (as a stray move, or Mate before it kept heights, would do) is an
// error in the room panel, and one button puts it back down, one undo step.

test("a cabinet 1 in off the floor: the room says so, Put it on the floor sets it down, one undo lifts it again", async ({ page }) => {
  await start(page, true);
  await drawRoom(page, 42, 30);
  await generate(page, "Cabinet 1");
  await placeAt(page, 12, 3);
  const name = "A1 · Cabinet 1";
  // The cabinet's height off the floor, in inches (null until Place has labelled it).
  const z = async () => {
    const n = (await tops(page)).find((x) => (x.name ?? x.label) === name);
    return n ? Math.round((n.xform.translation[2] / IN) * 1000) / 1000 : null;
  };
  await expect.poll(z).toBe(0);
  const panel = page.locator(`[data-panel="${roomPanel}"]`);
  await expect(panel).not.toContainText("off the floor");

  // Lift it 1 in with the Move tool, typed along blue.
  await selectCabinet(page, name);
  await page.keyboard.press("m");
  await clickAt(page, [12, 12, 34.5], /on-face|endpoint|midpoint|on-edge/, 1, 1);
  await page.keyboard.press("ArrowUp");
  await point(page, [12, 12, 40]);
  await type(page, "1");
  await expect(hint(page)).toContainText("along +blue");
  await page.keyboard.press("Escape");
  await expect.poll(z).toBe(1);

  // The room says so, in one line, with the fix.
  await expect(panel).toContainText(/Cabinet 1 is 1("| in)? above the floor\./);
  const fix = panel.locator('[data-action^="fix"]', { hasText: "Put it on the floor" });
  await expect(fix).toHaveCount(1);
  await fix.click();
  await expect.poll(z).toBe(0);
  // It says where the cabinet stands now (no ladder in this document, so the floor).
  await expect(hint(page)).toContainText("Cabinet 1 is on the floor now.");
  await expect(panel).not.toContainText("above the floor");

  // One undo step.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect.poll(z).toBe(1);
});

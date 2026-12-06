import { expect, test, type Page } from "@playwright/test";
import { drawRoom, drawRunA, generate, hint, openRoomSection, pick, placeAt, roomPanel, start, topNames, type } from "./kitchen";

// A tall cabinet placed on a base run (base and tall runs share the floor, so Place takes it there). The room says it once, in
// place of the base run's lines about it, and one button puts it on a tall run: the base run stops at the pantry's side, a tall run
// is made under it (or one that touches it is lengthened), the label follows, one undo step. Found on the owner's fridge wall of
// 2026-12-06, where a pantry counted as "B1" drew four lines and a Close gaps button that would have moved it.

const finding = (page: Page, text: string | RegExp) => page.locator(`[data-panel="${roomPanel}"] [data-note^="f"]`, { hasText: text });
const fixButton = (page: Page, text: string) => page.locator(`[data-panel="${roomPanel}"] [data-action^="fix"]`, { hasText: text });
const runTable = (page: Page) => page.locator(`[data-panel="${roomPanel}"] [data-table="runTable"]`);
const names = async (page: Page) => (await topNames(page)).filter((n) => n !== "Room");

test("a pantry at the end of a base run: one line, one button, and it stands on a tall run of its own", async ({ page }) => {
  test.setTimeout(180_000);
  await start(page, true);
  await drawRoom(page, 96, 30);
  // Base run A along wall 1, 57 in from the corner: its left end, as you face the wall, is x = 57.
  await drawRunA(page, "57");
  await pick(page, "preset", "tall");
  await generate(page, "Pantry 1");
  // Dropped with its middle 12 in from the run's left end: the pantry (24 in wide) stands from x = 33 to 57.
  await placeAt(page, 45, 3);
  await expect.poll(() => names(page)).toEqual(["A1 · Pantry 1"]);

  await expect(finding(page, "Pantry 1 is tall and stands on base run A.")).toHaveCount(1);
  // Not the base run's own lines about it, and no Close gaps button for it.
  await expect(finding(page, /sticks out|deeper than run A|base cabinets stop/)).toHaveCount(0);
  await expect(fixButton(page, "Close gaps")).toHaveCount(0);

  await fixButton(page, "Put Pantry 1 on a tall run").click();
  await expect(hint(page)).toContainText(/Pantry 1 is on tall run B, made for it\. Run A is 33( in)? now\./);
  await expect.poll(() => names(page)).toEqual(["B1 · Pantry 1"]);
  await expect(finding(page, "tall and stands")).toHaveCount(0);
  await openRoomSection(page, "runs");
  await expect(runTable(page)).toContainText(/A\s*Base\s*1\s*33/);
  await expect(runTable(page)).toContainText(/B\s*Tall\s*1\s*24/);

  // One undo step takes the tall run, the base run's length and the label back.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect.poll(() => names(page)).toEqual(["A1 · Pantry 1"]);
  await expect(runTable(page)).toContainText(/A\s*Base\s*1\s*57/);
  await expect(runTable(page)).not.toContainText("Tall");
  await expect(finding(page, "Pantry 1 is tall and stands on base run A.")).toHaveCount(1);
});

test("a base cabinet deeper than its run: one note, one button makes the run that deep, and undo brings the note back", async ({ page }) => {
  test.setTimeout(180_000);
  await start(page, true);
  await drawRoom(page, 96, 30);
  await drawRunA(page, "57");
  // A base cabinet 24 in wide and 25 in deep with its doors, on run A (24 in deep): deeper than its run, so the room says so once.
  await pick(page, "preset", "base");
  await type(page, "width", "24");
  // Typed depth is the box: the finished depth with the doors is 23/32 in more (25 in typed reads 25 23/32), so 24 9/32 reads 25 in.
  await type(page, "depth", "24.28125");
  await generate(page, "Base 1");
  await placeAt(page, 45, 3);
  await expect.poll(() => names(page)).toEqual(["A1 · Base 1"]);

  await expect(finding(page, /is 25 in deep, deeper than run A \(24 in\)\./)).toHaveCount(1);
  await fixButton(page, "Make run A 25 in deep").click();
  await expect(hint(page)).toContainText("Run A is 25 in deep now.");
  await expect(finding(page, /deeper than run A/)).toHaveCount(0);

  // One undo step puts the run's depth and the note back.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect(finding(page, /is 25 in deep, deeper than run A \(24 in\)\./)).toHaveCount(1);
});

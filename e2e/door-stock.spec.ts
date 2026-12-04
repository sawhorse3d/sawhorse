import { expect, test, type Page } from "@playwright/test";
import { IN } from "./helpers";
import { cutRows, fld, generate, near, openSection, panel, pick, solidsNow, start, topNames, type } from "./kitchen";
import { applyProject, clearModel, cutRowsM, generateAny, nestNow } from "./project";

// Doors cut from another sheet than the box, driven in 4 · Materials as a person does: the Doors field
// typed, and (with a project of two carcass sheets) the Sheet and Fronts sheet selects. Numbers read back
// from the cut list and the model's solids, in inches; a Base is 24 in wide, its carcass front the plane y = 0,
// its fronts at negative y.

const undoDepth = async (page: Page) => Number(/undo (\d+)/.exec(await page.locator(".vp .hud").innerText())?.[1]);

test("doors typed: the door is 0.780 in on a 0.709 in carcass, its back face on the carcass front, its width and height unchanged; one undo step", async ({ page }) => {
  test.setTimeout(150_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("base");
  await openSection(page, "secMaterials");
  await type(page, "thickness", "0.709");
  await generate(page, "Base 1");
  const door0 = (await cutRows(page)).filter((r) => r.name === "Door");
  expect(door0.length).toBe(1);
  expect(door0[0].qty).toBe(1);
  near(door0[0].size[0], 0.709);
  const [, W, H] = door0[0].size;

  // Doors 0.780: the door is thicker, the sides are not, the door is as wide and tall as before.
  await openSection(page, "secMaterials");
  const d0 = await undoDepth(page);
  await type(page, "doorThickness", "0.780");
  await expect.poll(async () => (await cutRows(page)).find((r) => r.name === "Door")!.size[0]).toBeCloseTo(0.78, 3);
  const after = await cutRows(page);
  const door = after.filter((r) => r.name === "Door");
  expect(door.length).toBe(1);
  near(door[0].size[1], W);
  near(door[0].size[2], H);
  for (const side of ["Left side", "Right side"]) near(after.find((r) => r.name === side)!.size[0], 0.709);
  expect(await undoDepth(page)).toBe(d0 + 1);
  // The model: the door's back face on the carcass front (y = 0), its front face 0.780 in in front of it.
  const ss = await solidsNow(page);
  const doors = ss.filter((s) => Math.abs(s.min[1] + 0.78) < 1e-3 && Math.abs(s.max[1]) < 1e-3 && Math.abs(s.max[0] - s.min[0] - W) < 1e-3 && Math.abs(s.max[2] - s.min[2] - H) < 1e-3);
  expect(doors.length, `a door solid ${W} x ${H} from y = -0.78 to 0`).toBe(1);

  expect(await topNames(page)).toEqual(["Base 1"]);
});

// The panel's number field keeps its value when it is emptied, so 0 is how Doors goes back to the
// box's thickness: the field says so ("Doors (0: as the box)").
test("doors set to 0: the door is the box's 0.709 in again, one undo step", async ({ page }) => {
  test.setTimeout(90_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("base");
  await openSection(page, "secMaterials");
  await type(page, "thickness", "0.709");
  await generate(page, "Base 1");
  await type(page, "doorThickness", "0.780");
  await expect.poll(async () => (await cutRows(page)).find((r) => r.name === "Door")!.size[0]).toBeCloseTo(0.78, 3);
  const [, W, H] = (await cutRows(page)).find((r) => r.name === "Door")!.size;
  const d1 = await undoDepth(page);
  const f = fld(page, panel, "doorThickness");
  await f.fill("0");
  await f.press("Enter");
  await expect.poll(async () => (await cutRows(page)).find((r) => r.name === "Door")!.size[0], { timeout: 4000 }).toBeCloseTo(0.709, 3);
  const back = await cutRows(page);
  near(back.find((r) => r.name === "Door")!.size[1], W);
  near(back.find((r) => r.name === "Door")!.size[2], H);
  expect(await undoDepth(page)).toBe(d1 + 1);
});

test("fronts sheet: sides on the Baltic birch sheet, the door on the laminated one; As the box puts the door back on birch at 0.709 in", async ({ page }) => {
  test.setTimeout(180_000);
  await start(page);
  await fld(page, panel, "preset").selectOption("base");
  await generateAny(page);
  await applyProject(page, { carcass: "0.780", name: "Laminated birch", more: [{ name: "Baltic birch", thickness: "0.709" }] });
  await clearModel(page);
  await fld(page, panel, "preset").selectOption("base");
  await openSection(page, "secMaterials");
  await fld(page, panel, "sheet").selectOption({ label: "Baltic birch · 0.709 in" });
  await fld(page, panel, "frontsSheet").selectOption({ label: "Laminated birch · 0.780 in" });
  await generateAny(page);

  const part = (rs: Awaited<ReturnType<typeof cutRowsM>>, name: string) => rs.filter((r) => r.name === name);
  let cuts = await cutRowsM(page);
  for (const side of ["Left side", "Right side"]) {
    const r = part(cuts, side);
    expect(r.length).toBe(1);
    expect(r[0].material).toBe("Cabinet plywood · Baltic birch");
    expect(r[0].size[0]).toBeCloseTo(0.709, 3);
  }
  let door = part(cuts, "Door");
  expect(door.length).toBe(1);
  expect(door[0].material).toBe("Door plywood · Laminated birch");
  expect(door[0].size[0]).toBeCloseTo(0.78, 3);

  const stockOf = async (name: RegExp) => {
    const n = await nestNow(page);
    return n.pieces.filter((p) => p.placements.some((pl) => name.test(pl.name))).map((p) => p.stock);
  };
  expect(await stockOf(/^Door/)).toEqual(["4 x 4 sheet, 3/4 (Laminated birch)"]);
  expect(await stockOf(/side/i)).toEqual(["4 x 4 sheet, 3/4 (Baltic birch)"]);

  // "As the box": the door is birch again at 0.709 in.
  await fld(page, panel, "frontsSheet").selectOption({ label: "As the box" });
  await expect.poll(async () => part(await cutRowsM(page), "Door")[0]?.size[0]).toBeCloseTo(0.709, 3);
  cuts = await cutRowsM(page);
  door = part(cuts, "Door");
  expect(door.length).toBe(1);
  expect(door[0].material).toBe("Door plywood · Baltic birch");
  expect(await stockOf(/^Door/)).toEqual(["4 x 4 sheet, 3/4 (Baltic birch)"]);
  void IN;
  void pick;
});

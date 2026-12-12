import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { applyPreset, defaults, flatImportOp, frontZones, normalize, plan, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { pack, unpack } from "../../plugins/cabinet-generator/keep.js";
import { IDENTITY } from "../../plugins/cabinet-generator/row.js";
import { frontProud } from "../../plugins/cabinet-generator/trim.js";

const inch = 0.0254;
const base = applyPreset(defaults(false), "base", false);
const hidden = (patch: Partial<Sizes> = {}) => normalize({
  ...base, hingeClose: "push", doorPull: "horizontal", depth: 12 * inch, height: 31.8125 * inch, base: "none",
  hingeInset: 3 * inch, thickness: 0.752 * inch, ...patch,
}, false);

it.each([[24, 12, 3], [22, 36, 2]])("keeps the %i inch bar door handleless and includes the magnetic opener", (width, depth, count) => {
  const s = hidden({ width: width * inch, depth: depth * inch });
  expect(unpack(pack(s, false), false)).toEqual(s);
  const p = plan(s, false);
  expect(p.error).toBeNull();
  const door = p.parts.find((x) => x.name === "Door")!;
  const sku = (id: string) => door.bom?.find((b) => b.sku === id)?.qty;
  expect([sku("70T3550.TL"), sku("173L8100"), sku("956.1004"), sku("956.1201"), sku("606N")]).toEqual([count, count, 1, 1, 2 * count + 2]);
  expect(door.bom?.some((x) => /pull/i.test(x.item))).toBe(false);
  const cups = p.rows.filter((r) => r[1].startsWith("Hinge cup"));
  expect(cups).toHaveLength(count);
  expect(cups[0].slice(2, 4)).toEqual(["35 mm", "13 mm"]);
  expect(p.rows.some((r) => r[1].startsWith("Pull,"))).toBe(false);
  expect(p.rows.some((r) => /right side.*20 and 37 mm/.test(r[1]) && r[4] === "By hand")).toBe(true);
  expect(p.holes).toEqual(plan({ ...s, doorPull: "none" }, false).holes);
  const proud = s.thickness + 0.002;
  expect(door.copies[0].at[1]).toBeCloseTo(-proud, 9);
  expect(frontZones(s, false)?.leaves[0].y).toBeCloseTo(-proud, 9);
  expect(frontProud(s)).toBeCloseTo(proud, 9);
  expect(plan({ ...s, hingeSide: "right" }, false).rows.some((r) => /TIP-ON.*left side/.test(r[1]))).toBe(true);
});

it("clears the fixed shelf with the extra cup and keeps adapter screws separate in the EU list", () => {
  const p = plan(hidden({ catalog: "eu", height: 29 * inch, hingeInset: 2 * inch, shelfType: "fixed", shelves: 1 }), false);
  expect(p.error).toBeNull();
  expect(p.rows.some((r) => r[1].includes("to clear the fixed shelf"))).toBe(true);
  const items = p.parts.find((x) => x.name === "Door")!.bom!;
  expect(items.find((x) => x.sku === "609.1700")?.qty).toBe(6);
  expect(items.find((x) => x.sku === "606N")?.qty).toBe(2);
});

it.each<[Partial<Sizes>, RegExp]>([
  [{ front: "inset" }, /overlay/i],
  [{ doors: "two" }, /single door/i],
  [{ height: 1.3, doorThickness: 0.026, gap: 0.005 }, /12 kg/],
  [{ hardware: false }, /drilling/],
  [{ width: 27 * inch, doors: "one" }, /650 mm/],
  [{ height: 1.31 }, /1300 mm/],
  [{ hingeInset: 5 * inch }, /farther apart/],
  [{ doorThickness: 0.027, gap: 0.004 }, /26 mm/],
  [{ cupDistance: 0.008 }, /3 to 7/],
])("refuses an unsupported setup %o before making parts", (patch, reason) => {
  const p = plan(hidden(patch), false);
  expect(p.error).toMatch(reason);
  expect(p.parts).toEqual([]);
  expect(p.holes).toBe(0);
});

it("keeps the original pull setting when switching back, including the original plan and import bytes", () => {
  const expected = {
    soft: "b1aa204dd898d1804d811b3f96aa32a1bb469470f5bc2558a5ea4dd53d5b6631",
    self: "c27b2e7d840d05df1a11516d04fea3f5c1a1286c580f71e9b26d7f3bbe5377b1",
  };
  for (const hingeClose of ["soft", "self"] as const) {
    const p = plan({ ...base, hingeClose }, false);
    expect(createHash("sha256").update(JSON.stringify([p, flatImportOp(p.parts, IDENTITY, [])])).digest("hex")).toBe(expected[hingeClose]);
    const s = hidden();
    expect(plan({ ...s, hingeClose }, false).rows.some((r) => r[1].startsWith("Pull,"))).toBe(true);
  }
});

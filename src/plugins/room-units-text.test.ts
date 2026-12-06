// The Room panel's lengths carry the document's unit: plugins/room-layout/main.js writes every length a
// person reads with fmtU, and keeps the bare fmt for the measurement boxes, the length fields and the plan.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../..");
const main = readFileSync(path.join(root, "plugins/room-layout/main.js"), "utf8");
const lines = main.split("\n");

/** Lines that keep a bare fmt inside a template string on purpose (none today). */
const ALLOW: string[] = [];

describe("Room panel lengths carry their unit", () => {
  it("defines fmtU with the document's unit", () => {
    expect(main).toContain("const fmtU = (m) => withUnit(fmt(m), units.system(), units.short());");
  });

  it("writes no template text with the bare formatter, except in a value or a length field", () => {
    const bare = lines.filter((l) => /\$\{fmt\(/.test(l) && !/value:|length\(/.test(l) && !l.includes("const fmtU") && !ALLOW.some((a) => l.includes(a)));
    expect(bare).toEqual([]);
  });
});

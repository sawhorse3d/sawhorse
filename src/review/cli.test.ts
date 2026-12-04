// The script as a command: node scripts/review-check.mjs <file>.
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SCRIPT } from "./checker.testkit";
import { base, drawers, IN, kitchen, room12x10, run, wallCab } from "./kitchen.testkit";
import { packetFileName, packetJson, reviewPacket } from "./packet";

const A = run("A", 0, 0, 120);
const B = run("B", 0, 0, 120, "wall");
function file(placed: Parameters<typeof kitchen>[1]) {
  const rm = room12x10();
  rm.runs = [A, B];
  const p = reviewPacket(kitchen(rm, placed));
  const dir = mkdtempSync(path.join(tmpdir(), "review-"));
  const f = path.join(dir, packetFileName("Kitchen", new Date(2026, 11, 3)));
  writeFileSync(f, packetJson(p));
  return f;
}
const node = (...args: string[]) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });

describe("node scripts/review-check.mjs", () => {
  it("exits 0 and prints a short list for a kitchen with no error", () => {
    const f = file([{ sizes: base({ name: "Base 1" }), run: A, t: 20 * IN }, { sizes: drawers({ name: "Drawer base 2" }), run: A, t: 44 * IN }, { sizes: wallCab({ name: "Wall 3" }), run: B, t: 20 * IN }]);
    const r = node(f);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^Review of "Kitchen" \(2026-12-03\): 0 errors, 0 doubts, \d+ notes\./);
    expect(r.stdout).not.toContain("ERRORS");
    console.log(r.stdout);
  });

  it("exits 1 and lists the errors first when there is one", () => {
    const f = file([{ sizes: base({ name: "Base 1" }), run: A, t: 0 }, { sizes: base({ name: "Base 2" }), run: A, t: 12 * IN }]);
    const r = node(f);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/ERRORS \(\d+\)\n {2}\[overlap\] A1 · Base 1 and A2 · Base 2 are in each other/);
    expect(r.stdout.indexOf("ERRORS")).toBeLessThan(r.stdout.indexOf("NOTES"));
    console.log(r.stdout);
  });

  it("prints the findings as JSON with --json", () => {
    const f = file([{ sizes: base({ name: "Base 1" }), run: A, t: 0 }, { sizes: base({ name: "Base 2" }), run: A, t: 12 * IN }]);
    const r = node(f, "--json");
    expect(r.status).toBe(1);
    expect(JSON.parse(r.stdout).some((x: { id: string; level: string }) => x.id === "overlap" && x.level === "error")).toBe(true);
  });

  it("exits 2 with a message for no file, a missing file, or text that is not JSON", () => {
    expect(node().status).toBe(2);
    expect(node("/no/such/file.json").stderr).toMatch(/Cannot read/);
    const dir = mkdtempSync(path.join(tmpdir(), "review-"));
    writeFileSync(path.join(dir, "x.json"), "not json");
    expect(node(path.join(dir, "x.json")).status).toBe(2);
  });
});

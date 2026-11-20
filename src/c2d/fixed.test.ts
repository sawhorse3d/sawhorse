// The fixed copy of each of the nine real files: real SQLite opens it and finds it sound, the
// checker reads it, the fixes took, the stored G-code is gone, and the original is untouched.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, describe, expect, it } from "vitest";
import { checkC2d } from "./check";
import { planFixes } from "./fix";
import { fixedCopy } from "./fixed";
import { readSource } from "./model";
import { problemLine } from "./problem";

const dir = path.resolve(__dirname, "../../tests/fixtures/c2d");
const tmp = mkdtempSync(path.join(tmpdir(), "c2d-fixed-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const FILES = ["2of3", "3of3-3-4", "half-inch", "half-inch-rotated", "hlaf-inve-v3", "quarter-inch", "rotated", "shifted-batch01", "test-3-4-01"];
const LEFT: Record<string, string[]> = { "hlaf-inve-v3": ["DRILL_D6MM_10MM: cut won't be made, no enabled toolpath. Link an enabled toolpath to this layer."] };

/** Open bytes with real SQLite. */
function sqlite(name: string, bytes: Uint8Array): DatabaseSync {
  const at = path.join(tmp, `${name}.c2d`);
  writeFileSync(at, bytes);
  return new DatabaseSync(at, { readOnly: true });
}

describe("the fixed copy of the nine Carbide Create files", () => {
  for (const f of FILES)
    it(`${f}: sound, checked, and only what a person must decide is left`, () => {
      const original = new Uint8Array(readFileSync(path.join(dir, `${f}.c2d`)));
      const kept = original.slice();
      const copy = fixedCopy(original)!;
      expect(copy).not.toBeNull();
      expect(original).toEqual(kept);
      expect(copy.fixes.length).toBeGreaterThan(0);
      expect(copy.result.problems.map(problemLine)).toEqual(LEFT[f] ?? []);
      expect(copy.result.ready).toBe(!(f in LEFT));
      expect(checkC2d(copy.file)).toEqual(copy.result);

      const db = sqlite(f, copy.file);
      expect(db.prepare("PRAGMA integrity_check").all()).toEqual([{ integrity_check: "ok" }]);
      expect(db.prepare("SELECT count(*) AS n FROM sqlar WHERE name = 'gcode.egc'").get()).toEqual({ n: 0 });
      // Everything that is not a toolpath is the same row for row.
      const was = sqlite(`${f}-was`, original);
      const others = "SELECT id, uuid, name, type, version, sz, data FROM items WHERE type <> 'toolpath' ORDER BY id";
      expect(db.prepare(others).all()).toEqual(was.prepare(others).all());
      expect(db.prepare("SELECT key, value FROM params ORDER BY key").all()).toEqual(was.prepare("SELECT key, value FROM params ORDER BY key").all());
      expect(db.prepare("SELECT name, sz FROM sqlar ORDER BY name").all()).toEqual(was.prepare("SELECT name, sz FROM sqlar WHERE name <> 'gcode.egc' ORDER BY name").all());
      // Each toolpath row says its own type and size, as Carbide Create writes them.
      for (const i of readSource(copy.file).items.filter((x) => x.type === "toolpath")) {
        const row = db.prepare("SELECT name, sz, length(data) AS n FROM items WHERE id = ?").get(i.rowid) as { name: string; sz: number; n: number };
        expect(row.name).toBe(i.json!.type);
        expect(row.sz).toBeGreaterThan(row.n);
      }
      db.close();
      was.close();
    });

  it("a copy needs no second fix, and a file with nothing to fix gives none", () => {
    const copy = fixedCopy(new Uint8Array(readFileSync(path.join(dir, "quarter-inch.c2d"))))!;
    expect(fixedCopy(copy.file)).toBeNull();
  });
  it("a file with a part that cannot be read gets no fix at all", () => {
    const src = readSource(new Uint8Array(readFileSync(path.join(dir, "rotated.c2d"))));
    expect(planFixes(src).fixes.length).toBeGreaterThan(0);
    src.items.find((i) => i.type === "toolpath")!.json = null;
    expect(planFixes(src).fixes).toEqual([]);
  });
  it("the copy says which sheet thickness its depths rely on", () => {
    expect(fixedCopy(new Uint8Array(readFileSync(path.join(dir, "rotated.c2d"))))!.thickness).toBeCloseTo(19.0754, 4);
  });
  it("a file that is not a Carbide Create file throws, and writes nothing", () => {
    expect(() => fixedCopy(new TextEncoder().encode("x".repeat(2000)))).toThrow();
  });
});

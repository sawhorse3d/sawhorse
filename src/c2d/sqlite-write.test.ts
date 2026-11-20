// The SQLite writer on the real Carbide Create files, with Node's own SQLite as the judge:
// every output must pass PRAGMA integrity_check and read back like the original.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { integrity, withDb, dump, tableNames } from "./sqlite-oracle.testutil";
import { rewriteSqlite } from "./sqlite-write";

const dir = path.resolve(__dirname, "../../tests/fixtures/c2d");
const load = (n: string) => new Uint8Array(readFileSync(path.join(dir, n)));
const fixtures = readdirSync(dir).filter((f) => f.endsWith(".c2d"));

/** Every table of a file as SQLite reads it. */
function dumpAll(bytes: Uint8Array): Record<string, unknown[]> {
  return withDb(bytes, (db) => Object.fromEntries(tableNames(db).map((t) => [t, dump(db, t)])));
}

describe("rewriteSqlite on the nine real files, with no changes", () => {
  it("finds the nine fixtures", () => expect(fixtures.length).toBe(9));

  for (const name of fixtures) {
    it(`${name}: integrity ok, every table equal, indexes answer lookups`, () => {
      const before = load(name);
      const out = rewriteSqlite(before, [], []);
      expect(out.length % 4096).toBe(0);
      expect(out.length).toBeLessThanOrEqual(before.length);
      expect(dumpAll(out)).toEqual(dumpAll(before));
      withDb(out, (db) => {
        expect(integrity(db)).toEqual(["ok"]);
        expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
        expect(db.prepare("PRAGMA freelist_count").get()).toEqual({ freelist_count: 0 });
        expect(db.prepare("SELECT value FROM params WHERE key='thickness'").get()).toBeDefined();
        expect(db.prepare("SELECT sz FROM sqlar WHERE name='all.svg'").get()).toBeDefined();
        for (const r of db.prepare("SELECT id, uuid FROM items").all()) {
          expect(db.prepare("SELECT id FROM items WHERE uuid = ?").get(r.uuid as string)).toEqual({ id: r.id });
        }
        const plan = db.prepare("EXPLAIN QUERY PLAN SELECT value FROM params WHERE key='thickness'").all();
        expect(JSON.stringify(plan)).toContain("sqlite_autoindex_params_1");
      });
    });
  }
});

describe("rewriteSqlite with changes", () => {
  it("changes an items row and deletes sqlar gcode.egc; everything else is untouched", () => {
    const before = load("quarter-inch.c2d");
    const orig = dumpAll(before);
    const first = (orig.items[0] as { rid: number }).rid;
    const data = Uint8Array.from({ length: 9000 }, (_, i) => (i * 7) % 256);
    const out = rewriteSqlite(before, [{ table: "items", rowid: first, set: { data, sz: 9000, name: "renamed é中" } }], [{ table: "sqlar", where: { column: "name", equals: "gcode.egc" } }]);
    withDb(out, (db) => {
      expect(integrity(db)).toEqual(["ok"]);
      const after = dumpAll(out);
      expect(after.items[0]).toEqual({ ...(orig.items[0] as object), data, sz: 9000, name: "renamed é中" });
      expect(after.items.slice(1)).toEqual(orig.items.slice(1));
      expect(after.sqlar).toEqual((orig.sqlar as { name: string }[]).filter((r) => r.name !== "gcode.egc"));
      expect(db.prepare("SELECT count(*) AS n FROM sqlar WHERE name = 'gcode.egc'").get()).toEqual({ n: 0 });
      expect(db.prepare("SELECT sz FROM sqlar WHERE name = 'all.svg'").get()).toBeDefined();
      for (const t of ["metadata", "params", "log", "sqlite_sequence"]) expect(after[t]).toEqual(orig[t]);
    });
  });

  it("changing nothing but deleting nothing twice gives the same bytes (deterministic)", () => {
    const before = load("rotated.c2d");
    const change = [{ table: "params", rowid: 1, set: { value: "x" } }];
    expect(rewriteSqlite(before, change, [])).toEqual(rewriteSqlite(before, change, []));
  });

  it("bumps the change counter and clears the freelist fields in the header", () => {
    const before = load("half-inch.c2d");
    const out = rewriteSqlite(before, [], []);
    const dv = new DataView(out.buffer);
    const old = new DataView(before.buffer, before.byteOffset);
    expect(dv.getUint32(24)).toBe(old.getUint32(24) + 1);
    expect(dv.getUint32(92)).toBe(dv.getUint32(24));
    expect(dv.getUint32(28)).toBe(out.length / 4096);
    expect(dv.getUint32(32)).toBe(0);
    expect(dv.getUint32(40)).toBe(old.getUint32(40));
  });
});

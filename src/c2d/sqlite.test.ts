import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openSqlite, parseColumns, SqliteError } from "./sqlite";

const dir = path.resolve(__dirname, "../../tests/fixtures/c2d");
const load = (n: string) => new Uint8Array(readFileSync(path.join(dir, n)));

// The same rows tests/fixtures/c2d/make-synthetic.py writes.
const INTS = [0, 1, -1, 127, -128, 300, -300, 70000, -70000, 2 ** 31 + 5, -(2 ** 31) - 5, 2 ** 40 + 7, 2 ** 50 + 3];
const blob = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed) % 251);

describe("read-only SQLite reader", () => {
  for (const file of ["synthetic.sqlite", "synthetic-utf16.sqlite"]) {
    it(`${file}: every row, every integer width, floats, NULLs, text and overflowing blobs`, () => {
      const db = openSqlite(load(file));
      expect(db.columns("things")).toEqual(["id", "label", "n", "f", "data"]);
      const rows = db.rows("things");
      expect(rows.length).toBe(300);
      rows.forEach((r, k) => {
        const i = k + 1;
        expect(r.rowid).toBe(i);
        expect(r.values[0]).toBe(i);
        expect(r.values[1]).toBe(`row ${i} é中`);
        expect(r.values[2]).toBe(i % 7 ? INTS[i % INTS.length] : null);
        expect(r.values[3]).toBe(i / 8 + 0.1);
        const want = [10, 150, 299].includes(i) ? blob(5000 + i, i) : i % 5 ? blob(i % 40, i) : null;
        expect(r.values[4]).toEqual(want);
      });
    });
  }

  it("reads a table whose b-tree has interior pages", () => {
    const bytes = load("synthetic.sqlite");
    expect(bytes.length / 1024).toBeGreaterThan(20);
    expect(openSqlite(bytes).rows("things").map((r) => r.rowid)).toEqual(Array.from({ length: 300 }, (_, i) => i + 1));
  });

  it("reads Carbide Create's tables and fills the id column from the rowid", () => {
    const db = openSqlite(load("quarter-inch.c2d"));
    expect(db.columns("items")).toEqual(["id", "uuid", "name", "type", "version", "sz", "data"]);
    const items = db.rows("items");
    expect(items.map((r) => r.values[0])).toEqual(items.map((r) => r.rowid));
    expect(items.map((r) => r.values[3])).toContain("toolpath");
    expect(new Map(db.rows("params").map((r) => [r.values[0], r.values[1]])).get("thickness")).toBe("6.401");
  });

  it("parses columns around comments, constraints and nested parentheses", () => {
    expect(parseColumns("CREATE TABLE t(\n a INTEGER PRIMARY KEY AUTOINCREMENT, -- x, (y)\n \"b c\" TEXT DEFAULT (1,2), /* z, */ d, PRIMARY KEY(a, d))")).toEqual({ names: ["a", "b c", "d"], alias: 0 });
    expect(parseColumns("CREATE TABLE t(k TEXT PRIMARY KEY, v)").alias).toBe(-1);
  });

  it("refuses anything that is not a SQLite 3 file", () => {
    expect(() => openSqlite(new TextEncoder().encode("hello".repeat(200)))).toThrow(SqliteError);
    expect(() => openSqlite(new Uint8Array(10))).toThrow(SqliteError);
    const bad = load("quarter-inch.c2d");
    bad[0] = 0x58;
    expect(() => openSqlite(bad)).toThrow(/not a SQLite/);
  });

  it("fails closed on a truncated file, a bad overflow chain and a WAL file", () => {
    const whole = load("synthetic.sqlite");
    const cut = whole.slice(0, 1024 * 8);
    expect(() => openSqlite(cut).rows("things")).toThrow(SqliteError);
    const wal = load("quarter-inch.c2d");
    wal[18] = 2;
    wal[19] = 2;
    expect(() => openSqlite(wal)).toThrow(/WAL/);
    const loop = load("synthetic.sqlite");
    // Point every overflow chain at page 1 by zeroing the file after the first pages.
    expect(() => openSqlite(loop.fill(0, 1024 * 3)).rows("things")).toThrow();
  });

  it("says when a table is missing", () => {
    const db = openSqlite(load("quarter-inch.c2d"));
    expect(db.columns("nope")).toBeNull();
    expect(() => db.rows("nope")).toThrow(SqliteError);
  });
});

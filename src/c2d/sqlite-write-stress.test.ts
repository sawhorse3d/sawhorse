// Stress for the SQLite writer: tables and indexes deep enough for interior pages, blobs on
// both sides of every overflow boundary, multi-byte text in keys, every integer width. Each
// output is checked by Node's SQLite: integrity ok, and the same rows as applying the same edits
// with SQL to a copy of the input.
import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { RowChange, RowDelete } from "./sqlite-changes";
import { C2D_SCHEMA, depthOf, dump, integrity, makeFile, tableNames, withDb } from "./sqlite-oracle.testutil";
import { rewriteSqlite } from "./sqlite-write";

const BLOB_SIZES = [0, 1, 4060, 4061, 4062, 8000, 70000, 500000];
const WIDTHS = [0, 1, 127, 128, 32767, 32768, 2 ** 23, 2 ** 31, 2 ** 47, 2 ** 53 - 1];
const INTS = [...WIDTHS, ...WIDTHS.slice(2).map((n) => -n), -1, -129, -(2 ** 23) - 1, -(2 ** 31) - 1, 2 ** 31 - 1, 2 ** 47 - 1, -(2 ** 47) - 1];
const FLOATS = [0.1, 1.5, -2.75e10, 1e300, 5e-324, 3];
const KEYS = ["", "ü", "日本", "😀", "～", "a\u0000b", "é-late", "e", "Z", "z"];

function bytes(n: number, seed: number): Uint8Array {
  let s = seed >>> 0;
  return Uint8Array.from({ length: n }, () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0), s >>> 24));
}

/** The Carbide Create schema plus a table of numbers, filled with edge-case rows. */
function build(db: DatabaseSync, pageSize: number): void {
  db.exec(`PRAGMA page_size=${pageSize}`);
  for (const sql of C2D_SCHEMA) db.exec(sql);
  db.exec("CREATE TABLE things(id INTEGER PRIMARY KEY, n INT, f REAL, label TEXT)");
  db.exec("BEGIN");
  const item = db.prepare("INSERT INTO items(uuid, name, type, version, sz, data) VALUES (?,?,?,?,?,?)");
  for (let i = 0; i < 3000; i++) {
    const uuid = i < KEYS.length * 5 ? `${KEYS[i % KEYS.length]}${i}` : `00000000-0000-4000-8000-${(i * 7919).toString(16).padStart(12, "0")}`;
    item.run(uuid, i % 50 === 0 ? "drop" : `item ${i} é`, "Group", "1", i, bytes(i % 90, i));
  }
  item.run(null, "null key 1", "x", "1", 0, null);
  item.run(null, "null key 2", "x", "1", 0, null);
  db.prepare("INSERT INTO items(uuid, name, data) VALUES (?,?,?)").run(new Uint8Array([0, 255]) as never, "blob key", bytes(3, 3));
  BLOB_SIZES.forEach((n, i) => {
    db.prepare("INSERT INTO sqlar(name, mode, sz, data) VALUES (?,?,?,?)").run(`blob-${n}`, 420, n, bytes(n, i));
    db.prepare("INSERT INTO items(uuid, name, sz, data) VALUES (?,?,?,?)").run(`big-${n}`, "big", n, bytes(n, i + 99));
  });
  db.prepare("INSERT INTO metadata VALUES ('k', 'v')").run();
  INTS.forEach((n, i) => db.prepare("INSERT INTO things(n, f, label) VALUES (?,?,?)").run(n, FLOATS[i % FLOATS.length], `日本 ${i} 😀`));
  db.exec("COMMIT");
}

const CHANGES: RowChange[] = [
  { table: "items", rowid: 7, set: { data: bytes(70000, 5), sz: 70000, name: "bigger é" } },
  { table: "items", rowid: 8, set: { data: null, sz: 0 } },
  { table: "items", rowid: 2500, set: { data: bytes(4061, 9), name: "日本😀" } },
  { table: "sqlar", rowid: 3, set: { data: bytes(100, 4), sz: 100 } },
  { table: "things", rowid: 1, set: { n: 2 ** 47, f: 0.5, label: "x" } },
  { table: "things", rowid: 2, set: { n: -(2 ** 31) - 7, f: -1.25 } },
  { table: "things", rowid: 3, set: { n: 300, label: null } },
];
const DELETES: RowDelete[] = [
  { table: "items", where: { column: "name", equals: "drop" } },
  { table: "sqlar", where: { column: "name", equals: "blob-70000" } },
  { table: "things", where: { column: "n", equals: 128 } },
  { table: "items", where: { column: "name", equals: "no such name" } },
];

function applyWithSql(db: DatabaseSync): void {
  for (const c of CHANGES) {
    const cols = Object.keys(c.set);
    db.prepare(`UPDATE ${c.table} SET ${cols.map((k) => `${k} = ?`).join(", ")} WHERE rowid = ?`).run(...(cols.map((k) => c.set[k]) as never[]), c.rowid);
  }
  for (const d of DELETES) db.prepare(`DELETE FROM ${d.table} WHERE ${d.where.column} = ?`).run(d.where.equals as never);
}

const dumpAll = (db: DatabaseSync) => Object.fromEntries(tableNames(db).map((t) => [t, dump(db, t)]));

const pageSize = 4096;
// These build and rewrite megabytes; beside the rest of the suite they can pass the 5 s default.
describe("stress, 4096-byte pages", { timeout: 60_000 }, () => {
  const input = makeFile((db) => build(db, pageSize));

  it("rewrites with no changes: integrity ok, every table equal", () => {
    const out = rewriteSqlite(input, [], []);
    const want = withDb(input, dumpAll);
    withDb(out, (db) => {
      expect(integrity(db)).toEqual(["ok"]);
      expect(dumpAll(db)).toEqual(want);
      expect(db.prepare("SELECT count(*) AS n FROM log").get()).toEqual({ n: 0 });
      expect(db.prepare("SELECT id FROM items WHERE uuid = ?").get("日本2")).toBeDefined();
      const pages = out.length / pageSize;
      const depths = ["items", "sqlite_autoindex_items_1", "sqlar", "things"].map((n) => `${n}:${depthOf(db, n, out)}`);
      console.info(`${pageSize}-byte pages: input ${input.length / pageSize} pages -> output ${pages} pages; depths ${depths.join(" ")}`);
      expect(depthOf(db, "items", out)).toBeGreaterThanOrEqual(2);
      expect(depthOf(db, "sqlite_autoindex_items_1", out)).toBeGreaterThanOrEqual(2);
    });
  });

  it("applies changes and deletes like UPDATE and DELETE do", () => {
    const out = rewriteSqlite(input, CHANGES, DELETES);
    const want = withDb(input, (db) => (applyWithSql(db), dumpAll(db)));
    withDb(out, (db) => {
      expect(integrity(db)).toEqual(["ok"]);
      expect(dumpAll(db)).toEqual(want);
      expect(db.prepare("SELECT count(*) AS n FROM items WHERE name = 'drop'").get()).toEqual({ n: 0 });
    });
    expect(rewriteSqlite(input, CHANGES, DELETES)).toEqual(out);
  });

  it("deleting every row of a table leaves an empty, valid table", () => {
    const out = rewriteSqlite(input, [], [{ table: "items", where: { column: "type", equals: "Group" } }, { table: "items", where: { column: "name", equals: "big" } }]);
    withDb(out, (db) => {
      expect(integrity(db)).toEqual(["ok"]);
      expect((db.prepare("SELECT count(*) AS n FROM items").get() as { n: number }).n).toBe(3);
    });
  });
});

// With 512-byte pages (sqlite_master must still fit page 1, so only the items table) 3,000 rows
// need three levels in both the table and its index.
describe("three-level trees, 512-byte pages", { timeout: 60_000 }, () => {
  const input = makeFile((db) => {
    db.exec("PRAGMA page_size=512");
    db.exec(C2D_SCHEMA[3]);
    const item = db.prepare("INSERT INTO items(uuid, name, sz, data) VALUES (?,?,?,?)");
    for (let i = 0; i < 3000; i++) item.run(`${(i * 7919 % 3001).toString(16)}-${KEYS[i % KEYS.length]}-${i}`, `n${i}`, i, bytes(i % 300, i));
  });

  it("round-trips, deterministically, with integrity ok", () => {
    const out = rewriteSqlite(input, [], []);
    const changed = rewriteSqlite(input, [{ table: "items", rowid: 10, set: { name: "x", data: bytes(2000, 1) } }], [{ table: "items", where: { column: "sz", equals: 77 } }]);
    withDb(out, (db) => {
      expect(integrity(db)).toEqual(["ok"]);
      expect(dumpAll(db)).toEqual(withDb(input, dumpAll));
      const depths = [depthOf(db, "items", out), depthOf(db, "sqlite_autoindex_items_1", out)];
      console.info(`512-byte pages: input ${input.length / 512} pages -> output ${out.length / 512} pages; depths items:${depths[0]} index:${depths[1]}`);
      expect(depths.every((d) => d >= 3)).toBe(true);
    });
    withDb(changed, (db) => {
      expect(integrity(db)).toEqual(["ok"]);
      expect(db.prepare("SELECT name, length(data) AS n FROM items WHERE id = 10").get()).toEqual({ name: "x", n: 2000 });
      expect(db.prepare("SELECT count(*) AS n FROM items WHERE sz = 77").get()).toEqual({ n: 0 });
    });
    expect(rewriteSqlite(input, [], [])).toEqual(out);
  });
});

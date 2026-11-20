// What the SQLite writer must refuse (throw SqliteError, return nothing) and a few odd-but-
// supported files it must still get exactly right. Files are made with Node's SQLite.
import { readFileSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { C2D_SCHEMA, integrity, makeFile, withDb } from "./sqlite-oracle.testutil";
import { rewriteSqlite, SqliteError } from "./sqlite-write";

const c2d = (db: DatabaseSync, extra: string[] = []) => {
  for (const sql of [...C2D_SCHEMA, ...extra]) db.exec(sql);
  db.exec("INSERT INTO items(uuid, name, data) VALUES ('u1', 'one', x'0102'), ('u2', 'two', NULL)");
  db.exec("INSERT INTO params VALUES ('thickness', '6.4')");
};
/** The rewrite throws a SqliteError whose message matches `why`. */
const refuses = (why: RegExp, file: Uint8Array, changes: Parameters<typeof rewriteSqlite>[1] = [], deletes: Parameters<typeof rewriteSqlite>[2] = []) => {
  expect(() => rewriteSqlite(file, changes, deletes)).toThrow(SqliteError);
  expect(() => rewriteSqlite(file, changes, deletes)).toThrow(why);
};
const patched = (file: Uint8Array, at: number, value: number) => {
  const copy = file.slice();
  copy[at] = value;
  return copy;
};

describe("files the writer refuses", () => {
  const plain = makeFile((db) => c2d(db));

  it("accepts the plain file", () => expect(rewriteSqlite(plain, [], []).length).toBeGreaterThan(0));

  it("a WAL-mode file", () => {
    const wal = makeFile((db) => (db.exec("PRAGMA journal_mode=WAL"), c2d(db)));
    expect([wal[18], wal[19]]).toEqual([2, 2]);
    refuses(/WAL/, wal);
  });
  it("a file with a user-created index, trigger or view", () => {
    refuses(/automatic index/, makeFile((db) => c2d(db, ["CREATE INDEX by_name ON items(name)"])));
    refuses(/trigger/, makeFile((db) => c2d(db, ["CREATE TRIGGER t AFTER DELETE ON items BEGIN SELECT 1; END"])));
    refuses(/view/, makeFile((db) => c2d(db, ["CREATE VIEW v AS SELECT * FROM items"])));
  });
  it("a WITHOUT ROWID table, a STRICT table, generated columns", () => {
    refuses(/WITHOUT ROWID/, makeFile((db) => c2d(db, ["CREATE TABLE w(a TEXT PRIMARY KEY, b) WITHOUT ROWID"])));
    refuses(/STRICT/, makeFile((db) => c2d(db, ["CREATE TABLE s(a INT, b TEXT) STRICT"])));
    refuses(/generated/, makeFile((db) => c2d(db, ["CREATE TABLE g(a INT, b INT GENERATED ALWAYS AS (a + 1) VIRTUAL)"])));
  });
  it("a UTF-16 database, auto-vacuum, reserved page bytes, a legacy-format header", () => {
    refuses(/UTF-8/, new Uint8Array(readFileSync(path.resolve(__dirname, "../../tests/fixtures/c2d/synthetic-utf16.sqlite"))));
    refuses(/auto-vacuum/, makeFile((db) => (db.exec("PRAGMA auto_vacuum=FULL"), c2d(db))));
    refuses(/reserved/, patched(plain, 20, 8));
    refuses(/rollback-journal/, patched(plain, 18, 0));
    refuses(/WAL/, patched(plain, 19, 2));
  });
  it("garbage and truncated files", () => {
    refuses(/not a SQLite/, new Uint8Array(2000));
    refuses(/outside the file/, plain.slice(0, 4096 * 2));
  });
  it("index keys it cannot rebuild: non-TEXT, collated, multi-column", () => {
    refuses(/not declared TEXT/, makeFile((db) => db.exec("CREATE TABLE t(a INT UNIQUE, b)")));
    refuses(/collation/, makeFile((db) => db.exec("CREATE TABLE t(a TEXT COLLATE NOCASE UNIQUE, b)")));
    refuses(/multi-column/, makeFile((db) => db.exec("CREATE TABLE t(a TEXT, b TEXT, UNIQUE(a, b))")));
    refuses(/without its automatic index/, makeFile((db) => db.exec("CREATE TABLE t(a TEXT PRIMARY KEY, b TEXT UNIQUE, c TEXT, UNIQUE(c), UNIQUE(c))")));
  });
});

describe("changes and deletes it refuses", () => {
  const file = makeFile((db) => c2d(db));
  it("a missing table, rowid or column; an indexed column; the rowid", () => {
    refuses(/no table nope/, file, [{ table: "nope", rowid: 1, set: { a: 1 } }]);
    refuses(/no table sqlite_master/, file, [{ table: "sqlite_master", rowid: 1, set: { name: "x" } }]);
    refuses(/no row 99/, file, [{ table: "items", rowid: 99, set: { name: "x" } }]);
    refuses(/no column nope/, file, [{ table: "items", rowid: 1, set: { nope: 1 } }]);
    refuses(/is indexed/, file, [{ table: "items", rowid: 1, set: { uuid: "other" } }]);
    refuses(/is indexed/, file, [{ table: "params", rowid: 1, set: { key: "other" } }]);
    refuses(/rowid of items cannot/, file, [{ table: "items", rowid: 1, set: { id: 5 } }]);
    refuses(/no table nope/, file, [], [{ table: "nope", where: { column: "a", equals: 1 } }]);
    refuses(/no column nope/, file, [], [{ table: "items", where: { column: "nope", equals: 1 } }]);
    refuses(/NULL/, file, [], [{ table: "items", where: { column: "name", equals: null } }]);
  });
  it("values that cannot be stored exactly", () => {
    for (const bad of [2 ** 60, NaN, Infinity, "\ud800"]) refuses(/exactly|NaN|surrogate/, file, [{ table: "items", rowid: 1, set: { sz: bad } }]);
  });
  it("an unchanged rowid alias and zero deleted rows are fine", () => {
    const out = rewriteSqlite(file, [{ table: "items", rowid: 1, set: { id: 1 } }], [{ table: "items", where: { column: "name", equals: "none" } }]);
    withDb(out, (db) => expect(integrity(db)).toEqual(["ok"]));
  });
});

describe("odd but supported files", () => {
  it("a table-level UNIQUE on a TEXT column keeps its index; big integers in untouched columns survive", () => {
    const file = makeFile((db) => {
      db.exec("CREATE TABLE t(a TEXT, b TEXT, n INT, UNIQUE(b))");
      db.exec("INSERT INTO t VALUES ('x', 'k2', 9223372036854775807), ('y', 'k1', -9223372036854775807)");
    });
    const out = rewriteSqlite(file, [{ table: "t", rowid: 1, set: { a: "changed" } }], []);
    withDb(out, (db) => {
      expect(integrity(db)).toEqual(["ok"]);
      expect(db.prepare("SELECT rowid FROM t WHERE b = 'k1'").get()).toEqual({ rowid: 2 });
      expect(db.prepare("SELECT a, n = 9223372036854775807 AS same FROM t WHERE rowid = 1").get()).toEqual({ a: "changed", same: 1 });
    });
  });
  it("a record shorter than the table (a column added later) can have the new column set", () => {
    const file = makeFile((db) => {
      db.exec("CREATE TABLE t(a TEXT)");
      db.exec("INSERT INTO t VALUES ('x')");
      db.exec("ALTER TABLE t ADD COLUMN b INT");
    });
    const out = rewriteSqlite(file, [{ table: "t", rowid: 1, set: { b: 300 } }], []);
    withDb(out, (db) => {
      expect(integrity(db)).toEqual(["ok"]);
      expect(db.prepare("SELECT a, b FROM t").get()).toEqual({ a: "x", b: 300 });
    });
  });
});

import { describe, expect, it } from "vitest";
import { autoindexKeys } from "./sqlite-autoindex";
import { SqliteError } from "./sqlite-record";

describe("autoindexKeys", () => {
  it("finds the key column of each PRIMARY KEY or UNIQUE, in order, skipping INTEGER PRIMARY KEY", () => {
    expect(autoindexKeys("CREATE TABLE m(\n key TEXT PRIMARY KEY, -- (x)\n value TEXT)")).toEqual([0]);
    expect(autoindexKeys("CREATE TABLE items(id INTEGER PRIMARY KEY AUTOINCREMENT, uuid TEXT UNIQUE, name TEXT)")).toEqual([1]);
    expect(autoindexKeys("CREATE TABLE t(a TEXT, \"b c\" TEXT UNIQUE, c TEXT PRIMARY KEY, UNIQUE(a))")).toEqual([1, 2, 0]);
    expect(autoindexKeys("CREATE TABLE t(a TEXT, b TEXT, CONSTRAINT u UNIQUE (b), CHECK (a <> b))")).toEqual([1]);
    expect(autoindexKeys("CREATE TABLE sqlite_sequence(name,seq)")).toEqual([]);
  });
  it("throws on anything it cannot rebuild an index for", () => {
    for (const sql of [
      "CREATE TABLE t(a INT UNIQUE)",
      "CREATE TABLE t(a UNIQUE)",
      "CREATE TABLE t(a TEXT UNIQUE COLLATE NOCASE)",
      "CREATE TABLE t(a TEXT PRIMARY KEY DESC)",
      "CREATE TABLE t(a TEXT PRIMARY KEY UNIQUE)",
      "CREATE TABLE t(a TEXT, b TEXT, PRIMARY KEY (a, b))",
      "CREATE TABLE t(a TEXT, UNIQUE (zzz))",
      "CREATE TABLE t(a INTEGER, PRIMARY KEY (a))",
      "CREATE TABLE t(a TEXT DEFAULT 'x' UNIQUE)",
    ]) expect(() => autoindexKeys(sql), sql).toThrow(SqliteError);
  });
});

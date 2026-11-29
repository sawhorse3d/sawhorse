// New rows through the SQLite writer, with Node's own SQLite as the judge: a row added to a table
// with a rowid alias and a UNIQUE key, a table emptied and filled again, and what is refused.
import { describe, expect, it } from "vitest";
import { C2D_SCHEMA, dump, integrity, makeFile, withDb } from "./sqlite-oracle.testutil";
import { rewriteSqlite, SqliteError, type RowInsert } from "./sqlite-write";

const file = makeFile((db) => {
  for (const sql of C2D_SCHEMA) db.exec(sql);
  db.exec("INSERT INTO items(uuid, name, type, version, sz, data) VALUES ('{a}', 'one', 'layer', 'J1', 3, x'010203'), ('MODEL', '', 'model', 'model_2', 1, x'ff')");
  db.exec("INSERT INTO params VALUES ('width', '10'), ('height', '20')");
});
const row = (rowid: number, uuid: string, extra: Record<string, unknown> = {}): RowInsert => ({ table: "items", rowid, values: { uuid, name: "n", type: "element", version: "J1", sz: 2, data: Uint8Array.of(7, 8), ...extra } as RowInsert["values"] });

describe("rewriteSqlite with new rows", () => {
  it("adds rows that real SQLite reads, finds by their key, and counts on from", () => {
    const big = Uint8Array.from({ length: 9000 }, (_, i) => (i * 13) % 256);
    const out = rewriteSqlite(file, [{ table: "sqlite_sequence", rowid: 1, set: { seq: 5 } }], [], [row(5, "{e}", { data: big, sz: 9000 }), row(3, "{c}"), row(4, "")]);
    withDb(out, (db) => {
      expect(integrity(db)).toEqual(["ok"]);
      expect(dump(db, "items").map((r) => [r.rid, r.id, r.uuid, r.type])).toEqual([[1, 1, "{a}", "layer"], [2, 2, "MODEL", "model"], [3, 3, "{c}", "element"], [4, 4, "", "element"], [5, 5, "{e}", "element"]]);
      expect((dump(db, "items")[4].data as Uint8Array).length).toBe(9000);
      expect(dump(db, "items")[4].data).toEqual(big);
      for (const [uuid, id] of [["{c}", 3], ["", 4], ["{e}", 5], ["MODEL", 2]] as const) expect(db.prepare("SELECT id FROM items WHERE uuid = ?").get(uuid)).toEqual({ id });
      expect(JSON.stringify(db.prepare("EXPLAIN QUERY PLAN SELECT id FROM items WHERE uuid = '{c}'").all())).toContain("sqlite_autoindex_items_1");
      // SQLite itself carries on from the sequence: the next row it adds is 6.
      db.exec("INSERT INTO items(uuid, type) VALUES ('{next}', 'layer')");
      expect(db.prepare("SELECT id FROM items WHERE uuid = '{next}'").get()).toEqual({ id: 6 });
      expect(integrity(db)).toEqual(["ok"]);
    });
  });

  it("empties a table and fills it again, a deleted row's rowid and key taken by a new one", () => {
    const out = rewriteSqlite(file, [], [{ table: "items", where: { column: "type", equals: "layer" } }, { table: "items", where: { column: "type", equals: "model" } }], [row(1, "{a}"), row(2, "MODEL", { type: "model" })]);
    withDb(out, (db) => {
      expect(integrity(db)).toEqual(["ok"]);
      expect(dump(db, "items").map((r) => [r.rid, r.uuid, r.name, r.type])).toEqual([[1, "{a}", "n", "element"], [2, "MODEL", "n", "model"]]);
    });
  });

  it("a column not named is NULL, and a table without a rowid alias takes rows too", () => {
    const out = rewriteSqlite(file, [], [], [{ table: "items", rowid: 9, values: { uuid: "{z}" } }, { table: "params", rowid: 7, values: { key: "thickness", value: "19.05" } }]);
    withDb(out, (db) => {
      expect(integrity(db)).toEqual(["ok"]);
      expect(db.prepare("SELECT * FROM items WHERE id = 9").get()).toEqual({ id: 9, uuid: "{z}", name: null, type: null, version: null, sz: null, data: null });
      expect(db.prepare("SELECT value FROM params WHERE key = 'thickness'").get()).toEqual({ value: "19.05" });
      expect(db.prepare("SELECT count(*) AS n FROM params").get()).toEqual({ n: 3 });
    });
  });

  it("refuses a rowid or a key the table already has, a key that is not text, and what it cannot place", () => {
    const refuses = (why: RegExp, inserts: RowInsert[]) => {
      expect(() => rewriteSqlite(file, [], [], inserts)).toThrow(why);
      expect(() => rewriteSqlite(file, [], [], inserts)).toThrow(SqliteError);
    };
    refuses(/already has row 1/, [row(1, "{new}")]);
    refuses(/already has row 5/, [row(5, "{x}"), row(5, "{y}")]);
    refuses(/already has a row with uuid "\{a\}"/, [row(3, "{a}")]);
    refuses(/already has a row with uuid "\{x\}"/, [row(3, "{x}"), row(4, "{x}")]);
    refuses(/already has a row with key "width"/, [{ table: "params", rowid: 9, values: { key: "width", value: "1" } }]);
    refuses(/must be text/, [row(3, 5 as never)]);
    refuses(/rowid of 1 or more/, [row(0, "{x}")]);
    refuses(/rowid of 1 or more/, [row(1.5, "{x}")]);
    refuses(/cannot differ/, [row(3, "{x}", { id: 4 })]);
    refuses(/no column nope/, [row(3, "{x}", { nope: 1 })]);
    refuses(/no table nope/, [{ table: "nope", rowid: 1, values: {} }]);
  });

  it("an unchanged rowid alias in a new row is fine, and several NULL keys do not clash", () => {
    const out = rewriteSqlite(file, [], [], [row(3, "{x}", { id: 3 }), { table: "items", rowid: 4, values: {} }, { table: "items", rowid: 5, values: {} }]);
    withDb(out, (db) => {
      expect(integrity(db)).toEqual(["ok"]);
      expect(db.prepare("SELECT count(*) AS n FROM items WHERE uuid IS NULL").get()).toEqual({ n: 2 });
    });
  });
});

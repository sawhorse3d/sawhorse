// A small read-only SQLite 3 reader, enough for a Carbide Create file: sqlite_master on page 1,
// table b-trees and their records. The page-level work is in sqlite-raw.ts. It reads nothing
// else (no indexes, no WAL, no WITHOUT ROWID) and throws SqliteError on anything it does not
// understand, so a caller fails closed.
// Format: https://www.sqlite.org/fileformat2.html
import { openRaw } from "./sqlite-raw";
import { fail, parseColumns, record, SqliteError, type SqlValue } from "./sqlite-record";

export { SqliteError, type SqlValue };

export interface SqlRow { rowid: number; values: SqlValue[] }
export interface SqliteDb {
  /** Declared column names of a table (null: no such table). */
  columns(table: string): string[] | null;
  /** Every row of a table in rowid order; an INTEGER PRIMARY KEY column holds the rowid. */
  rows(table: string): SqlRow[];
}

export function openSqlite(bytes: Uint8Array): SqliteDb {
  const raw = openRaw(bytes);
  const decode = (root: number): SqlRow[] => raw.tableRows(root).map((r) => ({ rowid: r.rowid, values: record(r.payload, raw.decoder) }));

  const master = new Map<string, { root: number; sql: string }>();
  for (const r of decode(1)) {
    const [type, name, , root, sql] = r.values;
    if (type === "table" && typeof name === "string" && typeof root === "number" && typeof sql === "string") master.set(name, { root, sql });
  }
  return {
    columns: (t) => (master.has(t) ? parseColumns(master.get(t)!.sql).names : null),
    rows(t) {
      const m = master.get(t);
      if (!m) fail(`no table ${t}`);
      if (/WITHOUT\s+ROWID/i.test(m.sql)) fail("a WITHOUT ROWID table");
      const { names, alias } = parseColumns(m.sql);
      const rows = decode(m.root);
      for (const r of rows) {
        if (alias >= 0 && r.values[alias] == null) r.values[alias] = r.rowid;
        while (r.values.length < names.length) r.values.push(null);
      }
      return rows;
    },
  };
}

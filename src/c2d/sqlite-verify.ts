// The writer's own check on what it produced: re-open the new file with the reader and compare
// every table's rows (rowid and values, blobs byte for byte) with what was intended, then
// look at the raw side too: each row's record bytes, sqlite_master, and every index's entries.
// Any difference throws, so a wrong file never leaves the writer.
import { indexEntries } from "./sqlite-index-keys";
import { readIndexEntries } from "./sqlite-index-read";
import { openRaw } from "./sqlite-raw";
import { fail, record, type SqlValue } from "./sqlite-record";
import { openSqlite } from "./sqlite";
import type { Planned } from "./sqlite-changes";
import type { Schema } from "./sqlite-schema";

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

function sameValue(a: SqlValue, b: SqlValue): boolean {
  return a instanceof Uint8Array && b instanceof Uint8Array ? sameBytes(a, b) : a === b;
}

/** Throws unless `file` holds exactly the intended rows, schema and index entries. */
export function verifyOutput(file: Uint8Array, schema: Schema, planned: Map<string, Planned[]>): void {
  const db = openSqlite(file);
  const raw = openRaw(file);
  const master = raw.tableRows(1).map((r) => ({ rowid: r.rowid, v: record(r.payload, raw.decoder) }));
  if (master.length !== schema.entries.length) fail("the new sqlite_master has a different number of rows");
  const roots = new Map<string, number>();
  schema.entries.forEach((e, i) => {
    const m = master[i];
    const same = m.rowid === e.rowid && m.v[0] === e.type && m.v[1] === e.name && m.v[2] === e.tblName && m.v[4] === e.sql;
    if (!same || typeof m.v[3] !== "number" || m.v[3] < 2) fail(`the new sqlite_master row for ${e.name} is wrong`);
    roots.set(e.name, m.v[3]);
  });
  for (const t of schema.tables.values()) {
    const want = planned.get(t.name)!;
    const got = db.rows(t.name);
    if (got.length !== want.length) fail(`table ${t.name} has ${got.length} rows, expected ${want.length}`);
    want.forEach((w, i) => {
      const g = got[i];
      if (g.rowid !== w.rowid || g.values.length !== w.values.length || !g.values.every((v, k) => sameValue(v, w.values[k]))) {
        fail(`table ${t.name} row ${w.rowid} reads back differently`);
      }
    });
    const stored = raw.tableRows(roots.get(t.name)!);
    if (stored.some((r, i) => !sameBytes(r.payload, want[i].payload))) fail(`table ${t.name} holds different record bytes`);
    for (const idx of t.indexes) {
      const have = readIndexEntries(file, raw.pageSize, roots.get(idx.name)!);
      const need = indexEntries(t.rows, idx.keyColumn);
      if (have.length !== need.length || have.some((e, i) => !sameBytes(e, need[i]))) fail(`index ${idx.name} holds the wrong entries`);
    }
  }
}

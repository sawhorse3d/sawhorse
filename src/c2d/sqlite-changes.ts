// Applies the caller's row changes, deletes and new rows to the rows read from the file. A changed
// row's record is rebuilt column by column: untouched columns keep their stored bytes, changed ones
// are encoded fresh. Alongside, it keeps what each row should read back as, so the finished file
// can be checked against it. Changes go first, then deletes (which see the changed values), then
// the new rows (which may take a deleted row's rowid or key).
import { buildRecord, encodeValue, splitRecord, type Column } from "./sqlite-encode";
import { fail, record, type SqlValue } from "./sqlite-record";
import type { RawRow } from "./sqlite-raw";
import type { Schema, TableInfo } from "./sqlite-schema";

/** Set these columns (by name) of one row (by rowid) of a table. */
export interface RowChange { table: string; rowid: number; set: Record<string, SqlValue> }
/** Delete every row of a table whose column equals a value (null is refused). */
export interface RowDelete { table: string; where: { column: string; equals: SqlValue } }
/** Add a row with this rowid and these columns (by name); a column not named is NULL. */
export interface RowInsert { table: string; rowid: number; values: Record<string, SqlValue> }

/** A row as it should read back: its rowid, record bytes and decoded values. */
export interface Planned extends RawRow { values: SqlValue[] }

function sameValue(a: SqlValue, b: SqlValue): boolean {
  if (a instanceof Uint8Array && b instanceof Uint8Array) return a.length === b.length && a.every((x, i) => x === b[i]);
  return a === b;
}

function decodeRow(t: TableInfo, row: RawRow, decoder: TextDecoder): Planned {
  const values = record(row.payload, decoder);
  while (values.length < t.columns.length) values.push(null);
  if (t.alias >= 0 && values[t.alias] === null) values[t.alias] = row.rowid;
  return { ...row, values };
}

function columnIndex(t: TableInfo, name: string): number {
  const at = t.columns.indexOf(name);
  return at >= 0 ? at : fail(`table ${t.name} has no column ${name}`);
}

function applyChange(t: TableInfo, row: Planned, c: RowChange): void {
  let cols: Column[] | null = null;
  for (const [name, value] of Object.entries(c.set)) {
    const at = columnIndex(t, name);
    if (t.indexes.some((i) => i.keyColumn === at)) fail(`column ${name} of ${t.name} is indexed and cannot be changed`);
    if (at === t.alias) {
      if (value !== c.rowid) fail(`the rowid of ${t.name} cannot be changed`);
      continue;
    }
    cols ??= splitRecord(row.payload);
    while (cols.length <= at) cols.push(encodeValue(null));
    cols[at] = encodeValue(value);
    row.values[at] = value;
  }
  if (cols) row.payload = buildRecord(cols);
}

/** A new row: its record, and what it should read back as. A rowid or a key that a row of the
 * table already has is refused, as is a key that is not text (the index writer orders text only). */
function newRow(t: TableInfo, rows: Planned[], ins: RowInsert): Planned {
  if (!Number.isSafeInteger(ins.rowid) || ins.rowid < 1) fail(`a new row of ${t.name} needs a rowid of 1 or more`);
  if (rows.some((r) => r.rowid === ins.rowid)) fail(`table ${t.name} already has row ${ins.rowid}`);
  const values: SqlValue[] = t.columns.map(() => null);
  for (const [name, value] of Object.entries(ins.values)) {
    const at = columnIndex(t, name);
    if (at === t.alias) {
      if (value !== ins.rowid) fail(`the rowid of ${t.name} cannot differ from the new row's`);
      continue;
    }
    values[at] = value;
  }
  for (const i of t.indexes) {
    const key = values[i.keyColumn];
    if (key !== null && typeof key !== "string") fail(`the key ${t.columns[i.keyColumn]} of ${t.name} must be text`);
    if (key !== null && rows.some((r) => sameValue(r.values[i.keyColumn], key))) fail(`table ${t.name} already has a row with ${t.columns[i.keyColumn]} ${JSON.stringify(key)}`);
  }
  const payload = buildRecord(values.map((v) => encodeValue(v)));
  if (t.alias >= 0) values[t.alias] = ins.rowid;
  return { rowid: ins.rowid, payload, values };
}

/**
 * Edits the schema's tables in place and returns, per table, every surviving row as it should
 * read back, in rowid order. Anything naming a missing table, rowid or column throws.
 */
export function applyEdits(schema: Schema, decoder: TextDecoder, changes: RowChange[], deletes: RowDelete[], inserts: RowInsert[] = []): Map<string, Planned[]> {
  const planned = new Map<string, Planned[]>();
  for (const t of schema.tables.values()) planned.set(t.name, t.rows.map((r) => decodeRow(t, r, decoder)));
  const tableOf = (name: string): TableInfo => schema.tables.get(name) ?? fail(`no table ${name}`);
  for (const c of changes) {
    const t = tableOf(c.table);
    const row = planned.get(t.name)!.find((r) => r.rowid === c.rowid);
    if (!row) fail(`table ${t.name} has no row ${c.rowid}`);
    applyChange(t, row, c);
  }
  for (const d of deletes) {
    const t = tableOf(d.table);
    const at = columnIndex(t, d.where.column);
    if (d.where.equals === null) fail("a delete that compares with NULL");
    planned.set(t.name, planned.get(t.name)!.filter((r) => !sameValue(r.values[at], d.where.equals)));
  }
  for (const ins of inserts) {
    const t = tableOf(ins.table);
    const rows = planned.get(t.name)!;
    rows.push(newRow(t, rows, ins));
  }
  for (const rows of planned.values()) rows.sort((a, b) => a.rowid - b.rowid);
  for (const t of schema.tables.values()) t.rows = planned.get(t.name)!.map(({ rowid, payload }) => ({ rowid, payload }));
  return planned;
}

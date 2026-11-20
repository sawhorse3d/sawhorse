// Reads a file's header and schema for the writer and refuses everything the writer cannot
// rebuild exactly: a header with reserved bytes, UTF-16, WAL or auto-vacuum; any schema object
// that is not a plain table or an automatic index on a TEXT column; WITHOUT ROWID and virtual
// tables; generated columns. Whatever passes can be rewritten page for page.
import { autoindexKeys } from "./sqlite-autoindex";
import { fail, parseColumns, record } from "./sqlite-record";
import type { RawDb, RawRow } from "./sqlite-raw";

export interface IndexInfo { name: string; keyColumn: number }
export interface TableInfo {
  name: string;
  sql: string;
  columns: string[];
  /** Column holding the rowid (INTEGER PRIMARY KEY), or -1. */
  alias: number;
  rows: RawRow[];
  indexes: IndexInfo[];
}
/** One sqlite_master row; for tables and indexes `rowid` keeps its place in the master b-tree. */
export interface MasterEntry { rowid: number; payload: Uint8Array; type: "table" | "index"; name: string; tblName: string; sql: string | null }
export interface Schema { entries: MasterEntry[]; tables: Map<string, TableInfo> }

/** Throws unless the header describes a plain rollback-journal, UTF-8, unreserved, no-vacuum file. */
export function checkHeader(raw: RawDb): void {
  const h = raw.header;
  const dv = new DataView(h.buffer, h.byteOffset, h.byteLength);
  if (dv.getUint8(18) !== 1 || dv.getUint8(19) !== 1) fail("not a rollback-journal file (WAL or unknown format)");
  if (dv.getUint8(20) !== 0) fail("reserved bytes per page are not supported");
  if (dv.getUint32(56) !== 1) fail("only UTF-8 databases are supported");
  if (dv.getUint32(52) !== 0 || dv.getUint32(64) !== 0) fail("auto-vacuum and incremental vacuum are not supported");
}

function readEntry(row: RawRow, raw: RawDb): MasterEntry & { root: number } {
  const v = record(row.payload, raw.decoder);
  const [type, name, tblName, root, sql] = v;
  if (v.length !== 5 || typeof name !== "string" || typeof tblName !== "string" || typeof root !== "number") fail("an unreadable sqlite_master row");
  if (type !== "table" && type !== "index") fail(`a ${String(type)} in sqlite_master (only tables and automatic indexes are supported)`);
  if (sql !== null && typeof sql !== "string") fail("an unreadable sqlite_master row");
  return { rowid: row.rowid, payload: row.payload, type, name, tblName, sql, root };
}

function checkTableSql(sql: string): void {
  if (!/^\s*CREATE\s+TABLE\b/i.test(sql)) fail("a virtual or unreadable table definition");
  if (/WITHOUT\s+ROWID/i.test(sql)) fail("a WITHOUT ROWID table");
  if (/\bSTRICT\s*$/i.test(sql)) fail("a STRICT table");
  if (/\bGENERATED\b|\bAS\s*\(/i.test(sql)) fail("a table with generated columns");
}

/** The schema and every table's rows; throws on anything the writer would have to guess at. */
export function readSchema(raw: RawDb): Schema {
  checkHeader(raw);
  const entries: MasterEntry[] = [];
  const tables = new Map<string, TableInfo>();
  const pending: MasterEntry[] = [];
  for (const row of raw.tableRows(1)) {
    const e = readEntry(row, raw);
    entries.push(e);
    if (e.type === "index") {
      pending.push(e);
      continue;
    }
    if (typeof e.sql !== "string" || e.tblName !== e.name || e.root < 2 || tables.has(e.name)) fail(`an unsupported table entry ${e.name}`);
    checkTableSql(e.sql);
    const { names, alias } = parseColumns(e.sql);
    tables.set(e.name, { name: e.name, sql: e.sql, columns: names, alias, rows: raw.tableRows(e.root), indexes: [] });
  }
  for (const e of pending) attachIndex(e, tables);
  for (const t of tables.values()) {
    if (autoindexKeys(t.sql).length !== t.indexes.length) fail(`table ${t.name} has a constraint without its automatic index`);
  }
  return { entries, tables };
}

/** Matches an index entry to its table's n-th key constraint; user-made indexes are refused. */
function attachIndex(e: MasterEntry, tables: Map<string, TableInfo>): void {
  const t = tables.get(e.tblName);
  if (e.sql !== null || !t) fail(`index ${e.name} is not an automatic index of a table`);
  const keys = autoindexKeys(t.sql);
  const n = t.indexes.length + 1;
  if (e.name !== `sqlite_autoindex_${t.name}_${n}` || n > keys.length) fail(`index ${e.name} is out of order or unexpected`);
  t.indexes.push({ name: e.name, keyColumn: keys[n - 1] });
}

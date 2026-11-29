// Rewrites a SQLite file with a few rows changed, deleted or added, built for one job: editing a
// Carbide Create project. It reads every table, applies the edits, and writes the whole file again
// compactly (no free pages), copying each untouched record byte for byte. It fails closed: any
// file feature it does not fully handle throws SqliteError, and the new file is re-read and
// compared with what was intended before it is returned.
// Format: https://www.sqlite.org/fileformat2.html
import { applyEdits, type RowChange, type RowDelete, type RowInsert } from "./sqlite-changes";
import { buildRecord, splitRecord, encodeValue } from "./sqlite-encode";
import { indexEntries } from "./sqlite-index-keys";
import { buildIndexTree } from "./sqlite-index-tree";
import { PageSink, writePage, TABLE_LEAF } from "./sqlite-pages";
import { openRaw, type RawDb } from "./sqlite-raw";
import { SqliteError } from "./sqlite-record";
import { readSchema, type Schema } from "./sqlite-schema";
import { buildTableTree, tableLeafCell } from "./sqlite-table-tree";
import { verifyOutput } from "./sqlite-verify";

export { SqliteError, type RowChange, type RowDelete, type RowInsert };

/** Builds every table and index tree (page 2 upward); returns each object's root page. */
function writeTrees(sink: PageSink, schema: Schema): Map<string, number> {
  const roots = new Map<string, number>();
  for (const e of schema.entries) {
    const t = schema.tables.get(e.tblName)!;
    if (e.type === "table") roots.set(e.name, buildTableTree(sink, t.rows));
    else roots.set(e.name, buildIndexTree(sink, indexEntries(t.rows, t.indexes.find((i) => i.name === e.name)!.keyColumn)));
  }
  return roots;
}

/** Page 1: the header and sqlite_master, each row's record kept except its root page number. */
function writeMaster(sink: PageSink, raw: RawDb, schema: Schema, roots: Map<string, number>): void {
  const cells = schema.entries.map((e) => {
    const cols = splitRecord(e.payload);
    cols[3] = encodeValue(roots.get(e.name)!);
    return tableLeafCell(sink, { rowid: e.rowid, payload: buildRecord(cols) });
  });
  writePage(sink, 1, TABLE_LEAF, cells);
  const header = raw.header.slice();
  const dv = new DataView(header.buffer);
  const counter = (dv.getUint32(24) + 1) >>> 0;
  dv.setUint32(24, counter);
  dv.setUint32(28, sink.pages.length);
  dv.setUint32(32, 0);
  dv.setUint32(36, 0);
  dv.setUint32(92, counter);
  sink.pages[0].set(header);
}

/**
 * A new database file: the same schema and rows, with these changes made, these rows deleted and
 * these rows added. Throws SqliteError on anything it does not handle, and returns nothing in that case.
 */
export function rewriteSqlite(file: Uint8Array, changes: RowChange[], deletes: RowDelete[], inserts: RowInsert[] = []): Uint8Array {
  const raw = openRaw(file);
  const schema = readSchema(raw);
  const planned = applyEdits(schema, raw.decoder, changes, deletes, inserts);
  const sink = new PageSink(raw.pageSize, raw.usable);
  const roots = writeTrees(sink, schema);
  writeMaster(sink, raw, schema, roots);
  const out = new Uint8Array(sink.pages.length * raw.pageSize);
  sink.pages.forEach((p, i) => out.set(p, i * raw.pageSize));
  verifyOutput(out, schema, planned);
  return out;
}

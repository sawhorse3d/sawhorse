// Builds the sorted entries of an automatic index: for every table row, a record of (key
// column, rowid), ordered like SQLite's BINARY collation: NULL, then text by its UTF-8 bytes,
// then blobs by their bytes, ties by rowid. The key's bytes are copied from the row's record,
// never re-encoded. Keys that are numbers are refused (a TEXT column holds none).
import { buildRecord, encodeValue, splitRecord, type Column } from "./sqlite-encode";
import { fail } from "./sqlite-record";
import type { RawRow } from "./sqlite-raw";

interface Keyed { rank: number; key: Column; rowid: number }

function rankOf(key: Column): number {
  if (key.type === 0) return 0;
  if (key.type >= 12) return key.type % 2 === 1 ? 1 : 2; // odd: text, even: blob
  return fail("an indexed value that is a number");
}

function compareBytes(a: Uint8Array, b: Uint8Array): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
}

function compareKeyed(a: Keyed, b: Keyed): number {
  return a.rank - b.rank || compareBytes(a.key.body, b.key.body) || a.rowid - b.rowid;
}

/** Index entry records for these rows, sorted, keyed on the column at `keyColumn`. */
export function indexEntries(rows: RawRow[], keyColumn: number): Uint8Array[] {
  const keyed: Keyed[] = rows.map((row) => {
    const key = splitRecord(row.payload)[keyColumn] ?? { type: 0, body: new Uint8Array(0) };
    return { rank: rankOf(key), key, rowid: row.rowid };
  });
  keyed.sort(compareKeyed);
  return keyed.map((k) => buildRecord([k.key, encodeValue(k.rowid)]));
}

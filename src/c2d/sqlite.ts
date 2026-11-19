// A small read-only SQLite 3 reader, enough for a Carbide Create file: the header's page size,
// sqlite_master on page 1, table b-trees (interior and leaf pages), records (serial types,
// varints) and overflow pages. It reads nothing else (no indexes, no WAL, no WITHOUT ROWID) and
// throws SqliteError on anything it does not understand, so a caller fails closed.
// Format: https://www.sqlite.org/fileformat2.html
import { fail, parseColumns, record, varint, SqliteError, type SqlValue } from "./sqlite-record";

export { SqliteError, type SqlValue };

export interface SqlRow { rowid: number; values: SqlValue[] }
export interface SqliteDb {
  /** Declared column names of a table (null: no such table). */
  columns(table: string): string[] | null;
  /** Every row of a table in rowid order; an INTEGER PRIMARY KEY column holds the rowid. */
  rows(table: string): SqlRow[];
}

const MAGIC = "SQLite format 3\0";

export function openSqlite(bytes: Uint8Array): SqliteDb {
  if (bytes.length < 512 || new TextDecoder("latin1").decode(bytes.subarray(0, 16)) !== MAGIC) fail("not a SQLite 3 file");
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const raw = dv.getUint16(16);
  const pageSize = raw === 1 ? 65536 : raw;
  if (pageSize < 512 || pageSize > 65536 || (pageSize & (pageSize - 1)) !== 0) fail("bad page size");
  if (dv.getUint8(18) === 2 || dv.getUint8(19) === 2) fail("a WAL-mode file (its newest pages may be elsewhere)");
  const usable = pageSize - dv.getUint8(20);
  if (usable < 480) fail("bad reserved space");
  const encoding = dv.getUint32(56);
  if (encoding > 3) fail("unknown text encoding");
  const decoder = new TextDecoder(encoding === 2 ? "utf-16le" : encoding === 3 ? "utf-16be" : "utf-8", { fatal: true });
  const pageCount = Math.floor(bytes.length / pageSize);
  const page = (n: number): number => {
    if (!Number.isInteger(n) || n < 1 || n > pageCount) fail(`page ${n} is outside the file`);
    return (n - 1) * pageSize;
  };

  /** The whole payload of a cell: its local part, then the overflow chain. */
  function payload(total: number, local: number, at: number, leafX: number): Uint8Array {
    if (total <= leafX) return bytes.subarray(at, at + total);
    const out = new Uint8Array(total);
    out.set(bytes.subarray(at, at + local));
    let filled = local;
    let next = dv.getUint32(at + local);
    for (let hops = 0; filled < total; hops++) {
      if (next === 0 || hops > pageCount) fail("overflow chain ends early");
      const p = page(next);
      const take = Math.min(usable - 4, total - filled);
      out.set(bytes.subarray(p + 4, p + 4 + take), filled);
      filled += take;
      next = dv.getUint32(p);
    }
    return out;
  }

  /** The rows under a table b-tree page, in rowid order. */
  function walk(n: number, into: SqlRow[], seen: Set<number>): void {
    if (seen.has(n)) fail("a b-tree page is reached twice");
    seen.add(n);
    const base = page(n);
    const h = n === 1 ? base + 100 : base;
    const kind = dv.getUint8(h);
    const cells = dv.getUint16(h + 3);
    if (kind !== 0x0d && kind !== 0x05) fail("a table b-tree page of unknown kind");
    const ptrs = h + (kind === 0x05 ? 12 : 8);
    if (ptrs + cells * 2 > base + usable) fail("cell pointers run past the page");
    if (kind === 0x05) {
      for (let i = 0; i < cells; i++) walk(dv.getUint32(base + dv.getUint16(ptrs + i * 2)), into, seen);
      walk(dv.getUint32(h + 8), into, seen);
      return;
    }
    const maxLocal = usable - 35;
    const minLocal = Math.floor(((usable - 12) * 32) / 255) - 23;
    for (let i = 0; i < cells; i++) {
      let at = base + dv.getUint16(ptrs + i * 2);
      const [total, a] = varint(bytes, at);
      const [rowid, b] = varint(bytes, at + a);
      at += a + b;
      let local = total;
      if (total > maxLocal) {
        const k = minLocal + ((total - minLocal) % (usable - 4));
        local = k <= maxLocal ? k : minLocal;
      }
      if (at + local > base + usable) fail("a cell runs past its page");
      into.push({ rowid, values: record(payload(total, local, at, maxLocal), decoder) });
    }
  }

  const master = new Map<string, { root: number; sql: string }>();
  const first: SqlRow[] = [];
  walk(1, first, new Set());
  for (const r of first) {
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
      const rows: SqlRow[] = [];
      walk(m.root, rows, new Set());
      for (const r of rows) {
        if (alias >= 0 && r.values[alias] == null) r.values[alias] = r.rowid;
        while (r.values.length < names.length) r.values.push(null);
      }
      return rows;
    },
  };
}

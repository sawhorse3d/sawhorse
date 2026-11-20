// The page-level half of the SQLite reader: the file header, and every row of a table b-tree as
// its whole record bytes (overflow pages joined) so a caller can copy a record untouched.
// It reads table b-trees only (no indexes, no WAL, no WITHOUT ROWID) and throws SqliteError
// on anything it does not understand. Format: https://www.sqlite.org/fileformat2.html
import { fail, varint } from "./sqlite-record";

/** One table row as stored: its rowid and the full record (header and values) as bytes. */
export interface RawRow { rowid: number; payload: Uint8Array }

export interface RawDb {
  /** A copy of the first 100 bytes of the file. */
  header: Uint8Array;
  pageSize: number;
  /** Page size minus the reserved bytes at the end of every page. */
  usable: number;
  /** Text encoding as the header names it: 1 UTF-8, 2 UTF-16le, 3 UTF-16be (0 is read as UTF-8). */
  encoding: number;
  decoder: TextDecoder;
  /** Every row of the table b-tree rooted at this page (1 is sqlite_master), in rowid order. */
  tableRows(root: number): RawRow[];
}

const MAGIC = "SQLite format 3\0";

/** Opens the file's header and exposes its table b-trees as raw rows. */
export function openRaw(bytes: Uint8Array): RawDb {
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
    if (total <= leafX) return bytes.slice(at, at + total);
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
  function walk(n: number, into: RawRow[], seen: Set<number>): void {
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
      into.push({ rowid, payload: payload(total, local, at, maxLocal) });
    }
  }

  return {
    header: bytes.slice(0, 100),
    pageSize,
    usable,
    encoding,
    decoder,
    tableRows(root) {
      const rows: RawRow[] = [];
      walk(root, rows, new Set());
      return rows;
    },
  };
}

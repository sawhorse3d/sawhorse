// A small read-only SQLite 3 reader, enough for a Carbide Create file: the header's page size,
// sqlite_master on page 1, table b-trees (interior and leaf pages), records (serial types,
// varints) and overflow pages. It reads nothing else (no indexes, no WAL, no WITHOUT ROWID) and
// throws SqliteError on anything it does not understand, so a caller fails closed.
// Format: https://www.sqlite.org/fileformat2.html

export type SqlValue = null | number | string | Uint8Array;
export interface SqlRow { rowid: number; values: SqlValue[] }
export class SqliteError extends Error {}

export interface SqliteDb {
  /** Declared column names of a table (null: no such table). */
  columns(table: string): string[] | null;
  /** Every row of a table in rowid order; an INTEGER PRIMARY KEY column holds the rowid. */
  rows(table: string): SqlRow[];
}

const MAGIC = "SQLite format 3\0";

function fail(why: string): never {
  throw new SqliteError(why);
}

/** A varint at `at`: its value and its length (1 to 9 bytes). */
function varint(b: Uint8Array, at: number): [number, number] {
  let v = 0;
  for (let i = 0; i < 8; i++) {
    const c = b[at + i];
    if (c === undefined) fail("truncated varint");
    v = v * 128 + (c & 0x7f);
    if (c < 0x80) return [v, i + 1];
  }
  const c = b[at + 8];
  if (c === undefined) fail("truncated varint");
  return [v * 256 + c, 9];
}

/** The column names of a CREATE TABLE and the index of its rowid alias (-1: none). */
export function parseColumns(sql: string): { names: string[]; alias: number } {
  const s = sql.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  const open = s.indexOf("(");
  const close = s.lastIndexOf(")");
  if (open < 0 || close < open) fail("unreadable table definition");
  const defs: string[] = [];
  let depth = 0;
  let from = open + 1;
  for (let i = from; i <= close; i++) {
    const ch = s[i];
    if (ch === "(") depth++;
    else if (ch === ")" && depth > 0) depth--;
    else if ((ch === "," && depth === 0) || i === close) {
      defs.push(s.slice(from, i).trim());
      from = i + 1;
    }
  }
  const names: string[] = [];
  let alias = -1;
  for (const d of defs) {
    if (/^(?:PRIMARY|UNIQUE|CHECK|FOREIGN|CONSTRAINT)\b/i.test(d)) continue;
    const m = /^(?:"([^"]+)"|\[([^\]]+)\]|`([^`]+)`|(\S+))/.exec(d);
    if (!m) fail("unreadable column definition");
    if (/\bINTEGER\s+PRIMARY\s+KEY\b/i.test(d)) alias = names.length;
    names.push(m[1] ?? m[2] ?? m[3] ?? m[4]);
  }
  return { names, alias };
}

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

  function record(buf: Uint8Array): SqlValue[] {
    const [hlen, hn] = varint(buf, 0);
    const types: number[] = [];
    for (let i = hn; i < hlen; ) {
      const [t, n] = varint(buf, i);
      types.push(t);
      i += n;
    }
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const out: SqlValue[] = [];
    let at = hlen;
    const need = (n: number) => {
      if (at + n > buf.length) fail("record runs past its payload");
    };
    const int = (n: number): number => {
      need(n);
      let v = view.getInt8(at);
      for (let i = 1; i < n; i++) v = v * 256 + view.getUint8(at + i);
      return v;
    };
    for (const t of types) {
      if (t === 0) out.push(null);
      else if (t >= 1 && t <= 6) {
        const n = [0, 1, 2, 3, 4, 6, 8][t];
        out.push(int(n));
        at += n;
      } else if (t === 7) {
        need(8);
        out.push(view.getFloat64(at));
        at += 8;
      } else if (t === 8 || t === 9) out.push(t - 8);
      else if (t >= 12) {
        const n = t % 2 === 0 ? (t - 12) / 2 : (t - 13) / 2;
        need(n);
        const body = buf.subarray(at, at + n);
        out.push(t % 2 === 0 ? body.slice() : decoder.decode(body));
        at += n;
      } else fail("reserved serial type");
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
      into.push({ rowid, values: record(payload(total, local, at, maxLocal)) });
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

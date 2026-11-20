// Pieces of the SQLite reader that look at bytes, not pages: varints, a record's values
// (serial types) and the columns a CREATE TABLE declares. Nothing here reads past its buffer.
export type SqlValue = null | number | string | Uint8Array;
export class SqliteError extends Error {}

export function fail(why: string): never {
  throw new SqliteError(why);
}

/** A varint at `at`: its value and its length (1 to 9 bytes). */
export function varint(b: Uint8Array, at: number): [number, number] {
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

/** The comma-separated definitions inside a CREATE TABLE's outer parentheses, comments removed. */
export function tableDefinitions(sql: string): string[] {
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
  return defs;
}

/** The column names of a CREATE TABLE and the index of its rowid alias (-1: none). */
export function parseColumns(sql: string): { names: string[]; alias: number } {
  const defs = tableDefinitions(sql);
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


export function record(buf: Uint8Array, decoder: TextDecoder): SqlValue[] {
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

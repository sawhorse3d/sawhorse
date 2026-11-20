// The byte-writing half of the SQLite writer: varints, one value as a serial type and body, and
// whole records. splitRecord goes the other way without decoding values, so an untouched column
// can be copied byte for byte. Numbers beyond 2^53 are refused, never rounded.
import { fail, varint } from "./sqlite-record";

/** One record column as stored: its serial type and the bytes of its body. */
export interface Column { type: number; body: Uint8Array }

/** A non-negative integer (below 2^53) as a SQLite varint. */
export function putVarint(v: number): number[] {
  if (!Number.isSafeInteger(v) || v < 0) fail("a varint out of range");
  const out = [v % 128];
  for (let rest = Math.floor(v / 128); rest > 0; rest = Math.floor(rest / 128)) out.unshift(128 + (rest % 128));
  return out;
}

const INT_BYTES = [1, 2, 3, 4, 6, 8];

/** The body length a serial type claims. */
export function serialSize(type: number): number {
  if (type === 0 || type === 8 || type === 9) return 0;
  if (type >= 1 && type <= 6) return INT_BYTES[type - 1];
  if (type === 7) return 8;
  if (type >= 12) return type % 2 === 0 ? (type - 12) / 2 : (type - 13) / 2;
  return fail("a reserved serial type");
}

/** The smallest two's-complement big-endian body for an integer, with its serial type. */
function integerColumn(v: number): Column {
  if (!Number.isSafeInteger(v)) fail("an integer beyond 2^53 cannot be written exactly");
  if (v === 0 || v === 1) return { type: 8 + v, body: new Uint8Array(0) };
  const big = BigInt(v);
  for (let t = 1; t <= 6; t++) {
    const bits = BigInt(INT_BYTES[t - 1] * 8 - 1);
    if (big >= -(1n << bits) && big < 1n << bits) return { type: t, body: bigEndian(big, INT_BYTES[t - 1]) };
  }
  return fail("an integer out of range");
}

function bigEndian(v: bigint, size: number): Uint8Array {
  const out = new Uint8Array(size);
  let rest = BigInt.asUintN(size * 8, v);
  for (let i = size - 1; i >= 0; i--, rest >>= 8n) out[i] = Number(rest & 0xffn);
  return out;
}

/** One SQL value as a record column. Integer-valued numbers take the smallest integer type. */
export function encodeValue(v: null | number | string | Uint8Array): Column {
  if (v === null) return { type: 0, body: new Uint8Array(0) };
  if (typeof v === "number") {
    if (Number.isInteger(v)) return integerColumn(v);
    if (!Number.isFinite(v)) fail("NaN and infinity cannot be stored");
    const body = new Uint8Array(8);
    new DataView(body.buffer).setFloat64(0, v);
    return { type: 7, body };
  }
  if (typeof v === "string") {
    const body = new TextEncoder().encode(v);
    if (new TextDecoder("utf-8", { ignoreBOM: true }).decode(body) !== v) fail("text with an unpaired surrogate cannot be stored as UTF-8");
    return { type: 13 + 2 * body.length, body };
  }
  if (v instanceof Uint8Array) return { type: 12 + 2 * v.length, body: v };
  return fail("a value that is not null, a number, text or a blob");
}

/** A record: the header (its own length, then each serial type) followed by the bodies. */
export function buildRecord(cols: Column[]): Uint8Array {
  const types = cols.flatMap((c) => putVarint(c.type));
  let lenBytes = 1;
  while (putVarint(types.length + lenBytes).length !== lenBytes) lenBytes++;
  const header = [...putVarint(types.length + lenBytes), ...types];
  const out = new Uint8Array(header.length + cols.reduce((n, c) => n + c.body.length, 0));
  out.set(header);
  let at = header.length;
  for (const c of cols) {
    out.set(c.body, at);
    at += c.body.length;
  }
  return out;
}

/** A record's columns, undecoded. The bytes must be exactly the header plus the bodies it names. */
export function splitRecord(payload: Uint8Array): Column[] {
  const [hlen, hn] = varint(payload, 0);
  if (hlen > payload.length) fail("record header runs past its payload");
  const types: number[] = [];
  for (let i = hn; i < hlen; ) {
    const [t, n] = varint(payload, i);
    types.push(t);
    i += n;
  }
  let at = hlen;
  const cols = types.map((type) => {
    const size = serialSize(type);
    if (at + size > payload.length) fail("record runs past its payload");
    at += size;
    return { type, body: payload.subarray(at - size, at) };
  });
  if (at !== payload.length) fail("record has bytes beyond its last column");
  return cols;
}

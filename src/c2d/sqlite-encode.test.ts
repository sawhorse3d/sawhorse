import { describe, expect, it } from "vitest";
import { buildRecord, encodeValue, putVarint, splitRecord } from "./sqlite-encode";
import { record, SqliteError, varint } from "./sqlite-record";

const utf8 = new TextDecoder();

describe("putVarint", () => {
  it("matches the reader for every length up to 8 bytes", () => {
    for (const v of [0, 1, 127, 128, 16383, 16384, 2 ** 21, 2 ** 28, 2 ** 35, 2 ** 42, 2 ** 49, 2 ** 53 - 1]) {
      const bytes = Uint8Array.from(putVarint(v));
      expect(varint(bytes, 0)).toEqual([v, bytes.length]);
    }
    expect(putVarint(127)).toEqual([127]);
    expect(putVarint(128)).toEqual([0x81, 0x00]);
  });
  it("refuses negatives and non-integers", () => {
    expect(() => putVarint(-1)).toThrow(SqliteError);
    expect(() => putVarint(1.5)).toThrow(SqliteError);
  });
});

describe("encodeValue", () => {
  it("uses the smallest integer serial type at every width boundary", () => {
    const cases: [number, number][] = [[0, 8], [1, 9], [2, 1], [127, 1], [128, 2], [-128, 1], [-129, 2], [32767, 2], [32768, 3], [-32769, 3], [2 ** 23 - 1, 3], [2 ** 23, 4], [2 ** 31 - 1, 4], [2 ** 31, 5], [2 ** 47 - 1, 5], [2 ** 47, 6], [-(2 ** 47) - 1, 6], [2 ** 53 - 1, 6], [-1, 1]];
    for (const [v, type] of cases) {
      const c = encodeValue(v);
      expect(c.type, String(v)).toBe(type);
      expect(record(buildRecord([c]), utf8), String(v)).toEqual([v]);
    }
  });
  it("floats, text, blobs and NULL", () => {
    expect(record(buildRecord([encodeValue(1.5), encodeValue("é日😀"), encodeValue(Uint8Array.of(1, 2)), encodeValue(null), encodeValue("")]), utf8)).toEqual([1.5, "é日😀", Uint8Array.of(1, 2), null, ""]);
    expect(encodeValue("é").type).toBe(13 + 2 * 2);
    expect(encodeValue(new Uint8Array(0)).type).toBe(12);
  });
  it("refuses what it cannot store exactly", () => {
    for (const bad of [2 ** 53, NaN, -Infinity, "\ud800", undefined as never]) expect(() => encodeValue(bad)).toThrow(SqliteError);
  });
  it("keeps a leading BOM in text", () => {
    expect(encodeValue("﻿x").body.length).toBe(4);
  });
});

describe("buildRecord and splitRecord", () => {
  it("a header over 127 bytes gets a two-byte length", () => {
    const cols = Array.from({ length: 130 }, (_, i) => encodeValue(i % 2 ? "ab" : i));
    const rec = buildRecord(cols);
    expect(rec[0]).toBe(0x81);
    expect(record(rec, utf8)).toEqual(cols.map((_, i) => (i % 2 ? "ab" : i)));
  });
  it("splits a record without changing its columns, and rebuilds the same bytes", () => {
    const rec = buildRecord([encodeValue(300), encodeValue("hi"), encodeValue(null), encodeValue(0.25)]);
    expect(splitRecord(rec).map((c) => c.type)).toEqual([2, 17, 0, 7]);
    expect(buildRecord(splitRecord(rec))).toEqual(rec);
  });
  it("refuses a record with missing or extra bytes", () => {
    const rec = buildRecord([encodeValue("hello")]);
    expect(() => splitRecord(rec.slice(0, rec.length - 1))).toThrow(SqliteError);
    expect(() => splitRecord(Uint8Array.of(...rec, 0))).toThrow(SqliteError);
  });
});

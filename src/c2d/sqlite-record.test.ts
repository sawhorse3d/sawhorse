import { describe, expect, it } from "vitest";
import { parseColumns, record, SqliteError, varint } from "./sqlite-record";

const utf8 = new TextDecoder();

describe("varint", () => {
  it("reads 1 to 9 bytes, the ninth carrying 8 bits", () => {
    expect(varint(Uint8Array.of(0x7f), 0)).toEqual([127, 1]);
    expect(varint(Uint8Array.of(0x81, 0x00), 0)).toEqual([128, 2]);
    expect(varint(Uint8Array.of(9, 0x82, 0x2c), 1)).toEqual([300, 2]);
    expect(varint(Uint8Array.of(0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff), 0)[1]).toBe(9);
    expect(() => varint(Uint8Array.of(0x81), 0)).toThrow(SqliteError);
  });
});

describe("record", () => {
  it("NULL, 0 and 1 take no body", () => {
    expect(record(Uint8Array.of(4, 0, 8, 9), utf8)).toEqual([null, 0, 1]);
  });
  it("integers of 1, 2, 3 and 4 bytes, negative and positive", () => {
    expect(record(Uint8Array.of(5, 1, 2, 3, 4, 0xff, 0xff, 0xfe, 0xff, 0xff, 0xff, 0, 0, 1, 0x2c), utf8)).toEqual([-1, -2, -1, 300]);
  });
  it("a float, text and a blob", () => {
    const f = new Uint8Array(new Float64Array([1.5]).buffer).reverse();
    expect(record(Uint8Array.of(4, 7, 17, 16, ...f, 0x68, 0x69, 1, 2), utf8)).toEqual([1.5, "hi", Uint8Array.of(1, 2)]);
  });
  it("a value that runs past the payload, or a reserved type, throws", () => {
    expect(() => record(Uint8Array.of(2, 4, 1, 2), utf8)).toThrow(SqliteError);
    expect(() => record(Uint8Array.of(2, 10), utf8)).toThrow(SqliteError);
  });
});

describe("parseColumns", () => {
  it("reads names around comments, constraints and nested parentheses, and finds the rowid alias", () => {
    expect(parseColumns('CREATE TABLE t(\n a INTEGER PRIMARY KEY AUTOINCREMENT, -- x, (y)\n "b c" TEXT DEFAULT (1,2), /* z, */ d, PRIMARY KEY(a, d))')).toEqual({ names: ["a", "b c", "d"], alias: 0 });
    expect(parseColumns("CREATE TABLE t(k TEXT PRIMARY KEY, v)").alias).toBe(-1);
  });
});

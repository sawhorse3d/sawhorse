import { describe, expect, it } from "vitest";
import { compactJson } from "./json";

describe("compactJson", () => {
  it("is plain JSON that parses back to the same value", () => {
    const v = { a: 1, b: [1, 2, 3], c: { d: "x", e: [] , f: {} }, g: [{ h: null }, "s"], i: true };
    expect(JSON.parse(compactJson(v))).toEqual(v);
  });

  it("indents by 2 spaces, keeps key order and puts short number lists on one line", () => {
    expect(compactJson({ z: [0.5, 1, 2], a: { n: 1 } })).toBe('{\n  "z": [0.5, 1, 2],\n  "a": {\n    "n": 1\n  }\n}');
  });

  it("puts strings and long lists one to a line, drops undefined, writes -0 as 0 and NaN as null", () => {
    expect(compactJson({ s: ["a", "b"], u: undefined, n: -0, x: NaN })).toBe('{\n  "s": [\n    "a",\n    "b"\n  ],\n  "n": 0,\n  "x": null\n}');
    const long = compactJson({ l: [1, 2, 3, 4, 5, 6, 7, 8, 9] });
    expect(long.split("\n").length).toBeGreaterThan(9);
  });

  it("keeps full precision", () => {
    expect(JSON.parse(compactJson([0.018256249999999998])) [0]).toBe(0.018256249999999998);
  });
});

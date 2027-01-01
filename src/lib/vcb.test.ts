import { describe, expect, it } from "vitest";
import { notHere, parseSizes, parseVcb } from "./vcb";
import { M_PER_FT, M_PER_IN, type UnitSystem } from "./units";

const len = (t: string, u: UnitSystem = "frac-in") => {
  const r = parseVcb(t, u);
  if (!r.ok || r.value.kind !== "length") throw new Error(`${t}: ${JSON.stringify(r)}`);
  return r.value.m;
};

describe("Value Control Box grammar", () => {
  it("reads the woodworker's lengths exactly", () => {
    expect(len("3/4")).toBeCloseTo(0.75 * M_PER_IN, 15);
    expect(len("1 1/2")).toBeCloseTo(1.5 * M_PER_IN, 15);
    expect(len("1-1/2")).toBeCloseTo(1.5 * M_PER_IN, 15);
    expect(len("1'6\"")).toBeCloseTo(M_PER_FT + 6 * M_PER_IN, 15);
    expect(len("1' 6 1/2\"")).toBeCloseTo(M_PER_FT + 6.5 * M_PER_IN, 15);
    expect(len("18\"")).toBeCloseTo(18 * M_PER_IN, 15);
    expect(len("457mm")).toBeCloseTo(0.457, 15);
    expect(len("45.7cm")).toBeCloseTo(0.457, 15);
    expect(len("11 1/4")).toBeCloseTo(11.25 * M_PER_IN, 15);
    expect(len("-3/8")).toBeCloseTo(-0.375 * M_PER_IN, 15);
    // A bare number follows the display units.
    expect(len("457", "mm")).toBeCloseTo(0.457, 15);
  });

  it("reads two lengths, counts, radii and angles", () => {
    expect(parseVcb("24,12", "frac-in")).toEqual({ ok: true, value: { kind: "lengths", m: [24 * M_PER_IN, 12 * M_PER_IN] } });
    const mm = parseVcb("600mm; 300mm", "frac-in");
    expect(mm.ok && mm.value.kind === "lengths" && mm.value.m.map((x) => Math.round(x * 1000))).toEqual([600, 300]);
    expect(parseVcb("48s", "frac-in")).toEqual({ ok: true, value: { kind: "count", n: 48 } });
    expect(parseVcb("6S", "frac-in")).toEqual({ ok: true, value: { kind: "count", n: 6 } });
    const r = parseVcb("12r", "frac-in");
    expect(r.ok && r.value.kind === "radius" && r.value.m).toBeCloseTo(12 * M_PER_IN, 15);
    expect(parseVcb("30°", "frac-in")).toEqual({ ok: true, value: { kind: "angle", deg: 30 } });
    expect(parseVcb("-15deg", "frac-in")).toEqual({ ok: true, value: { kind: "angle", deg: -15 } });
  });

  it("array syntax belongs to Move and Rotate copies", () => {
    expect(parseVcb("x3", "frac-in")).toEqual({ ok: true, value: { kind: "array", copies: 3 } });
    expect(parseVcb("3x", "frac-in")).toEqual({ ok: true, value: { kind: "array", copies: 3 } });
    expect(parseVcb("*4", "frac-in")).toEqual({ ok: true, value: { kind: "array", copies: 4 } });
    expect(parseVcb("/4", "frac-in")).toEqual({ ok: true, value: { kind: "divide", parts: 4 } });
    const v = parseVcb("x3", "frac-in");
    expect(v.ok && notHere(v.value, "Line", "a length")).toMatch(/follow a copy/);
  });

  it("explains what it cannot read", () => {
    for (const bad of ["", "banana", "3/0", "24,", "x0"]) {
      const r = parseVcb(bad, "frac-in");
      expect(r.ok).toBe(false);
    }
  });
});

describe("a board's sizes (#78)", () => {
  const shown = ["72", "3 1/2", "3/4"];
  const sizes = (text: string) => {
    const r = parseSizes(text, "frac-in", shown);
    return r.ok ? r.sizes.map((m) => (m === null ? null : Math.round((m / 0.0254) * 1e6) / 1e6)) : r.error;
  };
  it("takes them in order; fewer, an empty place and one left as shown stay", () => {
    expect(sizes("60, 2 1/2, 1/2")).toEqual([60, 2.5, 0.5]);
    expect(sizes("60; 2 1/2")).toEqual([60, 2.5]);
    expect(sizes("60")).toEqual([60]);
    expect(sizes(",,1/2")).toEqual([null, null, 0.5]);
    expect(sizes("72, 4, 3/4")).toEqual([null, 4, null]);
    expect(sizes("5', 254mm")).toEqual([60, 10]);
  });
  it("takes an x or a times sign for a comma, as the status line writes them", () => {
    for (const t of ["60 x 2 1/2 x 1/2", "60x2 1/2x1/2", "60X2-1/2 X 1/2", "60 × 2 1/2 × 1/2", "60×2 1/2×1/2 in", "5' x 2 1/2\" x 1/2\"", "5'0\"x2 1/2\"×1/2\"", "60 x 2 1/2, 1/2"]) expect(sizes(t), t).toEqual([60, 2.5, 0.5]);
    expect(sizes("72 × 4 × 3/4")).toEqual([null, 4, null]);
    expect(sizes("5' 6 1/2\" x 4")).toEqual([66.5, 4]);
    expect(sizes("1524mm x 10")).toEqual([60, 10]);
  });
  it("says why for anything else", () => {
    expect(sizes("1,2,3,4")).toBe("Type up to three sizes, like 72, 3 1/2, 3/4.");
    expect(sizes("0")).toBe("A size must be more than zero.");
    expect(sizes("60, -2")).toBe("A size must be more than zero.");
    // An array's form is not a size, and a times sign needs a size on both sides.
    for (const t of ["x3", "3x", "/4"]) expect(sizes(t), t).toBe("Arrays (x3, /4) follow a copy: Move (M) or Rotate (Q) with Ctrl first.");
    expect(sizes("60, x3")).toBe('Missing a value in "60, x3".');
    expect(sizes("60 x 3 x")).toBe('Missing a value in "60 x 3 x".');
    expect(sizes("60 x 3 x 2 x 1")).toBe("Type up to three sizes, like 72, 3 1/2, 3/4.");
    expect(parseSizes("1,2,3", "mm", ["4", "5"])).toEqual({ ok: false, error: "Type up to two sizes, like 24, 12." });
  });
});

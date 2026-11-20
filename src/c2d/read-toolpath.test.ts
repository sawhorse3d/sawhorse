import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { decodeC2d, type C2dToolpath } from "./model";
import { readToolpath } from "./read-toolpath";

const base = { type: "contour", enabled: true, tool: { diameter: 6.35, number: 201, model: "201" }, toolpath_layers: [], elements: [] };
const read = (o: Record<string, unknown>, t: number | null = 19.075) => readToolpath(1, { ...base, ...o }, t) as C2dToolpath;

describe("readToolpath", () => {
  it("the tool's maker is read as text, and is empty when the tool says none", () => {
    expect(read({ tool: { ...base.tool, vendor: "Carbide 3D" } }).toolVendor).toBe("Carbide 3D");
    expect(read({}).toolVendor).toBe("");
    expect(read({ tool: { ...base.tool, vendor: 3 } }).toolVendor).toBe("");
  });
  it("a contour: offset direction, tabs, passes, speeds, tool number", () => {
    const tp = read({ start_depth: "0.000", end_depth: "19.075", stepdown: 1.5, stepover: 3, ofset_dir: 1, ignore_tabs: true, tab_height: 6.35, speeds: { feedrate: 1905, plungerate: 381, rpm: 18000 } });
    expect(tp).toMatchObject({ depth: 19.075, startDepth: 0, offsetDir: 1, flipped: false, ignoreTabs: true, tabHeight: 6.35, breakThrough: null, passDepth: 1.5, stepover: 3, feed: 1905, plunge: 381, rpm: 18000, toolNumber: "201" });
  });
  it("a cutout: depth is cut plus break-through, pass is depth_per_pass, flip is read", () => {
    const tp = read({ type: "cutout", cut_depth: 19.075, break_through: "0.500", depth_per_pass: 2, stepdown: 9, flip_inside_outside: true });
    expect(tp).toMatchObject({ depth: 19.575, breakThrough: 0.5, passDepth: 2, flipped: true, offsetDir: null, ignoreTabs: false });
    expect(read({ type: "cutout", cut_depth: 19.075, break_through: "-3" })).toMatchObject({ depth: 16.075, breakThrough: -3 });
    expect(read({ type: "cutout", cut_depth: 19.075 })).toMatchObject({ depth: 19.075, breakThrough: null });
  });
  it("a cutout whose break-through cannot be read has no depth, not a guessed one", () => {
    expect(read({ type: "cutout", cut_depth: 19.075, break_through: "deep" }).depth).toBeNull();
  });
  it("depths may be sums in the thickness; with no thickness they are null", () => {
    expect(read({ end_depth: "t+0.5", start_depth: "t*0" })).toMatchObject({ depth: 19.575, startDepth: 0 });
    expect(read({ type: "cutout", cut_depth: "t", break_through: "0.5" }).depth).toBeCloseTo(19.575, 9);
    expect(read({ end_depth: "t+0.5" }, null).depth).toBeNull();
    expect(read({ end_depth: "alert(1)" }).depth).toBeNull();
  });
  it("flip and offset direction belong to their own toolpath type; missing fields are null or false", () => {
    expect(read({ flip_inside_outside: true, ofset_dir: 1 }, 19)).toMatchObject({ flipped: false, offsetDir: 1 });
    expect(read({ type: "pocket_toolpath", ofset_dir: 1 }).offsetDir).toBeNull();
    expect(read({})).toMatchObject({ offsetDir: null, ignoreTabs: false, tabHeight: null, passDepth: null, stepover: null, feed: null, plunge: null, rpm: null });
  });
  it("the tool number is the model, else the number, else empty", () => {
    expect(read({ tool: { diameter: 6.35, number: 7, model: "EM-7" } }).toolNumber).toBe("EM-7");
    expect(read({ tool: { diameter: 6.35, number: 7, model: "" } }).toolNumber).toBe("7");
    expect(read({ tool: { diameter: 6.35 } }).toolNumber).toBe("");
  });
  it("a toolpath without a tool or its basics cannot be read", () => {
    expect(typeof readToolpath(1, { ...base, tool: undefined }, 19)).toBe("string");
    expect(typeof readToolpath(1, { ...base, enabled: "yes" }, 19)).toBe("string");
  });
});

describe("decodeC2d on a real file: the new fields", () => {
  const dir = path.resolve(__dirname, "../../tests/fixtures/c2d");
  const load = (n: string) => decodeC2d(new Uint8Array(readFileSync(path.join(dir, n))));
  it("a contour, a cutout, and the tabs of the shapes", () => {
    const half = load("half-inch.c2d");
    expect(half.toolpaths.at(-1)).toMatchObject({ type: "contour", offsetDir: 1, ignoreTabs: false, tabHeight: 1, passDepth: expect.closeTo(1.524, 6), feed: 1905, plunge: 381, rpm: 18000, toolNumber: "201" });
    expect(half.shapes.filter((s) => s.layerName.startsWith("PROFILE")).map((s) => s.tabs)).toEqual([2, 2, 2, 1, 1]);
    const cut = load("test-3-4-01.c2d");
    expect(cut.toolpaths.at(-1)).toMatchObject({ type: "cutout", ignoreTabs: true, flipped: false, breakThrough: 0, tabHeight: 6.35, offsetDir: null });
    expect(cut.shapes.filter((s) => s.layerName.startsWith("PROFILE")).map((s) => s.tabs)).toEqual([0, 0, 0, 0]);
    expect(cut.toolpaths.find((t) => t.type === "pocket_toolpath")).toMatchObject({ stepover: 3.175 });
  });
});

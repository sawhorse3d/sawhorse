import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_OPTIONS, clampThrough, readOptions } from "./options";
import { loadOptions, OPTIONS_KEY, saveOptions } from "./options-store";

describe("check options", () => {
  it("the defaults: parts not said, 0.5 mm through, no chipping", () => {
    expect(DEFAULT_OPTIONS).toEqual({ hold: "unsaid", through: 0.5, chips: false });
  });
  it("anything that is not an object is the defaults", () => {
    for (const v of [undefined, null, 5, "tabs", true]) expect(readOptions(v), String(v)).toEqual(DEFAULT_OPTIONS);
  });
  it("a good value is kept, at the ends of the range too", () => {
    expect(readOptions({ hold: "skin", through: 1.2, chips: true })).toEqual({ hold: "skin", through: 1.2, chips: true });
    expect(readOptions({ through: 0.3 }).through).toBe(0.3);
    expect(readOptions({ through: 3 }).through).toBe(3);
    for (const hold of ["unsaid", "tabs", "skin", "other"]) expect(readOptions({ hold }).hold).toBe(hold);
  });
  it("a field out of range or of the wrong kind is the default's, field by field", () => {
    expect(readOptions({ hold: "glue", through: 0.29, chips: "yes" })).toEqual(DEFAULT_OPTIONS);
    expect(readOptions({ hold: "tabs", through: 3.01, chips: true })).toEqual({ hold: "tabs", through: 0.5, chips: true });
    for (const through of [NaN, Infinity, -1, 0, "1", null]) expect(readOptions({ through }).through, String(through)).toBe(0.5);
  });
  it("partial input fills in the rest", () => {
    expect(readOptions({ chips: true })).toEqual({ hold: "unsaid", through: 0.5, chips: true });
    expect(readOptions({ hold: "other" })).toEqual({ hold: "other", through: 0.5, chips: false });
  });
  it("clampThrough holds a number to 0.3 to 3", () => {
    expect([clampThrough(0), clampThrough(0.7), clampThrough(10)]).toEqual([0.3, 0.7, 3]);
  });
});

describe("check options kept on this device", () => {
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });
  it("nothing kept is the defaults; what is saved comes back", () => {
    expect(loadOptions()).toEqual(DEFAULT_OPTIONS);
    saveOptions({ hold: "tabs", through: 1, chips: true });
    expect(JSON.parse(localStorage.getItem(OPTIONS_KEY)!)).toEqual({ hold: "tabs", through: 1, chips: true });
    expect(loadOptions()).toEqual({ hold: "tabs", through: 1, chips: true });
  });
  it("damaged storage is the defaults, and a bad field is only that field", () => {
    localStorage.setItem(OPTIONS_KEY, "{not json");
    expect(loadOptions()).toEqual(DEFAULT_OPTIONS);
    localStorage.setItem(OPTIONS_KEY, JSON.stringify({ hold: "skin", through: 99 }));
    expect(loadOptions()).toEqual({ hold: "skin", through: 0.5, chips: false });
  });
  it("blocked storage neither throws nor stops the defaults", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(loadOptions()).toEqual(DEFAULT_OPTIONS);
    expect(() => saveOptions({ ...DEFAULT_OPTIONS, chips: true })).not.toThrow();
  });
});

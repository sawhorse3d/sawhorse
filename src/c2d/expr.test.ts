import { describe, expect, it } from "vitest";
import { evalDepth } from "./expr";
import { depthNum } from "./read-util";

const T = 19.075;

describe("evalDepth", () => {
  it("reads numbers, t, + - * /, brackets, a minus in front and spaces", () => {
    expect(evalDepth("t", T)).toBe(T);
    expect(evalDepth("t+0.5", T)).toBeCloseTo(19.575, 9);
    expect(evalDepth(" t * 0.5 ", T)).toBeCloseTo(9.5375, 9);
    expect(evalDepth("t-1", T)).toBeCloseTo(18.075, 9);
    expect(evalDepth("t/2", T)).toBeCloseTo(9.5375, 9);
    expect(evalDepth("(t+1)*2", T)).toBeCloseTo(40.15, 9);
    expect(evalDepth("-t", T)).toBe(-T);
    expect(evalDepth("2--1", T)).toBe(3);
    expect(evalDepth("1+2*3", T)).toBe(7);
    expect(evalDepth("10-4-3", T)).toBe(3);
    expect(evalDepth(".5", T)).toBe(0.5);
    expect(evalDepth("6.", T)).toBe(6);
  });
  it("t with no thickness is null", () => {
    expect(evalDepth("t+1", null)).toBeNull();
    expect(evalDepth("3+1", null)).toBe(4);
  });
  it("anything else is null, and is never run as code", () => {
    for (const bad of ["", "  ", "t+", "+t", "*2", "(t", "t)", "()", "2t", "t t", "T", "x", "1/0", "0/0", "t/(t-t)", "1,5", "1e3", "Math.PI", "alert(1)", "process.exit()", "this", "constructor", "t**2", "t%2", "1 2", "--", "0x10"])
      expect(evalDepth(bad, T), bad).toBeNull();
    expect(evalDepth("(".repeat(5000) + "1", T)).toBeNull();
  });
});

describe("depthNum", () => {
  it("takes a number, a number as text, or a text in t; anything else is null", () => {
    expect(depthNum(6.35, T)).toBe(6.35);
    expect(depthNum("6.350", T)).toBe(6.35);
    expect(depthNum("t+0.5", T)).toBeCloseTo(19.575, 9);
    expect(depthNum("t+0.5", null)).toBeNull();
    for (const v of [undefined, null, true, {}, [], "", "deep"]) expect(depthNum(v, T), String(v)).toBeNull();
  });
});

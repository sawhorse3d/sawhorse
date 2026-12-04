// The Cabinet panel's next step: one short sentence by state, said only when the state is clear,
// and never in place of an error (main.js adds it after the info notes only).
import { describe, expect, it } from "vitest";
import { nextStep, withNext, type NextState } from "../../plugins/cabinet-generator/nextstep.js";

const at = (over: Partial<NextState>): NextState => ({ cabinets: 0, hasProject: false, room: "none", selected: false, ...over });

describe("the Cabinet panel's next step", () => {
  it("no cabinet and no project: set the project up", () => {
    expect(nextStep(at({}))).toBe("Next: Shop > Project setup.");
    expect(nextStep(at({ room: "runs" }))).toBe("Next: Shop > Project setup.");
  });
  it("a project and no cabinet: nothing to say", () => {
    expect(nextStep(at({ hasProject: true }))).toBe("");
  });
  it("a cabinet selected or just generated, and a Room with runs: place it", () => {
    expect(nextStep(at({ cabinets: 1, room: "runs", selected: true }))).toBe("Next: Room layout > Place a cabinet.");
    expect(nextStep(at({ cabinets: 3, hasProject: true, room: "runs", selected: true }))).toBe("Next: Room layout > Place a cabinet.");
  });
  it("cabinets and no Room: the cut list", () => {
    expect(nextStep(at({ cabinets: 2 }))).toBe("Next: Cut list > Nesting.");
    expect(nextStep(at({ cabinets: 2, hasProject: true, selected: true }))).toBe("Next: Cut list > Nesting.");
  });
  it("any other state says nothing", () => {
    expect(nextStep(at({ cabinets: 2, room: "runs" }))).toBe("");
    expect(nextStep(at({ cabinets: 2, room: "bare", selected: true }))).toBe("");
    expect(nextStep(at({ cabinets: 2, room: "bare" }))).toBe("");
  });
  it("is at most eight words", () => {
    for (const s of [at({}), at({ cabinets: 1, room: "runs", selected: true }), at({ cabinets: 1 })]) expect(nextStep(s).split(/\s+/).length).toBeLessThanOrEqual(8);
  });
  it("is added after a note, and a note with no step is as it was", () => {
    expect(withNext("Adds Base 1: 24 wide.", at({}))).toBe("Adds Base 1: 24 wide. Next: Shop > Project setup.");
    expect(withNext("Adds Base 1: 24 wide.", at({ hasProject: true }))).toBe("Adds Base 1: 24 wide.");
  });
});

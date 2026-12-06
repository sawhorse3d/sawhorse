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
  it("cabinets and a room with walls but no run: place it on a run, not the cut list", () => {
    expect(nextStep(at({ cabinets: 2, room: "bare" }))).toBe("Next: Room layout, to place it on a run.");
    expect(nextStep(at({ cabinets: 2, room: "bare", selected: true }))).toBe("Next: Room layout, to place it on a run.");
    expect(nextStep(at({ cabinets: 1, hasProject: true, room: "bare" }))).not.toMatch(/Nesting/);
  });
  it("any other state says nothing", () => {
    expect(nextStep(at({ cabinets: 2, room: "runs" }))).toBe("");
  });
  it("is at most nine words", () => {
    for (const s of [at({}), at({ cabinets: 1, room: "runs", selected: true }), at({ cabinets: 1 }), at({ cabinets: 1, room: "bare" })]) expect(nextStep(s).split(/\s+/).length).toBeLessThanOrEqual(9);
  });
  it("is added after a note, and a note with no step is as it was", () => {
    expect(withNext("Adds Base 1: 24 wide.", at({}))).toBe("Adds Base 1: 24 wide. Next: Shop > Project setup.");
    expect(withNext("Adds Base 1: 24 wide.", at({ hasProject: true }))).toBe("Adds Base 1: 24 wide.");
  });
});

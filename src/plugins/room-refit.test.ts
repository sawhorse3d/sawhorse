import { describe, expect, it } from "vitest";
import { deletedFromRun, REFIT_TITLE, refitLine } from "../../plugins/room-layout/refit.js";

// A cabinet deleted from a run: when the room fits itself to the ones left. Cabinets 1, 2, 3; 1 and 2 stand on a run, 3 is loose.
const before = { all: [1, 2, 3], onRun: [1, 2] };
const edit = { canRedo: false, inside: false };
const nodes = (...ids: number[]) => new Set(ids);

describe("when the room refits itself", () => {
  it("a cabinet on a run deleted: yes", () => {
    expect(deletedFromRun(before, [1, 3], nodes(1, 3, 9), edit)).toBe(true);
    expect(deletedFromRun(before, [3], nodes(3, 9), edit)).toBe(true);
  });
  it("a loose cabinet deleted, or nothing deleted: no", () => {
    expect(deletedFromRun(before, [1, 2], nodes(1, 2, 9), edit)).toBe(false);
    expect(deletedFromRun(before, [1, 2, 3], nodes(1, 2, 3, 9), edit)).toBe(false);
  });
  it("never after an undo (there is something to redo): the person must be able to get back past the step", () => {
    expect(deletedFromRun(before, [1, 3], nodes(1, 3), { canRedo: true, inside: false })).toBe(false);
  });
  it("not while a group or component is open: the room cannot be built there", () => {
    expect(deletedFromRun(before, [1, 3], nodes(1, 3), { canRedo: false, inside: true })).toBe(false);
  });
  it("a cabinet made again or replaced (a new one in the model) is not a delete", () => {
    expect(deletedFromRun(before, [1, 3, 4], nodes(1, 3, 4), edit)).toBe(false);
  });
  it("a hidden cabinet is not counted among the cabinets but is still in the model: not a delete", () => {
    expect(deletedFromRun(before, [1, 3], nodes(1, 2, 3), edit)).toBe(false);
  });
  it("the first look at a document has nothing to compare with", () => {
    expect(deletedFromRun(null, [1, 3], nodes(1, 3), edit)).toBe(false);
  });
});

describe("what it says", () => {
  it("names what was put right, and nothing when nothing was", () => {
    expect(refitLine(true, 0)).toBe("A cabinet is gone: the countertops are fitted to the ones left.");
    expect(refitLine(true, 1)).toBe("A cabinet is gone: the countertops are fitted to the ones left, and 1 cabinet labelled again by its place.");
    expect(refitLine(false, 2)).toBe("A cabinet is gone: 2 cabinets labelled again by their place.");
    expect(refitLine(false, 0)).toBe("");
    expect(REFIT_TITLE).toBe("Fit the room to the cabinets left");
  });
});

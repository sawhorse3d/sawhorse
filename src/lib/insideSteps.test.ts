// Issue #78: which undo steps were edits inside something closed, as the undo stack moves.
import { describe, expect, it } from "vitest";
import type { DocState, OpOutcome } from "../kernel/types";
import { InsideSteps } from "./insideSteps";

const at = (undo_depth: number) => ({ undo_depth }) as DocState;
const step = (depth: number) => ({ depth, from: "a", to: "b", back: null, selection: [], target: null });

/** Steps 3 and 5 of five are such edits. */
function five() {
  const s = new InsideSteps();
  s.add(step(3));
  s.add(step(5));
  return s;
}
/** The depths from which Undo takes one of them back. */
const known = (s: InsideSteps) => Array.from({ length: 210 }, (_, k) => k).filter((k) => s.undoing(at(k)));
const did = (s: InsideSteps, from: number, to: number, kind: OpOutcome["kind"]) => s.landed(at(from), at(to), kind);

describe("the steps made inside what stayed closed", () => {
  it("are found by the Undo that takes them back and the Redo that makes them again", () => {
    const s = five();
    expect(known(s)).toEqual([3, 5]);
    expect(s.redoing(at(4))?.depth).toBe(5);
    expect(s.redoing(at(5))).toBeNull();
    did(s, 5, 4, "undone");
    did(s, 4, 4, "context_changed");
    did(s, 4, 5, "redone");
    expect(known(s)).toEqual([3, 5]);
  });

  it("an edit after an Undo takes the place of what was undone", () => {
    const s = five();
    did(s, 4, 5, "batch");
    expect(known(s)).toEqual([3]);
    did(s, 2, 3, "face_moved");
    expect(known(s)).toEqual([]);
  });

  it("move down when a full history lets go of its oldest steps, or a rebuilt kernel has fewer", () => {
    const s = new InsideSteps();
    s.add(step(1));
    s.add(step(200));
    did(s, 200, 200, "face_moved");
    expect(known(s)).toEqual([199]);
    s.rebuilt(at(200), at(20));
    expect(known(s)).toEqual([19]);
    s.rebuilt(at(20), at(20));
    expect(known(s)).toEqual([19]);
  });

  it("go with their document", () => {
    const opened = five();
    did(opened, 4, 0, "restored");
    expect(known(opened)).toEqual([]);
    const other = five();
    other.clear();
    expect(known(other)).toEqual([]);
  });
});

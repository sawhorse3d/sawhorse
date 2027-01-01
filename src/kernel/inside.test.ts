// Issue #78: an edit inside a closed group or component as one request (src/kernel/inside.ts),
// on a stand-in document that refuses or fails where it is told to. On the real kernel:
// src/tools/resize.test.ts.
import { describe, expect, it } from "vitest";
import { applyInside, NotBack, stepInside } from "./inside";
import type { KernelOp } from "./types";

const op = { op: "delete_object", object: 1 } as KernelOp;

/** A document that does what it is asked, unless `fail` answers with an error for the call. */
function stand(fail: (call: string) => Error | undefined = () => undefined) {
  const calls: string[] = [];
  const did = (call: string, outcome: object) => {
    calls.push(call);
    const e = fail(call);
    if (e) throw e;
    return JSON.stringify(outcome);
  };
  const d = {
    apply_op: (json: string) => {
      const o = JSON.parse(json) as { op: string; node?: number | null };
      return did(o.op === "set_context" ? `open ${o.node}` : o.op, { kind: "object_deleted" });
    },
    undo: () => did("undo", { kind: "undone" }),
    redo: () => did("redo", { kind: "redone" }),
  };
  return { d, calls };
}

describe("an edit inside what is not open", () => {
  it("opens it, edits and goes back to what was open, and hands back what the edit did", () => {
    const { d, calls } = stand();
    expect(applyInside(d, op, { node: 7, back: 3 })).toEqual({ kind: "object_deleted" });
    expect(calls).toEqual(["open 7", "delete_object", "open 3"]);
  });

  it("what will not open is refused there; a refused edit goes back first", () => {
    const locked = stand((c) => (c === "open 7" ? new Error("locked") : undefined));
    expect(() => applyInside(locked.d, op, { node: 7, back: null })).toThrow("locked");
    expect(locked.calls).toEqual(["open 7"]);
    const refused = stand((c) => (c === "delete_object" ? new Error("no") : undefined));
    expect(() => applyInside(refused.d, op, { node: 7, back: null })).toThrow("no");
    expect(refused.calls).toEqual(["open 7", "delete_object", "open null"]);
  });

  it("going back that fails is a failure of the kernel, in the words of what failed first", () => {
    const after = stand((c) => (c === "open null" ? new Error("stuck") : undefined));
    expect(() => applyInside(after.d, op, { node: 7, back: null })).toThrow(new NotBack("stuck"));
    const both = stand((c) => (c === "open 7" ? undefined : new Error(c === "delete_object" ? "unreachable" : "recursive use")));
    expect(() => applyInside(both.d, op, { node: 7, back: null })).toThrow(new NotBack("unreachable"));
  });

  it("Undo and Redo go back to what was open for such a step, and leave any other as it is", () => {
    const { d, calls } = stand();
    expect(stepInside(d, "undo", null)).toEqual({ kind: "undone" });
    expect(stepInside(d, "redo", 3)).toEqual({ kind: "redone" });
    stepInside(d, "undo");
    stepInside(d, "redo");
    expect(calls).toEqual(["undo", "open null", "redo", "open 3", "undo", "redo"]);
    const stuck = stand((c) => (c === "open 3" ? new Error("stuck") : undefined));
    expect(() => stepInside(stuck.d, "undo", 3)).toThrow(NotBack);
  });
});

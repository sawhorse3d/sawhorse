// Issue #78: an edit inside a group or component that is not open, as one request to the worker:
// open it, edit, go back to what was open. Nothing else reaches the kernel in between, the app is
// sent the model once, after going back, and its copy of the log never ends half way through: a
// kernel that stops on the way is rebuilt from before the edit.
//
// Opening and closing are no undo steps, so it is one step. The kernel's Undo goes back to the
// model as the edit found it, the group or component open, and its Redo to what was open when
// Undo was pressed: `stepInside` opens what was open when the edit was made, after either.
import type { InsideOf, KernelOp, OpOutcome, WasmDoc } from "./types";

/** Going back to what was open failed. The worker answers it as a failure of the kernel
 * (`fatal`), so the document is rebuilt as it was before the request. */
export class NotBack extends Error {}

const open = (d: Pick<WasmDoc, "apply_op">, node: number | null) => d.apply_op(JSON.stringify({ op: "set_context", node } satisfies KernelOp));

function goBack(d: Pick<WasmDoc, "apply_op">, node: number | null, after?: unknown): void {
  try {
    open(d, node);
  } catch (err) {
    // The edit's own failure is what stopped the kernel, when there was one.
    const why = after ?? err;
    throw new NotBack(why instanceof Error ? why.message : String(why));
  }
}

/** Apply `op` with `inside.node` open and go back to `inside.back`. A refusal is thrown with
 * `back` open again and nothing changed. */
export function applyInside(d: Pick<WasmDoc, "apply_op">, op: KernelOp, inside: InsideOf): OpOutcome {
  open(d, inside.node);
  let outcome: OpOutcome;
  try {
    outcome = JSON.parse(d.apply_op(JSON.stringify(op))) as OpOutcome;
  } catch (err) {
    goBack(d, inside.back, err);
    throw err;
  }
  goBack(d, inside.back);
  return outcome;
}

/** Undo or Redo; `back` given: of a step `applyInside` made, which went back to that. */
export function stepInside(d: Pick<WasmDoc, "apply_op" | "undo" | "redo">, which: "undo" | "redo", back?: number | null): OpOutcome {
  const outcome = JSON.parse(d[which]()) as OpOutcome;
  if (back !== undefined) goBack(d, back);
  return outcome;
}

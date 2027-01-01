// Issue #78: which undo steps were edits inside a group or component that stayed closed, so that
// Undo and Redo of one leave the person where they made it, with the same things selected.
//
// A step is known by its place on the undo stack (the undo depth right after it), not by its
// model hash alone: the same edit made by hand, with the component opened for it, is another
// step with the same hashes, and its Undo stays as it is.
import type { DocState, Entity, OpOutcome } from "../kernel/types";
import type { Target } from "./edit";

export interface InsideStep {
  /** The undo depth right after the step. */
  depth: number;
  /** The model's hash before the step and after it. */
  from: string;
  to: string;
  /** What was open, selected and Push/Pull's target when it was made. */
  back: number | null;
  selection: Entity[];
  target: Target | null;
}

type At = Pick<DocState, "undo_depth"> | null | undefined;

export class InsideSteps {
  private steps: InsideStep[] = [];

  /** Anything the kernel did went from `from` to `to`. */
  landed(from: At, to: DocState, did: OpOutcome["kind"]): void {
    if (did === "undone" || did === "context_changed" || !this.steps.length) return;
    // A full history lets go of its oldest steps: the others move down by as many.
    this.lower((from?.undo_depth ?? 0) + 1 - to.undo_depth);
    // An edit takes the place of every step that was undone.
    if (did !== "redone") this.steps = this.steps.filter((s) => s.depth < to.undo_depth);
  }

  /** The step that just landed was such an edit. */
  add(step: InsideStep): void {
    this.steps.push(step);
  }

  /** The step the next Undo takes back, if it is one of these. */
  undoing(st: At): InsideStep | null {
    return this.at(st?.undo_depth);
  }

  /** The step the next Redo makes again, if it is one of these. */
  redoing(st: At): InsideStep | null {
    return this.at(st && st.undo_depth + 1);
  }

  /** The kernel was rebuilt from its log, which may not reach back to the oldest steps. */
  rebuilt(from: At, to: At): void {
    this.lower((from?.undo_depth ?? 0) - (to?.undo_depth ?? 0));
  }

  /** Another document. */
  clear(): void {
    this.steps = [];
  }

  private at(depth: number | null | undefined): InsideStep | null {
    return this.steps.find((s) => s.depth === depth) ?? null;
  }

  private lower(by: number): void {
    if (by > 0) this.steps = this.steps.map((s) => ({ ...s, depth: s.depth - by })).filter((s) => s.depth > 0);
  }
}

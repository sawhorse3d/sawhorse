// @ts-check
// A cabinet deleted from a run: the room fits itself to the ones left (the countertops, the labels by place) as one step of its
// own, in place of a line saying the countertops do not match and a button to press. Pure: main.js reads the model and makes the step.
//
// Only a delete does it. An undo is never answered with a new step (the person could not get back past it): after an undo there
// is something to redo, and then nothing is done. A cabinet made again or replaced (a new one in the model) is the Cabinet
// generator's or Place's own step, and is left to them. A hidden cabinet is still in the model, so it is not a delete.

/** What the room saw at its last look: every cabinet's id, and the ids of those standing on a run. @typedef {{ all: number[], onRun: number[] }} Seen */

/**
 * Whether a cabinet that stood on a run has just been deleted, and nothing else happened to the cabinets.
 * @param {Seen | null} before the last look (null: the first look at this document)
 * @param {number[]} cabs the cabinets' ids now
 * @param {{ has(id: number): boolean }} nodes every node in the model now
 * @param {{ canRedo: boolean, inside: boolean }} doc `canRedo`: the last change was an undo; `inside`: a group or component is open
 */
export function deletedFromRun(before, cabs, nodes, doc) {
  if (!before || doc.canRedo || doc.inside) return false;
  const was = new Set(before.all);
  if (cabs.some((id) => !was.has(id))) return false;
  return before.onRun.some((id) => !nodes.has(id));
}

/** The undo step's name. */
export const REFIT_TITLE = "Fit the room to the cabinets left";

/** What was put right, in one line; "" when nothing was. @param {boolean} tops the countertops were fitted @param {number} labels how many cabinets were labelled again */
export function refitLine(tops, labels) {
  const named = labels === 1 ? "1 cabinet labelled again by its place" : `${labels} cabinets labelled again by their place`;
  if (tops && labels) return `A cabinet is gone: the countertops are fitted to the ones left, and ${named}.`;
  if (tops) return "A cabinet is gone: the countertops are fitted to the ones left.";
  return labels ? `A cabinet is gone: ${named}.` : "";
}

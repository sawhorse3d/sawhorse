// @ts-check
// Whether a row's ladder base reaches every cabinet of the row it runs under, and what the Rows panel
// says when it does not. Pure: the model, the panel and the refit job are in main.js.
import { standsOn } from "./follow.js";
import { rowLayout, TOUCH } from "./row.js";

/** @typedef {import("./main.js").Placed} PlacedCab */
/** @typedef {import("./main.js").PlacedBase} PlacedBase */
/** What a row's ladder base is to its cabinets: the frames some cabinet stands on, the cabinets standing on
 * none, and (with one frame) whether the row is not what the frame was made for. @typedef {{ frames: PlacedBase[], off: PlacedCab[], changed: boolean }} LadderState */

/** Where a row's joints are, its length and depth, to the half millimetre: to tell when it changed under its frame.
 * @param {PlacedCab[]} row */
export function fingerprint(row) {
  const { starts, length, depth } = rowLayout(row);
  return [...starts, length, depth].map((v) => Math.round(v / TOUCH)).join(",");
}

/** A frame's name as the panel writes it. @param {PlacedBase} b */
const nameOf = (b) => b.node.name ?? "its base frame";

/**
 * The frames the floor part of a row stands on, the cabinets of it that stand on none, and, when there is exactly
 * one frame, whether the floor part is not what the frame was made for (`kept.fit`). `changed` is false for no
 * frame or for several: the app does not guess which of them is the row's.
 * `frames` are in the order of their names. @param {PlacedCab[]} floor the cabinets a ladder runs under (row.js floorRow) @param {PlacedBase[]} bases every base frame in the model
 * @returns {LadderState}
 */
export function ladderState(floor, bases) {
  // By name ("Base frame 2" before "Base frame 10"), not where the document stores them: a frame made again is stored last.
  const frames = bases.filter((b) => floor.some((c) => standsOn(b, c))).sort((a, b) => nameOf(a).localeCompare(nameOf(b), undefined, { numeric: true }));
  const off = floor.filter((c) => !frames.some((b) => standsOn(b, c)));
  return { frames, off, changed: frames.length === 1 && fingerprint(floor) !== frames[0].kept.fit };
}

/** @param {string[]} names */
const joined = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** A frame's settings as one string, keys in order: two frames with the same one make the same ladder. @param {PlacedBase} b */
const settingsOf = (b) => JSON.stringify(Object.entries(b.sizes).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)));

/** The most frames a row is offered a choice between: past this the line says to delete some first. */
export const JOIN_MOST = 3;

/**
 * The line the Rows panel shows over a row that stands on a base frame, with its reason (`more`) and whether the
 * one button, "Fit the ladder to the row", goes with it (`fit`: one frame only). A row on several frames gets `join`, the
 * buttons that make them one: one button when the frames have the same settings (nothing to choose), else one for each
 * frame, naming the one the row's ladder is made like (never a guess); none past `JOIN_MOST` frames. Null when the ladder
 * is as it should be, or the row has no frame.
 * @param {LadderState} s @returns {{ text: string, more?: string, fit: boolean, join?: { keep: number, label: string }[] } | null}
 */
export function ladderNote(s) {
  if (s.frames.length > 1) {
    const two = s.frames.length === 2;
    const text = `This row stands on ${joined(s.frames.map(nameOf))}.`;
    if (s.frames.length > JOIN_MOST) return { text, more: "Delete all but one, then fit it to the row.", fit: false };
    if (s.frames.every((b) => settingsOf(b) === settingsOf(s.frames[0])))
      return { text, more: `They have the same settings: one ladder is made under the whole row, and ${two ? "the other is" : "the others are"} removed. One undo step.`, fit: false, join: [{ keep: 0, label: "Make it one ladder" }] };
    return { text, more: `Their settings differ: pick the one the row's ladder is made like. ${two ? "The other is" : "The others are"} removed. One undo step.`, fit: false, join: s.frames.map((b, keep) => ({ keep, label: `One ladder, like ${nameOf(b)}` })) };
  }
  if (s.frames.length === 1) {
    const name = nameOf(s.frames[0]);
    if (s.off.length) return { text: `${s.off.map((c) => c.name).join(", ")} ${s.off.length === 1 ? "is" : "are"} not on ${name}.`, fit: true };
    if (s.changed) return { text: `The row has changed since ${name} was made.`, fit: true };
  }
  return null;
}

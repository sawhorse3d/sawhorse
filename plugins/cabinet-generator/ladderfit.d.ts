import type { Placed, PlacedBase } from "./main.js";

/** What a row's ladder base is to its cabinets. */
export interface LadderState {
  /** The base frames some cabinet of the floor part stands on, in the order of their names ("Base frame 2" before "Base frame 10"). */
  frames: PlacedBase[];
  /** The cabinets of the floor part that stand on no frame. */
  off: Placed[];
  /** With exactly one frame: the floor part is not what the frame was made for. False for none or several. */
  changed: boolean;
}
/** Where a row's joints are, its length and depth, to the half millimetre. */
export function fingerprint(row: Placed[]): string;
/** The frames the floor part of a row stands on, the cabinets standing on none, and whether the one frame is out of date. */
export function ladderState(floor: Placed[], bases: PlacedBase[]): LadderState;
/** The most frames a row is offered a choice between. */
export const JOIN_MOST: number;
/** The Rows panel's line for a row on a base frame that does not reach every cabinet (null: as it should be), whether the fit button goes with it, and, for a row on several frames, the buttons that make them one (`keep`: which of `s.frames` the ladder is made like). */
export function ladderNote(s: LadderState): { text: string; more?: string; fit: boolean; join?: { keep: number; label: string }[] } | null;

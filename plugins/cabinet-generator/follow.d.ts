import type { Frame } from "./row.js";
import type { Placed, PlacedBase } from "./main.js";

/** A cabinet of ours where it stands (main.js placed()). */
export type PlacedCab = Placed;
/** A base frame where it stands (main.js placedBases()). */
export type PlacedFrame = PlacedBase;

/** Whether a cabinet stands on a base frame. */
export function standsOn(base: PlacedFrame, c: PlacedCab): boolean;
/** Whether a cabinet lands flush with the frame's end, on its level. */
export function landsFlush(base: PlacedFrame, c: PlacedCab): boolean;
/** Where a node is after a transform (in its parent's axes): the parent, the transform, then the node's own frame. */
export function afterWorld(x: { parent: Frame; node: { transform?: unknown }; frame: Frame }, xform: Frame): Frame;

export interface FollowPlan {
  refused: string | null;
  /** Frames that go with the transform, unchanged. */
  translate: number[];
  /** Frames to make again: each row, and the frame it replaces (null: a cabinet's own new frame). */
  rebuild: { cabs: PlacedCab[]; old: { base: PlacedFrame; world: Frame } | null }[];
}
export function planFollow(q: { cabs: PlacedCab[]; bases: PlacedFrame[]; moved: Set<number>; xform: Frame }): FollowPlan;

import type { Frame } from "./row.js";
import type { Placed, PlacedBase } from "./main.js";

/** A cabinet of ours where it stands (main.js placed()). */
export type PlacedCab = Placed;
/** A base frame where it stands (main.js placedBases()). */
export type PlacedFrame = PlacedBase;

/** Placement tolerance (not a cut dimension): a cabinet within this of a frame's top and back line stands on it (1/8 in). */
export const SEAT: number;
/** How far a cabinet may be turned from its frame and still stand on it (the sine of half a degree). */
export const SEAT_TURN: number;
/** Whether a relative frame's linear part is within `tol` of the identity in every term. */
export function unturnedWithin(r: Frame, tol: number): boolean;
/** Whether a cabinet stands on a base frame (within SEAT and SEAT_TURN). */
export function standsOn(base: PlacedFrame, c: PlacedCab): boolean;
/** Whether a cabinet lands flush with the frame's end, on its level (within SEAT). */
export function landsFlush(base: PlacedFrame, c: PlacedCab): boolean;
/** A transform given in `axes` (a parent's world frame) as a motion in the model's axes. */
export function motionOf(xform: Frame, axes: Frame): Frame;
/** Where a node is after a transform given in `axes` (left out: the node's own parent, a transform of the node itself). */
export function afterWorld(x: { parent: Frame; world: Frame }, xform: Frame, axes?: Frame): Frame;
/** The transform, in `x`'s parent's axes, that moves `x` the way `xform` in `axes` moves things. */
export function followXform(x: { parent: Frame }, xform: Frame, axes: Frame): Frame;

export interface FollowPlan {
  refused: string | null;
  /** Frames that go with the transform, unchanged. */
  translate: number[];
  /** Frames to make again: each row, and the frame it replaces (null: a cabinet's own new frame). */
  rebuild: { cabs: PlacedCab[]; old: { base: PlacedFrame; world: Frame } | null }[];
}
/** `moved`: the nodes the transform names and everything inside them. `axes`: the frame the transform is in (the moved
 * nodes' parent's world frame); left out, the parent of the first moved cabinet or frame. */
export function planFollow(q: { cabs: PlacedCab[]; bases: PlacedFrame[]; moved: Set<number>; xform: Frame; axes?: Frame }): FollowPlan;
/** Base frames off the floor (model z beyond TOUCH): how far (above positive) and the cabinets standing on each. */
export function offFloor(bases: PlacedFrame[], cabs: PlacedCab[]): { base: PlacedFrame; drop: number; cabs: PlacedCab[] }[];

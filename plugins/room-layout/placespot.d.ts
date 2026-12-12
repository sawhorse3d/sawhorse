import type { Caught, Cab, Frame, FrameBox, Room, Run, V2, WallKey } from "./room.js";
export interface Ctx {
  room: Room;
  frames: FrameBox[];
  reach: number;
  grid: number;
  near: number;
  hangAt?: number;
}
export interface Spot {
  run: Run;
  t: number;
  frame: Frame;
  ok: boolean;
  why: string;
  made: boolean;
  through?: number;
  refused?: boolean;
  caught?: Caught;
}
export function spotOnRun(ctx: Ctx, r: Run, t: number, c: Cab, others: Cab[], caught?: Caught): Spot;
export function startSpot(ctx: Ctx, p: V2, c: Cab, cabs: Cab[], only?: WallKey): Spot | null;
export function spotFor(ctx: Ctx, p: V2, c: Cab, cabs: Cab[], only?: WallKey): Spot | null;

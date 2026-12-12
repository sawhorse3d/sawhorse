import type { Cab, FrameBox, Room } from "./room.js";

export const ASK_AGAIN_MS: number;
export const UPPERS_ID: string;
export const NO_UPPERS_ID: string;

export function createFill(host: {
  ask: (plugin: string, request: string, data: unknown) => Promise<unknown>;
  notify: (text: string, kind?: "warning") => unknown;
  fmt: (m: number) => string;
  redraw: () => unknown;
  now?: () => number;
  metric?: () => boolean;
  wall?: () => { depth: number; height: number; bottom: number };
  after?: (run: string, next?: Room) => Promise<string>;
  uppers?: { can: (room: Room, run: string) => boolean; add: (run: string) => unknown };
}): {
  reset(): void;
  drawn(id: string): void;
  gap(run: string, a: number, b: number, where: string): void;
  shown(room: Room, cabs: Cab[], picked: string): string | null;
  sync(room: Room, cabs: Cab[], picked: string): void;
  fields(room: Room, cabs: Cab[], picked: string): ({ type: "note"; id: string; text: string; more?: string; tone: "info" } | { type: "button"; id: string; label: string; primary?: boolean; disabled?: boolean })[];
  press(id: string, room: Room, cabs: Cab[], picked: string, floor?: { frames: FrameBox[]; ladder: boolean }): Promise<unknown>;
};

import type { Cab, Room } from "./room.js";

export const ASK_AGAIN_MS: number;

export function createFill(host: {
  ask: (plugin: string, request: string, data: unknown) => Promise<unknown>;
  notify: (text: string, kind?: "warning") => unknown;
  fmt: (m: number) => string;
  redraw: () => unknown;
  now?: () => number;
  after?: (run: string) => Promise<string>;
}): {
  drawn(id: string): void;
  sync(room: Room, cabs: Cab[], picked: string): void;
  fields(room: Room, cabs: Cab[], picked: string): ({ type: "note"; id: string; text: string; more?: string; tone: "info" } | { type: "button"; id: string; label: string })[];
  press(id: string, room: Room, cabs: Cab[], picked: string): Promise<unknown>;
};

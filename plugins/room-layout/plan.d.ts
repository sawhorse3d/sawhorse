import type { Room, V2 } from "./room.js";
export type LineStyle = "wall" | "window" | "half" | "invisible" | "gap";
export interface Fill {
  pts: V2[];
  kind: "base" | "wall" | "tall";
}
export interface Text {
  x: number;
  y: number;
  text: string;
  size: number;
  bold?: boolean;
}
export interface Plan {
  width: number;
  height: number;
  lines: { a: V2; b: V2; style: LineStyle }[];
  fills: Fill[];
  texts: Text[];
}
export function planPicture(room: Room, width: number, maxHeight: number, fmt: (m: number) => string): Plan | null;

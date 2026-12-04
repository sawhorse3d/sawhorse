// Text inside a box: wrapped across it when it fits, turned a quarter (reading upward) when the
// box is tall and narrow, cut short with "..." when neither fits. Never under MIN_PT.
import { fit, textWidth } from "../cutlist/pdf";
import { MIN_PT, text, wrap, type RGB, type Shape } from "./shapes";

const SIZE = MIN_PT;
const LEAD = SIZE + 1.5;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** `s` written inside `box`, centred; `tag` marks its texts for tests. */
export function labelIn(box: Box, s: string, o: { bold?: boolean; rgb?: RGB; tag?: string } = {}): Shape[] {
  const room = (across: number, down: number) => {
    const lines = wrap(s, SIZE, across - 4, o.bold);
    return { lines, ok: lines.length * LEAD <= down - 2 && lines.every((l) => textWidth(l, SIZE, o.bold) <= across - 3) };
  };
  const flat = room(box.w, box.h);
  const turned = room(box.h, box.w);
  const useTurned = !flat.ok && (turned.ok || box.h > box.w);
  const pick = useTurned ? turned : flat;
  const across = useTurned ? box.h : box.w;
  const down = useTurned ? box.w : box.h;
  let lines = pick.lines;
  const rows = Math.max(1, Math.floor((down - 2) / LEAD));
  if (lines.length > rows) lines = [...lines.slice(0, rows - 1), fit(lines.slice(rows - 1).join(" "), SIZE, across - 4, o.bold)];
  if (down < SIZE + 1) return [];
  const top = (down - lines.length * LEAD) / 2;
  return lines.map((l, k) => {
    const along = top + k * LEAD + SIZE * 0.82;
    const d = { size: SIZE, bold: o.bold, rgb: o.rgb, tag: o.tag };
    return useTurned ? text(box.x + along, box.y + box.h / 2, l, { ...d, angle: 90, align: "center" }) : text(box.x + box.w / 2, box.y + along, l, { ...d, align: "center" });
  });
}

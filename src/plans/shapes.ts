// What a plan page is made of, before any PDF: rectangles, lines and texts in points. y runs down
// from the top of the page (the PDF writer flips it), so the layout reads top to bottom. Layout
// functions return these; `pdf.ts` writes them. Nothing in a shape is a model unit.
import { textWidth } from "../cutlist/pdf";

export type RGB = [number, number, number];
export const INK: RGB = [25, 25, 25];
export const GRAY: RGB = [110, 110, 110];
export const FAINT: RGB = [190, 190, 190];
/** Never smaller than this on a page, points. */
export const MIN_PT = 7;
/** Letter, landscape, points. */
export const PAGE: [number, number] = [792, 612];
export const MARGIN = 36;

export type Shape =
  | { k: "rect"; x: number; y: number; w: number; h: number; stroke?: RGB; fill?: RGB; width?: number; dash?: [number, number]; tag?: string }
  | { k: "line"; x1: number; y1: number; x2: number; y2: number; width: number; rgb: RGB; dash?: [number, number]; tag?: string }
  | { k: "text"; x: number; y: number; s: string; size: number; bold?: boolean; align?: "left" | "center" | "right"; rgb?: RGB; angle?: number; tag?: string };

export interface Page {
  width: number;
  height: number;
  shapes: Shape[];
}

export const newPage = (): Page => ({ width: PAGE[0], height: PAGE[1], shapes: [] });

type Rect = Extract<Shape, { k: "rect" }>;
type Line = Extract<Shape, { k: "line" }>;
type Text = Extract<Shape, { k: "text" }>;

export const rect = (x: number, y: number, w: number, h: number, o: Partial<Rect> = {}): Rect => ({ k: "rect", x, y, w, h, ...o });
export const line = (x1: number, y1: number, x2: number, y2: number, o: Partial<Line> = {}): Line => ({ k: "line", x1, y1, x2, y2, width: 0.6, rgb: INK, ...o });
export const text = (x: number, y: number, s: string, o: Partial<Text> = {}): Text => ({ k: "text", x, y, s, size: MIN_PT + 1, ...o });

/** `s` broken into lines no wider than `width` points (words kept whole; a longer word stands alone). */
export function wrap(s: string, size: number, width: number, bold = false): string[] {
  const out: string[] = [];
  let cur = "";
  for (const word of s.split(/\s+/).filter(Boolean)) {
    const next = cur ? `${cur} ${word}` : word;
    if (cur && textWidth(next, size, bold) > width) {
      out.push(cur);
      cur = word;
    } else cur = next;
  }
  if (cur) out.push(cur);
  return out.length ? out : [""];
}

/** Diagonal hatch lines inside a rectangle, `gap` points apart, as 45 degree lines clipped to it. */
export function hatch(x: number, y: number, w: number, h: number, gap: number, o: Partial<Line> = {}): Line[] {
  const out: Line[] = [];
  for (let d = gap; d < w + h; d += gap) {
    // The line x + (y - top) = d (running up and to the right), clipped to the box.
    const xa = Math.min(d, w);
    const ya = d - xa;
    const yb = Math.min(d, h);
    const xb = d - yb;
    out.push(line(x + xa, y + ya, x + xb, y + yb, { width: 0.4, rgb: GRAY, ...o }));
  }
  return out;
}

/** A dashed rectangle drawn as four lines (the PDF writer's rectangles are solid). */
export const dashedBox = (x: number, y: number, w: number, h: number, o: Partial<Line> = {}): Line[] => [
  line(x, y, x + w, y, o),
  line(x + w, y, x + w, y + h, o),
  line(x + w, y + h, x, y + h, o),
  line(x, y + h, x, y, o),
];

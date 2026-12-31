// What a cutting diagram writes on each part (#237), chosen in one place for the pane (React
// SVG) and the PDF booklet: its label ("4a"), its length (or width x length) and its name, in
// that order of importance. The label is drawn as large as it is on its own. The rest goes
// beside it or under it, at one size between `min` and the label's; a text that does not fit
// whole is left out, and nothing is shortened. The SVG drawing (`svg.ts`) has its own layout.
import type { Placement, StockPiece } from "../kernel/types";
import { dims, len, placedSize, type Units } from "./format";

export type Role = "label" | "size" | "name";

export interface PartText {
  label: string;
  size: string;
  name: string;
}

/** What there is to say about a placed part. On a board its length, which runs along the
 * board; on a sheet, and for a part lying across a board, its width x length as the list
 * under the diagram writes it. */
export function partText(piece: Pick<StockPiece, "kind">, q: Placement, r: Units): PartText {
  const [w, l] = placedSize(q);
  return { label: q.tag, size: piece.kind === "board" && !q.turned ? len(l, r) : dims(w, l, r), name: q.name.trim() };
}

export interface Word {
  role: Role;
  text: string;
  /** Font size. */
  size: number;
  /** Its left edge, from the part's left edge. */
  x: number;
  w: number;
}

export interface TextLine {
  /** The baseline, down from the part's top edge. */
  y: number;
  words: Word[];
  /** The space between two words. */
  gap: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Sizes and lengths are all in the diagram's units (px, mm or points). */
export interface LineOptions {
  /** The label's font size when it is alone. */
  label: number;
  /** The largest and the smallest font size for the rest (never larger than the label). */
  max: number;
  min: number;
  /** Clear space kept inside the part's left and right edges. */
  pad: number;
  /** A text's width at a font size (at least what it is drawn at). */
  width: (text: string, size: number, role: Role) => number;
  /** Places already written on, from the part's top left corner (the booklet's cut numbers). */
  avoid?: Box[];
}

/** How far text reaches above and below its baseline, and a line's height, in font sizes. */
const ABOVE = 0.78;
const BELOW = 0.24;
const LINE = 1.18;
/** From the middle of a line of figures down to its baseline. */
const MIDDLE = 0.35;

/** The layouts for what is said besides the label, the most said first; at one size, the
 * layout listed first wins. */
const LAYOUTS: Role[][][][] = [
  [[["label"], ["size"], ["name"]], [["label", "size"], ["name"]], [["label"], ["size", "name"]], [["label", "size", "name"]]],
  [[["label"], ["size"]], [["label", "size"]]],
  [[["label"], ["name"]], [["label", "name"]]],
];

/** The lines to write on a part `w` x `h`: always the label, then as much of the rest as fits. */
export function partLines(w: number, h: number, text: PartText, o: LineOptions): TextLine[] {
  const place = (rows: Role[][], size: number): TextLine[] => {
    const sizes = rows.map((row) => (row.includes("label") ? o.label : size));
    const total = sizes.reduce((t, s) => t + s * LINE, 0);
    let top = (h - total) / 2;
    return rows.map((row, i) => {
      const gap = 0.9 * sizes[i];
      const words = row.map((role) => {
        const fs = role === "label" ? o.label : size;
        return { role, text: text[role], size: fs, x: 0, w: o.width(text[role], fs, role) };
      });
      let x = (w - words.reduce((t, q) => t + q.w, gap * (words.length - 1))) / 2;
      for (const q of words) {
        q.x = x;
        x += q.w + gap;
      }
      const y = rows.length === 1 ? h / 2 + MIDDLE * sizes[i] : top + 0.9 * sizes[i];
      top += sizes[i] * LINE;
      return { y, words, gap };
    });
  };
  const fits = (lines: TextLine[]): boolean =>
    lines.every((l) => {
      const s = Math.max(...l.words.map((q) => q.size));
      const last = l.words[l.words.length - 1];
      const box = { x: l.words[0].x, y: l.y - ABOVE * s, w: last.x + last.w - l.words[0].x, h: (ABOVE + BELOW) * s };
      if (box.x < o.pad || box.x + box.w > w - o.pad || box.y < 0 || box.y + box.h > h) return false;
      return !o.avoid?.some((a) => a.x < box.x + box.w && a.x + a.w > box.x && a.y < box.y + box.h && a.y + a.h > box.y);
    });
  const max = Math.min(o.max, o.label);
  if (max >= o.min) {
    const STEPS = 8;
    for (const layouts of LAYOUTS) {
      if (layouts[0].flat().some((role) => !text[role])) continue;
      for (let k = 0; k <= STEPS; k++) {
        for (const rows of layouts) {
          const lines = place(rows, max - ((max - o.min) * k) / STEPS);
          if (fits(lines)) return lines;
        }
      }
    }
  }
  return place([["label"]], o.label);
}

/** A width no narrower than `text` is drawn at in the diagrams' monospace font, whichever of
 * the fonts in `--mono` the computer has (0.55 to 0.602 of the size a character). Characters
 * those fonts do not have (Chinese, emoji) come from others, up to twice as wide. */
export function monoWidth(text: string, size: number): number {
  let em = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    em += c < 0x530 || (c >= 0x2010 && c <= 0x2044) ? 0.62 : 1.4;
  }
  return em * size;
}

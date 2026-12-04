// A table as shapes: a bold head, wrapped cells, a rule under each row. Rows that do not fit the
// height given come back in `rest`, so a caller can carry them to the next page.
import { textWidth } from "../cutlist/pdf";
import { FAINT, GRAY, INK, line, text, wrap, type RGB, type Shape } from "./shapes";

export interface Col {
  head: string;
  /** Points. */
  w: number;
  align?: "left" | "right";
}

export const SIZE = 7.5;
const LEAD = SIZE + 1.5;
const PAD = 3;
const ROW = 2;

/** Lines a row needs: its tallest cell, wrapped to its column. */
export const rowLines = (cols: Col[], row: string[]) => Math.max(1, ...row.map((c, i) => wrap(c, SIZE, cols[i].w - PAD).length));

/** The table's total width. */
export const tableWidth = (cols: Col[]) => cols.reduce((n, c) => n + c.w, 0);

/**
 * Lay the table out from (x, y) down, at most `maxH` points tall. The head always goes; a row
 * goes when it fits; with `force` the first row goes even if it does not (a page's first row).
 */
export function layoutTable(cols: Col[], rows: string[][], x: number, y: number, maxH: number, force = false): { shapes: Shape[]; height: number; rest: string[][] } {
  const shapes: Shape[] = [];
  const at = (i: number) => x + cols.slice(0, i).reduce((n, c) => n + c.w, 0);
  const cell = (i: number, s: string, top: number, o: { bold?: boolean; rgb?: RGB } = {}) =>
    wrap(s, SIZE, cols[i].w - PAD, o.bold).map((l, k) =>
      text(cols[i].align === "right" ? at(i) + cols[i].w - 7 : at(i), top + SIZE + k * LEAD, l, { size: SIZE, bold: o.bold, rgb: o.rgb, align: cols[i].align === "right" ? "right" : "left" }),
    );
  cols.forEach((c, i) => shapes.push(...cell(i, c.head, y, { bold: true, rgb: GRAY })));
  let h = LEAD + 2;
  shapes.push(line(x, y + h, x + tableWidth(cols), y + h, { width: 0.8, rgb: INK }));
  h += 2;
  let k = 0;
  for (; k < rows.length; k++) {
    const need = rowLines(cols, rows[k]) * LEAD + ROW;
    if (h + need > maxH && !(force && k === 0)) break;
    rows[k].forEach((c, i) => shapes.push(...cell(i, c, y + h)));
    h += need;
    shapes.push(line(x, y + h - 1, x + tableWidth(cols), y + h - 1, { width: 0.3, rgb: FAINT }));
  }
  return { shapes, height: h, rest: rows.slice(k) };
}

/** Width of the widest line of `s` in a column, for choosing column widths from the data. */
export const textW = (s: string) => textWidth(s, SIZE);

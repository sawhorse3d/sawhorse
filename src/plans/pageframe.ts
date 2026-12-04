// What every plan page has: a heading (the document's title, the page's own title, the date) and a
// footer with the units and the page number.
import { INK, GRAY, MARGIN, line, newPage, PAGE, text, type Page } from "./shapes";
import { dateText, type Lengths } from "./units";

/** Where a page's content starts, points from the top. */
export const TOP = 80;
/** The content's width. */
export const WIDTH = PAGE[0] - 2 * MARGIN;
/** The content's bottom, points from the top. */
export const BOTTOM = PAGE[1] - 40;

/** A new page with its heading: `heading` big on the left, the date on the right, `sub` under it. */
export function framed(title: string, heading: string, sub: string, now: Date): Page {
  const p = newPage();
  p.shapes.push(text(MARGIN, MARGIN + 14, `${title} · ${heading}`, { size: 15, bold: true, rgb: INK, tag: "heading" }));
  p.shapes.push(text(PAGE[0] - MARGIN, MARGIN + 14, dateText(now), { size: 9, align: "right", rgb: GRAY, tag: "date" }));
  p.shapes.push(text(MARGIN, MARGIN + 27, sub, { size: 8, rgb: GRAY, tag: "sub" }));
  p.shapes.push(line(MARGIN, MARGIN + 33, PAGE[0] - MARGIN, MARGIN + 33, { width: 0.8 }));
  return p;
}

/** The footer on every page of a document: the units, and "page k of n". */
export function footers(pages: Page[], L: Lengths): void {
  pages.forEach((p, i) => {
    p.shapes.push(text(MARGIN, PAGE[1] - 22, `Sizes in ${L.unit}; ~ marks a size rounded for printing. The model's sizes are exact.`, { size: 7, rgb: GRAY, tag: "footer" }));
    p.shapes.push(text(PAGE[0] - MARGIN, PAGE[1] - 22, `${i + 1} of ${pages.length}`, { size: 7, align: "right", rgb: GRAY, tag: "page" }));
  });
}

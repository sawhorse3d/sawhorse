// An assembly sheet's pages: the front view on the left; the parts, the hardware and the square
// check on the right; the planner's own Hand and Check rows across the bottom. What does not fit
// goes on a continuation page, never smaller than MIN_PT. A cabinet the planner refuses gets its
// error and no drawing.
import type { Assembly, PartItem } from "./assembly";
import { frontView } from "./assemblyView";
import { finishOf } from "./finish";
import { BOTTOM, framed, TOP, WIDTH } from "./pageframe";
import { GRAY, INK, MARGIN, text, wrap, type Page, type Shape } from "./shapes";
import { layoutTable, SIZE, type Col } from "./tables";
import type { Lengths } from "./units";

const LEAD = SIZE + 2;
const LEFT_W = 300;
const RIGHT_X = MARGIN + LEFT_W + 20;
const RIGHT_W = WIDTH - LEFT_W - 20;
const HAND_MAX = 190;

/** The planner's cut size as thickness x width x length: its thinnest side, its longest, the rest between. */
export const cutSize = (b: PartItem["blank"], L: Lengths): string => {
  const [t, w, l] = [...b].sort((x, y) => x - y);
  return `${L.exact(t)} × ${L.exact(w)} × ${L.exact(l)}`;
};

export const partCols = (L: Lengths, w: number): Col[] => [
  { head: "", w: 20 },
  { head: "Part", w: 144 },
  { head: "Qty", w: 24, align: "right" },
  { head: `Cut size, T × W × L (${L.short})`, w: w - 20 - 144 - 24 - 90 },
  { head: "Material", w: 90 },
];

/** The parts table's rows: letter, name (and its copies' names when they differ), quantity, cut size, material. */
export function partRows(a: Assembly, L: Lengths): string[][] {
  return a.parts.map((p) => {
    const names = p.copies.map((c) => c.name);
    const alias = names.length > 1 || names[0] !== p.name ? ` (${names.join(", ")})` : "";
    return [p.letter, `${p.name}${alias}`, String(p.copies.length), cutSize(p.blank, L), p.material];
  });
}

const hardwareCols = (w: number): Col[] => [
  { head: "Hardware", w: w - 100 },
  { head: "Part no.", w: 70 },
  { head: "Qty", w: 30, align: "right" },
];
export const hardwareRows = (a: Assembly): string[][] => a.hardware.map((h) => [h.item, h.sku ?? "", h.unit === "each" ? String(h.qty) : `${h.qty} ${h.unit}`]);

/** "Both diagonals should read the same: 1067.5 mm (42.027 in) ...", the number from the carcass's
 * width and height. Measured across the back, where the sides run their full height: a toe kick
 * notches the front corners away. Millimetres and decimal inches whatever the document's units:
 * a diagonal is rarely a tidy fraction. */
export const squareText = (a: Assembly, _L: Lengths): string =>
  `Both diagonals should read the same: ${(a.diagonal * 1000).toFixed(1)} mm (${(a.diagonal / 0.0254).toFixed(3)} in), outside corner to outside corner across the back of the carcass (the square root of width squared plus height squared).`;

/** Paragraphs from (x, y) down: a gray tag column, then the wrapped text. Those that fit; the rest come back. */
function paragraphs(rows: { tag: string; text: string }[], x: number, y: number, w: number, maxH: number, force: boolean) {
  const shapes: Shape[] = [];
  let h = 0;
  let k = 0;
  for (; k < rows.length; k++) {
    const lines = wrap(rows[k].text, SIZE, w - 34);
    const need = lines.length * LEAD + 3;
    if (h + need > maxH && !(force && k === 0)) break;
    shapes.push(text(x, y + h + SIZE, rows[k].tag, { size: SIZE, bold: true, rgb: GRAY }));
    lines.forEach((l, i) => shapes.push(text(x + 34, y + h + SIZE + i * LEAD, l, { size: SIZE, rgb: INK })));
    h += need;
  }
  return { shapes, height: h, rest: rows.slice(k) };
}

/** Every page of one cabinet's sheet. */
export function assemblyPages(a: Assembly, where: string, title: string, now: Date, L: Lengths): Page[] {
  const f = a.fact;
  const fin = f.sizes && !a.error ? finishOf(f.sizes, L) : { depth: "", width: "" };
  const sub = a.error ? where : `${L.len(a.width)} × ${L.len(a.height)} × ${L.len(a.depth)} (width × height × depth)${[fin.depth, fin.width].filter(Boolean).map((t) => `, ${t}`).join("")} · ${where}`;
  const first = framed(title, f.title, sub, now);
  if (a.error) {
    first.shapes.push(text(MARGIN, TOP + 14, "The planner refuses this cabinet, so there is nothing to draw.", { size: 11, bold: true }));
    wrap(a.error, 10, WIDTH).forEach((l, i) => first.shapes.push(text(MARGIN, TOP + 34 + i * 14, l, { size: 10 })));
    return [first];
  }
  const pages = [first];
  let parts = partRows(a, L);
  let hw = hardwareRows(a);
  let hand: { tag: string; text: string }[] = a.hand.map((r) => ({ tag: r.kind, text: `${r.about}: ${r.text}` }));
  const head = (p: Page, x: number, y: number, s: string) => p.shapes.push(text(x, y + 8, s, { size: 9, bold: true }));
  // The right column, top down: parts, then the hardware once every part is placed.
  const right = (p: Page, x: number, w: number, y0: number, maxY: number) => {
    let y = y0;
    if (parts.length) {
      const t = layoutTable(partCols(L, w), parts, x, y, maxY - y, y === y0 && p !== first);
      p.shapes.push(...t.shapes);
      parts = t.rest;
      y += t.height + 8;
    }
    if (!parts.length && hw.length) {
      const t = layoutTable(hardwareCols(w), hw, x, y, maxY - y, false);
      p.shapes.push(...t.shapes);
      hw = t.rest;
      y += t.height + 8;
    }
  };
  // The first page: the view, the right column, the planner's rows along the bottom.
  const handNeed = hand.reduce((n, r) => n + wrap(r.text, SIZE, WIDTH - 34).length * LEAD + 3, 18);
  const handH = hand.length ? Math.min(HAND_MAX, handNeed) : 0;
  const upper = BOTTOM - TOP - handH - (handH ? 10 : 0);
  // Under the view, the square check: the number, and the planner's own sentence when it has one.
  const sq = [...wrap(squareText(a, L), SIZE, LEFT_W), ...(a.diagonalSentence ? wrap(a.diagonalSentence, SIZE, LEFT_W) : [])];
  const sqH = 18 + sq.length * LEAD;
  first.shapes.push(...frontView(a, L, { x: MARGIN, y: TOP, w: LEFT_W, h: upper - sqH - 4 }).shapes);
  head(first, MARGIN, TOP + upper - sqH, "Square");
  sq.forEach((l, i) => first.shapes.push(text(MARGIN, TOP + upper - sqH + 22 + i * LEAD - 4, l, { size: SIZE, tag: i === 0 ? "square" : undefined })));
  right(first, RIGHT_X, RIGHT_W, TOP, TOP + upper);
  if (hand.length) {
    const y = BOTTOM - handH;
    head(first, MARGIN, y, "By hand");
    const r = paragraphs(hand, MARGIN, y + 14, WIDTH, handH - 14, true);
    first.shapes.push(...r.shapes);
    hand = r.rest;
  }
  // Whatever did not fit: continuation pages, two columns.
  for (let guard = 0; (parts.length || hw.length || hand.length) && guard < 20; guard++) {
    const p = framed(title, `${f.title} (continued)`, sub, now);
    pages.push(p);
    right(p, MARGIN, LEFT_W, TOP, BOTTOM);
    if (hand.length) {
      head(p, RIGHT_X, TOP, "By hand");
      const r = paragraphs(hand, RIGHT_X, TOP + 14, RIGHT_W, BOTTOM - TOP - 14, true);
      p.shapes.push(...r.shapes);
      hand = r.rest;
    }
  }
  return pages;
}

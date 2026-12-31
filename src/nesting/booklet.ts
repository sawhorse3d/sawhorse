// The nesting as a PDF booklet (lane 9), through the cut list's own PDF writer: a summary
// page (what to buy, by stock and by nominal size, the yield, the settings, anything no
// stock takes, and an index of the pieces), then one landscape page per stock piece: its
// cutting diagram to scale, the parts on it and its cut sequence. Pieces cut the same share a
// page (#238).
import type { Nesting } from "../kernel/types";
import { fit, LETTER, PdfDoc, textWidth, type PdfPage } from "../cutlist/pdf";
import { NOT_SOLID_NOTE } from "../cutlist/format";
import { drawings, type Drawing } from "./alike";
import { diagram } from "./diagram";
import { partLines, partText, placeLabel } from "./labels";
import { area, cutText, dims, drawingCount, drawingNumber, drawingTitle, drawingYield, glueText, len, nestNote, nestSummary, pct, placedSize, reasonText, settingsText, sizeUnit, stockSize, stripText, tagsText, type Units } from "./format";

/** The smallest text on a part besides its label (points). */
const TEXT_MIN = 6;

const LANDSCAPE: [number, number] = [LETTER[1], LETTER[0]];

/** Text lines that wrap at `width` points (Helvetica at `size`). */
function wrap(s: string, size: number, width: number, bold = false): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of s.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (textWidth(next, size, bold) > width && line) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

/** #56: a list ("1 part in 2 strips, 1 strip of 3f") in lines that break only after its
 * commas, so "1 strip of 3f" stays together; an item too wide alone is cut to fit. */
function wrapList(s: string, size: number, width: number): string[] {
  const out: string[] = [];
  for (const item of s.split(", ")) {
    const next = out.length ? `${out[out.length - 1]}, ${item}` : item;
    // Room is kept for the comma a line ends with when the list goes on.
    if (out.length && textWidth(`${next},`, size) <= width) out[out.length - 1] = next;
    else {
      if (out.length) out[out.length - 1] += ",";
      out.push(fit(item, size, width));
    }
  }
  return out;
}

function summaryPages(doc: PdfDoc, n: Nesting, all: Drawing[], title: string, r: Units) {
  const [W, H] = LETTER;
  const left = 48;
  const right = W - 48;
  const bottom = 56;
  let p: PdfPage = doc.page();
  let y = H - 56;
  const need = (h: number) => {
    if (y - h < bottom) {
      p = doc.page();
      y = H - 56;
      p.text(left, y, `Nesting: ${title} (continued)`, 11, { bold: true });
      y -= 24;
    }
  };
  const s = nestSummary(n, r);
  p.text(left, y, `Nesting: ${title}`, 18, { bold: true });
  y -= 20;
  p.text(left, y, settingsText(n, r), 10, { gray: 0.35 });
  y -= 30;
  // Three tiles.
  const tiles: [string, string][] = [
    [s.sheets, s.sheetsLabel],
    [s.boards, s.boardsLabel],
    [s.yieldText, s.yieldLabel],
  ];
  const tw = (right - left - 16) / 3;
  tiles.forEach(([big, label], i) => {
    const x = left + i * (tw + 8);
    p.rect(x, y - 44, tw, 50, { stroke: 0.75, width: 0.75 });
    p.text(x + 8, y - 14, big, 20, { bold: true });
    wrap(label, 8, tw - 16)
      .slice(0, 2)
      .forEach((l, k) => p.text(x + 8, y - 28 - k * 9, l, 8, { gray: 0.35 }));
  });
  y -= 72;
  // What to buy.
  p.text(left, y, "What to buy", 12, { bold: true });
  y -= 16;
  const cols: [string, number, boolean][] = [
    ["Stock", left, false],
    ["Material", left + 190, false],
    ["Pieces", left + 340, true],
    ["Parts", left + 390, true],
    ["Yield", left + 450, true],
    ["Bd ft", right, true],
  ];
  for (const [label, x, alignRight] of cols) p.text(x, y, label.toUpperCase(), 8, { bold: true, gray: 0.35, align: alignRight ? "right" : "left" });
  y -= 5;
  p.line(left, y, right, y, 0.75);
  y -= 13;
  for (const g of n.totals.groups) {
    need(16);
    p.text(left, y, fit(g.stock, 10, 180), 10);
    p.text(left + 190, y, fit(g.material ?? "—", 10, 110), 10);
    p.text(left + 340, y, String(g.count), 10, { align: "right" });
    p.text(left + 390, y, String(g.parts), 10, { align: "right" });
    p.text(left + 450, y, pct(g.efficiency), 10, { align: "right" });
    p.text(right, y, g.kind === "board" ? g.board_feet.toFixed(1) : "", 10, { align: "right" });
    y -= 15;
  }
  if (!n.totals.groups.length) {
    p.text(left, y, "Nothing to nest: no part fits any stock.", 10, { gray: 0.35 });
    y -= 15;
  }
  if (n.totals.by_nominal.length) {
    y -= 6;
    need(16);
    p.text(left, y, `Boards by nominal size: ${n.totals.by_nominal.map((b) => `${b.count} × ${b.nominal} (${b.board_feet.toFixed(1)} bd ft)`).join(", ")}`, 10);
    y -= 15;
  }
  need(16);
  p.text(left, y, `Parts: ${n.totals.placed} of ${n.totals.parts_in} placed; ${area(n.totals.parts_area, r)} of ${area(n.totals.stock_area, r)} used.`, 10);
  y -= 26;
  if (n.unplaced.length) {
    need(40);
    p.text(left, y, "Not on any stock", 12, { bold: true });
    y -= 16;
    for (const u of n.unplaced) {
      const lines = wrap(`${u.tag} ${u.name} (${len(u.size[0], r)} × ${len(u.size[1], r)} × ${len(u.size[2], r)} ${sizeUnit(r)}): ${reasonText(u)}`, 10, right - left);
      need(lines.length * 13 + 4);
      lines.forEach((l) => {
        p.text(left, y, l, 10);
        y -= 13;
      });
      y -= 2;
    }
    y -= 10;
  }
  // #49: the parts planned as glue-ups, with their strips.
  if (n.glue_ups?.length) {
    need(40);
    p.text(left, y, "Glued up for width", 12, { bold: true });
    y -= 16;
    for (const g of n.glue_ups) {
      const lines = wrap(glueText(g, r), 10, right - left);
      need(lines.length * 13 + 4);
      lines.forEach((l) => {
        p.text(left, y, l, 10);
        y -= 13;
      });
      y -= 2;
    }
    y -= 10;
  }
  need(40);
  p.text(left, y, "Stock pieces", 12, { bold: true });
  y -= 16;
  for (const [i, d] of all.entries()) {
    const piece = d.piece;
    // #56: "2 parts in 3 pieces" can run into the yield; then the yield takes a line of its
    // own, kept on the page with the title and count above it (all the lines reserved at
    // once). A count naming the strips of several parts wraps rather than being cut short. A
    // piece with no strips reads "13 parts" on one line as before, so a booklet with no
    // glue-up is the same as it was. #238: pieces cut the same are one entry, with every
    // piece's number in its title, on as many lines as that takes, and what each one holds.
    const yieldText = drawingYield(d, r);
    const several = d.pieces.length > 1;
    const wraps = several || piece.placements.some((q) => q.strip);
    const counts = wraps ? wrapList(drawingCount(d), 10, right - left - 340) : [fit(drawingCount(d), 10, right - left - 340)];
    const named = `${i + 1}. ${drawingTitle(d)}`;
    const titles = several ? wrap(named, 10, 330) : [fit(named, 10, 330)];
    const runs = wraps && (counts.length > 1 || left + 340 + textWidth(counts[0], 10) + 8 > right - textWidth(yieldText, 10));
    const beside = counts.length + (runs ? 1 : 0);
    const lines = Math.max(titles.length, beside);
    need(14 * lines);
    titles.forEach((t, k) => p.text(left, y - 14 * k, t, 10));
    counts.forEach((c, k) => p.text(left + 340, y - 14 * k, c, 10));
    p.text(right, y - 14 * (beside - 1), yieldText, 10, { align: "right" });
    y -= 14 * lines;
  }
  y -= 12;
  need(30);
  wrap(nestNote(n, r), 8.5, right - left).forEach((l) => {
    p.text(left, y, l, 8.5, { gray: 0.35 });
    y -= 11;
  });
}

function piecePages(doc: PdfDoc, of: Drawing, page: string, title: string, r: Units) {
  const piece = of.piece;
  const several = of.pieces.length > 1;
  const [W, H] = LANDSCAPE;
  const left = 40;
  const right = W - 40;
  const p = doc.page(LANDSCAPE);
  let y = H - 44;
  const heading = `${title}: ${drawingTitle(of)}`;
  const headings = several ? wrap(heading, 14, right - left - 50, true) : [heading];
  headings.forEach((l, k) => p.text(left, y - 17 * k, l, 14, { bold: true }));
  p.text(right, y, page, 9, { align: "right", gray: 0.35 });
  y -= 17 * (headings.length - 1) + 16;
  p.text(left, y, `${stockSize(piece, r)} · grain ${piece.grain === "none" ? "none" : "along the length"} · ${drawingYield(of, r)}${piece.guillotine ? "" : " · not every part comes free in straight cuts"}`, 9, { gray: 0.35 });
  y -= 18;
  // The diagram, to scale, as wide as the page allows (at most 250 pt tall).
  const d = diagram(piece);
  const scale = Math.min((right - left) / d.width, 250 / d.height);
  const top = y;
  const X = (x: number) => left + x * scale;
  const Y = (yy: number) => top - yy * scale;
  p.rect(X(0), Y(d.height), d.width * scale, d.height * scale, { fill: 0.9, stroke: 0, width: 0.8 });
  if (d.usable) p.rect(X(d.usable.x), Y(d.usable.y + d.usable.h), d.usable.w * scale, d.usable.h * scale, { stroke: 0.55, width: 0.4 });
  // Each cut's number, where it starts; the text on the parts keeps clear of them.
  const numbers = d.cuts.map((c) => ({ text: String(c.c.n), x: X(c.x1) + 1.5, y: Y(c.y1) - 6.5, size: 5.5 }));
  for (const [i, q] of d.parts.entries()) {
    const [x, yy, w, h] = [X(q.x), Y(q.y + q.h), q.w * scale, q.h * scale];
    const size = (text: string) => Math.min(8, h - 2, (w - 2) / (text.length * 0.6));
    const label = placeLabel(of.parts[i].map((o) => o.tag), size, TEXT_MIN);
    p.rect(x, yy, w, h, { fill: 1, stroke: 0.15, width: 0.6 });
    const lines = partLines(w, h, partText(piece, q.p, r, label), {
      label: Math.max(4, size(label)),
      max: 8,
      min: TEXT_MIN,
      pad: 3,
      width: (s, size, role) => textWidth(s, size, role === "label"),
      avoid: numbers.map((c) => ({ x: c.x - x, y: yy + h - (c.y + c.size), w: textWidth(c.text, c.size, true), h: c.size })),
    });
    for (const l of lines) for (const t of l.words) p.text(x + t.x, yy + h - l.y, t.text, t.size, { bold: t.role === "label" });
  }
  for (const c of d.cuts) p.line(X(c.x1), Y(c.y1), X(c.x2), Y(c.y2), 0.5, 0.45);
  for (const c of numbers) p.text(c.x, c.y, c.text, c.size, { bold: true, gray: 0.25 });
  y = top - d.height * scale - 22;
  // Two columns: parts, and the cut sequence.
  const colW = (right - left - 24) / 2;
  const startY = y;
  const parts = piece.placements.flatMap((q, i) => {
    const text = `${tagsText(of.parts[i])}  ${q.name}${stripText(q)}  ${dims(...placedSize(q), r)} ${sizeUnit(r)}${q.turned ? " (turned)" : ""}${q.not_solid ? ` · ${NOT_SOLID_NOTE}` : ""}`;
    // #238: every tag is there, on as many lines as they take.
    return several ? wrap(text, 9, colW - 12).map((l, k) => (k ? `    ${l}` : l)) : [text];
  });
  const cuts = piece.cuts.map((c) => `${c.n}. ${cutText(c, r)}`);
  const lineH = 11.5;
  const bottom = 40;
  const first = p;
  // Each column starts under the diagram; one that runs off the page goes on over
  // continuation pages of its own.
  const write = (lines: string[], heading: string, x0: number) => {
    let page = first;
    let x = x0;
    let yy = startY;
    page.text(x, yy, heading, 10, { bold: true });
    yy -= 14;
    for (const l of lines) {
      if (yy < bottom) {
        page = doc.page(LANDSCAPE);
        page.text(left, H - 44, `${title}: ${drawingNumber(of)} (continued)`, 11, { bold: true });
        x = left;
        yy = H - 66;
        page.text(x, yy, `${heading} (continued)`, 10, { bold: true });
        yy -= 14;
      }
      page.text(x, yy, fit(l, 9, x === left && x0 !== left ? right - left : colW), 9);
      yy -= lineH;
    }
  };
  write(parts, `Parts (${piece.placements.length}${several ? " on each" : ""})`, left);
  write(cuts, `Cut sequence (${cuts.length})`, left + colW + 24);
}

/** The booklet. `title`: the model's name. */
export function nestingPdf(n: Nesting, title: string, r: Units): Uint8Array {
  const doc = new PdfDoc({ title: `Nesting: ${title}`, creator: "Sawhorse" });
  const all = drawings(n.pieces);
  summaryPages(doc, n, all, title, r);
  all.forEach((d, i) => piecePages(doc, d, `${i + 1} / ${all.length}`, title, r));
  return doc.bytes();
}

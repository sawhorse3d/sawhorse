// The nesting as a PDF booklet (lane 9), through the cut list's own PDF writer: a summary
// page (what to buy, by stock and by nominal size, the yield, the settings, anything no
// stock takes, and an index of the pieces), then one landscape page per stock piece: its
// cutting diagram to scale, the parts on it and its cut sequence. With job sheets, each router
// sheet's page is followed by its job sheet (src/nesting/jobsheet.ts), and the part labels
// (src/nesting/partlabels.ts) close the booklet on pages of their own.
import type { Nesting, StockPiece } from "../kernel/types";
import { fit, LETTER, PdfDoc, textWidth, winAnsi, type PdfPage } from "../cutlist/pdf";
import { NOT_SOLID_NOTE } from "../cutlist/format";
import type { JobPrefs } from "../cam/jobs";
import { SAW_CUTS_HEADING } from "./sawFinish";
import { bitName, feedText, LAYER_ZERO, narrowestText, orderSummary, stepBefore, stepText, type JobSheet } from "./jobsheet";
import { labelPages, paperSize, partLabels } from "./partlabels";
import { amountText, BANDING_PLACEHOLDER, boughtText, moneyText, ROUNDING_NOTE, SHOP_CATEGORIES, type PricedList, type ShopPrefs } from "../cutlist/shopping";
import { diagram } from "./diagram";
import { area, cutSequence, dims, SAW_CUT_NOTES, sawAfterScore, glueText, len, nestNote, nestSummary, pct, pieceCount, pieceNumber, pieceTitle, pieceYield, placedSize, reasonText, settingsText, sizeUnit, stockSize, stripText, type Units } from "./format";

const LANDSCAPE: [number, number] = [LETTER[1], LETTER[0]];

/** Text lines that wrap at `width` points (Helvetica at `size`). */
function wrap(s: string, size: number, width: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of s.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (textWidth(next, size) > width && line) {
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

function summaryPages(doc: PdfDoc, n: Nesting, title: string, r: Units) {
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
  for (const piece of n.pieces) {
    // #56: "2 parts in 3 pieces" can run into the yield; then the yield takes a line of its
    // own, kept on the page with the title and count above it (all the lines reserved at
    // once). A count naming the strips of several parts wraps rather than being cut short. A
    // piece with no strips reads "13 parts" on one line as before, so a booklet with no
    // glue-up is the same as it was.
    const yieldText = pieceYield(piece, r);
    const strips = piece.placements.some((q) => q.strip);
    const counts = strips ? wrapList(pieceCount(piece), 10, right - left - 340) : [fit(pieceCount(piece), 10, right - left - 340)];
    const runs = strips && (counts.length > 1 || left + 340 + textWidth(counts[0], 10) + 8 > right - textWidth(yieldText, 10));
    need(14 * (counts.length + (runs ? 1 : 0)));
    p.text(left, y, fit(`${piece.index}. ${pieceTitle(piece)}`, 10, 330), 10);
    counts.forEach((c, k) => {
      if (k) y -= 14;
      p.text(left + 340, y, c, 10);
    });
    if (runs) y -= 14;
    p.text(right, y, yieldText, 10, { align: "right" });
    y -= 14;
  }
  y -= 12;
  need(30);
  wrap(nestNote(n, r), 8.5, right - left).forEach((l) => {
    p.text(left, y, l, 8.5, { gray: 0.35 });
    y -= 11;
  });
}

function piecePages(doc: PdfDoc, n: Nesting, piece: StockPiece, title: string, r: Units) {
  const [W, H] = LANDSCAPE;
  const left = 40;
  const right = W - 40;
  const p = doc.page(LANDSCAPE);
  let y = H - 44;
  p.text(left, y, `${title}: ${pieceTitle(piece)}`, 14, { bold: true });
  p.text(right, y, `${piece.index} / ${n.pieces.length}`, 9, { align: "right", gray: 0.35 });
  y -= 16;
  p.text(left, y, `${stockSize(piece, r)} · grain ${piece.grain === "none" ? "none" : "along the length"} · ${pieceYield(piece, r)}${piece.guillotine ? "" : " · not every part comes free in straight cuts"}`, 9, { gray: 0.35 });
  y -= 18;
  // The diagram, to scale, as wide as the page allows (at most 250 pt tall).
  const d = diagram(piece);
  const scale = Math.min((right - left) / d.width, 250 / d.height);
  const top = y;
  const X = (x: number) => left + x * scale;
  const Y = (yy: number) => top - yy * scale;
  p.rect(X(0), Y(d.height), d.width * scale, d.height * scale, { fill: 0.9, stroke: 0, width: 0.8 });
  if (d.usable) p.rect(X(d.usable.x), Y(d.usable.y + d.usable.h), d.usable.w * scale, d.usable.h * scale, { stroke: 0.55, width: 0.4 });
  for (const q of d.parts) {
    const [x, yy, w, h] = [X(q.x), Y(q.y + q.h), q.w * scale, q.h * scale];
    p.rect(x, yy, w, h, { fill: 1, stroke: 0.15, width: 0.6 });
    const head = `${q.p.tag} ${q.p.name}`;
    const size = dims(q.p.dy, q.p.dx, r);
    if (h >= 20 && textWidth(head, 8, true) <= w - 4) {
      p.text(x + w / 2, yy + h / 2 + 1, head, 8, { bold: true, align: "center" });
      if (textWidth(size, 7) <= w - 4) p.text(x + w / 2, yy + h / 2 - 8, size, 7, { align: "center", gray: 0.3 });
    } else {
      const fs = Math.max(4, Math.min(8, h - 2, (w - 2) / (q.p.tag.length * 0.6)));
      p.text(x + w / 2, yy + h / 2 - fs / 3, q.p.tag, fs, { bold: true, align: "center" });
    }
  }
  for (const c of d.cuts) {
    p.line(X(c.x1), Y(c.y1), X(c.x2), Y(c.y2), 0.5, 0.45);
    p.text(X(c.x1) + 1.5, Y(c.y1) - 6.5, String(c.c.n), 5.5, { bold: true, gray: 0.25 });
  }
  y = top - d.height * scale - 22;
  // Two columns: parts, and the cut sequence.
  const colW = (right - left - 24) / 2;
  const startY = y;
  const parts = piece.placements.map((q) => `${q.tag}  ${q.name}${stripText(q)}  ${dims(...placedSize(q), r)} ${sizeUnit(r)}${q.turned ? " (turned)" : ""}${q.not_solid ? ` · ${NOT_SOLID_NOTE}` : ""}`);
  const afterScore = sawAfterScore(n, piece);
  const cuts = cutSequence(n, piece, r);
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
        page.text(left, H - 44, `${title}: ${pieceNumber(piece)} (continued)`, 11, { bold: true });
        x = left;
        yy = H - 66;
        page.text(x, yy, `${heading} (continued)`, 10, { bold: true });
        yy -= 14;
      }
      page.text(x, yy, fit(l, 9, x === left && x0 !== left ? right - left : colW), 9);
      yy -= lineH;
    }
  };
  write(parts, `Parts (${parts.length})`, left);
  // Finish on the saw: a router sheet's straight cuts are what the saw does after the score.
  // The saw's notes (no fence sizes) come first, wrapped to the column.
  const notes = afterScore ? SAW_CUT_NOTES.flatMap((t) => wrap(t, 9, colW)) : [];
  write([...notes, ...cuts], afterScore ? `${SAW_CUTS_HEADING} (${cuts.length})` : `Cut sequence (${cuts.length})`, left + colW + 24);
}

/** A router sheet's job sheet, on portrait pages: the same as its text file, with a box to
 * tick for each layer. */
function jobPages(doc: PdfDoc, js: JobSheet, title: string, size: [number, number]) {
  const [W, H] = size;
  const left = 48;
  const right = W - 48;
  const bottom = 48;
  let p: PdfPage = doc.page(size);
  let y = H - 52;
  const need = (h: number) => {
    if (y - h < bottom) {
      p = doc.page(size);
      y = H - 52;
      p.text(left, y, `Job sheet: ${js.number} (continued)`, 11, { bold: true });
      y -= 22;
    }
  };
  const para = (s: string, size = 9, x = left, opts: { bold?: boolean; gray?: number } = {}) => {
    for (const l of wrap(s, size, right - x)) {
      need(size + 3);
      p.text(x, y, l, size, opts);
      y -= size + 3;
    }
  };
  const field = (label: string, value: string, x = left) => {
    const lines = wrap(value, 9, right - x - 88);
    need(lines.length * 12);
    p.text(x, y, label, 8, { bold: true, gray: 0.35 });
    lines.forEach((l, i) => p.text(x + 88, y - i * 12, l, 9));
    y -= lines.length * 12 + 1;
  };
  const head = (s: string) => {
    y -= 8;
    need(36);
    p.text(left, y, s, 12, { bold: true });
    y -= 6;
    p.line(left, y, right, y, 0.6);
    y -= 13;
  };
  p.text(left, y, `Job sheet: ${js.number}`, 16, { bold: true });
  p.text(right, y, title, 9, { align: "right", gray: 0.35 });
  y -= 20;
  field("DXF", js.file);
  field("Label in file", js.label);
  field("Stock", js.stock);
  field("Material", js.material);
  field("Thickness", js.thickness);
  field("XY zero", js.datum);
  field("Z zero", js.zZero);
  field("Feeds", js.setup);
  for (const n of js.notes) para(`! ${n}`, 9, left, { bold: true });
  head(`Layers (${js.layers.length}): tick each cut layer when it has its toolpath`);
  para("Every layer except STOCK and LABELS must have a toolpath: a layer with shapes and no toolpath is a cut that will not be made. These are the file's own layers, in its order.", 8.5, left, { gray: 0.3 });
  for (const l of js.layers) {
    y -= 5;
    need(28);
    const x = left + 15;
    // A box to tick for each cut layer; STOCK and LABELS are reference, with none.
    if (l.cut) p.rect(left, y - 2, 9, 9, { stroke: 0, width: 0.8 });
    p.text(x, y, l.cut ? `${l.exportName ?? l.name}  (${l.shapes} shape${l.shapes === 1 ? "" : "s"})` : `${l.name}  (reference: no toolpath)`, 10, { bold: true });
    y -= 14;
    if (!l.cut) {
      field("What", l.toolpath.replace(/^Reference: no toolpath\. /, ""), x);
      continue;
    }
    field("Toolpath", l.toolpath, x);
    if (l.depth) field("Depth", l.depth, x);
    field("Bit", l.tool ? `${bitName(l.tool, js.metric)}: ${l.toolWhy}` : `CHOOSE A BIT: ${l.toolWhy}`, x);
    if (l.narrowest) field("Narrowest", narrowestText(l, js.metric), x);
    for (const t of l.fitNotes) field("Fit", t, x);
    for (const f of l.feeds) field(f.label, feedText(f), x);
    for (const w of l.warnings) field(w.level === "stop" ? "STOP" : "Check", w.text, x);
  }
  y -= 4;
  para(LAYER_ZERO, 8.5, left, { gray: 0.3 });
  head(`Cut order: ${orderSummary(js)}`);
  para("Drills and pockets first, cutouts next, profiles last, so the parts stay held down while their inside cuts are made. Within that, the layers that share a bit are cut together.", 8.5, left, { gray: 0.3 });
  js.order.forEach((s, k) => {
    for (const b of stepBefore(s)) para(b.replace(/^\w/, (c) => c.toUpperCase()), 8, left + 15, { gray: 0.4 });
    para(stepText(s, k, js.metric), 9, left + 6, { bold: !s.tool || s.misfit.length > 0 });
  });
  if (js.finish) {
    y -= 3;
    for (const l of js.finish) para(l, 9, left, { bold: true });
  }
  head(`Parts (${js.parts.length}), smallest first`);
  para(js.holdDown, 8.5, left, { gray: 0.3 });
  for (const q of js.parts) {
    y -= 3;
    para(`${q.holdDown ? "HOLD DOWN  " : ""}${q.tag} ${q.name}${q.cabinet ? ` (${q.cabinet})` : ""}: ${q.size}`, 9.5, left, { bold: true });
    field("Face up", q.faceUp, left + 15);
    field("Grain", q.grainText, left + 15);
  }
  head("FLIP_ layers");
  if (js.flip.length) for (const t of js.flip) para(t);
  else para("None on this sheet.");
  if (js.compression) {
    head("Compression bit");
    para(js.compression);
  }
  if (js.saw) {
    head("Track saw");
    para(js.saw);
  }
}

/** Job sheets for the booklet: one per router sheet, the label settings, and the title. */
export interface BookletJobs {
  sheets: JobSheet[];
  prefs: JobPrefs;
}

/** The shopping list priced at the shop's prices, for the booklet. */
export interface BookletShopping {
  priced: PricedList;
  prefs: ShopPrefs;
  locale?: string;
}

/** Money the PDF's fonts can write: the locale's way when every character is one Helvetica
 * has, else the plain number and the currency's code ("1,234.50 PLN"). */
function pdfMoney(v: number, prefs: ShopPrefs, locale?: string): string {
  const t = moneyText(v, prefs.currency, locale).replace(/[\u00a0\u202f]/g, " ");
  if (!winAnsi(t).includes(63) || t.includes("?")) return t;
  return `${moneyText(v, null, locale).replace(/[\u00a0\u202f]/g, " ")}${prefs.currency ? ` ${prefs.currency}` : ""}`;
}

/** The shopping list page(s): each row with what is needed, what to buy, its price and cost;
 * the totals and what they leave out; the labour line. */
function shoppingPages(doc: PdfDoc, title: string, shop: BookletShopping) {
  const { priced, prefs, locale } = shop;
  const money = (v: number) => pdfMoney(v, prefs, locale);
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
      p.text(left, y, `Shopping list: ${title} (continued)`, 11, { bold: true });
      y -= 24;
    }
  };
  const para = (s: string, size: number, gray = 0) => {
    for (const l of wrap(s, size, right - left)) {
      need(size + 3);
      p.text(left, y, l, size, { gray });
      y -= size + 3;
    }
  };
  p.text(left, y, `Shopping list: ${title}`, 18, { bold: true });
  y -= 20;
  para(`Prices are the shop's${prefs.currency ? `, in ${prefs.currency}` : ""}. Sheets and boards are the nesting's; hardware is what each part carries, times how many of it there are.`, 9, 0.35);
  y -= 8;
  const cols: [string, number, boolean][] = [
    ["Item", left, false],
    ["Needs", left + 250, true],
    ["Buy", left + 340, true],
    ["Price", left + 420, true],
    ["Cost", right, true],
  ];
  for (const c of SHOP_CATEGORIES) {
    const rows = priced.rows.filter((r) => r.category === c.id);
    if (c.id === "tools" && !rows.length) continue;
    need(40);
    const over = rows[0]?.overage ?? prefs.overage[c.id];
    p.text(left, y, `${c.label}${rows.length ? ` · overage ${over}%` : ""}`, 12, { bold: true });
    y -= 15;
    if (!rows.length) {
      para(c.id === "banding" ? BANDING_PLACEHOLDER : `No ${c.label.toLowerCase()}.`, 9, 0.35);
      y -= 6;
      continue;
    }
    for (const [label, x, alignRight] of cols) p.text(x, y, label.toUpperCase(), 7.5, { bold: true, gray: 0.35, align: alignRight ? "right" : "left" });
    y -= 4;
    p.line(left, y, right, y, 0.6);
    y -= 12;
    for (const r of rows) {
      // The name wraps (a part number is never cut off); the numbers sit on its first line.
      const lines = wrap(`${r.sku ? `${r.sku} · ` : ""}${r.name}${r.material ? ` · ${r.material}` : ""}${r.saw ? " · track saw" : ""}`, 9, 200);
      need(12 * lines.length + 2);
      lines.slice(1).forEach((l, k) => p.text(left, y - 11 * (k + 1), l, 9));
      p.text(left, y, lines[0] ?? "", 9);
      p.text(left + 250, y, fit(amountText(r.need, r.unit), 9, 80), 9, { align: "right" });
      p.text(left + 340, y, fit(boughtText(r, r.buyOver), 9, 85), 9, { align: "right" });
      p.text(left + 420, y, r.price === null ? "price not set" : `${money(r.price)} / ${r.per}`, 8, { align: "right" });
      p.text(right, y, r.costOver === null ? "price not set" : money(r.costOver), 9, { align: "right", bold: r.costOver !== null });
      y -= 12 + 11 * (lines.length - 1);
    }
    y -= 8;
  }
  need(60);
  p.line(left, y + 4, right, y + 4, 0.8);
  y -= 10;
  p.text(left, y, "Total with overage", 11, { bold: true });
  p.text(right, y, money(priced.totalOver), 11, { bold: true, align: "right" });
  y -= 15;
  p.text(left, y, "Total without overage", 10);
  p.text(right, y, money(priced.total), 10, { align: "right" });
  y -= 18;
  if (priced.unpriced.length) para(`The totals leave out ${priced.unpriced.length} row${priced.unpriced.length === 1 ? "" : "s"} with no price: ${priced.unpriced.map((r) => r.name).join(", ")}.`, 9.5);
  else para("Every row is priced.", 9.5);
  y -= 6;
  if (priced.labour !== null) {
    para(`Labour you saved (for fun): ${prefs.labour.hours} hours at ${money(prefs.labour.rate ?? 0)} per hour, ${money(priced.labour)}.`, 9.5);
    y -= 6;
  }
  para(`${ROUNDING_NOTE} Overage percentages are assumptions you set, not facts.`, 8.5, 0.35);
}

/** The booklet. `title`: the model's name. With `shop`, a shopping list follows the summary.
 * With `jobs`, each router sheet's job sheet follows its page, and the part labels come last,
 * on pages of their own. */
export function nestingPdf(n: Nesting, title: string, r: Units, shop?: BookletShopping, jobs?: BookletJobs): Uint8Array {
  const doc = new PdfDoc({ title: `Nesting: ${title}`, creator: "Sawhorse" });
  summaryPages(doc, n, title, r);
  const first = doc.pages[0];
  if (shop && shop.priced.rows.length) shoppingPages(doc, title, shop);
  for (const piece of n.pieces) {
    piecePages(doc, n, piece, title, r);
    const js = jobs?.sheets.find((j) => j.index === piece.index);
    // The job sheets are printed on the label paper's size (letter or A4); the rest of the
    // booklet stays letter, as it was.
    if (js && !piece.saw) jobPages(doc, js, title, paperSize(jobs!.prefs.labels.paper));
  }
  if (jobs) {
    const pages = labelPages(doc, partLabels(jobs.sheets), jobs.prefs);
    // Said on the first page, in its bottom margin: which pages go on label sheets.
    if (pages) first.text(48, 30, `Part labels: page${pages.first === pages.last ? ` ${pages.first}` : `s ${pages.first} to ${pages.last}`}. Print only ${pages.first === pages.last ? "that page" : "those pages"} on label sheets, after a test page on plain paper.`, 8, { gray: 0.35 });
  }
  return doc.bytes();
}

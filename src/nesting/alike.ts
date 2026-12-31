// Pieces of stock that come out the same are drawn once (#238), decided here for the pane
// and the PDF booklet: a woodworker with four boards to cut alike sets the saw once.
import type { NestCut, Placement, StockPiece } from "../kernel/types";

/** One diagram: a piece of stock, and the others that are cut just as it is. */
export interface Drawing {
  /** The first of them, the one that is drawn. */
  piece: StockPiece;
  /** All of them, in the order the nesting has them. */
  pieces: StockPiece[];
  /** What lies at the place of `piece.placements[i]` on each of `pieces`, in their order. */
  parts: Placement[][];
}

/** Lengths this close are the same (metres): 0.0001 mm, a hundredth of the finest step any
 * length is shown at (`fineU`), and far over what rounding does to a computed length. */
const SAME = 1e-7;
const near = (a: number, b: number) => Math.abs(a - b) <= SAME;

/** The tag of the part a placement is of: its own, or for a strip ("4a.1") its part's. */
export function partTag(q: Placement): string {
  return q.strip ? q.tag.slice(0, q.tag.lastIndexOf(".")) : q.tag;
}

function sameStock(a: StockPiece, b: StockPiece): boolean {
  return (
    a.group === b.group &&
    a.kind === b.kind &&
    a.stock === b.stock &&
    a.material === b.material &&
    a.grain === b.grain &&
    a.guillotine === b.guillotine &&
    near(a.length, b.length) &&
    near(a.width, b.width) &&
    near(a.thickness, b.thickness) &&
    near(a.trim, b.trim) &&
    near(a.kerf, b.kerf) &&
    a.usable.every((v, i) => near(v, b.usable[i]))
  );
}

function sameCuts(a: NestCut[], b: NestCut[]): boolean {
  return a.length === b.length && a.every((c, i) => c.n === b[i].n && c.dir === b[i].dir && c.trim === b[i].trim && near(c.at, b[i].at) && near(c.from, b[i].from) && near(c.to, b[i].to) && near(c.size, b[i].size));
}

/** A part of the same row (so of the same name and size), lying in the same place. */
function samePlace(a: Placement, b: Placement): boolean {
  return a.row === b.row && a.turned === b.turned && a.strip?.n === b.strip?.n && a.strip?.of === b.strip?.of && near(a.x, b.x) && near(a.y, b.y) && near(a.dx, b.dx) && near(a.dy, b.dy);
}

/** `b`'s placements in the order of `a`'s, each at the same place; null when they differ. */
function matched(a: Placement[], b: Placement[]): Placement[] | null {
  if (a.length !== b.length) return null;
  const out: Placement[] = [];
  let left: Placement[] | null = null;
  for (const [i, q] of a.entries()) {
    // Nearly always in the same order; looked for only when not.
    if (!left && samePlace(q, b[i])) {
      out.push(b[i]);
      continue;
    }
    left ??= b.slice(i);
    const at = left.findIndex((o) => samePlace(q, o));
    if (at < 0) return null;
    out.push(left.splice(at, 1)[0]);
  }
  // Strips of one part on `a` are strips of one part on `b` too, and of two parts of two.
  const there = new Map<string, string>();
  const back = new Map<string, string>();
  for (const [i, q] of a.entries()) {
    if (!q.strip) continue;
    const [s, t] = [partTag(q), partTag(out[i])];
    if ((there.get(s) ?? t) !== t || (back.get(t) ?? s) !== s) return null;
    there.set(s, t);
    back.set(t, s);
  }
  return out;
}

/** The diagrams to draw for `pieces`: those that come out the same are one, standing where
 * the first of them stood, next to it or not. The same stock and settings, parts of the
 * same rows of the cut list at the same places, and the same cuts in the same order. */
export function drawings(pieces: StockPiece[]): Drawing[] {
  const out: Drawing[] = [];
  // Only pieces with as many cuts and parts of the same rows are compared.
  const like = new Map<string, Drawing[]>();
  for (const piece of pieces) {
    const rows = piece.placements.map((q) => q.row).sort((a, b) => a - b);
    const key = `${piece.group} ${piece.cuts.length} ${rows.join(",")}`;
    const seen = like.get(key) ?? [];
    let found = false;
    for (const d of seen) {
      const parts = sameStock(d.piece, piece) && sameCuts(d.piece.cuts, piece.cuts) ? matched(d.piece.placements, piece.placements) : null;
      if (!parts) continue;
      d.pieces.push(piece);
      parts.forEach((q, i) => d.parts[i].push(q));
      found = true;
      break;
    }
    if (found) continue;
    const d: Drawing = { piece, pieces: [piece], parts: piece.placements.map((q) => [q]) };
    out.push(d);
    seen.push(d);
    like.set(key, seen);
  }
  return out;
}

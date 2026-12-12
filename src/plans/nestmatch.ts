// The nest's pieces matched to a cabinet's planner parts. The kernel names a placement by its PART
// ("Drawer side"), and several parts of a cabinet can share that name (a drawer base's sides, each
// drawer height its own part). The cut list's rows are in the Outliner's order, which need not be the
// planner's (a saved kitchen had every cabinet's parts last to first), so a row's place does not say which part it is. What does: the model object a piece was cut
// from keeps its copy's own name ("Drawer 2 right"), and a piece is as big as its part.
import type { Placement } from "../kernel/types";
import { assemblyIndex } from "../lib/assembly";
import type { ReviewInput } from "../review/packet";

/** One nest placement, its sheet label ("S3", "B2"), the model object that owns it (null: none) and the name of the
 * model part it was cut from ("Drawer 2 right"; none for a solid in no component). */
export interface NestPiece {
  p: Placement;
  sheet: string;
  owner: { id: number; name: string } | null;
  copy?: string;
}
/** A planner part as the matching reads it. `blank`: its size, in any order of the axes. */
export interface MatchPart {
  name: string;
  blank?: readonly number[];
  copies: readonly { name?: string }[];
}

/** Every placement by the owner it belongs to, and the ones no owner holds. */
export function nestPieces(input: ReviewInput): { byOwner: Map<number, NestPiece[]>; orphans: NestPiece[] } {
  const ownerOf = assemblyIndex({ nodes: input.nodes, objects: input.objects ?? [] });
  const names = new Map(input.nodes.map((n) => [n.id, n.name ?? n.label]));
  const byOwner = new Map<number, NestPiece[]>();
  const orphans: NestPiece[] = [];
  for (const pc of input.nesting?.pieces ?? []) {
    const sheet = `${pc.kind === "sheet" ? "S" : "B"}${pc.index}`;
    for (const p of pc.placements) {
      const owner = ownerOf(p.item);
      const q: NestPiece = { p, sheet, owner: owner ? { id: owner.id, name: owner.name } : null, ...("node" in p.item ? { copy: names.get(p.item.node) } : {}) };
      if (!owner) orphans.push(q);
      else {
        const list = byOwner.get(owner.id);
        if (list) list.push(q);
        else byOwner.set(owner.id, [q]);
      }
    }
  }
  return { byOwner, orphans };
}

/** A strip of a glue-up comes after its copy's first strip; a copy's pieces read in strip order, then by tag. */
const inCopy = (a: NestPiece, b: NestPiece) => (a.p.strip?.n ?? 1) - (b.p.strip?.n ?? 1) || a.p.tag.localeCompare(b.p.tag, undefined, { numeric: true });

/** Two sizes this close are read as one: 0.2 mm (a reading tolerance, not a cut). */
const SAME = 2e-4;
const bySize = (v: readonly number[]) => [...v].sort((x, y) => x - y);
const sameSize = (part: MatchPart, q: NestPiece) => {
  if (!part.blank) return true;
  const a = bySize(part.blank);
  const b = bySize(q.p.size);
  return a.every((v, k) => Math.abs(v - b[k]) <= SAME);
};

/**
 * Each planner part's copies given their pieces: first the piece cut from the model part of that copy's own name, then, for a
 * copy with none, the next piece of the part's name and size (in the cut list's order). A piece of another size is never given:
 * a copy with no piece reads "-", and what no copy takes is `leftover`. A glue-up's strips are one piece of work, given together.
 */
export function matchPieces(parts: readonly MatchPart[], placed: NestPiece[]): { copies: NestPiece[][][]; leftover: NestPiece[] } {
  const copies = parts.map((p) => p.copies.map((): NestPiece[] => []));
  // What is cut as one (a piece, or every strip of a glue-up), by part name, in the cut list's order.
  const groups = new Map<string, NestPiece[]>();
  for (const q of placed) {
    const k = JSON.stringify([q.p.name, q.p.row, q.p.copy]);
    const g = groups.get(k);
    if (g) g.push(q);
    else groups.set(k, [q]);
  }
  const free = new Map<string, NestPiece[][]>();
  for (const g of [...groups.values()].sort(([a], [b]) => a.p.row - b.p.row || a.p.copy - b.p.copy)) {
    const list = free.get(g[0].p.name);
    if (list) list.push(g.sort(inCopy));
    else free.set(g[0].p.name, [g.sort(inCopy)]);
  }
  const give = (fits: (part: MatchPart, copy: string, q: NestPiece) => boolean) =>
    parts.forEach((part, i) =>
      part.copies.forEach((c, j) => {
        if (copies[i][j].length) return;
        const list = free.get(part.name) ?? [];
        const k = list.findIndex(([q]) => sameSize(part, q) && fits(part, c.name ?? part.name, q));
        if (k >= 0) copies[i][j] = list.splice(k, 1)[0];
      }),
    );
  give((_, copy, q) => q.copy === copy);
  give(() => true);
  const taken = new Set(copies.flat(2));
  return { copies, leftover: placed.filter((q) => !taken.has(q)) };
}

/** The tags of some pieces, in order ("12a, 12a2"), or "-" when there are none. */
export const labelsOf = (pieces: NestPiece[]): string => pieces.map((q) => q.p.tag).join(", ") || "-";

/** Each planner part's label: the tags of its copies' pieces, in copy order ("28a, 28b"); "-" for a part the nest does not place. */
export function partLabels(parts: readonly MatchPart[], placed: NestPiece[]): string[] {
  const { copies } = matchPieces(parts, placed);
  return copies.map((c) => labelsOf(c.flat()));
}

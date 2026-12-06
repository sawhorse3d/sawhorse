// A cabinet's parts as pieces, in groups, for the fit report and the assembly guide. A piece is one
// copy of one part, with its edge bands added as boxes on its edges, so it is the size it is when
// built (the planner draws a banded part as its cut blank). Lengths are metres, in the model's axes
// (x across, y back, z up). Nothing here draws or moves a part.
import type { EdgeName, Part } from "../../plugins/cabinet-generator/cabinet.js";
import { partMesh } from "../../plugins/cabinet-generator/mesh.js";
import { letterOf } from "../plans/assembly";
import { boundsOf, type Mesh, type Placed, type Run, type V3 } from "../plugins/solid";
import { lineRuns } from "./runs";

export type GroupKind = "box" | "drawer" | "tray" | "doors" | "ends";
export interface Piece {
  /** The copy's name: "Drawer 1 left". */
  name: string;
  /** The part's name: "Drawer side". */
  part: string;
  material: string;
  /** The cut size, x, y, z as it stands in the cabinet. */
  blank: V3;
  /** The finished size (the blank plus its bands); the blank's when nothing is banded. */
  finished: V3;
  /** A, B, C ... by the part's place in the plan: `letterOf` of src/plans/assembly.ts. */
  letter: string;
  group: string;
  /** solids[0] is the cut blank. Each further one is an edge band, a box. They move together. */
  solids: Placed[];
}
export interface Group {
  id: string;
  title: string;
  kind: GroupKind;
  pieces: Piece[];
}

/** Each edge's normal axis and whether it is the high side (`EDGE_AXES` in cabinet.js, as data here). */
const EDGE: Record<EdgeName, [0 | 1 | 2, boolean]> = { front: [1, false], left: [0, false], right: [0, true], bottom: [2, false], top: [2, true] };

/** The bands of one copy as boxes, each at its place on the finished box (min = at - offset). */
function bandSolids(part: Part, at: V3, name: string): Placed[] {
  if (!part.bands?.length) return [];
  // Fail closed: a band with no finished size to stand on is a planner fault, not a part without bands.
  if (!part.finished) throw new Error(`${part.name}: banded, with no finished size`);
  const fin = part.finished as V3;
  const off = part.offset ?? [0, 0, 0];
  const min = at.map((v, k) => v - off[k]) as V3;
  return part.bands.map((b) => {
    const [n, high] = EDGE[b.edge];
    const [a, c] = [0, 1, 2].filter((k) => k !== n);
    const len = fin[a] >= fin[c] ? a : c;
    const rest = len === a ? c : a;
    if (Math.abs(b.run - fin[len]) > 1e-6) throw new Error(`${part.name}: a band's run is not its edge's length`);
    const lo: V3 = [0, 0, 0];
    const size: V3 = [0, 0, 0];
    lo[n] = high ? min[n] + fin[n] - b.thickness : min[n];
    size[n] = b.thickness;
    lo[len] = min[len] + b.span[0];
    size[len] = b.span[1] - b.span[0];
    lo[rest] = min[rest];
    size[rest] = fin[rest];
    return { name: `${name} band ${b.edge}`, mesh: partMesh("band", size) as unknown as Mesh, at: lo };
  });
}

/** The group a copy belongs to, by its name; the first rule that matches wins. */
function groupOf(name: string): { id: string; title: string; kind: GroupKind } {
  const d = /^Drawer (\d+) /.exec(name);
  if (d) return { id: `drawer-${d[1]}`, title: `Drawer ${d[1]}`, kind: "drawer" };
  const t = /^Tray (\d+) /.exec(name);
  if (t) return { id: `tray-${t[1]}`, title: `Tray ${t[1]}`, kind: "tray" };
  if (/^(Left |Right )?door$/i.test(name) || /^Door \d+$/.test(name)) return { id: "doors", title: "Doors", kind: "doors" };
  if (/(end panel|filler)$/i.test(name)) return { id: "ends", title: "Ends and fillers", kind: "ends" };
  return { id: "box", title: "Box", kind: "box" };
}

/** Every copy of every part that is cut, as a piece. Bought parts (a sink) are left out. */
export function piecesOf(parts: Part[]): Piece[] {
  const out: Piece[] = [];
  parts.forEach((part, i) => {
    if (part.bought) return;
    for (const c of part.copies) {
      const name = c.name ?? part.name;
      const at = c.at as V3;
      out.push({
        name,
        part: part.name,
        material: part.material,
        blank: [...part.blank] as V3,
        finished: [...(part.finished ?? part.blank)] as V3,
        letter: letterOf(i),
        group: groupOf(name).id,
        solids: [{ name, mesh: part.mesh as unknown as Mesh, at }, ...bandSolids(part, at, name)],
      });
    }
  });
  return out;
}

/** The pieces in groups: Box, Drawer 1 ..., Tray 1 ..., Doors, Ends and fillers. Empty groups are left out. */
export function groupsOf(pieces: Piece[]): Group[] {
  const byId = new Map<string, Group>();
  for (const p of pieces) {
    let g = byId.get(p.group);
    if (!g) {
      const { id, title, kind } = groupOf(p.name);
      g = { id, title, kind, pieces: [] };
      byId.set(id, g);
    }
    g.pieces.push(p);
  }
  const rank: Record<GroupKind, number> = { box: 0, drawer: 1, tray: 2, doors: 3, ends: 4 };
  const number = (g: Group) => Number(/-(\d+)$/.exec(g.id)?.[1] ?? 0);
  return [...byId.values()].sort((a, b) => rank[a.kind] - rank[b.kind] || number(a) - number(b));
}

/** The piece's wood along a line: its solids' runs, joined where they touch or overlap (1e-9 m). */
export function pieceRuns(p: Piece, axis: 0 | 1 | 2, pu: number, pv: number): Run[] {
  const all = p.solids.flatMap((s) => lineRuns(s, axis, pu, pv)).sort((a, b) => a[0] - b[0]);
  const out: Run[] = [];
  for (const r of all) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1] + 1e-9) last[1] = Math.max(last[1], r[1]);
    else out.push([r[0], r[1]]);
  }
  return out;
}

/** The box round every solid of the piece. */
export function pieceBounds(p: Piece): { lo: V3; hi: V3 } {
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const s of p.solids) {
    const b = boundsOf(s);
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], b.lo[k]);
      hi[k] = Math.max(hi[k], b.hi[k]);
    }
  }
  return { lo, hi };
}

// Writes a table b-tree in one pass from rows already sorted by rowid: leaf pages packed full,
// then interior pages level by level until one root is left. Big records spill into overflow
// pages exactly as the file format says. Output is compact and deterministic.
import { putVarint } from "./sqlite-encode";
import { pageNumberBytes, PageSink, localSize, pageRoom, writePage, TABLE_INTERIOR, TABLE_LEAF } from "./sqlite-pages";
import { fail } from "./sqlite-record";
import type { RawRow } from "./sqlite-raw";

/** A finished page and the largest rowid at or below it. */
interface Node { page: number; maxRowid: number }

/** The bytes of one table leaf cell; payload beyond the local part goes to new overflow pages. */
export function tableLeafCell(sink: PageSink, row: RawRow): Uint8Array {
  const total = row.payload.length;
  const local = localSize(total, sink.usable, false);
  const prefix = [...putVarint(total), ...putVarint(row.rowid)];
  if (local === total) return Uint8Array.of(...prefix, ...row.payload);
  const first = writeOverflow(sink, row.payload.subarray(local));
  const cell = new Uint8Array(prefix.length + local + 4);
  cell.set(prefix);
  cell.set(row.payload.subarray(0, local), prefix.length);
  cell.set(pageNumberBytes(first), prefix.length + local);
  return cell;
}

/** A chain of overflow pages (4-byte next page, then data); returns the first page number. */
function writeOverflow(sink: PageSink, rest: Uint8Array): number {
  const per = sink.usable - 4;
  const count = Math.ceil(rest.length / per);
  const first = sink.alloc();
  for (let i = 1; i < count; i++) sink.alloc();
  for (let i = 0; i < count; i++) {
    const buf = sink.pages[first + i - 1];
    buf.set(pageNumberBytes(i + 1 < count ? first + i + 1 : 0));
    buf.set(rest.subarray(i * per, (i + 1) * per), 4);
  }
  return first;
}

/** Writes the rows (ascending, unique rowids) as a b-tree and returns its root page number. */
export function buildTableTree(sink: PageSink, rows: RawRow[]): number {
  rows.forEach((r, i) => {
    if (i > 0 && r.rowid <= rows[i - 1].rowid) fail("table rows are not in ascending rowid order");
  });
  let level = writeLeaves(sink, rows);
  while (level.length > 1) level = writeInterior(sink, level);
  return level[0].page;
}

function writeLeaves(sink: PageSink, rows: RawRow[]): Node[] {
  const nodes: Node[] = [];
  let cells: Uint8Array[] = [];
  let used = 0;
  let last = 0;
  const flush = (): void => {
    const page = sink.alloc();
    writePage(sink, page, TABLE_LEAF, cells);
    nodes.push({ page, maxRowid: last });
    cells = [];
    used = 0;
  };
  for (const row of rows) {
    const cell = tableLeafCell(sink, row);
    if (used + cell.length + 2 > pageRoom(sink, 2, false)) flush();
    cells.push(cell);
    used += cell.length + 2;
    last = row.rowid;
  }
  if (cells.length > 0 || nodes.length === 0) flush();
  return nodes;
}

/** One level of interior pages over `children`, spread evenly so none has a single child. */
function writeInterior(sink: PageSink, children: Node[]): Node[] {
  const perPage = Math.floor(pageRoom(sink, 2, true) / 15) + 1; // a cell is at most 4 + 9 bytes + 2
  const pages = Math.ceil(children.length / perPage);
  const parents: Node[] = [];
  let from = 0;
  for (let p = 0; p < pages; p++) {
    const take = Math.floor(children.length / pages) + (p < children.length % pages ? 1 : 0);
    const group = children.slice(from, from + take);
    from += take;
    const cells = group.slice(0, -1).map((c) => Uint8Array.of(...pageNumberBytes(c.page), ...putVarint(c.maxRowid)));
    const page = sink.alloc();
    writePage(sink, page, TABLE_INTERIOR, cells, group[group.length - 1].page);
    parents.push({ page, maxRowid: group[group.length - 1].maxRowid });
  }
  return parents;
}

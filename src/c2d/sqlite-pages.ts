// Page buffers for the SQLite writer: a growing list of pages (page 1 reserved for the header
// and sqlite_master), the local-payload size rule, and one function that lays a b-tree page's
// cells out. Format: https://www.sqlite.org/fileformat2.html
import { fail } from "./sqlite-record";

export const TABLE_LEAF = 0x0d;
export const TABLE_INTERIOR = 0x05;
export const INDEX_LEAF = 0x0a;
export const INDEX_INTERIOR = 0x02;

/** The pages of the file being written. Page numbers start at 1; page 1 exists from the start. */
export class PageSink {
  readonly pages: Uint8Array[] = [];
  constructor(readonly pageSize: number, readonly usable: number) {
    this.alloc();
  }
  /** A new zeroed page; returns its page number. */
  alloc(): number {
    this.pages.push(new Uint8Array(this.pageSize));
    return this.pages.length;
  }
}

/** The most payload bytes a cell keeps on its page (max) and the fewest once it overflows (min). */
export function localLimits(usable: number, index: boolean): { max: number; min: number } {
  const max = index ? Math.floor(((usable - 12) * 64) / 255) - 23 : usable - 35;
  return { max, min: Math.floor(((usable - 12) * 32) / 255) - 23 };
}

/** How many payload bytes of a total stay on the page (the rest go to overflow pages). */
export function localSize(total: number, usable: number, index: boolean): number {
  const { max, min } = localLimits(usable, index);
  if (total <= max) return total;
  const k = min + ((total - min) % (usable - 4));
  return k <= max ? k : min;
}

/** Bytes a page offers its cells (each also costs a 2-byte pointer). */
export function pageRoom(sink: PageSink, pageNo: number, interior: boolean): number {
  return sink.usable - (pageNo === 1 ? 100 : 0) - (interior ? 12 : 8);
}

/** Lays cells out on a page, first cell at the highest address. Throws if they do not fit. */
export function writePage(sink: PageSink, pageNo: number, type: number, cells: Uint8Array[], rightmost = 0): void {
  const interior = type === TABLE_INTERIOR || type === INDEX_INTERIOR;
  const buf = sink.pages[pageNo - 1];
  const dv = new DataView(buf.buffer);
  const h = pageNo === 1 ? 100 : 0;
  const ptrs = h + (interior ? 12 : 8);
  let content = sink.usable;
  if (cells.reduce((n, c) => n + c.length + 2, 0) > pageRoom(sink, pageNo, interior)) fail("cells do not fit on their page");
  cells.forEach((cell, i) => {
    content -= cell.length;
    buf.set(cell, content);
    dv.setUint16(ptrs + i * 2, content);
  });
  buf[h] = type;
  dv.setUint16(h + 1, 0);
  dv.setUint16(h + 3, cells.length);
  dv.setUint16(h + 5, content === 65536 ? 0 : content);
  buf[h + 7] = 0;
  if (interior) dv.setUint32(h + 8, rightmost);
}

/** A 4-byte big-endian page number. */
export function pageNumberBytes(n: number): number[] {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
}

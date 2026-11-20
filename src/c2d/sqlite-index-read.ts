// Reads every entry of an index b-tree back in order (interior entries between their children),
// so the writer can check the index it just wrote. Entries must sit wholly on their page.
import { localLimits } from "./sqlite-pages";
import { fail, varint } from "./sqlite-record";

/** The entry records of the index b-tree rooted at `root`, in key order. */
export function readIndexEntries(file: Uint8Array, pageSize: number, root: number): Uint8Array[] {
  const dv = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const max = localLimits(pageSize, true).max;
  const out: Uint8Array[] = [];
  const seen = new Set<number>();

  const entryAt = (at: number): [Uint8Array, number] => {
    const [size, n] = varint(file, at);
    if (size > max) fail("an index entry that overflows");
    return [file.slice(at + n, at + n + size), at + n + size];
  };

  const walk = (pageNo: number): void => {
    if (seen.has(pageNo) || pageNo < 1 || pageNo * pageSize > file.length) fail("an index page is shared or outside the file");
    seen.add(pageNo);
    const base = (pageNo - 1) * pageSize;
    const h = pageNo === 1 ? base + 100 : base;
    const kind = dv.getUint8(h);
    if (kind !== 0x0a && kind !== 0x02) fail("an index page of unknown kind");
    const interior = kind === 0x02;
    const cells = dv.getUint16(h + 3);
    for (let i = 0; i < cells; i++) {
      const at = base + dv.getUint16(h + (interior ? 12 : 8) + i * 2);
      if (interior) walk(dv.getUint32(at));
      out.push(entryAt(interior ? at + 4 : at)[0]);
    }
    if (interior) walk(dv.getUint32(h + 8));
  };
  walk(root);
  return out;
}

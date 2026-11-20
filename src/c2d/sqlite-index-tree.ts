// Writes an index b-tree in one pass from entry records already sorted. Index b-trees keep real
// entries in their interior pages: between two neighbouring pages one entry moves up, so
// the entries are cut into runs (one per page) separated by single promoted entries, level
// by level. An entry too big to stay on its page is refused (keys here are short).
import { putVarint } from "./sqlite-encode";
import { INDEX_INTERIOR, INDEX_LEAF, localLimits, pageNumberBytes, pageRoom, writePage, type PageSink } from "./sqlite-pages";
import { fail } from "./sqlite-record";

/** Pages of one level, and the entries promoted between neighbouring pages (one fewer). */
interface Level { pages: number[]; promoted: Uint8Array[] }

/**
 * Cuts units (with these costs) into runs that each fit `room`, one unit between runs set aside
 * as a separator and every run non-empty. Returns [start, end) pairs and the separators' indexes.
 */
export function splitRuns(costs: number[], room: number): { runs: [number, number][]; seps: number[] } {
  const runs: [number, number][] = [];
  const seps: number[] = [];
  const n = costs.length;
  let i = 0;
  for (;;) {
    let j = i;
    let used = 0;
    while (j < n && used + costs[j] <= room) used += costs[j++];
    if (j === n && j > i) return { runs: [...runs, [i, j]], seps };
    if (n === 0) return { runs: [[0, 0]], seps };
    if (j === i) fail("an index entry does not fit on a page");
    if (j + 1 === n) {
      // Nothing would follow the separator: give the last entry of this run back to the next page.
      if (j - 1 === i) fail("an index page cannot take two entries");
      return { runs: [...runs, [i, j - 1], [j, n]], seps: [...seps, j - 1] };
    }
    runs.push([i, j]);
    seps.push(j);
    i = j + 1;
  }
}

/** Writes the entry records (ascending) as a b-tree and returns its root page number. */
export function buildIndexTree(sink: PageSink, entries: Uint8Array[]): number {
  const max = localLimits(sink.usable, true).max;
  if (entries.some((e) => e.length > max)) fail("an index entry would need overflow pages");
  let level = writeLeaves(sink, entries);
  while (level.pages.length > 1) level = writeInterior(sink, level);
  return level.pages[0];
}

function writeLeaves(sink: PageSink, entries: Uint8Array[]): Level {
  const cells = entries.map((e) => Uint8Array.of(...putVarint(e.length), ...e));
  const { runs, seps } = splitRuns(cells.map((c) => c.length + 2), pageRoom(sink, 2, false));
  const pages = runs.map(([a, b]) => {
    const page = sink.alloc();
    writePage(sink, page, INDEX_LEAF, cells.slice(a, b));
    return page;
  });
  return { pages, promoted: seps.map((s) => entries[s]) };
}

function writeInterior(sink: PageSink, below: Level): Level {
  const cells = below.promoted.map((e, k) => Uint8Array.of(...pageNumberBytes(below.pages[k]), ...putVarint(e.length), ...e));
  const { runs, seps } = splitRuns(cells.map((c) => c.length + 2), pageRoom(sink, 2, true));
  const pages = runs.map(([a, b]) => {
    const page = sink.alloc();
    writePage(sink, page, INDEX_INTERIOR, cells.slice(a, b), below.pages[b]);
    return page;
  });
  return { pages, promoted: seps.map((s) => below.promoted[s]) };
}

// @ts-check
// Uppers over a row of base cabinets, or base cabinets under a row of uppers (docs/ONE-FLOW.md, F6).
// Pure arithmetic on the row as row.js lays it out: which spans along the row get a new cabinet,
// and where each new cabinet's frame goes. Unit-tested in src/plugins/cabinet-overrow.test.ts.
//
// One new cabinet per cabinet of the kind covered, the same width, over (or under) the same place.
// A cabinet narrower than the least worth making shares one with its neighbour: the two widths as
// one cabinet. A tall cabinet, and a cabinet of another kind, gets nothing over or under it. A
// filler, end panel or appliance opening beside a cabinet stays open: nothing is made over it.
import { compose, rowLayout, TOUCH, translation } from "./row.js";

const IN = 0.0254;
/** The narrowest cabinet worth making: 9 in (230 mm), the room's own least run (room-layout MIN_RUN). */
export const MIN_UPPER = 9 * IN;

/** @typedef {import("./row.js").Frame} Frame */
/** A cabinet of the row with its kind (project.js heightKind): base, wall or tall.
 * @typedef {import("./row.js").Cab & { kind: "base" | "wall" | "tall" }} RowCab */
/** A span along the row (its first cabinet's x) that gets one new cabinet, with the cabinets it covers.
 * @typedef {{ x0: number, x1: number, over: string[] }} Span */

/**
 * The spans along a row that get a new cabinet over or under them: one per cabinet of `take` kind,
 * the same width and place; one under `min` wide merged with the neighbour it touches. Cabinets of
 * another kind are `skipped`, with why; what stands beside the cabinets (fillers, end panels,
 * openings) is `open`, with its width.
 * @param {RowCab[]} row @param {"base" | "wall"} take @param {number} [min]
 * @returns {{ spans: Span[], skipped: { name: string, why: string }[], open: { label: string, width: number }[] }}
 */
export function spansOverRow(row, take, min = MIN_UPPER) {
  const lay = rowLayout(row);
  /** @type {Span[]} */
  const spans = [];
  /** @type {{ name: string, why: string }[]} */
  const skipped = [];
  /** @type {{ label: string, width: number }[]} */
  const open = [];
  /** Runs of cabinets that touch: each is merged on its own. @type {Span[][]} */
  const chains = [];
  for (const it of lay.items) {
    if (it.kind !== "cabinet") {
      open.push({ label: it.label, width: it.x1 - it.x0 });
      continue;
    }
    const c = row[it.cab];
    if (c.kind !== take) {
      skipped.push({ name: c.name, why: c.kind === "tall" ? (take === "base" ? "reaches the uppers" : "stands on the floor") : take === "base" ? "is an upper" : "is a base cabinet" });
      continue;
    }
    const span = { x0: it.x0, x1: it.x1, over: [c.name] };
    const last = chains[chains.length - 1];
    const tail = last?.[last.length - 1];
    if (tail && Math.abs(it.x0 - tail.x1) < TOUCH) last.push(span);
    else chains.push([span]);
  }
  for (const chain of chains) {
    // A narrow span joins the one on its right, the last one the one on its left, until none is narrow.
    for (let k = chain.findIndex((s) => s.x1 - s.x0 < min - 1e-9); k >= 0 && chain.length > 1; k = chain.findIndex((s) => s.x1 - s.x0 < min - 1e-9)) {
      const j = k + 1 < chain.length ? k + 1 : k - 1;
      const a = chain[Math.min(j, k)];
      const b = chain[Math.max(j, k)];
      chain.splice(Math.min(j, k), 2, { x0: a.x0, x1: b.x1, over: [...a.over, ...b.over] });
    }
    for (const s of chain) {
      if (s.x1 - s.x0 < min - 1e-9) skipped.push({ name: s.over.join(", "), why: `is narrower than ${Math.round(min / IN)} in` });
      else spans.push(s);
    }
  }
  spans.sort((a, b) => a.x0 - b.x0);
  return { spans, skipped, open };
}

/**
 * Where each new cabinet goes, in the model's axes: along the row's first cabinet, its back on the
 * row's back line (the row's backs are in line: rowOf), its bottom `bottom` above the floor. A row
 * stands upright, so the floor is the model's z = 0 and the bottom is a z.
 * @param {RowCab[]} row @param {Span[]} spans @param {number} depth @param {number} bottom @returns {Frame[]}
 */
export function framesOverRow(row, spans, depth, bottom) {
  const back = row[0].depth;
  return spans.map((s) => {
    const f = compose(row[0].world, translation([s.x0, back - depth, 0]));
    return { linear: f.linear, translation: [f.translation[0], f.translation[1], bottom] };
  });
}

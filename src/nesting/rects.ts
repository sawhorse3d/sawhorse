// Rectangles for a cut or a notch: what a pocket, an opening or a part's notched outline is made
// of, as the hand work list, the job sheet and the DXF's notch pockets say it (moved out of
// cnc.ts so the DXF writer can use it without importing the checks that import the writer).

export type P2 = [number, number];
/** A rectangle in a blank's (u, v), or along and across a part (a, b). */
export interface Box {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

/** 1 micron: two coordinates this close are one line, and an edge this far off an axis is
 * not along it. */
export const GRID = 1e-6;
/** 0.2 mm, half the list's finest rounding (1/64 in): a strip narrower than this is drawing
 * noise (a joint clearance, a relief), not a cut to describe. */
const SLIVER = 2e-4;
/** The largest grid `cover` searches (16 by 16). A dado crossed by a groove is 3 by 3 cells; a
 * back groove crossed by seven rails about 15 by 3. */
const MAX_CELLS = 256;
/** The most rectangles one cut is listed as. */
const MAX_RECTANGLES = 12;
/** 0.01 mm: a cut this near the part's edge reaches it. */
export const AT_EDGE = 1e-5;

/** Every edge runs along u or along v. */
function rectilinear(loop: readonly P2[]): boolean {
  return (
    loop.length >= 4 &&
    loop.every((p, i) => {
      const q = loop[(i + 1) % loop.length];
      return Math.abs(p[0] - q[0]) <= GRID || Math.abs(p[1] - q[1]) <= GRID;
    })
  );
}

function within(u: number, v: number, loop: readonly P2[]): boolean {
  let hit = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [ui, vi] = loop[i];
    const [uj, vj] = loop[j];
    if (vi > v !== vj > v && u < ((uj - ui) * (v - vi)) / (vj - vi) + ui) hit = !hit;
  }
  return hit;
}

/** Sorted, each once (within `GRID`). */
function gridLines(values: number[]): number[] {
  const out: number[] = [];
  for (const x of [...values].sort((a, b) => a - b)) if (!out.length || x - out[out.length - 1] > GRID) out.push(x);
  return out;
}

/**
 * Rectangles that together are exactly a shape on a grid. `state(u, v)` says what the cell
 * around a point is: 2 is the shape (every such cell is in a rectangle), 1 may be in a
 * rectangle or not (it is cut anyway, or it is not wood), 0 is never in one. A cell narrower
 * than `SLIVER` may be in one or not, whatever it is. The widest rectangle first; each is then
 * drawn in to what it alone adds, so two never claim the same cut and none claims more
 * than it needs. Null when the grid is too fine to be a shape a person routs by hand.
 */
function cover(us: number[], vs: number[], state: (u: number, v: number) => 0 | 1 | 2): Box[] | null {
  const nu = us.length - 1;
  const nv = vs.length - 1;
  // The search below tries every rectangle of cells for every rectangle it places, so its
  // cost climbs steeply with the grid. It runs where the page draws, each time a nesting sends
  // parts to the saw: a grid past `MAX_CELLS` is listed by its corners instead.
  if (nu < 1 || nv < 1 || nu * nv > MAX_CELLS) return null;
  const cell: number[][] = [];
  // The shape's cells that must be in a rectangle, and all of them (the thin ones too: a
  // rectangle that reaches one takes it in, so a dado keeps its joint clearance).
  const need: boolean[][] = [];
  const shape: boolean[][] = [];
  let left = 0;
  for (let i = 0; i < nu; i++) {
    cell.push([]);
    need.push([]);
    shape.push([]);
    for (let j = 0; j < nv; j++) {
      const thin = us[i + 1] - us[i] < SLIVER || vs[j + 1] - vs[j] < SLIVER;
      const st = state((us[i] + us[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2);
      cell[i].push(thin ? 1 : st);
      need[i].push(!thin && st === 2);
      shape[i].push(st === 2);
      if (need[i][j]) left += 1;
    }
  }
  const out: Box[] = [];
  while (left > 0) {
    let best: { i0: number; i1: number; j0: number; j1: number; gain: number; all: number; area: number } | null = null;
    for (let i0 = 0; i0 < nu; i0++) {
      for (let j0 = 0; j0 < nv; j0++) {
        // The furthest v this rectangle may reach narrows as it widens along u.
        let jMax = nv - 1;
        for (let i1 = i0; i1 < nu && jMax >= j0; i1++) {
          let j = j0;
          while (j <= jMax && cell[i1][j] !== 0) j++;
          jMax = j - 1;
          for (let j1 = j0; j1 <= jMax; j1++) {
            // What it adds of the shape that must be covered, then of the shape in all (its
            // thin strips too), then the least that is not the shape.
            let gain = 0;
            let all = 0;
            for (let i = i0; i <= i1; i++) {
              for (let k = j0; k <= j1; k++) {
                const a = (us[i + 1] - us[i]) * (vs[k + 1] - vs[k]);
                if (need[i][k]) gain += a;
                if (shape[i][k]) all += a;
              }
            }
            if (!(gain > 0)) continue;
            const area = (us[i1 + 1] - us[i0]) * (vs[j1 + 1] - vs[j0]);
            const more = (a: number, b: number) => a > b * (1 + 1e-9) + 1e-15;
            if (!best || more(gain, best.gain) || (!more(best.gain, gain) && (more(all, best.all) || (!more(best.all, all) && area < best.area)))) best = { i0, i1, j0, j1, gain, all, area };
          }
        }
      }
    }
    // More rectangles than a person reads as one cut: by its corners instead.
    if (!best || out.length >= MAX_RECTANGLES) return null;
    // Drawn in to what it adds.
    let [a0, a1, b0, b1] = [best.i1, best.i0, best.j1, best.j0];
    for (let i = best.i0; i <= best.i1; i++) {
      for (let j = best.j0; j <= best.j1; j++) {
        if (!shape[i][j]) continue;
        a0 = Math.min(a0, i);
        a1 = Math.max(a1, i);
        b0 = Math.min(b0, j);
        b1 = Math.max(b1, j);
      }
    }
    const before = left;
    for (let i = a0; i <= a1; i++) {
      for (let j = b0; j <= b1; j++) {
        if (need[i][j]) left -= 1;
        need[i][j] = false;
        shape[i][j] = false;
      }
    }
    // Every rectangle takes at least one cell that was needed, so this ends.
    if (left >= before) return null;
    out.push({ u0: us[a0], v0: vs[b0], u1: us[a1 + 1], v1: vs[b1 + 1] });
  }
  return out;
}

/**
 * A pocket's (or a cutout's) outline as the rectangles it is made of: one for a plain dado,
 * two for an L (a top's dado joined to a nailer's), never the box around something that is not
 * a rectangle. `others` are outlines whose inside may be covered all the same when it makes the
 * rectangles simpler: a deeper pocket that crosses this one, an opening through the part. So
 * may what lies outside `outline` (the part's own notched outline). Null when the outline has
 * an edge that runs along neither side (it is listed by its corners instead).
 */
export function loopRectangles(loop: readonly P2[], others: readonly (readonly P2[])[] = [], outline: readonly P2[] | null = null): Box[] | null {
  if (!rectilinear(loop)) return null;
  const marks = [...others, ...(outline ? [outline] : [])].filter(rectilinear);
  const lo = [Math.min(...loop.map((p) => p[0])), Math.min(...loop.map((p) => p[1]))];
  const hi = [Math.max(...loop.map((p) => p[0])), Math.max(...loop.map((p) => p[1]))];
  const lines = (k: 0 | 1) => gridLines([...loop.map((p) => p[k]), ...marks.flatMap((m) => m.map((p) => p[k])).filter((x) => x > lo[k] && x < hi[k])]);
  const cut = others.filter(rectilinear);
  const edge = outline && rectilinear(outline) ? outline : null;
  return cover(lines(0), lines(1), (u, v) => (within(u, v, loop) ? 2 : cut.some((o) => within(u, v, o)) || (edge && !within(u, v, edge)) ? 1 : 0));
}

/** What a notched outline takes out of its `dx` by `dy` blank, as rectangles (a toe-kick notch
 * is one). Null when the outline is not made of edges along the sides. */
export function notchRectangles(profile: readonly P2[], dx: number, dy: number): Box[] | null {
  if (!rectilinear(profile)) return null;
  const lines = (k: 0 | 1, full: number) => gridLines([0, full, ...profile.map((p) => p[k]).filter((x) => x > 0 && x < full)]);
  return cover(lines(0, dx), lines(1, dy), (u, v) => (within(u, v, profile) ? 0 : 2));
}

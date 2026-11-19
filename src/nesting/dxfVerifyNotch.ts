// The NOTCH_THRU part of the sheet checker (dxfVerify.ts), for a sheet finished on the saw. It reads
// only the shapes it is given (millimetres) and shares nothing with the writer. A notch is a pocket
// against its part's outer rectangle (the notched outline's edge is the notch's own), so:
//  - its part is the one whose outer rectangle it overlaps (exactly one);
//  - it runs past that rectangle by no more than the overcut (the dado rule), and never into a part;
//  - every point of a rectilinear part's rectangle that is outside its outline is in a notch;
//  - where that region reaches the rectangle's edge, the pocket runs past it by the overcut.
// Strips narrower than 0.2 mm are drawing noise (a joint clearance), not a notch, and are not read.
type Pt = [number, number];
export interface NotchBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface NotchPart {
  layer: string;
  pts: Pt[];
  box: NotchBox;
}
export interface NotchProblem {
  code: "orphan" | "overcut" | "intrudes" | "notch";
  text: string;
}

const SLIVER = 0.2;

const bbox = (p: Pt[]): NotchBox => ({ x0: Math.min(...p.map((q) => q[0])), y0: Math.min(...p.map((q) => q[1])), x1: Math.max(...p.map((q) => q[0])), y1: Math.max(...p.map((q) => q[1])) });
const overlap = (a: NotchBox, b: NotchBox, tol: number) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > tol && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > tol;

function inside(p: Pt, poly: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

const rectilinear = (p: Pt[], tol: number) => p.every((a, i) => {
  const b = p[(i + 1) % p.length];
  return Math.abs(a[0] - b[0]) <= tol || Math.abs(a[1] - b[1]) <= tol;
});

/** Sorted coordinates, each once (within 0.0001 mm), limited to [lo, hi]. */
function lines(vals: number[], lo: number, hi: number): number[] {
  const out: number[] = [];
  for (const v of [lo, hi, ...vals.filter((x) => x > lo && x < hi)].sort((a, b) => a - b)) if (!out.length || v - out[out.length - 1] > 1e-4) out.push(v);
  return out;
}

/** The cells of a grid over `box` (the lines of every polygon in `polys` and the box's own) whose
 * centre satisfies `want`, each at least 0.2 mm across both ways. */
function cells(box: NotchBox, polys: Pt[][], want: (c: Pt) => boolean): { x0: number; y0: number; x1: number; y1: number }[] {
  const xs = lines(polys.flatMap((p) => p.map((q) => q[0])), box.x0, box.x1);
  const ys = lines(polys.flatMap((p) => p.map((q) => q[1])), box.y0, box.y1);
  const out = [];
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < ys.length - 1; j++) {
      if (xs[i + 1] - xs[i] < SLIVER || ys[j + 1] - ys[j] < SLIVER) continue;
      if (want([(xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2])) out.push({ x0: xs[i], y0: ys[j], x1: xs[i + 1], y1: ys[j + 1] });
    }
  }
  return out;
}

const f2 = (x: number) => (Math.round(x * 100) / 100).toFixed(2);

export function checkNotches(notches: Pt[][], profs: NotchPart[], overcut: number, tol: number, finish: boolean): NotchProblem[] {
  const out: NotchProblem[] = [];
  const add = (code: NotchProblem["code"], text: string) => out.push({ code, text });
  notches.forEach((pts, n) => {
    const nb = bbox(pts);
    const where = `Notch ${n + 1} on layer NOTCH_THRU (at ${f2((nb.x0 + nb.x1) / 2)}, ${f2((nb.y0 + nb.y1) / 2)} mm)`;
    const hosts = profs.filter((p) => overlap(nb, p.box, tol));
    if (!hosts.length) return add("orphan", `${where} is not on any part, so there is no part for it to be cut in.`);
    if (hosts.length > 1) return add("intrudes", `${where} reaches into ${hosts.length} part outlines; a notch belongs to one part and must not run into the next.`);
    // The writer never notches a part with a slanted edge (it is cut by the profile pass), so a
    // notch on one is a fault: there is no outline to check it against.
    if (!rectilinear(hosts[0].pts, tol)) return add("intrudes", `${where} is on a part with a slanted edge (layer ${hosts[0].layer}); such a part is cut by its profile, never notched.`);
    const b = hosts[0].box;
    // Past the part's rectangle by no more than the overcut, measured square-wise.
    const worst = Math.max(0, ...pts.map(([x, y]) => Math.max(b.x0 - x, x - b.x1, b.y0 - y, y - b.y1)));
    if (worst > overcut + tol) add("overcut", `${where} runs ${f2(worst)} mm past the edge of its part; the overcut allows ${f2(overcut)} mm, and further than that the bit would cut into the next part's space.`);
    // Never into any part's outline.
    for (const p of profs) {
      if (!overlap(nb, p.box, tol) || !rectilinear(p.pts, tol)) continue;
      const hit = cells(nb, [pts, p.pts], (c) => inside(c, pts) && inside(c, p.pts));
      if (hit.length) add("intrudes", `${where} runs into the wood of part outline on layer ${p.layer}, ${f2(Math.max(...hit.map((h) => Math.min(h.x1 - h.x0, h.y1 - h.y0))))} mm across: a notch is cut only where the outline is not.`);
    }
  });
  if (!finish) return out;
  profs.forEach((p, k) => {
    if (!rectilinear(p.pts, tol)) return;
    const near = notches.filter((q) => overlap(bbox(q), p.box, tol));
    const gone = (c: Pt) => !inside(c, p.pts);
    const bare = cells(p.box, [p.pts, ...near], (c) => gone(c) && !near.some((q) => inside(c, q)));
    if (bare.length) add("notch", `Part outline ${k + 1} (layer ${p.layer}) has a notch with no NOTCH_THRU pocket: ${f2(bare[0].x1 - bare[0].x0)} x ${f2(bare[0].y1 - bare[0].y0)} mm of its rectangle, at ${f2((bare[0].x0 + bare[0].x1) / 2)}, ${f2((bare[0].y0 + bare[0].y1) / 2)}, is outside the outline and left uncut.`);
    // Where the notch reaches the rectangle's edge, the pocket runs past it by the overcut.
    const d = overcut - 2 * tol;
    if (d <= 0) return;
    const b = p.box;
    const edge = cells(b, [p.pts], gone).flatMap((c) => {
      const mx = (c.x0 + c.x1) / 2;
      const my = (c.y0 + c.y1) / 2;
      const pts: Pt[] = [];
      if (c.x0 - b.x0 <= tol) pts.push([b.x0 - d, my]);
      if (b.x1 - c.x1 <= tol) pts.push([b.x1 + d, my]);
      if (c.y0 - b.y0 <= tol) pts.push([mx, b.y0 - d]);
      if (b.y1 - c.y1 <= tol) pts.push([mx, b.y1 + d]);
      return pts;
    });
    const short = edge.find((q) => !near.some((n) => inside(q, n)));
    if (short) add("notch", `A notch of part outline ${k + 1} (layer ${p.layer}) does not run past the part's edge by the overcut (${f2(overcut)} mm), so its end is not cut square.`);
  });
  return out;
}

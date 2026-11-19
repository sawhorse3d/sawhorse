// Geometry helpers for the cabinet assembly verifier. Everything works from a part's mesh
// (positions and faces, in the part's own axes) and a copy's translation `at`. No rotation,
// no mirroring: a copy is its mesh moved by `at`.
//
// Point-in-mesh is an even-odd ray cast. Each face is a list of loops (outer first, then
// holes); a crossing counts when the ray meets the face's plane inside its loops, with the
// loops combined even-odd. The ray runs along a slightly skewed direction so it does not
// graze edges of axis-aligned faces.

export type V3 = [number, number, number];
export type Mesh = { positions: V3[]; faces: number[][][] };
/** A mesh moved by `at`: one copy of a part. */
export type Placed = { name: string; mesh: Mesh; at: V3 };
export type Run = [number, number];

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** The ray direction for every point-in-mesh test (unit length). */
const RAY: V3 = norm([1, 1e-7, 2e-7]);

type PFace = {
  n: V3;
  d: number;
  /** The two axes the face is projected onto (the ones its normal is not dominant in). */
  u: 0 | 1 | 2;
  v: 0 | 1 | 2;
  lo: V3;
  hi: V3;
  /** Each loop flattened to [u0, v0, u1, v1, ...]. */
  loops: Float64Array[];
};
type Prepared = { faces: PFace[]; lo: V3; hi: V3 };

const prepared = new WeakMap<Mesh, Prepared>();

/** Planes, projections and bounds of a mesh's faces, computed once per mesh object. */
function prepare(mesh: Mesh): Prepared {
  const hit = prepared.get(mesh);
  if (hit) return hit;
  const P = mesh.positions;
  const faces: PFace[] = [];
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const p of P) {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], p[k]);
      hi[k] = Math.max(hi[k], p[k]);
    }
  }
  for (const face of mesh.faces) {
    const outer = face[0];
    if (!outer || outer.length < 3) continue;
    // Newell's normal of the outer loop.
    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (let i = 0; i < outer.length; i++) {
      const a = P[outer[i]];
      const b = P[outer[(i + 1) % outer.length]];
      nx += (a[1] - b[1]) * (a[2] + b[2]);
      ny += (a[2] - b[2]) * (a[0] + b[0]);
      nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const len = Math.hypot(nx, ny, nz);
    if (!(len > 0)) continue;
    const n: V3 = [nx / len, ny / len, nz / len];
    const dominant = [Math.abs(n[0]), Math.abs(n[1]), Math.abs(n[2])].indexOf(Math.max(Math.abs(n[0]), Math.abs(n[1]), Math.abs(n[2])));
    const u = ((dominant + 1) % 3) as 0 | 1 | 2;
    const v = ((dominant + 2) % 3) as 0 | 1 | 2;
    const flat = face.map((loop) => {
      const f = new Float64Array(loop.length * 2);
      loop.forEach((i, k) => {
        f[2 * k] = P[i][u];
        f[2 * k + 1] = P[i][v];
      });
      return f;
    });
    const flo: V3 = [Infinity, Infinity, Infinity];
    const fhi: V3 = [-Infinity, -Infinity, -Infinity];
    for (const i of outer) {
      for (let k = 0; k < 3; k++) {
        flo[k] = Math.min(flo[k], P[i][k]);
        fhi[k] = Math.max(fhi[k], P[i][k]);
      }
    }
    faces.push({ n, d: dot(n, P[outer[0]]), u, v, lo: flo, hi: fhi, loops: flat });
  }
  const out = { faces, lo, hi };
  prepared.set(mesh, out);
  return out;
}

/** Even-odd point-in-polygon over a set of flattened loops (crossing number per loop). */
function inLoops(x: number, y: number, loops: Float64Array[]): boolean {
  let inside = false;
  for (const f of loops) {
    const n = f.length / 2;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = f[2 * i];
      const yi = f[2 * i + 1];
      const xj = f[2 * j];
      const yj = f[2 * j + 1];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/**
 * Whether the point `p` (world) lies inside the mesh placed at `at`. Even-odd: the ray from
 * the point crosses the mesh's faces an odd number of times.
 */
export function pointInMesh(p: V3, mesh: Mesh, at: V3 = [0, 0, 0]): boolean {
  const pr = prepare(mesh);
  const q: V3 = [p[0] - at[0], p[1] - at[1], p[2] - at[2]];
  // The ray only moves in +x, +y, +z: a point beyond the far corner in any axis is outside.
  for (let k = 0; k < 3; k++) if (q[k] > pr.hi[k] + 1e-9) return false;
  let count = 0;
  for (const f of pr.faces) {
    const nd = dot(f.n, RAY);
    if (Math.abs(nd) < 1e-12) continue;
    const t = (f.d - dot(f.n, q)) / nd;
    if (!(t > 0)) continue;
    const h: V3 = [q[0] + t * RAY[0], q[1] + t * RAY[1], q[2] + t * RAY[2]];
    if (h[0] < f.lo[0] - 1e-9 || h[0] > f.hi[0] + 1e-9 || h[1] < f.lo[1] - 1e-9 || h[1] > f.hi[1] + 1e-9 || h[2] < f.lo[2] - 1e-9 || h[2] > f.hi[2] + 1e-9) continue;
    if (inLoops(h[f.u], h[f.v], f.loops)) count++;
  }
  return count % 2 === 1;
}

/** Bounds of a placed mesh in world axes. */
export function boundsOf(p: Placed): { lo: V3; hi: V3 } {
  const pr = prepare(p.mesh);
  return {
    lo: [pr.lo[0] + p.at[0], pr.lo[1] + p.at[1], pr.lo[2] + p.at[2]],
    hi: [pr.hi[0] + p.at[0], pr.hi[1] + p.at[1], pr.hi[2] + p.at[2]],
  };
}

/** Whether two placed meshes' bounding boxes overlap with positive extent on every axis. */
export function boxesOverlap(a: Placed, b: Placed): boolean {
  const A = boundsOf(a);
  const B = boundsOf(b);
  for (let k = 0; k < 3; k++) if (Math.min(A.hi[k], B.hi[k]) - Math.max(A.lo[k], B.lo[k]) <= 1e-9) return false;
  return true;
}

export type Line = { origin: V3; dir: V3 };

/**
 * Where each solid has material along a line. The line is sampled at `step` from `from` to
 * `to` (distances along `dir`, which must be unit length); each sign change is then bisected
 * to 1e-7 m, so an interval's ends are exact to far better than `step`. A run touching `from`
 * or `to` ends there. Returns, per solid, its material runs as [start, end] distances.
 */
export function materialIntervals(line: Line, solids: Placed[], from: number, to: number, step: number): { name: string; intervals: Run[] }[] {
  const n = Math.max(1, Math.ceil((to - from) / step));
  const h = (to - from) / n;
  const at = (t: number): V3 => [line.origin[0] + t * line.dir[0], line.origin[1] + t * line.dir[1], line.origin[2] + t * line.dir[2]];
  return solids.map((s) => {
    const inside = (t: number) => pointInMesh(at(t), s.mesh, s.at);
    const tAt = (k: number) => (k >= n ? to : from + k * h);
    const vals: boolean[] = [];
    for (let k = 0; k <= n; k++) vals.push(inside(tAt(k)));
    /** The transition between samples a and b (of different state), bisected. */
    const refine = (a: number, b: number) => {
      let lo = tAt(a);
      let hi = tAt(b);
      const loState = vals[a];
      while (Math.abs(hi - lo) > 1e-7) {
        const mid = (lo + hi) / 2;
        if (inside(mid) === loState) lo = mid;
        else hi = mid;
      }
      return (lo + hi) / 2;
    };
    const intervals: Run[] = [];
    let start: number | null = null;
    for (let k = 0; k <= n; k++) {
      if (vals[k] && start === null) start = k === 0 ? from : refine(k - 1, k);
      if (!vals[k] && start !== null) {
        intervals.push([start, refine(k - 1, k)]);
        start = null;
      }
    }
    if (start !== null) intervals.push([start, to]);
    return { name: s.name, intervals };
  });
}

/** Unique values of `xs` inside (lo, hi), merged when closer than `merge`, with lo and hi. */
function gridLines(xs: number[], lo: number, hi: number, merge: number): number[] {
  const inner = xs.filter((x) => x > lo + 1e-9 && x < hi - 1e-9).sort((a, b) => a - b);
  const out = [lo];
  for (const x of inner) if (x - out[out.length - 1] > merge) out.push(x);
  if (hi - out[out.length - 1] > merge) out.push(hi);
  else out[out.length - 1] = hi;
  return out;
}

/** `m` evenly spaced values from lo to hi, both included. */
const evenly = (lo: number, hi: number, m: number) => Array.from({ length: m }, (_, i) => lo + ((hi - lo) * i) / (m - 1));

export type OverlapInfo = { lines: [number, number, number]; cells: number; reduced: boolean };

/**
 * The volume (m^3) two placed meshes share, estimated on a grid whose lines are the unique
 * vertex coordinates of both meshes inside their common box (merged within 0.01 mm; an axis
 * with more than `maxLines` (200) lines uses that many evenly spaced ones). A grid cell
 * counts when its centre is inside both meshes. Faces lie on grid lines, so for axis-aligned
 * geometry each cell is wholly in or out and the estimate is exact except where a hole's
 * polygon wall cuts a cell. If the grid would exceed `cellBudget` cells, the largest axes
 * are thinned (info.reduced says so).
 */
export function overlapVolume(a: Placed, b: Placed, info?: OverlapInfo, opts: { maxLines?: number; cellBudget?: number } = {}): number {
  const maxLines = opts.maxLines ?? 200;
  const budget = opts.cellBudget ?? 40000;
  const A = boundsOf(a);
  const B = boundsOf(b);
  const lo: V3 = [Math.max(A.lo[0], B.lo[0]), Math.max(A.lo[1], B.lo[1]), Math.max(A.lo[2], B.lo[2])];
  const hi: V3 = [Math.min(A.hi[0], B.hi[0]), Math.min(A.hi[1], B.hi[1]), Math.min(A.hi[2], B.hi[2])];
  if (hi.some((v, k) => v - lo[k] <= 1e-9)) {
    if (info) Object.assign(info, { lines: [0, 0, 0], cells: 0, reduced: false });
    return 0;
  }
  const coords: [number[], number[], number[]] = [[], [], []];
  for (const p of [a, b]) {
    for (const v of p.mesh.positions) for (let k = 0; k < 3; k++) coords[k].push(v[k] + p.at[k]);
  }
  let reduced = false;
  const lines = [0, 1, 2].map((k) => {
    let g = gridLines(coords[k], lo[k], hi[k], 1e-5);
    if (g.length - 1 > maxLines) {
      g = evenly(lo[k], hi[k], maxLines + 1);
      reduced = true;
    }
    return g;
  }) as [number[], number[], number[]];
  // Keep the cell count under budget by thinning the largest axis until it fits.
  const cells = () => lines.reduce((m, g) => m * (g.length - 1), 1);
  while (cells() > budget) {
    const k = [0, 1, 2].reduce((best, i) => ((lines[i].length > lines[best].length) ? i : best), 0);
    if (lines[k].length <= 2) break;
    lines[k] = evenly(lo[k], hi[k], Math.max(2, Math.floor(lines[k].length * 0.8)));
    reduced = true;
  }
  if (info) {
    info.lines = [lines[0].length - 1, lines[1].length - 1, lines[2].length - 1];
    info.cells = cells();
    info.reduced = reduced;
  }
  let vol = 0;
  const [xs, ys, zs] = lines;
  for (let i = 0; i + 1 < xs.length; i++) {
    for (let j = 0; j + 1 < ys.length; j++) {
      for (let k = 0; k + 1 < zs.length; k++) {
        const c: V3 = [(xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2, (zs[k] + zs[k + 1]) / 2];
        if (!pointInMesh(c, a.mesh, a.at)) continue;
        if (!pointInMesh(c, b.mesh, b.at)) continue;
        vol += (xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j]) * (zs[k + 1] - zs[k]);
      }
    }
  }
  return vol;
}

/**
 * Whether a mesh is a closed, consistently wound surface: every loop's directed edge (a, b)
 * is matched by exactly one (b, a) elsewhere, and no edge runs twice the same way. Returns
 * the problems found (empty when closed). Independent of mesh.js's audit().
 */
export function openEdgeProblems(mesh: Mesh): string[] {
  const problems: string[] = [];
  const count = new Map<string, number>();
  const n = mesh.positions.length;
  mesh.faces.forEach((face, fi) => {
    for (const loop of face) {
      for (let i = 0; i < loop.length; i++) {
        const a = loop[i];
        const b = loop[(i + 1) % loop.length];
        if (!(a >= 0 && a < n && b >= 0 && b < n)) {
          problems.push(`face ${fi}: index out of range`);
          continue;
        }
        if (a === b) problems.push(`face ${fi}: zero-length edge at ${a}`);
        const key = `${a},${b}`;
        count.set(key, (count.get(key) ?? 0) + 1);
      }
    }
  });
  for (const [key, c] of count) {
    const [a, b] = key.split(",");
    const rev = count.get(`${b},${a}`) ?? 0;
    if (c !== 1 || rev !== 1) problems.push(`edge ${a}->${b} used ${c}x, reverse ${rev}x`);
  }
  return problems;
}

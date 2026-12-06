// Where a placed part has wood along a straight line, read from the part's own faces. Each face
// the line crosses is tested against its rings (even-odd), so a line through a groove or a
// hole gives the stretches either side of it, exact to the face, with no sampling. Lengths are
// metres, in the model's axes (x across, y back, z up). Nothing here draws or moves a part.
import type { Mesh, Placed, Run, V3 } from "../plugins/solid";

type PF = { n: V3; d: number; loops: number[][] };
type Prepared = { faces: PF[]; lo: V3; hi: V3 };

const prepared = new WeakMap<Mesh, Prepared>();

/** Each face's plane (Newell's normal of its outer ring) and the mesh's box, once per mesh. */
function prepare(m: Mesh): Prepared {
  let p = prepared.get(m);
  if (p) return p;
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const v of m.positions) {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], v[k]);
      hi[k] = Math.max(hi[k], v[k]);
    }
  }
  const faces: PF[] = [];
  for (const f of m.faces) {
    const o = f[0];
    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (let i = 0; i < o.length; i++) {
      const a = m.positions[o[i]];
      const b = m.positions[o[(i + 1) % o.length]];
      nx += (a[1] - b[1]) * (a[2] + b[2]);
      ny += (a[2] - b[2]) * (a[0] + b[0]);
      nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const l = Math.hypot(nx, ny, nz);
    if (!(l > 0)) continue;
    const n: V3 = [nx / l, ny / l, nz / l];
    const q = m.positions[o[0]];
    faces.push({ n, d: n[0] * q[0] + n[1] * q[1] + n[2] * q[2], loops: f });
  }
  p = { faces, lo, hi };
  prepared.set(m, p);
  return p;
}

/**
 * Where a placed mesh has wood along the axis-`axis` line through (pu, pv): pu is the model
 * coordinate on axis (axis + 1) % 3, pv on axis (axis + 2) % 3. Every face the line crosses
 * (even-odd inside the face's rings), sorted, taken in pairs. Each run is [start, end] in
 * model coordinates along `axis`.
 */
export function lineRuns(s: Placed, axis: 0 | 1 | 2, pu: number, pv: number): Run[] {
  const k = axis;
  const u = (k + 1) % 3;
  const v = (k + 2) % 3;
  const P = s.mesh.positions;
  const pr = prepare(s.mesh);
  const x = pu - s.at[u];
  const y = pv - s.at[v];
  if (x < pr.lo[u] || x > pr.hi[u] || y < pr.lo[v] || y > pr.hi[v]) return [];
  const ts: number[] = [];
  for (const f of pr.faces) {
    if (Math.abs(f.n[k]) < 1e-9) continue;
    let inside = false;
    for (const loop of f.loops) {
      for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
        const xi = P[loop[i]][u];
        const yi = P[loop[i]][v];
        const xj = P[loop[j]][u];
        const yj = P[loop[j]][v];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
    }
    if (inside) ts.push((f.d - f.n[u] * x - f.n[v] * y) / f.n[k] + s.at[k]);
  }
  ts.sort((a, b) => a - b);
  const out: Run[] = [];
  for (let i = 0; i + 1 < ts.length; i += 2) {
    if (ts[i + 1] - ts[i] > 1e-9) out.push([ts[i], ts[i + 1]]);
  }
  return out;
}

/**
 * lo, hi and every vertex coordinate of both placed meshes between them, on one axis, merged
 * within 1e-6 m. Lines are cast through the middle of each cell, so none lies on a face or an edge.
 */
export function gridBetween(a: Placed, b: Placed, axis: 0 | 1 | 2, lo: number, hi: number): number[] {
  const xs = [lo, hi];
  for (const s of [a, b]) {
    for (const p of s.mesh.positions) {
      const x = p[axis] + s.at[axis];
      if (x > lo && x < hi) xs.push(x);
    }
  }
  xs.sort((p, q) => p - q);
  const out = [xs[0]];
  for (const x of xs) {
    if (x - out[out.length - 1] > 1e-6) out.push(x);
  }
  return out;
}

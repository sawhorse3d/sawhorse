// The joints of a cabinet, measured from the pieces' own shapes: for each pair of pieces whose boxes
// share volume, which one is the tongue and which the socket, the axis the tongue went in along,
// how deep the socket is, how far the tongue is in, and the gap at the floor, on each cheek and at
// each end. Nothing is compared with the cabinet's settings here (src/fit/expected.ts does that).
// Lengths are metres, in the model's axes (x across, y back, z up).
import { facingsOf, type Facing } from "./facing";
import { pieceBounds, pieceRuns, type Piece } from "./pieces";

type Axis = 0 | 1 | 2;

export interface Joint {
  /** The piece with the dado, groove or slot, and the piece that goes into it (their `name`). */
  socket: string;
  tongue: string;
  /** The axis the tongue went in along; null when no axis fits (a tongue through a slot): only the facings are listed. */
  entry: Axis | null;
  /** The socket's floor face to its open face; the tongue's end to that open face; the gap at the floor. */
  depth: number | null;
  engaged: number | null;
  floorGap: number | null;
  /** The axis the tongue's two faces lie across the socket's walls on, and the axis the groove runs along. */
  cheekAxis: Axis | null;
  /** The gap with the socket below the tongue, and above it, on the cheek axis; null is open. */
  cheeks: [number | null, number | null];
  lengthAxis: Axis | null;
  /** Each facing between the two on the length axis (a stopped dado's stop is the one with the socket low). */
  ends: Facing[];
  /** Every facing between the two, on every axis. */
  facings: Facing[];
}

/** Display value, not a cut number: how far inside the other's box an end must lie to count as inside. */
const INSIDE = 1e-6;

/** lo, hi and every vertex coordinate of every solid of both pieces on one axis, merged within 1e-6 m. */
function gridOf(a: Piece, b: Piece, axis: Axis, lo: number, hi: number): number[] {
  const xs = [lo, hi];
  for (const p of [a, b]) {
    for (const s of p.solids) {
      for (const q of s.mesh.positions) {
        const x = q[axis] + s.at[axis];
        if (x > lo && x < hi) xs.push(x);
      }
    }
  }
  xs.sort((p, q) => p - q);
  const out = [xs[0]];
  for (const x of xs) {
    if (x - out[out.length - 1] > 1e-6) out.push(x);
  }
  return out;
}

/** How much of the shared box each piece fills: the cells of its y and z grid, each with its wood along x. */
function filled(a: Piece, b: Piece, lo: number[], hi: number[]): [number, number] {
  const ys = gridOf(a, b, 1, lo[1], hi[1]);
  const zs = gridOf(a, b, 2, lo[2], hi[2]);
  const inside = (p: Piece, pu: number, pv: number) => pieceRuns(p, 0, pu, pv).reduce((t, [r0, r1]) => t + Math.max(0, Math.min(r1, hi[0]) - Math.max(r0, lo[0])), 0);
  let va = 0;
  let vb = 0;
  for (let i = 0; i + 1 < ys.length; i++) {
    for (let j = 0; j + 1 < zs.length; j++) {
      const area = (ys[i + 1] - ys[i]) * (zs[j + 1] - zs[j]);
      const pu = (ys[i] + ys[i + 1]) / 2;
      const pv = (zs[j] + zs[j + 1]) / 2;
      va += area * inside(a, pu, pv);
      vb += area * inside(b, pu, pv);
    }
  }
  return [va, vb];
}

/** The facing with the most area, or undefined. */
const largest = (fs: Facing[]): Facing | undefined => fs.reduce<Facing | undefined>((m, f) => (!m || f.area > m.area ? f : m), undefined);

/** The joint of two pieces whose boxes share volume; the tongue is the one that fills more of the shared box. */
function jointOf(a: Piece, b: Piece, lo: number[], hi: number[]): Joint {
  const [va, vb] = filled(a, b, lo, hi);
  const [tongue, socket] = va >= vb ? [a, b] : [b, a];
  const T = pieceBounds(tongue);
  const K = pieceBounds(socket);
  const facings = facingsOf(a, b);
  const strictlyIn = (x: number, k: Axis) => x > K.lo[k] + INSIDE && x < K.hi[k] - INSIDE;
  const oneEndIn = ([0, 1, 2] as Axis[]).filter((k) => [T.lo[k], T.hi[k]].filter((x) => strictlyIn(x, k)).length === 1);
  // A panel goes into its dado edge first, not face first: its thinnest axis is the entry axis only when
  // no other axis fits. (A back in a rabbet has one end inside the side both across and front to back;
  // it went in across, like a back in a groove.)
  const size = ([0, 1, 2] as Axis[]).map((k) => T.hi[k] - T.lo[k]);
  const thin = ([0, 1, 2] as Axis[]).reduce((m, k) => (size[k] < size[m] ? k : m), 0 as Axis);
  const edgeFirst = oneEndIn.filter((k) => k !== thin);
  const candidates = edgeFirst.length ? edgeFirst : oneEndIn;
  candidates.sort((p, q) => hi[p] - lo[p] - (hi[q] - lo[q]));
  const entry = candidates[0] ?? null;
  const joint: Joint = { socket: socket.name, tongue: tongue.name, entry, depth: null, engaged: null, floorGap: null, cheekAxis: null, cheeks: [null, null], lengthAxis: null, ends: [], facings };
  if (entry === null) return joint;
  // The tongue's low end inside the socket: it went in through the socket's high face.
  const fromHigh = strictlyIn(T.lo[entry], entry);
  const open = fromHigh ? K.hi[entry] : K.lo[entry];
  joint.engaged = Math.abs(open - (fromHigh ? T.lo[entry] : T.hi[entry]));
  const floor = largest(facings.filter((f) => f.axis === entry));
  if (floor) {
    joint.floorGap = floor.gap;
    joint.depth = Math.abs(open - (floor.low === socket.name ? floor.lowFace : floor.highFace));
  }
  const sides = ([0, 1, 2] as Axis[]).filter((k) => k !== entry).map((k) => {
    const below = largest(facings.filter((f) => f.axis === k && f.low === socket.name));
    const above = largest(facings.filter((f) => f.axis === k && f.high === socket.name));
    return { k, below, above, area: (below?.area ?? 0) + (above?.area ?? 0) };
  });
  sides.sort((p, q) => q.area - p.area);
  if (sides[0].area > 0) {
    const [cheek, length] = sides;
    joint.cheekAxis = cheek.k;
    joint.cheeks = [cheek.below?.gap ?? null, cheek.above?.gap ?? null];
    joint.lengthAxis = length.k;
    joint.ends = facings.filter((f) => f.axis === length.k);
  }
  return joint;
}

/** Every joint of the pieces: each pair whose boxes share volume (every extent over 1e-6 m). */
export function jointsOf(pieces: Piece[]): Joint[] {
  const out: Joint[] = [];
  const boxes = pieces.map(pieceBounds);
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      const lo = [0, 1, 2].map((k) => Math.max(boxes[i].lo[k], boxes[j].lo[k]));
      const hi = [0, 1, 2].map((k) => Math.min(boxes[i].hi[k], boxes[j].hi[k]));
      if (hi.some((h, k) => h - lo[k] <= 1e-6)) continue;
      out.push(jointOf(pieces[i], pieces[j], lo, hi));
    }
  }
  return out;
}

/** For two pieces that are not a joint: the largest-area facing of the pair on each axis (an axis with none is left out). */
export function gapFacings(a: Piece, b: Piece): Facing[] {
  const fs = facingsOf(a, b);
  return ([0, 1, 2] as Axis[]).flatMap((k) => largest(fs.filter((f) => f.axis === k)) ?? []);
}

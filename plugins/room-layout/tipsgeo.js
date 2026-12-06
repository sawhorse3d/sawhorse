// @ts-check
// What stands on the floor runs, in each wall's own coordinates (metres along its inside face from its first point), for
// the design tips (tips.js). Read from room.js's own helpers (membership, obstacleCabs, frontLine, sSpan): no geometry of
// its own except the merging of spans. Pure.

import { face, frontLine, kindOf, membership, obstacleCabs, overlaps, sSpan, TOL } from "./room.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").Run} Run */
/** @typedef {import("./room.js").Cab} Cab */
/** @typedef {import("./room.js").Seg} Seg */
/** @typedef {import("./room.js").WallKey} WallKey */
/** @typedef {import("./appliancekinds.js").Appliance} Appliance */
/** @typedef {[number, number]} Span */
/** One floor run with what stands on it. `cabs`: its cabinets with their spans on the wall; `apps`: its appliances (`s` the
 * box, `space` the box with its side clearances); `blocks`: other runs' cabinets in its strip; `front`: how far its counter
 * (or, for a tall run, its cabinets) reaches from the wall, the top's overhang included on a base run when the top is on.
 * @typedef {{ run: Run, g: Seg, cabs: { cab: Cab, label: string, s: Span }[], apps: { a: Appliance, s: Span, space: Span }[], blocks: Span[], front: number }} Entry */

/** The room's base and tall runs, each with what stands on it. @param {Room} room @param {Cab[]} cabs @returns {Entry[]} */
export function layout(room, cabs) {
  const { byRun } = membership(room, cabs);
  return room.runs
    .filter((r) => r.kind !== "wall")
    .map((r) => {
      const list = byRun.get(r.id) ?? [];
      const over = room.top.on && r.kind === "base" ? room.top.overhang : 0;
      return {
        run: r,
        g: face(room, r.wall),
        cabs: list.map((m) => ({ cab: m.cab, label: m.label, s: sSpan(room, r, m.t0, m.t1) })),
        apps: (room.appliances ?? []).filter((a) => a.run === r.id).map((a) => ({ a, s: sSpan(room, r, a.at, a.at + a.width), space: sSpan(room, r, a.at - a.clear.left, a.at + a.width + a.clear.right) })),
        blocks: obstacleCabs(room, r, cabs, list.map((m) => m.cab)).map((o) => sSpan(room, r, o.span[0], o.span[1])),
        front: frontLine(room, r, cabs) + over,
      };
    });
}

/** Whether a run has anything built on it. @param {Entry} e */
export const built = (e) => e.cabs.length > 0 || e.apps.length > 0;

/** The runs on one wall or half-wall face. @param {Entry[]} es @param {WallKey} key */
export const onFace = (es, key) => es.filter((e) => e.run.wall === key);

/** Spans joined where they touch or overlap, in order. @param {Span[]} spans @returns {Span[]} */
export function merged(spans) {
  /** @type {Span[]} */
  const out = [];
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + TOL) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** The countertop along a face: the base cabinets of its base runs, and the appliances a top runs over (a dishwasher), joined
 * where they touch. A range or a refrigerator is an opening, not countertop. @param {Entry[]} es the runs on the face */
export function counters(es) {
  const base = es.filter((e) => e.run.kind === "base");
  return merged([...base.flatMap((e) => e.cabs.filter((c) => kindOf(c.cab) === "base").map((c) => c.s)), ...base.flatMap((e) => e.apps.filter((p) => p.a.counter === "over").map((p) => p.space))]);
}

/** The run's own extent on its wall, from its first cabinet or appliance to its last. @param {Entry} e @returns {Span | null} */
export function extent(e) {
  const all = [...e.cabs.map((c) => c.s), ...e.apps.map((p) => p.s)];
  return all.length ? [Math.min(...all.map((s) => s[0])), Math.max(...all.map((s) => s[1]))] : null;
}

/** @param {[number, number]} p @param {[number, number]} a @param {[number, number]} b */
function toSegment(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** The least distance between two convex floor polygons (0 when they touch or overlap). @param {[number, number][]} p @param {[number, number][]} q */
export function polyGap(p, q) {
  if (overlaps(p, q, 0)) return 0;
  let best = Infinity;
  for (const [u, v] of [[p, q], [q, p]])
    for (const pt of u) for (let k = 0; k < v.length; k++) best = Math.min(best, toSegment(pt, v[k], v[(k + 1) % v.length]));
  return best;
}

/** How far a point is from a convex floor polygon (0 inside it). @param {[number, number][]} poly @param {[number, number]} pt */
export function pointGap(poly, pt) {
  const side = poly.map((a, k) => {
    const b = poly[(k + 1) % poly.length];
    return (b[0] - a[0]) * (pt[1] - a[1]) - (b[1] - a[1]) * (pt[0] - a[0]);
  });
  if (side.every((x) => x >= 0) || side.every((x) => x <= 0)) return 0;
  return Math.min(...poly.map((a, k) => toSegment(pt, a, poly[(k + 1) % poly.length])));
}

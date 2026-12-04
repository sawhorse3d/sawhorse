// @ts-check
// The countertops' surface: each top's area, and the total for an estimate, counting a corner where two tops
// overlap once (the union, never the sum). Sink and cooktop cut-outs are not deducted. Also whether the tops
// built in the model are the ones the cabinets call for. Pure.

/** @typedef {import("./room.js").V2} V2 */
/** @typedef {{ name: string, poly: V2[], z0: number, z1: number, shape?: V2[], solid?: string }} Top */

/** One square foot in square metres. */
export const SQ_FT = 0.09290304;

/** The area of a union of simple polygons (floor coordinates). Cut at every x where an edge starts, ends or crosses another,
 * each strip is a set of trapezoids whose vertical sections change linearly, so the section in the strip's middle times its
 * width is exact. @param {V2[][]} polys */
export function unionArea(polys) {
  const edges = polys.flatMap((p) => p.map((a, i) => /** @type {[V2, V2]} */ ([a, p[(i + 1) % p.length]])));
  const xs = new Set(polys.flatMap((p) => p.map((q) => q[0])));
  for (let i = 0; i < edges.length; i++)
    for (let j = i + 1; j < edges.length; j++) {
      const [[a, b], [c, d]] = [edges[i], edges[j]];
      const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
      if (Math.abs(den) < 1e-15) continue;
      const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
      const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
      if (t > 0 && t < 1 && u > 0 && u < 1) xs.add(a[0] + t * (b[0] - a[0]));
    }
  const sorted = [...xs].sort((p, q) => p - q);
  let area = 0;
  for (let k = 0; k + 1 < sorted.length; k++) {
    const w = sorted[k + 1] - sorted[k];
    if (w < 1e-12) continue;
    const xm = (sorted[k] + sorted[k + 1]) / 2;
    /** @type {[number, number][]} */
    const spans = [];
    for (const p of polys) {
      const ys = [];
      for (let i = 0; i < p.length; i++) {
        const [a, b] = [p[i], p[(i + 1) % p.length]];
        if ((a[0] < xm) !== (b[0] < xm)) ys.push(a[1] + ((xm - a[0]) / (b[0] - a[0])) * (b[1] - a[1]));
      }
      ys.sort((m, n) => m - n);
      for (let i = 0; i + 1 < ys.length; i += 2) spans.push([ys[i], ys[i + 1]]);
    }
    spans.sort((m, n) => m[0] - n[0]);
    let len = 0;
    let end = -Infinity;
    for (const [lo, hi] of spans) {
      len += Math.max(0, hi - Math.max(lo, end));
      end = Math.max(end, hi);
    }
    area += w * len;
  }
  return area;
}

/** @param {V2[]} p */
const polyArea = (p) => Math.abs(p.reduce((s, q, i) => s + q[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * q[1], 0)) / 2;

/** Each top's area, their sum and the total with overlaps counted once (square metres). @param {Top[]} list */
export function topAreas(list) {
  const lines = list.map((t) => ({ name: t.name, area: polyArea(t.poly) }));
  return { lines, sum: lines.reduce((s, l) => s + l.area, 0), total: unionArea(list.map((t) => t.poly)) };
}

/** An area as the document writes it: square feet to a tenth, or square metres to a hundredth. @param {number} m2 @param {boolean} metric */
export const sayArea = (m2, metric) => (metric ? `${(Math.round(m2 * 100) / 100).toFixed(2)} m²` : `${(Math.round((m2 / SQ_FT) * 10) / 10).toFixed(1)} sq ft`);

/** Whether the tops built in the model (`solids`: name and bounds) are not the tops wanted: a different set, or a top whose
 * box is more than a millimetre off. @param {Top[]} want @param {{ name: string, min: number[], max: number[] }[]} solids */
export function topsStale(want, solids) {
  if (want.length !== solids.length) return true;
  const left = [...solids];
  for (const t of want) {
    const xs = t.poly.map((p) => p[0]);
    const ys = t.poly.map((p) => p[1]);
    const box = [Math.min(...xs), Math.min(...ys), t.z0, Math.max(...xs), Math.max(...ys), t.z1];
    const k = left.findIndex((s) => s.name === (t.solid ?? t.name) && [...s.min, ...s.max].every((v, i) => Math.abs(v - box[i]) <= 0.001));
    if (k < 0) return true;
    left.splice(k, 1);
  }
  return false;
}

/** The countertop picked in Shop > Finishes, as the app keeps it for this plugin; null when none or malformed.
 * @param {any} f @returns {{ name: string, perSqFt: number | null, color: [number, number, number, number], texture: { path: string, mime: string, size: [number, number], data: string } } | null} */
export function topFinish(f) {
  const t = f?.top;
  const x = t?.texture;
  const num = (/** @type {unknown} */ v) => typeof v === "number" && Number.isFinite(v) && v > 0;
  const byte = (/** @type {unknown} */ v) => Number.isInteger(v) && Number(v) >= 0 && Number(v) <= 255;
  if (typeof t?.name !== "string" || !Array.isArray(t.color) || t.color.length !== 4 || !t.color.every(byte)) return null;
  if (![x?.path, x?.mime, x?.data].every((v) => typeof v === "string" && v) || !Array.isArray(x.size) || x.size.length !== 2 || !x.size.every(num)) return null;
  return { name: t.name, perSqFt: num(t.perSqFt) ? t.perSqFt : null, color: t.color, texture: x };
}

/** What that much countertop costs at the finish's listed price, installed; null when it has none.
 * @param {number} m2 @param {ReturnType<typeof topFinish>} fin */
export const topCost = (m2, fin) => (fin?.perSqFt && m2 > 0 ? `About $${Math.round((m2 / SQ_FT) * fin.perSqFt).toLocaleString("en-US")} installed: ${fin.name} at $${fin.perSqFt} a sq ft.` : null);

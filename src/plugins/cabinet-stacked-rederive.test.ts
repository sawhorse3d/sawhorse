import { describe, expect, it } from "vitest";
import { applyPreset, defaults, normalize, plan, type Part, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";

// Independent re-derivation of a "stacked boxes" cabinet from the written spec, not from the planner's code.

const IN = 0.0254;
const MM = 0.001;
const make = (o: Partial<Sizes>, metric = false) => normalize({ ...applyPreset(defaults(metric), "pantry", metric), ...o }, metric);
type Box = { name: string; part: Part; a: number[]; b: number[] };
const boxes = (s: Sizes, metric = false): Box[] => {
  const p = plan(s, metric);
  if (p.error) throw new Error(`planner error: ${p.error}`);
  return p.parts.flatMap((q) => q.copies.map((c) => ({ name: c.name ?? q.name, part: q, a: [...c.at], b: c.at.map((v, k) => v + q.blank[k]) })));
};
const of = (all: Box[], re: RegExp) => all.filter((b) => re.test(b.name));

const fmt = (v: number) => `${(v / IN).toFixed(4)} in (${(v / MM).toFixed(3)} mm)`;
const near = (fails: string[], what: string, actual: number, expected: number, tol = 1e-9) => {
  if (!(Math.abs(actual - expected) <= tol)) fails.push(`${what}: expected ${fmt(expected)}, actual ${fmt(actual)}`);
};
const holds = (fails: string[], what: string, cond: boolean, detail: string) => {
  if (!cond) fails.push(`${what}: ${detail}`);
};
const one = (fails: string[], all: Box[], name: string): Box | null => {
  const found = of(all, new RegExp(`^${name}$`));
  if (found.length !== 1) {
    fails.push(`${name}: expected 1 part, found ${found.length}`);
    return null;
  }
  return found[0];
};

type Case = {
  label: string;
  s: Sizes;
  metric: boolean;
  n: number;
  H: number;
  k: number;
  hs: number[];
  nailers: "top" | "both";
  sharedSeams: number[];
};

const verify = (c: Case): string[] => {
  const fails: string[] = [];
  const all = boxes(c.s, c.metric);
  const t = c.s.thickness;
  const W = c.s.width;
  const bgd = c.s.backGrooveDepth;
  const g = c.s.gap;
  const nh = c.s.nailerHeight;
  const H = c.H;

  // Seams: seam_0 = k, seam_i = k + sum over j <= i of (h_j + 2t), seam_n = H.
  const seam: number[] = [c.k];
  for (let i = 1; i < c.n; i++) seam.push(c.k + c.hs.slice(0, i).reduce((acc, h) => acc + h + 2 * t, 0));
  seam.push(H);

  // Each box: its own sides, top, bottom, back and nailers, at the right heights.
  for (let i = 1; i <= c.n; i++) {
    const sLo = seam[i - 1];
    const sHi = seam[i];
    const lo = i === 1 ? 0 : sLo;
    const N = `Box ${i}`;
    const bound = sHi - (i === 1 ? 0 : sLo);
    const parts: Box[] = [];
    const L = one(fails, all, `${N} left side`);
    if (L) {
      parts.push(L);
      near(fails, `${L.name} x low`, L.a[0], 0);
      near(fails, `${L.name} x high`, L.b[0], t);
      near(fails, `${L.name} z low`, L.a[2], lo);
      near(fails, `${L.name} z high`, L.b[2], sHi);
    }
    const R = one(fails, all, `${N} right side`);
    if (R) {
      parts.push(R);
      near(fails, `${R.name} x low`, R.a[0], W - t);
      near(fails, `${R.name} x high`, R.b[0], W);
      near(fails, `${R.name} z low`, R.a[2], lo);
      near(fails, `${R.name} z high`, R.b[2], sHi);
    }
    const B = one(fails, all, `${N} bottom`);
    if (B) {
      parts.push(B);
      near(fails, `${B.name} z low`, B.a[2], sLo);
      near(fails, `${B.name} z high`, B.b[2], sLo + t);
    }
    const T = one(fails, all, `${N} top`);
    if (T) {
      parts.push(T);
      near(fails, `${T.name} z low`, T.a[2], sHi - t);
      near(fails, `${T.name} z high`, T.b[2], sHi);
    }
    const K = one(fails, all, `${N} back`);
    if (K) {
      parts.push(K);
      near(fails, `${K.name} z low`, K.a[2], sLo + t - bgd + IN / 32);
      near(fails, `${K.name} z high`, K.b[2], sHi - t + bgd - IN / 32);
    }
    const TN = one(fails, all, `${N} top nailer`);
    if (TN) {
      parts.push(TN);
      near(fails, `${TN.name} z low`, TN.a[2], sHi - t - nh);
      near(fails, `${TN.name} z high`, TN.b[2], sHi - t);
    }
    if (c.nailers === "both") {
      const BN = one(fails, all, `${N} bottom nailer`);
      if (BN) {
        parts.push(BN);
        near(fails, `${BN.name} z low`, BN.a[2], sLo + t);
        near(fails, `${BN.name} z high`, BN.b[2], sLo + t + nh);
      }
    }
    // Bed length: every carcass part of the box fits within the box's own height.
    for (const p of parts) {
      const extent = p.b[2] - p.a[2];
      holds(fails, `${p.name} length on the bed`, extent <= bound + 1e-9, `extent ${fmt(extent)} exceeds bound ${fmt(bound)}`);
    }
  }

  // Forbidden unnumbered names and any divider.
  const bad = of(all, /^(Left side|Right side|Top|Bottom|Back|Top nailer)$|^Divider/);
  holds(fails, "unnumbered or divider parts", bad.length === 0, `found ${bad.map((b) => b.name).join(", ")}`);

  // Side heights of the n boxes add up to H.
  const sides = of(all, /^Box \d+ left side$/);
  const sum = sides.reduce((acc, b) => acc + (b.b[2] - b.a[2]), 0);
  near(fails, "sum of left side heights", sum, H, 1e-9);

  // Fronts: no front crosses a seam unless it is the one shared door; otherwise the two fronts at the seam sit g/2 off it.
  const fronts = [...of(all, /door/i), ...of(all, /^Drawer \d+ front$/)];
  for (let i = 1; i < c.n; i++) {
    const sm = seam[i];
    const crossing = fronts.filter((f) => f.a[2] < sm - 1e-9 && f.b[2] > sm + 1e-9);
    if (c.sharedSeams.includes(i)) {
      if (crossing.length !== 1 || !/door/i.test(crossing[0].name)) fails.push(`shared door at seam ${i} (${fmt(sm)}): expected exactly one door crossing, found ${crossing.map((f) => f.name).join(", ") || "none"}`);
      else {
        const d = crossing[0];
        holds(fails, `${d.name} crosses seam ${i}`, d.a[2] < sm && sm < d.b[2], `z ${fmt(d.a[2])} to ${fmt(d.b[2])}`);
      }
    } else {
      for (const f of crossing) fails.push(`${f.name} crosses seam ${i} (${fmt(sm)}): z ${fmt(f.a[2])} to ${fmt(f.b[2])}`);
      const below = fronts.filter((f) => f.b[2] <= sm + 1e-9).sort((p, q) => q.b[2] - p.b[2])[0];
      const above = fronts.filter((f) => f.a[2] >= sm - 1e-9).sort((p, q) => p.a[2] - q.a[2])[0];
      if (!below || !above) fails.push(`seam ${i} (${fmt(sm)}): no front on ${!below ? "the lower" : "the upper"} side`);
      else {
        near(fails, `${below.name} top at seam ${i}`, below.b[2], sm - g / 2, 1e-6);
        near(fails, `${above.name} bottom at seam ${i}`, above.a[2], sm + g / 2, 1e-6);
      }
    }
  }

  // Hinge plates: a row names the box's side and gives the height on that piece. On the piece, and its centre at least
  // t + 26 mm from every seam plane.
  const hinges = plan(c.s, c.metric).rows.filter((r) => /^Hinge plate/.test(r[1])).map((r) => {
    const m = /centred ([\d.]+) mm/.exec(r[1]);
    const piece = of(all, new RegExp(`^${r[0]}$`));
    if (!m || piece.length !== 1 || !/^Box \d+ (left|right) side$/.test(r[0])) return NaN;
    const up = parseFloat(m[1]) * MM;
    holds(fails, `hinge plate on ${r[0]}`, up > 0 && up < piece[0].b[2] - piece[0].a[2], `${fmt(up)} up is off a piece ${fmt(piece[0].b[2] - piece[0].a[2])} long`);
    return piece[0].a[2] + up;
  });
  holds(fails, "hinge plates", hinges.length >= 2, `found ${hinges.length} rows`);
  for (const z of hinges) {
    if (Number.isNaN(z)) fails.push(`hinge plate row without a box's side and a centre`);
    for (let i = 1; i < c.n; i++)
      holds(fails, `hinge plate at ${fmt(z)} vs seam ${i} (${fmt(seam[i])})`, Math.abs(z - seam[i]) > t + 26 * MM - 1e-6, `within t + 26 mm of the seam`);
  }

  return fails;
};

// Settings common to every case.
const common: Partial<Sizes> = { layout: "sections", stack: "boxes", band: false, front: "overlay", dados: true, back: true, backMount: "groove", top: "full" };
const IMP: Partial<Sizes> = { width: 24 * IN, depth: 26 * IN, thickness: 0.752 * IN, frontThickness: 0.752 * IN };

const cases: Case[] = [];
const bases = ["none", "toekick"] as const;
const nailerKinds = ["top", "both"] as const;
const fronts = ["door", "shared"] as const;

for (const base of bases)
  for (const nailers of nailerKinds) {
    for (const H of [84, 89.5, 96]) {
      for (const front of fronts) {
        // Three sections: drawers, then shelves behind a door, then shelves behind a door or shared with it.
        {
          const o: Partial<Sizes> = {
            ...common, ...IMP, height: H * IN, base, nailers, sections: 3,
            sec1In: "drawers", sec1Count: 3, sec1High: 30 * IN,
            sec2In: "shelves", sec2Count: 2, sec2High: 30 * IN, sec2Front: "door",
            sec3In: "shelves", sec3Count: 1, sec3Front: front,
          };
          const s = make(o, false);
          cases.push({ label: `in · ${base} · ${nailers} nailers · 3 sections · H ${H} in · sec3 ${front}`, s, metric: false, n: 3, H: H * IN, k: base === "toekick" ? s.toeKick : 0, hs: [30 * IN, 30 * IN], nailers, sharedSeams: front === "shared" ? [2] : [] });
        }
        // Two sections: trays behind a door, then shelves behind a door or shared with it.
        {
          const o: Partial<Sizes> = {
            ...common, ...IMP, height: H * IN, base, nailers, sections: 2,
            sec1In: "trays", sec1Count: 3, sec1High: 40 * IN, sec1Front: "door",
            sec2In: "shelves", sec2Count: 2, sec2Front: front,
          };
          const s = make(o, false);
          cases.push({ label: `in · ${base} · ${nailers} nailers · 2 sections · H ${H} in · sec2 ${front}`, s, metric: false, n: 2, H: H * IN, k: base === "toekick" ? s.toeKick : 0, hs: [40 * IN], nailers, sharedSeams: front === "shared" ? [1] : [] });
        }
      }
    }
    // Four sections, tallest height only.
    {
      const H = 96;
      const o: Partial<Sizes> = {
        ...common, ...IMP, height: H * IN, base, nailers, sections: 4,
        sec1In: "drawers", sec1Count: 2, sec1High: 20 * IN,
        sec2In: "shelves", sec2Count: 1, sec2High: 20 * IN, sec2Front: "door",
        sec3In: "shelves", sec3Count: 1, sec3High: 20 * IN, sec3Front: "door",
        sec4In: "shelves", sec4Count: 1, sec4Front: "door",
      };
      const s = make(o, false);
      cases.push({ label: `in · ${base} · ${nailers} nailers · 4 sections · H ${H} in`, s, metric: false, n: 4, H: H * IN, k: base === "toekick" ? s.toeKick : 0, hs: [20 * IN, 20 * IN, 20 * IN], nailers, sharedSeams: [] });
    }
  }

// Metric: 600 x 600 mm, 18 mm stock, no base, top nailers, three sections.
for (const H of [2100, 2300]) {
  const o: Partial<Sizes> = {
    ...common, width: 600 * MM, depth: 600 * MM, thickness: 18 * MM, frontThickness: 18 * MM, height: H * MM,
    base: "none", nailers: "top", sections: 3,
    sec1In: "drawers", sec1Count: 3, sec1High: 760 * MM,
    sec2In: "shelves", sec2Count: 2, sec2High: 760 * MM, sec2Front: "door",
    sec3In: "shelves", sec3Count: 1, sec3Front: "shared",
  };
  const s = make(o, true);
  cases.push({ label: `mm · none · top nailers · 3 sections · H ${H} mm · sec3 shared`, s, metric: true, n: 3, H: H * MM, k: 0, hs: [760 * MM, 760 * MM], nailers: "top", sharedSeams: [2] });
}

describe("stacked boxes, re-derived from the spec", () => {
  for (const c of cases)
    it(c.label, () => {
      const fails = verify(c);
      expect(fails, c.label).toEqual([]);
    });
});

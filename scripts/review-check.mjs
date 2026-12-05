#!/usr/bin/env node
// An independent second opinion on a Sawhorse review file (docs/REVIEW.md).
//
//   node scripts/review-check.mjs "Kitchen review 2026-12-03.json" [--json]
//
// Dependency-free ES module, Node 18+. It imports nothing from the repo: it recomputes from the
// packet's raw numbers (metres, degrees) on its own, so it can disagree with the app. Also
// importable: `reviewCheck(packet)` returns findings
//   { id, level: "error" | "doubt" | "note", cabinet?, cabinets?, text, numbers? }.
// Prints them by level and exits 1 when there is an error. A section the packet lacks is a note
// that the check was skipped, never a crash.
//
// Rules (each finding's id), all from the packet's numbers:
//  run-fit          cabinets on a run (their boxes, which hold end panels and fillers, plus appliance
//                   openings beside them) against the run's length: over -> error; space left -> note
//  overlap          two cabinets' boxes overlap in plan and in height by more than 0.5 mm -> error
//  row-heights      base cabinets on one run with different tops; wall cabinets with different
//                   bottoms or tops -> doubt
//  row-depths       cabinets on one run with different depths -> note
//  front-plane      base cabinets on one run whose fronts (`finished.depthWithFronts`, else depth plus the
//                   front's thickness) stand more than 0.5 mm apart: not in one plane -> doubt. A cabinet
//                   deeper than its run's depth (a peninsula's deep cabinet) is left out
//  stock-thickness  a carcass, drawer box or back thickness matching no sheet in the stock list
//                   within 0.1 mm -> error (its dados are cut for a sheet the shop does not have)
//  project-defaults a setting most cabinets of one kind share (more than half, 3 or more cabinets)
//                   that one differs on: toe kick or none, kick height, carcass thickness, joinery,
//                   bit, front type, gap -> doubt
//  project-settings a cabinet against what Project setup stored for the document: a toe kick where
//                   the project is on ladder bases, a carcass thickness that is none of the project's
//                   sheets (0.1 mm), edges not banded at the project's laminate facing -> doubt.
//  door-sheet       a cabinet whose own door thickness is none of the project's sheets (0.1 mm) -> doubt
//  hinge-side       ONE door: (1) hinged on the side away from a wall end or inside corner at only
//                   one of its sides -> doubt (hinge on the wall side so the door opens out into the
//                   room and the pull is not hard by the wall; not applied to a blind corner
//                   base's blind end, whose door is a blind width from that wall); (2) hinged toward a cabinet turned a
//                   quarter that stands in front of that end -> doubt (the open door meets it).
//                   Always a doubt: the owner decides.
//  corner-blocked   a cabinet turned a quarter standing in front of another's doors or drawers (its
//                   far side no further off than the cabinet is deep or its door wide, and
//                   overlapping its width and height) -> error, unless that cabinet is `blind` on
//                   that side with a `blindWidth` that reaches past what the neighbour covers
//  wall-tight       a door or drawer cabinet hard against a wall end with no filler beside it -> doubt
//  planner-refused  a cabinet whose plan has an `error` -> error
//  fit-check        every error the app's own room check gives, repeated -> error (its row and
//                   cabinet warnings -> doubt)
//  drawer-travel    a drawer front (layout Drawers, equal fronts stacked from the top) pulled out its runner's
//                   length (the Blum part number's length, e.g. 563H5330B is 533 mm) meets a cabinet's box or a
//                   top-level box in front of it -> error, the travel and where it meets. Walls and the Room
//                   group's appliances are not in the file, so they are not seen here (a note says so)
//  door-swing       a door leaf (layout Doors, one band, one or two leaves; not a blind corner base) swings 90
//                   degrees about its hinge edge (a quarter disc in plan) and meets a cabinet's or top-level box
//                   -> error; says whether the other hinge clears it
//  unplaced         parts the nesting could not place -> error
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

const MM = 0.001;
const IN = 0.0254;
/** Half a millimetre: touching is not overlapping. */
const TOL = 0.5 * MM;

class Skip extends Error {}
const skip = (why) => new Skip(why);

// --- words ---------------------------------------------------------------------------------
const round = (v, k) => Math.round(v * 10 ** k) / 10 ** k;
function frac(inches) {
  const n = Math.round(inches * 32);
  const whole = Math.trunc(n / 32);
  let num = Math.abs(n % 32);
  let den = 32;
  while (num && num % 2 === 0) [num, den] = [num / 2, den / 2];
  return `${whole || !num ? whole : ""}${num ? `${whole ? " " : ""}${num}/${den}` : ""} in`;
}
/** A length for people: millimetres and inches, never used for the numbers. */
const len = (m) => `${round(m / MM, 1)} mm (${frac(m / IN)})`;
const bare = (name) => String(name ?? "").replace(/^[A-Z]{1,2}\d{1,3} · /, "");
const title = (c) => (c.label ? `${c.label} · ${bare(c.name)}` : String(c.name ?? `cabinet ${c.id}`));

// --- geometry ------------------------------------------------------------------------------
const turn = (c) => (Number.isFinite(c.stand?.turnDegrees) ? c.stand.turnDegrees : null);
const quarterTurned = (t) => t !== null && Math.abs(t / 90 - Math.round(t / 90)) < 1e-6;
const hull = (pts) => ({ lo: [0, 1].map((k) => Math.min(...pts.map((p) => p[k]))), hi: [0, 1].map((k) => Math.max(...pts.map((p) => p[k]))) });
function aabbPts(box) {
  const { min, max } = box;
  return [[min[0], min[1]], [max[0], min[1]], [max[0], max[1]], [min[0], max[1]]];
}
/** A cabinet's plan outline and height range: its box when it stands square to the axes, else its
 * carcass turned. Null when the packet gives neither. */
function shape(c) {
  const t = turn(c);
  const z = c.box ? [c.box.min[2], c.box.max[2]] : c.stand?.origin && c.size ? [c.stand.origin[2], c.stand.origin[2] + c.size.height] : null;
  if (!z) return null;
  if (c.box && (t === null || quarterTurned(t) || !c.size)) return { pts: aabbPts(c.box), z0: z[0], z1: z[1] };
  if (c.stand?.origin && c.size && t !== null) {
    const a = (t * Math.PI) / 180;
    const ux = [Math.cos(a), Math.sin(a)];
    const uy = [-Math.sin(a), Math.cos(a)];
    const o = c.stand.origin;
    const front = -(c.size.proud ?? 0);
    const pts = [[0, front], [c.size.width, front], [c.size.width, c.size.depth], [0, c.size.depth]].map(([x, y]) => [o[0] + x * ux[0] + y * uy[0], o[1] + x * ux[1] + y * uy[1]]);
    return { pts, z0: z[0], z1: z[1] };
  }
  return null;
}
/** How far two convex outlines are in each other (0 when they touch or part), by separating axes. */
function penetration(p, q) {
  let least = Infinity;
  for (const poly of [p, q])
    for (let i = 0; i < poly.length; i++) {
      const e = [poly[(i + 1) % poly.length][0] - poly[i][0], poly[(i + 1) % poly.length][1] - poly[i][1]];
      const l = Math.hypot(e[0], e[1]);
      if (l < 1e-12) continue;
      const ax = [-e[1] / l, e[0] / l];
      const [a, b] = [p, q].map((s) => s.map((v) => v[0] * ax[0] + v[1] * ax[1]));
      least = Math.min(least, Math.min(Math.max(...a), Math.max(...b)) - Math.max(Math.min(...a), Math.min(...b)));
    }
  return least > TOL ? least : 0;
}
/** A point in a cabinet's own axes: x across from its left side, y back from its front. */
function localTo(c) {
  const a = (turn(c) * Math.PI) / 180;
  const o = c.stand.origin;
  return (p) => [(p[0] - o[0]) * Math.cos(a) + (p[1] - o[1]) * Math.sin(a), -(p[0] - o[0]) * Math.sin(a) + (p[1] - o[1]) * Math.cos(a)];
}

// --- what the packet holds -------------------------------------------------------------------
function context(p) {
  const cabs = Array.isArray(p.cabinets) ? p.cabinets.filter((c) => c && typeof c === "object") : null;
  const room = p.room && typeof p.room === "object" ? p.room : null;
  const runs = new Map((Array.isArray(room?.runs) ? room.runs : []).map((r) => [r.id, r]));
  return { p, cabs, room, runs };
}
const needCabs = (x) => {
  if (!x.cabs) throw skip("the packet has no cabinets list");
  return x.cabs;
};
const needRoom = (x) => {
  if (!x.room || !Array.isArray(x.room.runs)) throw skip("the packet has no room");
  return needCabs(x);
};
const classOf = (c, x) => {
  const k = x.runs.get(c.run?.id)?.kind;
  if (k) return k;
  const h = (c.size?.height ?? 0) || (c.box ? c.box.max[2] - c.box.min[2] : 0);
  const z0 = c.box?.min[2] ?? 0;
  const d = c.size?.depth ?? 1;
  return h > 60 * IN ? "tall" : z0 > 12 * IN || d <= 16 * IN ? "wall" : "base";
};

/** Which sides of a cabinet stand hard against a wall end or inside corner (the run's end is a
 * corner of the room's walls, and the cabinet's box reaches it). */
function wallEnds(c, x) {
  const r = x.runs.get(c.run?.id);
  const first = x.room?.walls?.points;
  const pts = Array.isArray(first) ? [...first, ...(x.room.walls.more ?? []).flatMap((m) => m.points ?? [])] : null;
  if (!r || !c.run || !pts) return { left: false, right: false };
  const at = (e) => Array.isArray(e) && pts.some((q) => Math.hypot(e[0] - q[0], e[1] - q[1]) < 2 * MM);
  const length = r.length ?? r.to - r.from;
  return { left: c.run.from <= TOL && at(r.leftEnd), right: length - c.run.to <= TOL && at(r.rightEnd) };
}

/** The cabinets turned a quarter that stand in front of this one's doors or drawers. */
function frontNeighbours(c, x) {
  const s = c.settings;
  if (!s || s.layout === "shelves" || !c.stand?.origin || !quarterTurned(turn(c)) || !c.size) return [];
  const a = shape(c);
  if (!a) return [];
  const to = localTo(c);
  const reach = Math.max(c.size.depth, ...(c.plan?.doors ?? []).map((d) => d.width));
  const out = [];
  for (const b of x.cabs) {
    const sb = b === c ? null : shape(b);
    if (!sb || turn(b) === null) continue;
    const rel = (((turn(b) - turn(c)) % 360) + 540) % 360 - 180;
    if (Math.abs(Math.abs(rel) - 90) > 0.5) continue;
    const { lo, hi } = hull(sb.pts.map(to));
    const along = Math.min(hi[0], c.size.width) - Math.max(lo[0], 0);
    if (!(hi[1] <= TOL && -hi[1] <= reach && along > TOL && Math.min(sb.z1, a.z1) - Math.max(sb.z0, a.z0) > TOL)) continue;
    const side = (lo[0] + hi[0]) / 2 > c.size.width / 2 ? "right" : "left";
    const covers = side === "right" ? c.size.width - Math.max(lo[0], 0) : Math.min(hi[0], c.size.width);
    const blind = (s.blind ?? "none") === side && (s.blindWidth ?? 0) >= covers - 1e-6;
    out.push({ b, side, covers, gap: -hi[1], blind });
  }
  return out;
}

// --- the checks ------------------------------------------------------------------------------
const F = (id, level, text, more = {}) => ({ id, level, ...more, text });

function runFit(x) {
  const cabs = needRoom(x);
  const out = [];
  for (const r of x.room.runs) {
    const on = cabs.filter((c) => c.run?.id === r.id).sort((a, b) => a.run.from - b.run.from);
    if (!on.length) continue;
    const length = r.length ?? r.to - r.from;
    const spans = [];
    for (const c of on) {
      spans.push({ a: c.run.from, b: c.run.to, who: title(c) });
      // Fillers and end panels are in the box; an appliance opening stands past it, side outward.
      for (const side of ["left", "right"]) {
        let cum = 0;
        for (const piece of c.trimEnds?.[side] ?? []) {
          if (piece.kind !== "opening") continue;
          const a = side === "right" ? c.run.to + cum : c.run.from - cum - piece.width;
          spans.push({ a, b: a + piece.width, who: `the ${String(piece.label).toLowerCase()} beside ${title(c)}` });
          cum += piece.width;
        }
      }
    }
    const used = spans.reduce((t, s) => t + (s.b - s.a), 0);
    const lo = Math.min(...spans.map((s) => s.a));
    const hi = Math.max(...spans.map((s) => s.b));
    if (used > length + TOL) out.push(F("run-fit", "error", `Run ${r.id} is ${len(used - length)} short for what stands on it (${len(used)} of cabinets and openings on ${len(length)}).`, { numbers: { run: r.id, length, used, over: used - length } }));
    else if (lo < -TOL || hi > length + TOL) out.push(F("run-fit", "error", `Run ${r.id}: ${lo < -TOL ? `${len(-lo)} past its left end` : `${len(hi - length)} past its right end`} (${spans.find((s) => s.a === lo || s.b === hi)?.who}).`, { numbers: { run: r.id, length, start: lo, end: hi } }));
    else {
      const sorted = [...spans].sort((a, b) => a.a - b.a);
      const gaps = [];
      let at = 0;
      let prev = null;
      for (const s of sorted) {
        if (s.a - at > TOL) gaps.push({ from: at, to: s.a, where: prev ? `between ${prev.who} and ${s.who}` : "at its left end" });
        if (s.b > at) (at = s.b), (prev = s);
      }
      if (length - at > TOL) gaps.push({ from: at, to: length, where: "at its right end" });
      if (gaps.length) out.push(F("run-fit", "note", `Run ${r.id}: ${gaps.map((g) => `${len(g.to - g.from)} left over ${g.where}`).join("; ")} (left and right as you face the wall).`, { numbers: { run: r.id, length, used, left: length - used, gaps } }));
    }
  }
  return out;
}

function overlap(x) {
  const cabs = needCabs(x);
  const out = [];
  const sh = cabs.map(shape);
  for (let i = 0; i < cabs.length; i++)
    for (let j = i + 1; j < cabs.length; j++) {
      const a = sh[i];
      const b = sh[j];
      if (!a || !b) continue;
      const up = Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0);
      const deep = up > TOL ? penetration(a.pts, b.pts) : 0;
      if (deep) out.push(F("overlap", "error", `${title(cabs[i])} and ${title(cabs[j])} are in each other by ${len(deep)} in plan and ${len(up)} in height.`, { cabinets: [title(cabs[i]), title(cabs[j])], numbers: { plan: deep, height: up } }));
    }
  return out;
}

const spread = (list, f) => {
  const v = list.map(f);
  return { lo: Math.min(...v), hi: Math.max(...v) };
};
function rowHeights(x) {
  const cabs = needRoom(x);
  const out = [];
  for (const r of x.room.runs) {
    const on = cabs.filter((c) => c.run?.id === r.id && c.box);
    const lists = r.kind === "base" ? [["tops", (c) => c.box.max[2]]] : r.kind === "wall" ? [["bottoms", (c) => c.box.min[2]], ["tops", (c) => c.box.max[2]]] : [];
    for (const [what, f] of lists) {
      const s = spread(on, f);
      if (on.length > 1 && s.hi - s.lo > TOL) out.push(F("row-heights", "doubt", `The ${r.kind} cabinets on run ${r.id} have different ${what}: ${on.map((c) => `${title(c)} ${len(f(c))}`).join(", ")} (${len(s.hi - s.lo)} apart).`, { cabinets: on.map(title), numbers: { run: r.id, [what]: on.map(f), apart: s.hi - s.lo } }));
    }
  }
  return out;
}

function rowDepths(x) {
  const cabs = needRoom(x);
  const out = [];
  for (const r of x.room.runs) {
    const on = cabs.filter((c) => c.run?.id === r.id && c.size);
    const s = spread(on, (c) => c.size.depth);
    if (on.length > 1 && s.hi - s.lo > TOL) out.push(F("row-depths", "note", `The cabinets on run ${r.id} are not all as deep: ${on.map((c) => `${title(c)} ${len(c.size.depth)}`).join(", ")}.`, { cabinets: on.map(title), numbers: { run: r.id, depths: on.map((c) => c.size.depth) } }));
  }
  return out;
}

/** How far a cabinet's fronts stand from its back: `finished.depthWithFronts`, else (an older packet)
 * its depth plus the front's thickness (the door's own sheet if set, else the carcass's) for overlay
 * fronts, nothing for inset. Null when the packet has neither. */
function frontReach(c) {
  const f = c.finished?.depthWithFronts;
  if (Number.isFinite(f)) return f;
  const s = c.settings;
  if (!s || !Number.isFinite(s.depth)) return null;
  return s.depth + (s.front === "overlay" ? (s.doorThickness > 0 ? s.doorThickness : (s.thickness ?? 0)) : 0);
}

function frontPlane(x) {
  const cabs = needRoom(x);
  const out = [];
  for (const r of x.room.runs) {
    // A deep cabinet on a peninsula line stands past the run's own depth (its back is behind the line,
    // its box reaches behind the run), so a depth over the run's is left out: it is meant to differ.
    const on = cabs.filter((c) => c.run?.id === r.id && c.settings && r.kind === "base" && frontReach(c) !== null && !(Number.isFinite(r.depth) && (c.finished?.depth ?? c.settings.depth) > r.depth + TOL)).map((c) => ({ c, v: frontReach(c) }));
    const s = spread(on, (e) => e.v);
    if (on.length < 2 || s.hi - s.lo <= TOL) continue;
    const modal = on.map((e) => on.filter((o) => Math.abs(o.v - e.v) <= TOL)).sort((a, b) => b.length - a.length)[0][0].v;
    const odd = on.filter((e) => Math.abs(e.v - modal) > TOL);
    out.push(F("front-plane", "doubt", `The base cabinets on run ${r.id} do not have their fronts in one plane: ${odd.map((e) => `${title(e.c)} ${len(e.v)}`).join(", ")} against ${len(modal)} (cabinet depth with fronts, most common).`, { cabinets: odd.map((e) => title(e.c)), numbers: { run: r.id, common: modal, odd: odd.map((e) => e.v) } }));
  }
  return out;
}

function doorSheet(x) {
  const cabs = needCabs(x);
  const stocks = x.p.project?.cabinetDefaults?.stocks;
  if (!Array.isArray(stocks)) throw skip("the packet has no project sheets (Project setup was not applied to this document)");
  const sheets = stocks.filter((k) => Number.isFinite(k?.thickness));
  if (!sheets.length) throw skip("the project lists no sheets");
  const out = [];
  for (const c of cabs) {
    const t = c.settings?.doorThickness;
    if (Number.isFinite(t) && t > 0 && !sheets.some((k) => Math.abs(k.thickness - t) <= 0.1 * MM + 1e-9))
      out.push(F("door-sheet", "doubt", `${title(c)}: its doors are ${len(t)}, which is none of the project's sheets (${sheets.map((k) => `${k.name || "sheet"} ${len(k.thickness)}`).join(", ")}).`, { cabinet: title(c), numbers: { doorThickness: t, sheets: sheets.map((k) => k.thickness) } }));
  }
  return out;
}

function stockThickness(x) {
  const cabs = needCabs(x);
  const sheets = (Array.isArray(x.p.project?.stock?.stocks) ? x.p.project.stock.stocks : []).filter((s) => s.kind === "sheet" && Number.isFinite(s.thickness));
  if (!sheets.length) throw skip("the packet has no sheets in its stock list");
  const out = [];
  for (const c of cabs) {
    const s = c.settings;
    if (!s) continue;
    const drawers = ["drawers", "mixed", "trash"].includes(s.layout);
    const needs = [["carcass", s.thickness], ...(drawers ? [["drawer box", s.drawerThickness]] : []), ...(s.back || drawers ? [["back", s.backThickness]] : [])];
    for (const [what, t] of needs)
      if (Number.isFinite(t) && !sheets.some((k) => Math.abs(k.thickness - t) <= 0.1 * MM + 1e-9))
        out.push(F("stock-thickness", "error", `${title(c)}: its ${what} is ${len(t)}, and no sheet in the stock list is within 0.1 mm of that (${[...new Set(sheets.map((k) => round(k.thickness / MM, 2)))].join(", ")} mm). Its dados would be cut for a sheet the shop does not have.`, { cabinet: title(c), numbers: { [what]: t, sheets: sheets.map((k) => k.thickness) } }));
  }
  return out;
}

const joinery = (s) => (s.fastener && s.fastener !== "none" ? s.fastener : s.dados ? "dados" : "butt");
const DEFAULTS = [
  ["toe kick", (s) => s.base, (v) => v, false],
  ["kick height", (s) => (s.base === "toekick" ? s.toeKick : undefined), len, true],
  ["carcass thickness", (s) => s.thickness, len, true],
  ["joinery", joinery, (v) => v, false],
  ["bit", (s) => s.bit, len, true],
  ["front type", (s) => s.front, (v) => v, false],
  ["gap", (s) => s.gap, len, true],
];
function projectDefaults(x) {
  const cabs = needCabs(x).filter((c) => c.settings);
  const out = [];
  for (const kind of ["base", "wall", "tall"]) {
    const group = cabs.filter((c) => classOf(c, x) === kind);
    for (const [what, get, show, num] of DEFAULTS) {
      const list = group.map((c) => ({ c, v: get(c.settings) })).filter((e) => e.v !== undefined);
      if (list.length < 3) continue;
      const same = (a, b) => (num ? Math.abs(a - b) <= 0.05 * MM : a === b);
      const modal = list.map((e) => list.filter((o) => same(o.v, e.v))).sort((a, b) => b.length - a.length)[0];
      if (modal.length * 2 <= list.length) continue;
      for (const e of list.filter((o) => !same(o.v, modal[0].v)))
        out.push(F("project-defaults", "doubt", `${title(e.c)}: its ${what} is ${show(e.v)}, where ${modal.length} of ${list.length} ${kind} cabinets have ${show(modal[0].v)}.`, { cabinet: title(e.c), numbers: { [what]: e.v, others: modal[0].v } }));
    }
  }
  return out;
}

function projectSettings(x) {
  const cabs = needCabs(x).filter((c) => c.settings);
  const d = x.p.project?.cabinetDefaults;
  if (!d || typeof d !== "object") throw skip("the packet has no project settings (Project setup was not applied to this document)");
  const out = [];
  const stocks = Array.isArray(d.stocks) ? d.stocks.filter((s) => typeof s?.thickness === "number") : [];
  for (const c of cabs) {
    const s = c.settings;
    if (d.base === "frame" && s.base === "toekick") out.push(F("project-settings", "doubt", `${title(c)}: it has a toe kick, and the project is on ladder bases with no toe kicks.`, { cabinet: title(c), numbers: { toeKick: s.toeKick } }));
    if (stocks.length && typeof s.thickness === "number" && !stocks.some((k) => Math.abs(k.thickness - s.thickness) <= 0.1 * MM))
      out.push(F("project-settings", "doubt", `${title(c)}: its carcass is drawn at ${len(s.thickness)}, which is none of the project's carcass sheets (${stocks.map((k) => `${k.name || "carcass"} ${len(k.thickness)}`).join(", ")}).`, { cabinet: title(c), numbers: { thickness: s.thickness } }));
    const f = d.facing;
    if (f && typeof f.thickness === "number" && !(s.band === true && typeof s.band1Thick === "number" && Math.abs(s.band1Thick - f.thickness) <= 1e-6))
      out.push(F("project-settings", "doubt", `${title(c)}: its edges are ${s.band === true ? `banded at ${len(s.band1Thick ?? 0)}` : "not banded"}, and the project faces edges with ${f.name || "laminate"} ${len(f.thickness)}: its blanks are not cut short for it.`, { cabinet: title(c), numbers: { band: s.band === true ? (s.band1Thick ?? 0) : 0, facing: f.thickness } }));
  }
  return out;
}

function hingeSide(x) {
  const cabs = needRoom(x);
  const out = [];
  for (const c of cabs) {
    const doors = c.plan?.doors;
    if (!Array.isArray(doors) || doors.length !== 1) continue;
    const hinge = doors[0].hinge;
    const w = wallEnds(c, x);
    if (w.left !== w.right) {
      const wall = w.left ? "left" : "right";
      // A blind corner base's door is a blind width away from the wall at its blind end, and is
      // hinged on the other end by design: the rule does not apply to that end.
      if (hinge !== wall && (c.settings?.blind ?? "none") !== wall) out.push(F("hinge-side", "doubt", `${title(c)}: its door is hinged on the ${hinge}, away from the wall at its ${wall} end. The pull edge ends up hard by the wall, so the pull is cramped. Hinging on the ${wall} lets the door swing out into the room.`, { cabinet: title(c), numbers: { hinge, wall } }));
    }
    for (const n of frontNeighbours(c, x))
      if (!n.blind && n.side === hinge) out.push(F("hinge-side", "doubt", `${title(c)}: its door is hinged on the ${hinge}, toward ${title(n.b)}, which stands in front of that end. Open, the door swings into it. Hinge it on the other side.`, { cabinet: title(c), numbers: { hinge, gap: n.gap } }));
  }
  return out;
}

function cornerBlocked(x) {
  const cabs = needCabs(x);
  const out = [];
  for (const c of cabs)
    for (const n of frontNeighbours(c, x)) {
      if (n.blind) continue;
      const s = c.settings;
      const why = (s.blind ?? "none") === n.side ? `its blind width is ${len(s.blindWidth ?? 0)}, less than the ${len(n.covers)} it needs` : `it is not blind at its ${n.side} end`;
      out.push(F("corner-blocked", "error", `${title(n.b)} stands in front of ${title(c)}'s fronts, ${len(n.gap)} off them, over ${len(n.covers)} of its ${n.side} end, and ${why}. Its door or drawers there cannot open. Make ${title(c)} blind ${n.side} with a blind width of at least ${len(n.covers)}, or move ${title(n.b)}.`, { cabinet: title(c), cabinets: [title(c), title(n.b)], numbers: { side: n.side, covers: n.covers, gap: n.gap, blind: s.blind ?? "none", blindWidth: s.blindWidth ?? 0 } }));
    }
  return out;
}

function wallTight(x) {
  const cabs = needRoom(x);
  const out = [];
  for (const c of cabs) {
    if (!c.settings || c.settings.layout === "shelves") continue;
    const w = wallEnds(c, x);
    for (const side of ["left", "right"])
      if (w[side] && !(c.trimEnds?.[side] ?? []).some((p) => p.kind === "filler") && (c.settings.blind ?? "none") !== side)
        out.push(F("wall-tight", "doubt", `${title(c)}: its ${side} side is hard against a wall with no filler or scribe beside it, so its door or pull may hit the wall.`, { cabinet: title(c), numbers: { side } }));
  }
  return out;
}

// --- doors and drawers that cannot open -------------------------------------------------------
// Where a cabinet's door leaves and drawer fronts stand in its own axes (x across from its left
// side, y 0 at the carcass front, the fronts at negative y, z up), as cabinet.js cuts them: an
// overlay front covers the side but half a gap, a door covers the side only as far as its hinges
// reach (Blum CLIP top 110, overlay: 11 mm plus the 2 mm side screw, plus the boring distance;
// hinge catalog (c) 2021 p. 12). Only the layouts Doors (one band) and Drawers (equal fronts
// stacked from the top) are read. A cabinet whose plan does not agree with these numbers is
// skipped with its reason: the numbers come from the settings, the plan is the check.

/** A Blum runner's length in mm from its part number: TANDEM 563H5330B is 533 mm, 560H2500B 250 mm
 * (the four digits after the H are the length in tenths of a millimetre). Null when it has no such form. */
function runnerMm(part) {
  const m = /^\d{3}H(\d{4})/.exec(String(part ?? ""));
  return m ? Number(m[1]) / 10 : null;
}
const HINGE_REACH = (11 + 2) * MM;
const near = (a, b) => Math.abs(a - b) <= TOL;

/** A cabinet's fronts, or `{ skip }` with the reason. @returns {{ leaves?: { hinge: string, x0: number, x1: number, z0: number, z1: number, y: number, pair: boolean, width: number }[], drawers?: { x0: number, x1: number, z0: number, z1: number, y: number }[], travel?: number, skip?: string }} */
function frontsOf(c) {
  const s = c.settings;
  if (!s) return { skip: "its settings are not in the file" };
  if (!c.size || !c.stand?.origin || !c.plan || c.plan.error) return { skip: "it has no plan or no place in the model" };
  if ((s.blind ?? "none") !== "none") return { skip: "a blind corner base" };
  if (c.finished?.laminate && (c.finished.laminate.left > 0 || c.finished.laminate.right > 0)) return { skip: "laminate on a side" };
  if (s.front !== "overlay" && s.front !== "inset") return { skip: "an unknown front type" };
  const W = c.size.width;
  const H = c.size.height;
  const t = s.thickness;
  const g = s.gap;
  const kick = s.base === "toekick" ? s.toeKick ?? 0 : 0;
  const overlay = s.front === "overlay";
  let x0 = overlay ? g / 2 : t + g / 2;
  let x1 = overlay ? W - g / 2 : W - t - g / 2;
  const z0 = overlay ? kick + g / 2 : kick + t + g / 2;
  const z1 = overlay ? H - g / 2 : H - t - g / 2;
  if (s.layout === "doors") {
    const doors = c.plan.doors ?? [];
    if (doors.length < 1 || doors.length > 2) return { skip: "its doors are not one or two leaves" };
    if (overlay && s.hardware && t - g / 2 > HINGE_REACH + (s.cupDistance ?? 0) + 1e-9) {
      const reach = HINGE_REACH + (s.cupDistance ?? 0);
      x0 = t - reach;
      x1 = W - t + reach;
    }
    const across = x1 - x0;
    const leaves = doors.length === 2 ? [{ hinge: "left", x0, x1: x0 + (across - g) / 2 }, { hinge: "right", x0: x1 - (across - g) / 2, x1 }] : [{ hinge: doors[0].hinge, x0, x1 }];
    const y = overlay ? -(s.doorThickness > 0 ? s.doorThickness : t) : 0;
    const out = leaves.map((l, i) => ({ hinge: l.hinge, x0: l.x0, x1: l.x1, z0, z1, y, pair: doors.length === 2, width: l.x1 - l.x0, _plan: doors[i] }));
    if (out.some((l) => !near(l._plan?.width, l.width) || !near(l._plan?.height, z1 - z0))) return { skip: "its doors do not match its settings" };
    return { leaves: out.map(({ _plan, ...l }) => l) };
  }
  if (s.layout === "drawers") {
    const fronts = c.plan.drawerFronts ?? [];
    if (!fronts.length) return { skip: "it has no drawer fronts" };
    const h = fronts[0].height;
    if (fronts.some((f) => !near(f.height, h))) return { skip: "its drawer fronts are not one height" };
    const drawers = fronts.map((f, i) => {
      const top = z1 - i * (h + g);
      return { x0, x1, z0: top - h, z1: top, y: overlay ? -(s.frontThickness ?? t) : 0, _plan: f };
    });
    const last = drawers[drawers.length - 1];
    if (!near(last.z0, z0)) return { skip: "its drawer fronts do not stack to its settings" };
    if (drawers.some((d) => !near(d._plan.width, x1 - x0))) return { skip: "its drawer fronts do not match its settings" };
    const travel = runnerMm(c.plan.runner);
    return { drawers: drawers.map(({ _plan, ...d }) => d), travel: travel === null ? null : travel * MM };
  }
  return { skip: "its layout is not Doors or Drawers" };
}

/** Everything in a cabinet's way, in its own axes: the other cabinets' boxes and the top-level boxes
 * (a fridge drawn as a box). Walls and the appliances inside the Room group are not in the file:
 * this check does not see them (docs/REVIEW.md). Each box is the box of its corners in the cabinet's axes. */
function obstaclesOf(c, x) {
  const to = localTo(c);
  const boxes = [];
  for (const o of x.cabs) if (o !== c && o.box) boxes.push({ name: title(o), box: o.box, cab: true });
  for (const o of x.p.others ?? []) if (o && o.box && Array.isArray(o.box.min)) boxes.push({ name: String(o.name ?? "an object"), box: o.box, cab: false });
  return boxes.map(({ name, box, cab }) => {
    const { min, max } = box;
    const pts = [0, 1].flatMap((i) => [0, 1].flatMap((j) => [0, 1].map((k) => [i ? max[0] : min[0], j ? max[1] : min[1], k ? max[2] : min[2]])));
    // z from the cabinet's bottom (its origin is the carcass's bottom corner): a wall cabinet's fronts are up high.
    const q = pts.map((p) => [...to(p), p[2] - c.stand.origin[2]]);
    const r = (k) => [Math.min(...q.map((p) => p[k])), Math.max(...q.map((p) => p[k]))];
    return { name, cab, x0: r(0)[0], x1: r(0)[1], y0: r(1)[0], y1: r(1)[1], z0: r(2)[0], z1: r(2)[1] };
  });
}
const overlapsIn = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0) > TOL;

/** The first obstacle a drawer front meets when it comes out `travel` m, and how far out that is. */
function drawerMeets(d, travel, obs) {
  let best = null;
  for (const o of obs) {
    if (!(o.y0 < d.y - TOL) || !overlapsIn(d.x0, d.x1, o.x0, o.x1) || !overlapsIn(d.z0, d.z1, o.z0, o.z1)) continue;
    const at = Math.max(0, d.y - o.y1);
    if (at < travel - TOL && (!best || at < best.at)) best = { o, at };
  }
  return best;
}
/** The nearest obstacle a door leaf meets on its swing (a quarter disc in plan), and its distance from the hinge edge. */
function swingMeets(l, obs) {
  const hx = l.hinge === "left" ? l.x0 : l.x1;
  const k = l.hinge === "left" ? 1 : -1;
  const R = l.x1 - l.x0;
  let best = null;
  for (const o of obs) {
    if (!overlapsIn(l.z0, l.z1, o.z0, o.z1)) continue;
    const cy1 = Math.min(o.y1, l.y);
    if (!(cy1 > o.y0 + TOL)) continue;
    const a = k * (o.x0 - hx);
    const b = k * (o.x1 - hx);
    const u0 = Math.max(Math.min(a, b), 0);
    if (!(Math.max(a, b) > u0 + TOL)) continue;
    const dist = Math.hypot(u0, l.y - cy1);
    if (dist < R - TOL && (!best || dist < best.dist)) best = { o, dist, R };
  }
  return best;
}

/** What the checks above could not read: one note per rule, naming the cabinets and why. */
const skipped = (id, list) => (list.length ? [F(id, "note", `${id}: ${list.length} cabinet${list.length > 1 ? "s" : ""} not read: ${list.slice(0, 4).join("; ")}${list.length > 4 ? "; ..." : ""}.`)] : []);

/** A drawer front pulled out its runner's length hits what stands in front of it (an error; the app's own check
 * says the same from the model). Travel: the runner the plan chose (runnerMm). */
function drawerTravel(x) {
  const out = [];
  const skips = [];
  for (const c of needCabs(x)) {
    const f = frontsOf(c);
    if (f.skip) continue;
    if (!f.drawers) continue;
    if (f.travel === null) {
      skips.push(`${title(c)} (its runner is not in the file)`);
      continue;
    }
    const obs = obstaclesOf(c, x);
    f.drawers.forEach((d, i) => {
      const hit = drawerMeets(d, f.travel, obs);
      if (!hit) return;
      out.push(F("drawer-travel", "error", `${title(c)}: drawer ${i + 1} hits ${hit.o.name} when pulled out.`, { cabinet: title(c), cabinets: [title(c), hit.o.name], numbers: { travelMm: round(f.travel / MM, 1), meetsAtMm: round(hit.at / MM, 1), overMm: round((f.travel - hit.at) / MM, 1) } }));
    });
  }
  return [...out, ...skipped("drawer-travel", skips)];
}

/** A door leaf swings 90 degrees about its hinge edge and hits what stands in front of it (an error). The
 * quarter disc is in plan, radius the leaf's width. Blind corner bases are not read. */
function doorSwing(x) {
  const out = [];
  const skips = [];
  for (const c of needCabs(x)) {
    const f = frontsOf(c);
    if (f.skip) {
      if (c.settings && (c.settings.layout === "doors")) skips.push(`${title(c)} (${f.skip})`);
      continue;
    }
    if (!f.leaves) continue;
    const obs = obstaclesOf(c, x);
    for (const l of f.leaves) {
      const hit = swingMeets(l, obs);
      if (!hit) continue;
      const other = { ...l, hinge: l.hinge === "left" ? "right" : "left" };
      const clears = !l.pair && !swingMeets(other, obs);
      const label = l.pair ? `${l.hinge === "left" ? "Left" : "Right"} door` : "Door";
      out.push(F("door-swing", "error", `${title(c)}: ${label} hits ${hit.o.name} when opened.${clears ? ` Hinged the other way it would clear.` : ""}`, { cabinet: title(c), cabinets: [title(c), hit.o.name], numbers: { radiusMm: round(hit.R / MM, 1), hingeEdgeToMm: round(hit.dist / MM, 1), hinge: l.hinge, hingeOtherWayClears: clears } }));
    }
  }
  return [...out, ...skipped("door-swing", skips)];
}

const plannerRefused = (x) => needCabs(x).filter((c) => c.plan?.error).map((c) => F("planner-refused", "error", `${title(c)}: the planner refuses it: ${c.plan.error}`, { cabinet: title(c) }));

function fitCheck(x) {
  const f = x.p.fitCheck;
  if (!f || typeof f !== "object") throw skip("the packet has no fitCheck");
  return [
    ...(Array.isArray(f.room) ? f.room.filter((r) => r.tone === "error").map((r) => F("fit-check", "error", `The app's own check: ${r.text}`)) : []),
    ...(Array.isArray(f.rows) ? f.rows : []).map((r) => F("fit-check", "doubt", `The app's own row check: ${r.text}`, { cabinets: r.cabinets })),
    ...(Array.isArray(f.cabinets) ? f.cabinets : []).map((r) => F("fit-check", "doubt", `The app's own check on ${r.cabinet}: ${r.text}`, { cabinet: r.cabinet })),
  ];
}

function unplaced(x) {
  const n = x.p.nesting;
  if (!n || !Array.isArray(n.unplaced)) throw skip("the packet has no nesting");
  const by = new Map();
  for (const u of n.unplaced) by.set(`${u.name}|${u.reason}`, { ...u, count: (by.get(`${u.name}|${u.reason}`)?.count ?? 0) + 1 });
  return [...by.values()].map((u) => F("unplaced", "error", `${u.name} could not be placed on any sheet${u.count > 1 ? ` (${u.count} pieces)` : ""}: ${u.why ?? u.reason}.`, { numbers: { size: u.size, material: u.material, stock: u.stock, count: u.count } }));
}

const CHECKS = [["run-fit", runFit], ["overlap", overlap], ["row-heights", rowHeights], ["row-depths", rowDepths], ["front-plane", frontPlane], ["stock-thickness", stockThickness], ["project-defaults", projectDefaults], ["project-settings", projectSettings], ["door-sheet", doorSheet], ["hinge-side", hingeSide], ["corner-blocked", cornerBlocked], ["wall-tight", wallTight], ["drawer-travel", drawerTravel], ["door-swing", doorSwing], ["planner-refused", plannerRefused], ["fit-check", fitCheck], ["unplaced", unplaced]];

/** Every finding for a packet, errors first. */
export function reviewCheck(packet) {
  if (!packet || typeof packet !== "object") return [F("packet", "error", "This is not a review packet (not an object).")];
  const out = [];
  if (packet.format !== "sawhorse-review/1") out.push(F("packet", "note", `The packet's format is ${JSON.stringify(packet.format)}, not "sawhorse-review/1": checks run anyway and may miss things.`));
  const x = context(packet);
  for (const [id, check] of CHECKS)
    try {
      out.push(...check(x));
    } catch (e) {
      out.push(F(id, "note", `${id} skipped: ${e instanceof Skip ? e.message : `it could not run (${e instanceof Error ? e.message : String(e)})`}.`));
    }
  const rank = { error: 0, doubt: 1, note: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

/** The findings as text, grouped by level. */
export function report(packet, findings) {
  const n = (l) => findings.filter((f) => f.level === l).length;
  const lines = [`Review of "${packet?.title ?? "?"}" (${packet?.made ?? "?"}): ${n("error")} errors, ${n("doubt")} doubts, ${n("note")} notes.`];
  for (const [level, head] of [["error", "ERRORS"], ["doubt", "DOUBTS"], ["note", "NOTES"]]) {
    const list = findings.filter((f) => f.level === level);
    if (list.length) lines.push("", `${head} (${list.length})`, ...list.map((f) => `  [${f.id}] ${f.text}`));
  }
  return lines.join("\n");
}

function main(argv) {
  const files = argv.filter((a) => !a.startsWith("--"));
  if (files.length !== 1) {
    console.error('Usage: node review-check.mjs "Kitchen review 2026-12-03.json" [--json]');
    return 2;
  }
  let packet;
  try {
    packet = JSON.parse(readFileSync(files[0], "utf8"));
  } catch (e) {
    console.error(`Cannot read ${files[0]}: ${e instanceof Error ? e.message : String(e)}`);
    return 2;
  }
  const findings = reviewCheck(packet);
  console.log(argv.includes("--json") ? JSON.stringify(findings, null, 2) : report(packet, findings));
  return findings.some((f) => f.level === "error") ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) process.exitCode = main(process.argv.slice(2));

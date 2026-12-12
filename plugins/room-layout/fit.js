// @ts-check
// A cabinet edit replaces an instance. Compare the occupied edges in wall coordinates,
// independent of instance ids. Never move an appliance when a run's left edge changes.
import { alongRun, applianceRunSpans, face, frameOnRun, whyNot, halvesAcross, kindOf, lineOf, membership, overLinked, TOL, withRun } from "./room.js";
import { axis, inOpening, shares } from "./besidegeo.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").Run} Run */
/** @typedef {import("./room.js").Cab} Cab */
/** @typedef {ReturnType<typeof membership>["byRun"]} Members */
/** @param {number} a @param {number} b */
const same = (a, b) => Math.abs(a - b) <= TOL;

/** @param {Room} room @param {Run} run @param {Members} members */
function occupied(room, run, members) {
  const list = members.get(run.id) ?? [];
  const spans = [...applianceRunSpans(room, run), ...list.map((m) => [m.t0, m.t1])];
  if (!spans.length) return null;
  const ax = axis(room, run.wall);
  const start = ax.span(run)[0];
  return ax.ends(start + Math.min(...spans.map(([a]) => a)), start + Math.max(...spans.map(([, b]) => b)));
}

/** The opening, including both side clearances, in wall coordinates.
 * @param {Room} room @param {import("./appliancekinds.js").Appliance} a */
export function opening(room, a) {
  const r = room.runs.find((x) => x.id === a.run);
  if (!r) return null;
  const ax = axis(room, r.wall);
  const x = ax.span(r)[0] + a.at;
  return { wall: r.wall, ...ax.ends(x - a.clear.left, x + a.width + a.clear.right), bottom: a.bottom + a.height + a.clear.above };
}

/** Recognise an independently generated upper only when the whole opening matches and
 * its cabinets stand at the appliance's own clearance. No inference from cabinet names.
 * @param {Room} room @param {Run} r @param {Members} members */
function overAppliance(room, r, members) {
  const list = members.get(r.id) ?? [];
  if (r.kind !== "wall" || r.over != null || !list.length) return r;
  const matches = (room.appliances ?? []).flatMap((a) => {
    const o = opening(room, a);
    if (!o || a.run === r.id || o.wall !== r.wall || !same(r.from, o.from) || !same(r.to, o.to)) return [];
    const boxes = list.map((m) => alongRun(room, r, m.cab));
    if (boxes.some((b) => !same(b.z0, o.bottom) || b.t0 < -TOL || b.t1 > r.to - r.from + TOL)) return [];
    return [{ ...r, bottom: o.bottom, height: Math.max(...boxes.map((b) => b.z1)) - o.bottom, over: a.id }];
  });
  return matches.length === 1 ? matches[0] : r;
}

/** Grow over a changed cabinet. Follow a retreating edge only if it was flush before
 * the edit. A drawn allowance, an empty run and an opening over an appliance stay put.
 * With no previous model this is the explicit repair for a saved room.
 * @param {Room} room @param {Cab[]} cabs @param {Cab[]} [before]
 * @param {string} [extended] the run Place just extended beyond its former end */
export function fitRuns(room, cabs, before, extended) {
  const members = membership(room, cabs).byRun;
  const was = before && membership(room, before).byRun;
  const proposed = room.runs.map((r) => {
    const list = members.get(r.id) ?? [];
    if (!list.length || r.over != null) return r;
    const line = lineOf(room, r.wall);
    if (typeof r.wall !== "number" && !line) return r;
    const previous = was?.get(r.id);
    if (previous && previous.length === list.length && list.every((m, i) => {
      const prior = previous[i];
      return prior.cab.id === m.cab.id && same(prior.t0, m.t0) && same(prior.t1, m.t1) &&
        same(prior.cab.max[1] - prior.cab.min[1], m.cab.max[1] - m.cab.min[1]) && same(alongRun(room, r, prior.cab).z1, alongRun(room, r, m.cab).z1);
    })) return r;
    const now = occupied(room, r, members);
    if (!now || list.some((m) => r.kind === "base" && kindOf(m.cab) === "tall")) return r;
    // Packing closes gaps inside the drawn run. Keep that space at the free end.
    // Only trim a flush end after a resize or a move beyond the original span.
    const resized = previous && previous.length === list.length && list.some((m, i) =>
      !same(m.t1 - m.t0, previous[i].t1 - previous[i].t0));
    const grew = r.id === extended || now.from < r.from - TOL || now.to > r.to + TOL;
    const old = was && (resized || grew) && occupied(room, r, was);
    const from = old && same(old.from, r.from) ? now.from : Math.min(r.from, now.from);
    const to = old && same(old.to, r.to) ? now.to : Math.max(r.to, now.to);
    const boxes = list.map((m) => alongRun(room, r, m.cab));
    // A box on a ladder used to start a run only as high as the box itself.
    const height = r.kind !== "wall" && boxes.every((b) => same(b.z1 - b.z0, r.height) && same(b.z1, boxes[0].z1)) ? boxes[0].z1 : r.height;
    // A back crossing an invisible wall belongs to the other side of the peninsula.
    const depth = Math.max(r.depth, ...boxes.map((b) => b.front - (line ? Math.max(0, b.back) : b.back)));
    const run = same(from, r.from) && same(to, r.to) && same(height, r.height) && same(depth, r.depth) ? r : { ...r, from, to, height, depth };
    return overAppliance(room, run, members);
  });
  let next = room;
  // Retry after a neighbour shrinks or an upper links to its appliance. A candidate
  // can never cross another floor run, a wall end, a doorway or a half wall.
  const changed = proposed.filter((r, i) => r !== room.runs[i]);
  for (let pass = 0; pass < changed.length; pass++) {
    let progress = false;
    for (const r of changed) {
      if (next.runs.includes(r) || r.from < -TOL || r.to > face(room, r.wall).len + TOL) continue;
      if (r.kind !== "wall" && room.openings.some((o) => o.wall === r.wall && o.kind !== "window" && o.from < r.to - TOL && o.to > r.from + TOL)) continue;
      if (halvesAcross(next, r).length) continue;
      if (next.runs.some((q) => q.id !== r.id && q.wall === r.wall && shares(r, q) && !overLinked(next, r, q) && q.from < r.to - TOL && q.to > r.from + TOL)) continue;
      next = withRun(next, r);
      progress = true;
    }
    if (!progress) break;
  }
  return next;
}

/** Check the whole proposed row slide before changing an appliance opening.
 * @param {Room} room @param {Cab[]} cabs @param {number[]} ids @param {number} delta */
export function checkSlide(room, cabs, ids, delta) {
  const { byRun } = membership(room, cabs);
  const fixed = cabs.filter((c) => !ids.includes(c.id));
  let count = 0;
  for (const r of room.runs) {
    const ax = axis(room, r.wall);
    for (const { cab } of byRun.get(r.id) ?? []) {
      if (!ids.includes(cab.id)) continue;
      count++;
      const a = alongRun(room, r, cab);
      const start = ax.span(r)[0] + a.t0 + delta;
      const end = start + a.t1 - a.t0;
      const wall = { ...r, from: 0, to: ax.len };
      const world = frameOnRun(room, wall, cab, start, a.z0, a.back);
      const why = whyNot(room, wall, { ...cab, world }, fixed);
      if (start < -TOL || end > ax.len + TOL) return `Make more room on the wall for ${cab.name}.`;
      if (why) return `Move ${cab.name} first. It would land ${why}.`;
      if (typeof r.wall !== "number" || r.over != null || inOpening(room, ax, r.wall, start, end, a.z0, a.z1) || halvesAcross(room, { ...r, ...ax.ends(start, end) }).length) return `Place ${cab.name} clear of the opening first.`;
    }
  }
  return count === ids.length ? null : "Place the row on its wall before fitting the opening.";
}

/** Keep an appliance's upper run attached through a move or a clearance change.
 * A physical upper can move, but cannot be silently resized or pushed through a neighbour.
 * @param {Room} before @param {Room} next @param {Cab[]} cabs
 * @returns {{ room: Room, moves: Map<number, import("./room.js").Frame> } | { error: string }} */
export function followUpper(before, next, cabs) {
  const moves = new Map();
  for (const r of before.runs) {
    if (r.over == null) continue;
    const a = next.appliances?.find((x) => x.id === r.over);
    const was = before.appliances?.find((x) => x.id === r.over);
    if (!a || !was) continue;
    const o = opening(next, a);
    const prev = opening(before, was);
    if (!o || !prev || (o.wall === prev.wall && same(o.from, prev.from) && same(o.to, prev.to) && same(o.bottom, prev.bottom))) continue;
    const height = r.height + r.bottom - o.bottom;
    const upper = { ...r, ...o, height };
    const clash = next.runs.some((x) => x.id !== r.id && x.id !== a.run && x.wall === o.wall && shares(upper, x) && x.from < o.to - TOL && x.to > o.from + TOL);
    if (height <= TOL || typeof o.wall !== "number" || clash || next.appliances?.some((x) => x.run === r.id)) return { error: `Clear space for run ${r.id} above ${a.name} first.` };
    const members = membership(before, cabs).byRun.get(r.id) ?? [];
    const others = cabs.filter((c) => !members.some((m) => m.cab.id === c.id));
    next = { ...next, runs: [...next.runs.filter((x) => x.id !== r.id), upper] };
    for (const { cab, t0 } of members) {
      const box = alongRun(before, r, cab);
      const frame = frameOnRun(next, upper, cab, t0, upper.bottom, box.back);
      const blocked = whyNot(next, upper, { ...cab, world: frame }, others);
      const start = axis(next, o.wall).span(upper)[0];
      if (blocked || box.z1 - box.z0 > height + TOL || inOpening(next, axis(next, o.wall), o.wall, start + t0, start + box.t1, o.bottom, o.bottom + height)) return { error: `Move or resize ${cab.name} above ${a.name} first.` };
      moves.set(cab.id, frame);
    }
  }
  return { room: next, moves };
}

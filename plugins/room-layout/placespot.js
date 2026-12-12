// @ts-check
// Where a cabinet goes in the Place tool, for a point on the floor: over a run (snapped along it) or against a wall (it starts
// a run there, or joins the one it touches). Pure: what main.js read (the room, the base frames, how near and how fine the
// snap is) comes in as `ctx`. The Place tool and the right-click "Put the cabinet against this face" both use it.
import { at, bareName, face, floorFor, frameOnRun, frontLine, halfOf, kindOf, lineOf, membership, project, runEnds, runTakes, sideCatches, segs, snapAlong, standingOn, startOn, TOL, whyNot, wrongKind } from "./room.js";

const IN = 0.0254;

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").Run} Run */
/** @typedef {import("./room.js").Cab} Cab */
/** @typedef {import("./room.js").V2} V2 */
/** @typedef {import("./room.js").WallKey} WallKey */
/** What Place needs besides the cabinets: the room, the base frames standing in the model, how far a wall is felt from, and the snap
 * (`grid` and `near` are 0 with Snap off), and `hangAt`, the uppers' bottom: where an upper standing low hangs in a run it starts.
 * @typedef {{ room: Room, frames: import("./room.js").FrameBox[], reach: number, grid: number, near: number, hangAt?: number }} Ctx */
/** Where a cabinet would go. `made`: over no run, so it starts one on its wall (or joins the run it touches). `refused`: the run under the
 * cursor does not take this kind of cabinet; `why` is the whole line.
 * @typedef {{ run: Run, t: number, frame: import("./room.js").Frame, ok: boolean, why: string, made: boolean, through?: number, refused?: boolean, caught?: import("./room.js").Caught }} Spot */

/** The cabinet `c` on run `r` with its left side `t` from the run's left end: its floor (the floor, or a base frame's top; a wall run's
 * bottom), its frame, and why it cannot stand there. @param {Ctx} ctx @param {Run} r @param {number} t @param {Cab} c @param {Cab[]} others
 * @param {import("./room.js").Caught} [caught] @returns {Spot} */
export function spotOnRun(ctx, r, t, c, others, caught) {
  const { room, frames } = ctx;
  // On an invisible wall a cabinet deeper than the run has its front in line with the run's fronts and its back past the line.
  const deep = lineOf(room, r.wall) && c.max[1] - c.min[1] > r.depth + TOL;
  const back = deep ? frontLine(room, r, others) - (c.max[1] - c.min[1]) : 0;
  // On the floor or a base frame (floorFor), never at whatever height it was left at; a wall run's bottom for uppers.
  const z0 = r.kind === "wall" ? r.bottom : floorFor(c, frames, frameOnRun(room, r, c, t, 0, back));
  const frame = frameOnRun(room, r, c, t, z0, back);
  // Fail closed: say why it would not fit before it is dropped.
  const why = whyNot(room, r, { ...c, world: frame }, others);
  return { run: r, t, frame, ok: !why, why, made: false, ...(back < -TOL ? { through: -back } : {}), ...(caught ? { caught } : {}) };
}

/** Where the cabinet goes over no run: against a wall, half wall or invisible wall it starts a run there, or joins the run of its kind
 * it touches end to end (`startOn`). Null when no face is near, or (with `only`) the face nearest is another wall's.
 * @param {Ctx} ctx @param {V2} p @param {Cab} c @param {Cab[]} cabs @param {WallKey} [only] @returns {Spot | null} */
export function startSpot(ctx, p, c, cabs, only) {
  const { room, frames } = ctx;
  const hit = startOn(room, c, p, ctx.reach, ctx.grid, ctx.near, { cabs, ...(ctx.hangAt != null ? { hangAt: ctx.hangAt } : {}) });
  if (!hit || (only != null && hit.wall !== only)) return null;
  const others = cabs.filter((x) => x.id !== c.id);
  // Extending a row must use the same front line, ladder and collision checks as dropping inside it.
  if (hit.joins && !hit.why) return { ...spotOnRun(ctx, hit.run, hit.t, c, others, hit.caught), made: true };
  // The same floor as a run's own cabinet: the floor or its base frame, or the wall run's bottom.
  const z0 = hit.run.kind === "wall" ? hit.run.bottom : floorFor(c, frames, frameOnRun(room, hit.run, c, hit.t, 0, 0));
  const frame = frameOnRun(room, hit.run, c, hit.t, z0, 0);
  const why = hit.why || whyNot(room, hit.run, { ...c, world: frame }, others);
  const run = hit.run;
  // A new run starts at the floor. Include the ladder under the box in its finished height.
  if (!hit.joins && run.kind !== "wall") run.height += z0;
  return { run, t: hit.t, frame, ok: !why, why, made: true, caught: hit.caught };
}

/** Where the cabinet goes for the cursor at `p`: the run it is over (its own kind first), snapped against a neighbour, a run's end
 * or the grid. `only`: look at the runs and the face of that wall alone (a right-click on a face means that face).
 * @param {Ctx} ctx @param {V2} p @param {Cab} c @param {Cab[]} cabs @param {WallKey} [only] @returns {Spot | null} */
export function spotFor(ctx, p, c, cabs, only) {
  const first = aimed(ctx, p, c, cabs, only);
  if (first?.ok || only != null || !ctx.near || c.id < 0) return first;
  // Near a junction, both walls can be under the carried box. Try the actual ends,
  // nearest face first. A face chosen explicitly by right-click never switches walls.
  const half = (c.max[0] - c.min[0]) / 2;
  const depth = c.max[1] - c.min[1];
  const ends = segs(ctx.room.walls).flatMap((g) => {
    const { s, d } = project(g, p);
    if (g.len < 2 * half - TOL || d < -ctx.near || d > depth + ctx.near || Math.min(Math.abs(s), Math.abs(g.len - s)) > half + ctx.near) return [];
    return [{ g, d: Math.abs(d), end: s < g.len / 2 ? 0 : g.len }];
  });
  if (ends.length < 2) return first;
  for (const { g, end } of ends.sort((a, b) => Number(b.g.i === first?.run.wall) - Number(a.g.i === first?.run.wall) || a.d - b.d)) {
    const corner = at(g, end);
    if (!ends.some((e) => e.g !== g && Math.hypot(at(e.g, e.end)[0] - corner[0], at(e.g, e.end)[1] - corner[1]) < TOL)) continue;
    const fit = startSpot(ctx, at(g, end ? end - half : half), c, cabs, g.i);
    if (fit?.ok) return fit;
  }
  return first;
}

/** @param {Ctx} ctx @param {V2} p @param {Cab} c @param {Cab[]} cabs @param {WallKey} [only] @returns {Spot | null} */
function aimed(ctx, p, c, cabs, only) {
  const { room } = ctx;
  const kind = kindOf(c);
  const w = c.max[0] - c.min[0];
  const hits = room.runs.filter((r) => {
    if (only != null && r.wall !== only) return false;
    const g = face(room, r.wall);
    const { s, d } = project(g, p);
    return s > r.from - w / 2 && s < r.to + w / 2 && d > (halfOf(room, r.wall) ? -g.t / 2 : -g.t - 6 * IN) && d < r.depth + 12 * IN;
  });
  // Its own kind first, then the run whose face is nearest (either side of a half wall). A run of a kind that does not take
  // the cabinet (a base cabinet over an uppers run) is never a target: it would stand at that run's height. Against a wall
  // it starts a run of its own kind instead; otherwise the status says why nothing is offered.
  const dist = (/** @type {Run} */ x) => Math.abs(project(face(room, x.wall), p).d - x.depth / 2);
  hits.sort((x, y) => Number(y.kind === kind) - Number(x.kind === kind) || dist(x) - dist(y));
  const r = hits.find((x) => runTakes(x, c));
  if (!r) {
    const start = startSpot(ctx, p, c, cabs, only);
    if (start || !hits[0]) return start;
    return { run: hits[0], t: 0, frame: c.world, ok: false, why: wrongKind(hits[0], c), made: false, refused: true };
  }
  const { left, g, length } = runEnds(room, r);
  const want = (p[0] - left[0]) * g.u[0] + (p[1] - left[1]) * g.u[1] - w / 2;
  const others = cabs.filter((x) => x.id !== c.id);
  const mine = membership(room, others).byRun.get(r.id) ?? [];
  const taken = mine.map((m) => /** @type {[number, number, string]} */ ([m.t0, m.t1, bareName(m.cab.name)]));
  // What else stands on the wall (a cabinet on another run or on none, an appliance): against its side at this height, in line
  // with it above or below. From the run's left end, for the carried thing's left side.
  const own = new Set(mine.map((m) => m.cab.id));
  const z0 = r.kind === "wall" ? r.bottom : 0;
  const { forward } = runEnds(room, r);
  const sides = sideCatches(standingOn(room, r.wall, others).filter((o) => o.cab == null || !own.has(o.cab)), z0, z0 + (c.max[2] - c.min[2]));
  const toT = (/** @type {number} */ s) => (forward ? s - r.from : r.to - s);
  // A wall's `low` end is the left side when the run reads forward, else the right side.
  const more = [
    ...sides.low.map((x) => ({ t: forward ? toT(x.s) : toT(x.s) - w, caught: x.caught })),
    ...sides.high.map((x) => ({ t: forward ? toT(x.s) - w : toT(x.s), caught: x.caught })),
  ];
  const snap = snapAlong(want, w, length, taken, ctx.grid, ctx.near, r.id, more);
  const on = spotOnRun(ctx, r, snap.t, c, others, snap.caught);
  if (on.ok) return on;
  // Past the run's end against its wall: a run is lengthened to hold it (this one, or the one it then touches), in place of a refusal.
  if (on.why.startsWith("past run")) {
    const start = startSpot(ctx, p, c, cabs, r.wall);
    if (start?.ok) return start;
  }
  // An upper over a base run's cabinets (a shallow cabinet as high as they are may stand on a base run, but not in them): it hangs
  // above them, in a run of uppers it starts or lengthens.
  if (kind === "wall" && r.kind !== "wall") {
    const start = startSpot(ctx, p, c, cabs, r.wall);
    if (start?.ok) return start;
  }
  return on;
}

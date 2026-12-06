// @ts-check
// Walls added, removed and turned round, keeping what stands on the others. A room's walls are in pieces: each a
// chain of points, closed or not. A new wall that starts or ends on a piece's open end joins it, so corners are
// mitred and a room drawn a wall at a time still closes. Walls are numbered through the pieces in order; runs,
// doors and windows follow their wall when its number changes. Pure.
import { chainsOf, ownCount, roomSide, seg, signedArea, TOL, wallName } from "./room.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").V2} V2 */
/** A piece of wall, and for each of its walls the number it had (null: new) and whether it now runs the other way.
 * @typedef {{ pts: V2[], closed: boolean, flip: boolean, was: { old: number | null, rev: boolean }[] }} Piece */

/** @param {V2} a @param {V2} b */
const touch = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= TOL;
/** @param {Piece} p */
const first = (p) => p.pts[0];
/** @param {Piece} p */
const last = (p) => p.pts[p.pts.length - 1];

/** @param {Room} room @returns {Piece[]} */
function pieces(room) {
  let k = 0;
  return chainsOf(room.walls)
    .filter((c) => ownCount(c) > 0)
    .map((c) => ({ pts: c.pts, closed: c.closed, flip: c.flip, was: Array.from({ length: ownCount(c) }, () => ({ old: k++, rev: false })) }));
}

/** The room with these pieces for walls; what stood on a wall that is gone goes with it. @param {Room} room @param {Piece[]} list @returns {Room} */
function withPieces(room, list) {
  /** @type {Map<number, { now: number, rev: boolean }>} */
  const to = new Map();
  let k = 0;
  for (const p of list)
    for (const w of p.was) {
      if (w.old != null) to.set(w.old, { now: k, rev: w.rev });
      k++;
    }
  /** @template {{ wall: import("./room.js").WallKey, from: number, to: number }} T @param {T[]} xs @returns {T[]} */
  const follow = (xs) =>
    xs.flatMap((x) => {
      if (typeof x.wall !== "number") return [x];
      const m = to.get(x.wall);
      if (!m) return [];
      const len = m.rev ? seg(room.walls, x.wall).len : 0;
      return [{ ...x, wall: m.now, ...(m.rev ? { from: len - x.to, to: len - x.from } : {}) }];
    });
  const [a, ...more] = list.map(({ pts, closed, flip }) => ({ pts, closed, flip }));
  const { more: _, ...own } = room.walls;
  return { ...room, walls: { ...own, ...(a ?? { pts: [], closed: false, flip: false }), ...(more.length ? { more } : {}) }, runs: follow(room.runs), openings: follow(room.openings) };
}

/** An open piece walked the other way: the room stays on the same side of it. @param {Piece} p @returns {Piece} */
const reverse = (p) => ({ pts: [...p.pts].reverse(), closed: false, flip: !p.flip, was: [...p.was].reverse().map((w) => ({ old: w.old, rev: !w.rev })) });

/** Whether a run, door or window stands on a piece: then its room side must not change. @param {Room} room @param {Piece} p */
const used = (room, p) => [...room.runs, ...room.openings].some((x) => p.was.some((w) => w.old === x.wall));

/** Which side of a new wall on its own the room is: toward what else is drawn; left of it when nothing is. @param {Room} room @param {V2[]} pts */
function flipFor(room, pts) {
  const others = [...chainsOf(room.walls).flatMap((c) => c.pts), ...room.halves.flatMap((h) => [h.a, h.b])];
  if (!others.length) return false;
  const [a, b] = [pts[0], pts[pts.length - 1]];
  return others.reduce((s, q) => s + (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]), 0) < -TOL * TOL;
}

/** The room with a chain of walls added. Everything already there stays. @param {Room} room @param {V2[]} pts @param {boolean} closed @returns {Room} */
export function addWalls(room, pts, closed) {
  const list = pieces(room);
  const shut = closed && pts.length >= 3;
  /** @type {Piece} */
  let now = { pts, closed: shut, flip: shut ? false : flipFor(room, pts), was: Array.from({ length: shut ? pts.length : pts.length - 1 }, () => ({ old: null, rev: false })) };
  let place = list.length;
  for (let i = 0; i < list.length && !now.closed; ) {
    const o = list[i];
    const joins = !o.closed && [first(o), last(o)].some((p) => touch(p, first(now)) || touch(p, last(now)));
    // The piece already there keeps its direction: the new one is turned to follow it.
    const atEnd = touch(last(o), first(now)) || touch(last(o), last(now));
    const turned = joins && (atEnd ? !touch(last(o), first(now)) : !touch(first(o), last(now))) ? reverse(now) : now;
    const keep = used(room, o);
    if (!joins || (keep && used(room, turned) && o.flip !== turned.flip)) {
      i++;
      continue;
    }
    const [p, q] = atEnd ? [o, turned] : [turned, o];
    now = { pts: [...p.pts, ...q.pts.slice(1)], closed: false, flip: keep || !used(room, turned) ? o.flip : turned.flip, was: [...p.was, ...q.was] };
    list.splice(i, 1);
    place = Math.min(place, i);
    i = 0;
  }
  if (!now.closed && now.pts.length >= 4 && touch(first(now), last(now))) {
    const round = now.pts.slice(0, -1);
    if (!used(room, now) || (signedArea(round) >= 0) === !now.flip) now = { ...now, pts: round, closed: true, flip: false };
  }
  list.splice(Math.min(place, list.length), 0, now);
  return withPieces(room, list);
}

/** The room without wall `i`: the piece it was in opens there, or is two pieces. @param {Room} room @param {number} i @returns {Room} */
export function removeWall(room, i) {
  return withPieces(
    room,
    pieces(room).flatMap((p) => {
      const j = p.was.findIndex((w) => w.old === i);
      if (j < 0) return [p];
      if (p.closed) {
        const k = j + 1;
        const flip = roomSide({ ...room.walls, ...p }) < 0;
        return [{ pts: [...p.pts.slice(k), ...p.pts.slice(0, k)], closed: false, flip, was: [...p.was.slice(k), ...p.was.slice(0, j)] }];
      }
      return [{ ...p, pts: p.pts.slice(0, j + 1), was: p.was.slice(0, j) }, { ...p, pts: p.pts.slice(j + 1), was: p.was.slice(j + 1) }].filter((x) => x.was.length);
    }),
  );
}

/** The room with the open piece wall `i` is in turned round: the room is on its other side. What stood on it goes. @param {Room} room @param {number} i @returns {Room} */
export function flipWalls(room, i) {
  const list = pieces(room);
  const p = list.find((x) => x.was.some((w) => w.old === i));
  if (!p || p.closed) return room;
  const on = (/** @type {{ wall: import("./room.js").WallKey }} */ x) => p.was.some((w) => w.old === x.wall);
  p.flip = !p.flip;
  return withPieces({ ...room, runs: room.runs.filter((x) => !on(x)), openings: room.openings.filter((x) => !on(x)) }, list);
}

/** A list in words: "run A", "run A and run B", "run A, run B and the door on wall 3". @param {string[]} xs */
const listOf = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}` : xs.join(""));

/** What stands on wall `i` alone (`only`), or on every wall of the open piece it is in (what `flipWalls` turns round):
 * the runs, doors, windows and walkways that go with that change. A closed piece flips as one too. @param {Room} room @param {number} i @param {boolean} [only] */
export function standingOn(room, i, only = false) {
  const p = pieces(room).find((x) => x.was.some((w) => w.old === i));
  const walls = only || !p ? [i] : p.was.map((w) => w.old);
  const on = (/** @type {{ wall: import("./room.js").WallKey }} */ x) => typeof x.wall === "number" && walls.includes(x.wall);
  return { runs: room.runs.filter(on), openings: room.openings.filter(on) };
}

/** The line a confirm shows before a wall is removed (`only`) or its piece turned round: what goes with it, and that Undo
 * brings it back. "" when nothing stands on it, so no confirm is needed. @param {Room} room @param {number} i @param {boolean} [only] */
export function goesLine(room, i, only = false) {
  const { runs, openings } = standingOn(room, i, only);
  const names = [...runs.map((r) => `run ${r.id}`), ...openings.map((o) => `the ${o.kind} on wall ${wallName(o.wall)}`)];
  if (!names.length) return "";
  const list = listOf(names);
  const many = names.length > 1;
  return `${list[0].toUpperCase()}${list.slice(1)} ${many ? "go" : "goes"} too. Undo brings ${many ? "them" : "it"} back. Cabinets stay.`;
}

/** The line a confirm shows before the whole room is removed: what goes, the appliances by name. @param {Room} room */
export function removeRoomLine(room) {
  const apps = (room.appliances ?? []).map((a) => a.name);
  return `Walls, half walls, runs, doors and windows${apps.length ? `, and ${listOf(apps)},` : ""} go. Undo brings them back. Cabinets stay.`;
}

/** The free ends of what is drawn (open walls, half and invisible walls), for a new wall to start or end on. @param {Room} room @returns {V2[]} */
export const freeEnds = (room) => [...pieces(room).filter((p) => !p.closed).flatMap((p) => [first(p), last(p)]), ...room.halves.flatMap((h) => [h.a, h.b])];

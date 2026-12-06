// @ts-check
// A tall cabinet standing on a base run. Base and tall runs share the floor, so the room lets a pantry stand at the end of a base
// run, and then the base run's checks all speak of it (it sticks out, it is deeper, its top is not a base cabinet's): four lines for
// one fact. This says the fact once (`tallOnBase`) and works out the one change that mends it (`toTallRun`): the base run, and an
// uppers run over it, are cut back to the pantry's side, and a tall run that touches it is lengthened under it, or a new tall run is
// made. Pure; metres.
import { bareName, defaults, kindOf, membership, MIN_RUN, nextRunId, ON_WALL, overLinked, TOL } from "./room.js";
import { axis, shares } from "./besidegeo.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").Run} Run */
/** @typedef {import("./room.js").Cab} Cab */
/** What a new run of each kind gets (the Runs group's sizes). @typedef {Record<"base" | "wall" | "tall", { depth: number, height: number, bottom: number }>} Sizes */

/** The tall cabinets that stand on a base run: each with its run, its label there and where it stands on it (from the run's left end).
 * @param {Room} room @param {Cab[]} cabs @param {ReturnType<typeof membership>["byRun"]} [byRun] */
export function tallOnBase(room, cabs, byRun = membership(room, cabs).byRun) {
  /** @type {{ cab: Cab, run: Run, label: string, t0: number, t1: number }[]} */
  const out = [];
  for (const r of room.runs) {
    if (r.kind !== "base") continue;
    for (const m of byRun.get(r.id) ?? []) if (kindOf(m.cab) === "tall") out.push({ cab: m.cab, run: r, label: m.label, t0: m.t0, t1: m.t1 });
  }
  return out;
}

/** The finding's line. @param {string} name the cabinet's name without its label @param {string} run */
export const tallLine = (name, run) => `${name} is tall and stands on base run ${run}.`;
/** The button's words. @param {string} name */
export const tallButton = (name) => `Put ${name} on a tall run`;

/** Put tall cabinet `cabId`, standing at an end of a base run, on a tall run. Every base or uppers run on that wall that the cabinet
 * stands in (a tall cabinet reaches the uppers' band too) stops at the cabinet's side; one left empty and under 9 in goes. The tall
 * run on that wall that touches or covers the cabinet is lengthened under it, or a new one is made exactly under it, as deep as the
 * cabinet when that is deeper than a new tall run starts. Appliances stay
 * where they stand. Refused, with what to change, before anything changes.
 * @param {Room} room @param {Cab[]} cabs @param {number} cabId @param {(m: number) => string} fmt @param {Sizes} [sizes] what a new run gets
 * @returns {{ room: Room, run: Run, made: boolean, title: string, said: string } | { error: string }} */
export function toTallRun(room, cabs, cabId, fmt, sizes = defaults(false)) {
  const { byRun } = membership(room, cabs);
  const on = tallOnBase(room, cabs, byRun).find((x) => x.cab.id === cabId);
  if (!on) return { error: "That cabinet is not a tall cabinet on a base run: the check is out of date." };
  const name = bareName(on.cab.name);
  const wall = on.run.wall;
  const ax = axis(room, wall);
  // The cabinet's two sides along the wall, kept on the wall.
  const c0 = Math.max(0, ax.span(on.run)[0] + on.t0);
  const c1 = Math.min(ax.len, ax.span(on.run)[0] + on.t1);
  const over = (/** @type {Run} */ q) => Math.min(ax.span(q)[1], c1) - Math.max(ax.span(q)[0], c0);
  // The tall run: the one on this wall that covers the most of the cabinet, or touches it; else a new one.
  const target = room.runs.filter((q) => q.wall === wall && q.kind === "tall" && over(q) >= -ON_WALL).sort((a, b) => over(b) - over(a))[0] ?? null;
  const t0 = target ? Math.min(ax.span(target)[0], c0) : c0;
  const t1 = target ? Math.max(ax.span(target)[1], c1) : c1;
  // A run made for it is as deep as it is: made shallower, the room would say at once that the cabinet is deeper than its run.
  const deep = Math.max(sizes.tall.depth, on.cab.max[1] - on.cab.min[1]);
  /** @type {Run} */
  const tall = target ? { ...target, ...ax.ends(t0, t1) } : { id: nextRunId(room.runs), wall, ...ax.ends(t0, t1), kind: "tall", depth: deep, height: sizes.tall.height, bottom: 0 };
  // Every other run the cabinet stands in stops at its side. Base and tall runs share the floor, a tall run reaches the uppers.
  /** @type {Map<string, Run | null>} */
  const cut = new Map();
  /** How far each cut run's left end moved, for its appliances. @type {Map<string, number>} */
  const lift = new Map();
  const told = [];
  for (const q of room.runs) {
    if (q.wall !== wall || q.id === tall.id || !shares(tall, q) || overLinked(room, tall, q) || !(over(q) > TOL)) continue;
    if (q.kind === "tall") return { error: `Run ${q.id} stands where ${name}'s tall run would go: shorten it first (Change run).` };
    const [q0, q1] = ax.span(q);
    const atStart = c0 <= q0 + TOL;
    const atEnd = c1 >= q1 - TOL;
    if (!atStart && !atEnd) return { error: q.id === on.run.id ? `${name} stands in the middle of run ${q.id}: move it to an end of the run first (Place).` : `${name} stands in the middle of run ${q.id}: shorten the run to one side of it first (Change run).` };
    const left = atStart && atEnd ? null : atStart ? /** @type {[number, number]} */ ([c1, q1]) : /** @type {[number, number]} */ ([q0, c0]);
    const others = (byRun.get(q.id) ?? []).filter((m) => m.cab.id !== cabId);
    const apps = (room.appliances ?? []).filter((a) => a.run === q.id);
    // A cabinet of that run in the pantry's place cannot be: say so rather than cut the run from under it.
    const under = others.find((m) => Math.min(q0 + m.t1, c1) - Math.max(q0 + m.t0, c0) > TOL);
    if (under) return { error: `${bareName(under.cab.name)} stands where ${name} does: move one of them first (Place).` };
    if (!left || left[1] - left[0] < MIN_RUN - TOL) {
      if (others.length || apps.length) return { error: `Run ${q.id} would be ${fmt(left ? Math.max(0, left[1] - left[0]) : 0)} long with ${others.length ? "cabinets" : "an appliance"} on it: move ${others.length ? "them" : "it"} first.` };
      cut.set(q.id, null);
      told.push(`Run ${q.id} was empty and is gone.`);
    } else {
      cut.set(q.id, { ...q, ...ax.ends(left[0], left[1]) });
      lift.set(q.id, q0 - left[0]);
      told.push(`Run ${q.id} is ${fmt(left[1] - left[0])} now.`);
    }
  }
  const runs = [...room.runs.flatMap((q) => (q.id === tall.id ? [tall] : cut.has(q.id) ? (cut.get(q.id) ? [/** @type {Run} */ (cut.get(q.id))] : []) : [q])), ...(target ? [] : [tall])];
  // Appliances are kept from their run's left end: one whose run's left end moved is kept where it stands.
  if (target) lift.set(tall.id, ax.span(target)[0] - t0);
  const moved = (room.appliances ?? []).map((a) => (Math.abs(lift.get(a.run) ?? 0) > TOL ? { ...a, at: a.at + (lift.get(a.run) ?? 0) } : a));
  const next = { ...room, ...(room.appliances ? { appliances: moved } : {}), runs };
  return { room: next, run: tall, made: !target, title: `Put ${name} on tall run ${tall.id}`, said: `${name} is on tall run ${tall.id}${target ? "" : ", made for it"}. ${told.join(" ")}`.trim() };
}

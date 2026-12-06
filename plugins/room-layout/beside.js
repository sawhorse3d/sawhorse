// @ts-check
// An appliance beside a cabinet, without drawing a run first: where it goes against the cabinet's side, the run it goes on (the
// cabinet's own, another of its kind that covers or touches the place, or a new one), and why it cannot. Pure: the panel
// (besidepanel.js) makes the change as one undo step.
//
// The room cannot see an appliance opening a cabinet carries (the cabinet generator keeps it in its own storage and draws
// nothing for it), so a gap beside the cabinet is only a gap: the appliance goes against the cabinet, and a neighbour that
// stands too near is refused with the gap said.
import { bareName, defaults, KIND_WORD, membership, nextRunId, overLinked, TOL, wallLabel, wallName } from "./room.js";
import { KIND_KEYS, KINDS } from "./appliancekinds.js";
import { addAppliance, startSize } from "./appliances.js";
import { axis, blocker, inOpening, shares } from "./besidegeo.js";
export { besideSection } from "./besidepanel.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").Run} Run */
/** @typedef {import("./room.js").Cab} Cab */
/** @typedef {import("./appliancekinds.js").Appliance} Appliance */
/** @typedef {import("./appliancekinds.js").ApplianceKind} ApplianceKind */
/** What a new run of each kind gets (the Runs group's sizes). @typedef {Record<"base" | "wall" | "tall", { depth: number, height: number, bottom: number }>} Sizes */
/** `gap`: a cabinet or appliance stands that far from the cabinet (metres). @typedef {{ error: string, more?: string, gap?: number }} Refused */
/** An appliance sized to the gap that is too narrow for the kind with its sides. @typedef {{ width: number, label: string }} Fit */

/** The kinds that may stand beside a cabinet: an uppers cabinet takes the appliances that hang in the uppers' band (the microwave),
 * a base or tall one those that stand on the floor (the others), since base and tall runs share the floor and uppers hang above it.
 * A cabinet on no run: every kind. @param {Room} room @param {Cab[]} cabs @param {number} cabId @returns {ApplianceKind[]} */
export function besideKinds(room, cabs, cabId) {
  const run = runOfCab(room, cabs, cabId)?.run;
  return KIND_KEYS.filter((k) => !run || (run.kind === "wall") === (KINDS[k].run === "wall"));
}

/** The run a cabinet is on and where it stands on it (from the run's left end, with what stands beside it), or null.
 * @param {Room} room @param {Cab[]} cabs @param {number} cabId */
function runOfCab(room, cabs, cabId) {
  for (const [id, list] of membership(room, cabs).byRun) {
    const m = list.find((x) => x.cab.id === cabId);
    const run = room.runs.find((r) => r.id === id);
    if (m && run) return { run, t0: m.t0, t1: m.t1 };
  }
  return null;
}

/** Put an appliance of `kind` against the left or right side (as you face the wall) of cabinet `cabId`: its box against the cabinet's
 * end (the box and what stands beside it), its side clearance between them. The run is lengthened, found or made. Refused (with why)
 * before anything changes. `sizes`: what a new run gets (the panel's; else the starting sizes). `made`: a run was made for it.
 * @param {Room} room @param {Cab[]} cabs @param {number} cabId @param {"left" | "right"} side @param {ApplianceKind} kind @param {(m: number) => string} fmt @param {Sizes} [sizes] @param {number} [width] the appliance's width instead of its starting one (a fit)
 * @returns {{ room: Room, appliance: Appliance, run: Run, made: boolean } | Refused} */
export function beside(room, cabs, cabId, side, kind, fmt, sizes = defaults(false), width) {
  const k = KINDS[kind];
  const cab = cabs.find((c) => c.id === cabId);
  if (!k || !cab) return { error: "Select a cabinet first." };
  const name = bareName(cab.name);
  const on = runOfCab(room, cabs, cabId);
  if (!on) return { error: `Place ${name} first.` };
  const r = on.run;
  if (!besideKinds(room, cabs, cabId).includes(kind)) return { error: `A ${k.label.toLowerCase()} does not go beside ${name}: run ${r.id} is ${KIND_WORD[r.kind]}.` };
  const ax = axis(room, r.wall);
  const right = side === "right";
  const s = startSize(kind);
  if (width != null) s.width = width;
  const need = s.clear.left + s.width + s.clear.right;
  const what = `a ${k.label.toLowerCase()} with its sides needs ${fmt(need)}`;
  // The cabinet's ends along the wall, and the space the appliance takes against one of them.
  const c0 = ax.span(r)[0] + on.t0;
  const c1 = ax.span(r)[0] + on.t1;
  const x0 = right ? c1 : c0 - need;
  const x1 = x0 + need;
  if (x0 < -TOL || x1 > ax.len + TOL) {
    const w = wallLabel(r.wall);
    return { error: `${w[0].toUpperCase()}${w.slice(1)} ends ${fmt(right ? ax.len - c1 : c0)} ${side} of ${name}; ${what}.` };
  }
  // The run: of its kind, on this wall, the cabinet's own, else the one that covers the most of the place or touches it.
  const near = (/** @type {Run} */ o) => Math.min(ax.span(o)[1], x1) - Math.max(ax.span(o)[0], x0);
  const own = r.kind === k.run ? r : null;
  const target = room.runs.filter((o) => o.wall === r.wall && o.kind === k.run && (o === own || near(o) >= -TOL)).sort((a, b) => near(b) - near(a) || Number(b === own) - Number(a === own))[0] ?? null;
  const from = Math.min(x0, target ? ax.span(target)[0] : x0);
  const sz = sizes[k.run];
  /** @type {Run} */
  const run = target ? { ...target, ...ax.ends(from, Math.max(x1, ax.span(target)[1])) } : { id: nextRunId(room.runs), wall: r.wall, ...ax.ends(x0, x1), kind: k.run, depth: sz.depth, height: sz.height, bottom: k.run === "wall" ? sz.bottom : 0 };
  const z0 = k.run === "wall" ? run.bottom : 0;
  const open = typeof r.wall === "number" ? inOpening(room, ax, r.wall, x0 + s.clear.left, x1 - s.clear.right, z0, z0 + s.height) : null;
  if (open) {
    const word = open.kind === "window" ? "cover the window" : `stand in the ${open.kind}`;
    return { error: `A ${k.label.toLowerCase()} ${side} of ${name} would ${word} on wall ${wallName(r.wall)}.`, more: `Move the ${open.kind} (Doors and windows), or add it on the other side.` };
  }
  // The appliances of the run, kept where they stand when its left end moves.
  const lift = target ? ax.span(target)[0] - from : 0;
  const had = room.appliances ?? [];
  const placed = room.appliances ? { appliances: had.map((a) => (target && a.run === run.id && lift > TOL ? { ...a, at: a.at + lift } : a)) } : {};
  const next = { ...room, ...placed, runs: target ? room.runs.map((o) => (o.id === run.id ? run : o)) : [...room.runs, run] };
  const hit = blocker(next, cabs, cabId, ax, x0, x1, s.depth, z0, z0 + s.height, right ? c1 : c0, right);
  if (hit) {
    const where = hit.gap > TOL ? `${hit.name} stands ${fmt(hit.gap)} ${side} of ${name}` : `${hit.name} stands against ${name}`;
    return { error: `${where}; ${what}.`, more: `Move ${hit.name} away${hit.cab ? " (Place)" : ""}, or make the ${k.label.toLowerCase()} narrower (Appliances).`, gap: hit.gap };
  }
  const clash = room.runs.find((o) => o.id !== run.id && o.wall === r.wall && shares(run, o) && !overLinked(room, run, o) && Math.min(ax.span(o)[1], ax.span(run)[1]) - Math.max(ax.span(o)[0], ax.span(run)[0]) > TOL);
  if (clash) return { error: `Run ${clash.id} is ${KIND_WORD[clash.kind]} and stands where a ${k.label.toLowerCase()} would go: shorten it (Change run).`, more: "Base and tall runs share the floor, so they cannot overlap." };
  const added = addAppliance(next, cabs, kind, run.id, { at: x0 + s.clear.left - ax.span(run)[0], ...(width != null ? { width } : {}) });
  return "error" in added ? added : { ...added, run, made: !target };
}

/** The width that fits a gap: the gap less the kind's two side clearances, when the gap holds the kind's body (its starting width) but
 * not its sides, else null. @param {ApplianceKind} kind @param {number} gap */
export function fitWidth(kind, gap) {
  const s = startSize(kind);
  return gap >= s.width - TOL && gap < s.clear.left + s.width + s.clear.right - TOL ? gap - s.clear.left - s.clear.right : null;
}

/** For each kind in `kinds`, whether the left and right of cabinet `cabId` can take it (what `beside` would say): `{ ok: true }`, or
 * `{ ok: false, error, more? }`, with `fit` (an appliance sized to the gap, `fitWidth`) when only a cabinet or appliance standing too
 * near refuses it. One call per redraw of the panel: the buttons' state and the press agree because they are the same function.
 * @param {Room} room @param {Cab[]} cabs @param {number} cabId @param {ApplianceKind[]} kinds @param {(m: number) => string} fmt @param {Sizes} [sizes]
 * @returns {Partial<Record<ApplianceKind, Record<"left" | "right", { ok: true } | ({ ok: false, fit?: Fit } & Refused)>>>} */
export function besideOffers(room, cabs, cabId, kinds, fmt, sizes) {
  const one = (/** @type {"left" | "right"} */ side, /** @type {ApplianceKind} */ kind) => {
    const x = beside(room, cabs, cabId, side, kind, fmt, sizes);
    if (!("error" in x)) return { ok: /** @type {const} */ (true) };
    const w = x.gap == null ? null : fitWidth(kind, x.gap);
    const fit = w != null && "room" in beside(room, cabs, cabId, side, kind, fmt, sizes, w) ? { fit: { width: w, label: fmt(w) } } : {};
    return { ok: /** @type {const} */ (false), ...x, ...fit };
  };
  return Object.fromEntries(kinds.map((kind) => [kind, { left: one("left", kind), right: one("right", kind) }]));
}

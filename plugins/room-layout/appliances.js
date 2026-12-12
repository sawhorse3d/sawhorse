// @ts-check
// Appliances in a room: placing one on a run, changing its sizes and clearances, removing it, making a cabinet run over
// it (from above it and its clearance up to the project's upper top), and what the check says about them. Pure: main.js
// reads the model and makes the change as one undo step. The kinds and their starting sizes are appliancekinds.js.
import { applianceBox, appliancesNamed, downTo, footprint, freeAt, IDENTITY, membership, nextRunId, obstacles, overlaps, packPlan, readHeights, runEnds, spaceAt, spansLeft, TOL, wallCount, withRun } from "./room.js";
import { aKind, FRIDGE_LABEL, FRIDGE_STYLES, KIND_KEYS, KINDS, OPENS } from "./appliancekinds.js";
import { lookDiff, lookError, lookFor } from "./fridge.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").Run} Run */
/** @typedef {import("./room.js").Cab} Cab */
/** @typedef {import("./room.js").Finding} Finding */
/** @typedef {import("./appliancekinds.js").Appliance} Appliance */
/** @typedef {import("./appliancekinds.js").ApplianceKind} ApplianceKind */
/** A change to an appliance: any of its numbers, a side's clearance on its own. @typedef {Partial<Omit<Appliance, "clear">> & { clear?: Partial<Appliance["clear"]> }} Patch */

const IN = 0.0254;
const RUN_WORD = { base: "base", tall: "tall", wall: "uppers" };
/** A kind of run with its article, as a sentence needs it. */
const A_RUN = { base: "a base run", tall: "a tall run", wall: "an uppers run" };

/** What the panel shows and acts on: the kind of the next appliance, its run, the one being changed (its id, 0 for none),
 * and the depth of a cabinet run made over one. Kept between panel redraws. */
export const applianceState = { kind: /** @type {ApplianceKind} */ ("range"), run: "", edit: 0, overDepth: 24 * IN };

/** A kind's starting size and clearances, in metres (the document's unit is only how they are shown).
 * @param {ApplianceKind} kind */
export function startSize(kind) {
  const k = KINDS[kind];
  return { width: k.width * IN, height: k.height * IN, depth: k.depth * IN, clear: { left: k.left * IN, right: k.right * IN, above: k.above * IN }, counter: k.counter };
}

/** A name for the next one of a kind: its label, numbered from 2 when one is there already.
 * @param {Room} room @param {ApplianceKind} kind */
function nameFor(room, kind) {
  const label = KINDS[kind].label;
  const same = (room.appliances ?? []).filter((a) => a.kind === kind).length;
  return same ? `${label} ${same + 1}` : label;
}

/** Whether a span (from the run's left end) is free of the run's cabinets and what stands in its way. @param {Room} room @param {Run} r @param {Cab[]} cabs @param {number} t0 @param {number} t1 */
function spanFree(room, r, cabs, t0, t1) {
  if (t0 < -TOL || t1 > r.to - r.from + TOL) return false;
  const list = membership(room, cabs).byRun.get(r.id) ?? [];
  const taken = [...list.map((m) => /** @type {[number, number]} */ ([m.t0, m.t1])), ...obstacles(room, r, cabs, list.map((m) => m.cab))];
  return taken.every(([a, b]) => Math.min(b, t1) - Math.max(a, t0) <= TOL);
}

/** Put an appliance of `kind` on run `runId`: at `opt.at` (its left side from the run's left end) or else the first space
 * that holds it with its clearances. Refused (with why) when the run does not take the kind, or there is no room.
 * @param {Room} room @param {Cab[]} cabs @param {ApplianceKind} kind @param {string} runId @param {{ at?: number, bottom?: number, width?: number }} [opt] `width`: instead of the kind's starting width
 * @returns {{ room: Room, appliance: Appliance } | { error: string }} */
export function addAppliance(room, cabs, kind, runId, opt = {}) {
  const k = KINDS[kind];
  if (!k) return { error: "Pick a kind of appliance." };
  const r = room.runs.find((x) => x.id === runId);
  if (!r) return { error: "Draw a run first: an appliance goes on one." };
  if (k.run !== r.kind) return { error: `${k.label} goes on ${A_RUN[k.run]}, and run ${r.id} is ${RUN_WORD[r.kind]}.` };
  if (k.run === "wall" && typeof r.wall !== "number") return { error: `Uppers go on the room's walls only: run ${r.id} is on a half wall.` };
  const s = startSize(kind);
  if (opt.width != null) s.width = opt.width;
  const need = s.clear.left + s.width + s.clear.right;
  const len = r.to - r.from;
  let at = opt.at;
  if (at == null) {
    const list = membership(room, cabs).byRun.get(r.id) ?? [];
    const free = freeAt(len, list.map((m) => /** @type {[number, number]} */ ([m.t0, m.t1])), obstacles(room, r, cabs, list.map((m) => m.cab)), need);
    if (free == null) {
      const gap = widestGap(room, cabs, r.id) ?? 0;
      return { error: `Run ${r.id} has a ${fmtIn(gap)} gap; ${aKind(kind)} with its sides needs ${fmtIn(need)}: move a cabinet, or add it on another run.` };
    }
    at = free + s.clear.left;
  }
  if (!spanFree(room, r, cabs, at - s.clear.left, at + s.width + s.clear.right)) return { error: `${aKind(kind, true)} at that place on run ${r.id} would stand in a cabinet or another appliance.` };
  const id = Math.max(0, ...(room.appliances ?? []).map((a) => a.id)) + 1;
  /** @type {Appliance} */
  const appliance = { id, kind, name: nameFor(room, kind), run: r.id, at, width: s.width, height: s.height, depth: s.depth, bottom: opt.bottom ?? (k.run === "wall" ? r.bottom : 0), clear: s.clear, counter: s.counter, opens: "front", ...(kind === "refrigerator" ? { look: {} } : {}) };
  return { room: { ...room, appliances: [...(room.appliances ?? []), appliance] }, appliance };
}

/** An appliance the Place tool carries: a new one of `kind`, or the room's own (`id`) being moved. @typedef {{ kind: ApplianceKind, id?: number }} Carried */

/** A carried appliance as Place sees a cabinet: a box as wide as it and its two sides, as deep as it, as high as it and the
 * space above it, of the kind of run it goes on. Null when the one to move is gone. @param {Room} room @param {Carried} what
 * @returns {import("./room.js").Cab | null} */
export function standIn(room, what) {
  const a = what.id == null ? null : (room.appliances ?? []).find((x) => x.id === what.id);
  if (what.id != null && !a) return null;
  const s = a ?? startSize(what.kind);
  return { id: -1, name: a?.name ?? KINDS[what.kind].label, min: [0, 0, 0], max: [s.clear.left + s.width + s.clear.right, s.depth, s.height + s.clear.above], world: IDENTITY, kind: KINDS[what.kind].run };
}

/** The room without a carried appliance of its own: its old place is not in its own way. @param {Room} room @param {Carried} what @returns {Room} */
export const withoutCarried = (room, what) => (what.id == null || !room.appliances ? room : { ...room, appliances: room.appliances.filter((a) => a.id !== what.id) });

/** Put a carried appliance where Place's spot says: on `run` (added to the room, or lengthened, when the spot made it), its
 * stand-in's left side `t` from the run's left end. A new one is added; the room's own is moved, and the run it leaves is removed
 * when nothing else is on it. Refused (with why) as `addAppliance` refuses.
 * @param {Room} room @param {Cab[]} cabs @param {Carried} what @param {Run} run @param {number} t
 * @returns {{ room: Room, appliance: Appliance } | { error: string }} */
export function placeAppliance(room, cabs, what, run, t) {
  const old = what.id == null ? null : (room.appliances ?? []).find((x) => x.id === what.id);
  if (what.id != null && !old) return { error: "That appliance is gone." };
  const next = withRun(withoutCarried(room, what), run);
  if (!old) return addAppliance(next, cabs, what.kind, run.id, { at: t + startSize(what.kind).clear.left });
  const at = t + old.clear.left;
  if (!spanFree(next, run, cabs, t, at + old.width + old.clear.right)) return { error: `${old.name} at that place on run ${run.id} would stand in a cabinet or another appliance.` };
  /** @type {Appliance} */
  const appliance = { ...old, run: run.id, at, bottom: KINDS[old.kind].run === "wall" ? run.bottom : 0 };
  const moved = { ...next, appliances: [...(next.appliances ?? []), appliance] };
  // The run it left, with nothing on it now: gone with the move, not left to ask what fills it.
  const empty = old.run !== run.id && !moved.appliances.some((a) => a.run === old.run) && !(membership(moved, cabs).byRun.get(old.run) ?? []).length;
  return { room: empty ? { ...moved, runs: moved.runs.filter((r) => r.id !== old.run && r.over !== old.id) } : moved, appliance };
}

/** @param {number} m */
const fmtIn = (m) => `${Math.round((m / IN) * 8) / 8} in`;

export const PICK_RUN = "Pick the run first (On run).";

/** The run an appliance of `kind` goes on: `runId` when it is a run of the kind, else the only run of the kind, else null (several
 * runs and none picked: nothing is chosen for the person). @param {Room} room @param {ApplianceKind} kind @param {string} runId
 * @returns {string | null} */
export function runFor(room, kind, runId) {
  const onKind = room.runs.filter((r) => r.kind === KINDS[kind].run);
  if (onKind.some((r) => r.id === runId)) return runId;
  return onKind.length === 1 ? onKind[0].id : null;
}

/** The widest stretch of a run free of its cabinets and what stands in its way (metres), or null when the run is gone.
 * @param {Room} room @param {Cab[]} cabs @param {string} runId */
export function widestGap(room, cabs, runId) {
  const r = room.runs.find((x) => x.id === runId);
  if (!r) return null;
  const list = membership(room, cabs).byRun.get(r.id) ?? [];
  const taken = [...list.map((m) => /** @type {[number, number]} */ ([m.t0, m.t1])), ...obstacles(room, r, cabs, list.map((m) => m.cab))];
  return Math.max(0, ...spansLeft(r.to - r.from, taken).map(([a, b]) => b - a));
}

/** Every space on a run that holds a kind with its sides, in order from the run's left end, each with where it is in a few
 * words ("at its left end", "between A1 and A2"). None when the run does not take the kind. With two or more the panel asks
 * which (a button each) in place of taking the first.
 * @param {Room} room @param {Cab[]} cabs @param {ApplianceKind} kind @param {string} runId @returns {{ a: number, b: number, where: string }[]} */
export function gapsFor(room, cabs, kind, runId) {
  const r = room.runs.find((x) => x.id === runId);
  const k = KINDS[kind];
  if (!r || !k || k.run !== r.kind || (k.run === "wall" && typeof r.wall !== "number")) return [];
  const s = startSize(kind);
  const need = s.clear.left + s.width + s.clear.right;
  const length = r.to - r.from;
  const list = membership(room, cabs).byRun.get(r.id) ?? [];
  const block = obstacles(room, r, cabs, list.map((m) => m.cab));
  const named = appliancesNamed(room, r);
  return spansLeft(length, [...list.map((m) => /** @type {[number, number]} */ ([m.t0, m.t1])), ...block])
    .filter(([a, b]) => b - a >= need - TOL)
    .map(([a, b]) => ({ a, b, where: spaceAt(a, b, length, list, block, named) }));
}

/** The id of the button that adds the next appliance in the `k`th space that holds it (`gapsFor`). @param {number} k */
export const gapAddId = (k) => `appAdd_${k}`;
/** The most spaces asked about: a run with more is asked about its first ones. */
export const GAPS_MOST = 4;

/** The gap a kind would go in on a run, and whether it fits with its sides: the panel's note under the run choice.
 * @param {Room} room @param {Cab[]} cabs @param {ApplianceKind} kind @param {string} runId @returns {{ text: string, tone: "info" | "warning" } | null} */
function gapNote(room, cabs, kind, runId) {
  const gap = widestGap(room, cabs, runId);
  if (gap == null) return null;
  const s = startSize(kind);
  const need = s.clear.left + s.width + s.clear.right;
  return gap >= need - TOL ? { text: `Gap ${fmtIn(gap)}: fits ${aKind(kind)} (${fmtIn(need)} with its sides).`, tone: "info" } : { text: `Gap ${fmtIn(gap)}: too narrow, needs ${fmtIn(need)}.`, tone: "warning" };
}

/** Change an appliance's numbers: `patch` takes any of at, width, height, depth, bottom, clear (any of its three sides), counter,
 * opens. Refused (with why) when it would stick out past its run or stand in a cabinet or another appliance on the run.
 * @param {Room} room @param {Cab[]} cabs @param {number} id @param {Patch} patch @returns {{ room: Room } | { error: string }} */
export function changeAppliance(room, cabs, id, patch) {
  const a = (room.appliances ?? []).find((x) => x.id === id);
  if (!a) return { error: "That appliance is gone." };
  const next = { ...a, ...patch, clear: { ...a.clear, ...(patch.clear ?? {}) } };
  if (!(next.width > 0 && next.height > 0 && next.depth > 0)) return { error: `${a.name}'s width, height and depth must be more than 0.` };
  const r = room.runs.find((x) => x.id === a.run);
  if (r) {
    // Its own old place is not in its way: the check is made without it.
    const without = { ...room, appliances: (room.appliances ?? []).filter((x) => x.id !== id) };
    if (!spanFree(without, r, cabs, next.at - next.clear.left, next.at + next.width + next.clear.right)) return { error: `${a.name} would stand in a cabinet or another appliance on run ${r.id}.` };
  }
  return { room: { ...room, appliances: (room.appliances ?? []).map((x) => (x.id === id ? next : x)) } };
}

/** The room with an appliance gone, and the cabinet runs that were made over it (they have nothing to be over now).
 * @param {Room} room @param {number} id */
export function removeAppliance(room, id) {
  return {
    ...room,
    appliances: (room.appliances ?? []).filter((a) => a.id !== id),
    runs: room.runs.filter((r) => r.over !== id),
  };
}

/** A cabinet run over an appliance: on the same wall, as wide as the appliance and its side clearances (so the cabinets
 * either side of it fill the width between them), from above it and its clearance up to the project's upper top, `depth` deep
 * (a 24 in cabinet over a fridge). Refused (with why) when there is no project height, no room above it, or it is not on a
 * room wall, or one is made over it already. @param {Room} room @param {number} id @param {number} depth @param {ReturnType<typeof readHeights>} heights
 * @returns {{ room: Room, run: Run } | { error: string }} */
export function overAppliance(room, id, depth, heights) {
  const a = (room.appliances ?? []).find((x) => x.id === id);
  if (!a) return { error: "Pick the appliance first." };
  const r = room.runs.find((x) => x.id === a.run);
  if (!r) return { error: `${a.name} is on run ${a.run}, which is gone: remove it.` };
  if (typeof r.wall !== "number") return { error: `Uppers go on the room's walls only: ${a.name} is on a half wall.` };
  if (room.runs.some((x) => x.over === id)) return { error: `A cabinet run is over ${a.name} already.` };
  if (!heights) return { error: "Set the project's heights first (Project setup): the cabinet over it goes up to the upper top." };
  if (!(depth > 0)) return { error: "The depth of the cabinet over it must be more than 0." };
  const bottom = a.bottom + a.height + a.clear.above;
  if (bottom >= heights.upperTop - TOL) return { error: `There is no room above ${a.name}: its top with its clearance is ${fmtIn(bottom)}, the upper top ${fmtIn(heights.upperTop)}.` };
  const len = r.to - r.from;
  const t0 = a.at - a.clear.left;
  const t1 = a.at + a.width + a.clear.right;
  if (t0 < -TOL || t1 > len + TOL) return { error: `The space ${a.name} needs goes past run ${r.id}'s end: move it in.` };
  const { forward } = runEnds(room, r);
  const from = forward ? r.from + t0 : r.to - t1;
  const to = forward ? r.from + t1 : r.to - t0;
  /** @type {Run} */
  const run = { id: nextRunId(room.runs), wall: r.wall, from, to, kind: "wall", depth, height: downTo(heights, heights.upperTop - bottom), bottom, over: id };
  return { room: { ...room, runs: [...room.runs, run] }, run };
}

/** The space above an appliance that a cabinet run over it would take: its width (the appliance and its sides), its height
 * from above it and its clearance up to the project's upper top, and that bottom. Null without the project's heights or
 * the appliance's run. @param {Room} room @param {number} id @param {ReturnType<typeof readHeights>} heights */
export function overSpace(room, id, heights) {
  const a = (room.appliances ?? []).find((x) => x.id === id);
  if (!a || !heights || !room.runs.some((x) => x.id === a.run)) return null;
  const bottom = a.bottom + a.height + a.clear.above;
  return { width: a.width + a.clear.left + a.clear.right, height: downTo(heights, heights.upperTop - bottom), bottom };
}

/** What the check says about appliances: past their run's end, higher than the walls, cabinets in them (an error) or in the
 * space they need (a warning), a run made over one that is gone, and an appliance on a run that is gone. `fmt` writes a length.
 * @param {Room} room @param {Cab[]} cabs @param {(m: number) => string} fmt @returns {Finding[]} */
export function applianceFindings(room, cabs, fmt) {
  /** @type {Finding[]} */
  const out = [];
  const byRun = membership(room, cabs).byRun;
  for (const a of room.appliances ?? []) {
    const r = room.runs.find((x) => x.id === a.run);
    if (!r) {
      out.push({ tone: "error", text: `${a.name} is on run ${a.run}, which is gone: remove it.` });
      continue;
    }
    if (a.at < -TOL || a.at + a.width > r.to - r.from + TOL) out.push({ tone: "error", text: `${a.name} sticks out past run ${r.id}'s end: move it (Change appliance).` });
    const b = applianceBox(room, a);
    if (!b) continue;
    if (wallCount(room.walls) && b.box.z1 > room.walls.height + TOL) out.push({ tone: "error", text: `${a.name} is ${fmt(b.box.z1 - room.walls.height)} higher than the walls (${fmt(room.walls.height)}).` });
    for (const c of cabs) {
      const f = footprint(c);
      if (Math.min(f.z1, b.box.z1) - Math.max(f.z0, b.box.z0) > TOL && overlaps(f.corners, b.box.poly)) {
        const onRun = (byRun.get(r.id) ?? []).some((m) => m.cab.id === c.id);
        const plan = onRun && packPlan(room, r, cabs, byRun);
        const canPack = plan && plan.fits && plan.moves && !plan.held.has(c.id);
        out.push(canPack ? { tone: "error", text: `${c.name} stands in ${a.name.toLowerCase()}: click Close gaps in run ${r.id} to clear it.`, fix: { kind: "pack", run: r.id } } : { tone: "error", text: `${c.name} stands in ${a.name.toLowerCase()}: move it (Place).`, fix: { kind: "place", cab: c.id } });
      } else if (Math.min(f.z1, b.space.z1) - Math.max(f.z0, b.space.z0) > TOL && overlaps(f.corners, b.space.poly)) out.push({ tone: "warning", text: `${c.name} is in the space ${a.name.toLowerCase()} needs (${fmt(a.clear.left)} left, ${fmt(a.clear.right)} right, ${fmt(a.clear.above)} above).`, fix: { kind: "place", cab: c.id } });
    }
  }
  for (const r of room.runs) {
    if (r.over === undefined) continue;
    const a = (room.appliances ?? []).find((x) => x.id === r.over);
    if (!a) {
      out.push({ tone: "error", text: `Run ${r.id} was made over an appliance that is gone: remove it (Change run).`, fix: { kind: "change", run: r.id } });
      continue;
    }
    // Made over where the appliance stood: if it has moved since, the run no longer spans its space.
    const p = room.runs.find((x) => x.id === a.run);
    if (!p) continue;
    const { forward } = runEnds(room, p);
    const from = forward ? p.from + a.at - a.clear.left : p.to - (a.at + a.width + a.clear.right);
    const to = forward ? p.from + a.at + a.width + a.clear.right : p.to - (a.at - a.clear.left);
    if (Math.abs(r.from - from) > TOL || Math.abs(r.to - to) > TOL) out.push({ tone: "warning", text: `Run ${r.id} is over ${a.name.toLowerCase()} but no longer spans the space it needs: remove it and make it again.` });
  }
  return out;
}

/** A refrigerator's fields: its style, then its details, each shown for the styles it applies to. A share is in percent.
 * @param {Appliance} a @returns {any[]} */
function fridgeFields(a) {
  const style = a.style ?? "french";
  const look = lookFor(a);
  const pct = (/** @type {number} */ x) => Math.round(x * 1e4) / 100;
  /** @type {any[]} */
  const out = [{ type: "select", id: "appStyle", label: "Style", value: style, options: FRIDGE_STYLES.map((v) => ({ value: v, label: FRIDGE_LABEL[v] })) }];
  out.push({ type: "number", id: "appFDoor", label: "Door thickness", unit: "length", value: look.door, min: 0 });
  out.push({ type: "number", id: "appFGap", label: "Gap between doors", unit: "length", value: look.gap, min: 0 });
  out.push({ type: "number", id: "appFGrille", label: "Toe grille height", unit: "length", value: look.grille, min: 0 });
  out.push({ type: "number", id: "appFHandle", label: "Handle length", unit: "length", value: look.handle, min: 0 });
  out.push({ type: "number", id: "appFOut", label: "Handle stands out", unit: "length", value: look.out, min: 0 });
  if (style === "side") out.push({ type: "number", id: "appFSideFreezer", label: "Freezer door, % of the width", unit: "none", value: pct(look.sideFreezer), min: 0, max: 100 });
  else if (style !== "single") out.push({ type: "number", id: "appFFreezer", label: "Freezer, % of the height", unit: "none", value: pct(look.freezer), min: 0, max: 100 });
  out.push({
    type: "note", id: "appFNote", tone: "info",
    // The sources searched, kept off the screen: docs/research/refrigerator-enclosure-sources.md gives none of these sizes.
    text: "Starting values. Type your model's sizes.",
    more: "Door 3/4 in, gap 1/8 in, toe grille 3 in, handle 12 in standing out 1 in, freezer 35% of the height and, side by side, 35% of the width. A side-by-side's freezer door is drawn on the left.",
  });
  return out;
}

/** The panel's appliance group: the list, the next one's kind and run, the one being changed (its sizes, clearances,
 * counter and doors), and the cabinet run over it. The section's own items, for main.js to add to its panel.
 * @param {Room} room @param {boolean} open @param {Cab[]} [cabs] the cabinets on the runs (for the gap note) @param {ReturnType<typeof readHeights>} [heights] the project's heights (for the space above) @returns {any[]} */
export function applianceSection(room, open, cabs = [], heights = null) {
  const list = room.appliances ?? [];
  /** @type {any[]} */
  const out = [{ type: "section", id: "appliances", label: "2b · Appliances", summary: list.length ? list.map((a) => `${a.name} · run ${a.run}`).join(" · ") : "None yet", value: open }];
  if (!open) return out;
  const st = applianceState;
  out.push({ type: "select", id: "appKind", label: "New", value: st.kind, options: KIND_KEYS.map((k) => ({ value: k, label: KINDS[k].label })) });
  // Carried by Place: against a wall or beside a cabinet, with no run to draw or pick first.
  out.push({ type: "button", id: "appPlace", label: `Place ${aKind(st.kind)}`, primary: true });
  const onKind = room.runs.filter((r) => r.kind === KINDS[st.kind].run);
  // The run it goes on is the one picked; with one run of the kind there is nothing to pick. Never the first of several.
  const picked = runFor(room, st.kind, st.run);
  out.push({ type: "select", id: "appRun", label: "On run", value: picked ?? "", options: [{ value: "", label: "—" }, ...onKind.map((r) => ({ value: r.id, label: `Run ${r.id}` }))] });
  // Two or more spaces hold it: a button for each, so it goes where it is wanted and not in the first.
  const gaps = picked ? gapsFor(room, cabs, st.kind, picked) : [];
  if (gaps.length > 1) gaps.slice(0, GAPS_MOST).forEach((g, k) => out.push({ type: "button", id: gapAddId(k), label: `Add ${KINDS[st.kind].label.toLowerCase()} ${g.where} (${fmtIn(g.b - g.a)})` }));
  else out.push({ type: "button", id: "appAdd", label: `Add ${KINDS[st.kind].label.toLowerCase()}`, disabled: !picked });
  if (!onKind.length) out.push({ type: "note", id: "appNoRun", text: `No ${RUN_WORD[KINDS[st.kind].run]} run yet: Place makes one where you put it.`, tone: "info" });
  else if (!picked) out.push({ type: "note", id: "appPick", text: PICK_RUN, tone: "info" });
  out.push({ type: "note", id: "appStart", text: "Starting sizes, not a maker's: type the owner's.", tone: "info" });
  // The one being changed is not in its own way: the gap is the room it would have if it were not there.
  const others = { ...room, appliances: list.filter((x) => x.id !== st.edit) };
  const gap = st.run ? gapNote(others, cabs, st.kind, st.run) : null;
  // With a button for each space (its width on it), the note says only what the kind needs.
  const sz = startSize(st.kind);
  if (gaps.length > 1) out.push({ type: "note", id: "appGap", text: `${aKind(st.kind, true)} needs ${fmtIn(sz.clear.left + sz.width + sz.clear.right)} with its sides.`, tone: "info" });
  else if (gap) out.push({ type: "note", id: "appGap", text: gap.text, tone: gap.tone });
  if (!list.length) return out;
  out.push({ type: "select", id: "appEdit", label: "Change", value: st.edit ? `${st.edit}` : "", options: [{ value: "", label: "—" }, ...list.map((a) => ({ value: `${a.id}`, label: a.name }))] });
  const a = list.find((x) => x.id === st.edit);
  if (!a) return out;
  const r = room.runs.find((x) => x.id === a.run);
  out.push({ type: "button", id: "appMove", label: `Move ${a.name.toLowerCase()}` });
  out.push({ type: "number", id: "appAt", label: "Starts from the left end", unit: "length", value: a.at, min: 0 });
  out.push({ type: "number", id: "appWidth", label: "Width", unit: "length", value: a.width, min: 0 });
  out.push({ type: "number", id: "appHeight", label: "Height", unit: "length", value: a.height, min: 0 });
  out.push({ type: "number", id: "appDepth", label: "Depth", unit: "length", value: a.depth, min: 0 });
  if (r?.kind === "wall") out.push({ type: "number", id: "appBottom", label: "Bottom above floor", unit: "length", value: a.bottom, min: 0 });
  out.push({ type: "number", id: "appLeft", label: "Space on the left", unit: "length", value: a.clear.left, min: 0 });
  out.push({ type: "number", id: "appRight", label: "Space on the right", unit: "length", value: a.clear.right, min: 0 });
  out.push({ type: "number", id: "appAbove", label: "Space above", unit: "length", value: a.clear.above, min: 0 });
  out.push({ type: "select", id: "appCounter", label: "Countertop", value: a.counter, options: [{ value: "stop", label: "stops at it" }, { value: "over", label: "continues over it" }] });
  out.push({ type: "select", id: "appOpens", label: "Door swings", value: a.opens, options: OPENS.map((v) => ({ value: v, label: v === "front" ? "into the room" : `to the ${v}` })) });
  if (a.kind === "refrigerator") out.push(...fridgeFields(a));
  out.push({ type: "number", id: "appOverDepth", label: "Cabinet over it: depth", unit: "length", value: st.overDepth, min: 0 });
  const sp = overSpace(room, a.id, heights);
  if (!heights) out.push({ type: "note", id: "appOverSpace", text: "Set the project's heights to see the space above it.", tone: "warning" });
  else if (sp && sp.height > TOL) out.push({ type: "note", id: "appOverSpace", text: `Above it: ${fmtIn(sp.width)} wide, ${fmtIn(sp.height)} high.`, tone: "info" });
  else if (sp) out.push({ type: "note", id: "appOverSpace", text: `No room above it: its top with its clearance is ${fmtIn(sp.bottom)}.`, tone: "warning" });
  out.push({ type: "button", id: "appOver", label: `Add uppers over ${a.name.toLowerCase()}` });
  out.push({ type: "button", id: "appRemove", label: `Remove ${a.name.toLowerCase()}` });
  return out;
}

/** The panel's change for an appliance field: the room with it changed (`room`, with `title` to keep as one undo step), or
 * `error` to say, or neither (only the state changed). @param {Room} room @param {Cab[]} cabs @param {string} id @param {unknown} v @param {number | null} num
 * @returns {{ room?: Room, title?: string, error?: string }} */
export function applianceChange(room, cabs, id, v, num) {
  const st = applianceState;
  if (id === "appKind" && typeof v === "string" && v in KINDS) st.kind = /** @type {ApplianceKind} */ (v);
  else if (id === "appRun" && typeof v === "string") st.run = v;
  else if (id === "appEdit" && typeof v === "string") st.edit = Number(v) || 0;
  else if (id === "appOverDepth" && num != null) st.overDepth = num;
  else if (id === "appCounter" && (v === "over" || v === "stop")) return applianceEdit(room, cabs, { counter: v }, "Countertop");
  else if (id === "appOpens" && typeof v === "string" && (/** @type {string[]} */ (OPENS)).includes(v)) return applianceEdit(room, cabs, { opens: /** @type {Appliance["opens"]} */ (v) }, "Door");
  else if (id === "appStyle" && typeof v === "string" && (/** @type {string[]} */ (FRIDGE_STYLES)).includes(v)) {
    // A refrigerator's door split (the other kinds have none).
    const a = room.appliances?.find((x) => x.id === st.edit);
    if (a?.kind !== "refrigerator") return {};
    const style = /** @type {Appliance["style"]} */ (v);
    const why = lookError({ ...a, style }, lookFor(a));
    if (why) return { error: why };
    return applianceEdit(room, cabs, { style }, "Style");
  }
  else if (num != null && id in FRIDGE_FIELDS) return fridgeEdit(room, cabs, id, num);
  else if (num != null && /^app(At|Width|Height|Depth|Bottom|Left|Right|Above)$/.test(id)) {
    /** @type {Record<string, Patch>} */
    const key = {
      appAt: { at: num }, appWidth: { width: num }, appHeight: { height: num }, appDepth: { depth: num }, appBottom: { bottom: num },
      appLeft: { clear: { left: num } }, appRight: { clear: { right: num } }, appAbove: { clear: { above: num } },
    };
    return applianceEdit(room, cabs, key[id], "Appliance");
  }
  return {};
}

/** The refrigerator's detail fields: the look key each sets, and what it is called in the undo step. Shares are typed in percent. */
const FRIDGE_FIELDS = {
  appFDoor: { key: "door", what: "Door thickness" },
  appFGap: { key: "gap", what: "Gap between doors" },
  appFGrille: { key: "grille", what: "Toe grille" },
  appFHandle: { key: "handle", what: "Handle length" },
  appFOut: { key: "out", what: "Handle stands out" },
  appFFreezer: { key: "freezer", what: "Freezer share" },
  appFSideFreezer: { key: "sideFreezer", what: "Freezer door share" },
};

/** A change of a refrigerator's detail: checked as a whole (one line says what to change), then kept where it differs from the
 * start. @param {Room} room @param {Cab[]} cabs @param {string} id @param {number} num */
function fridgeEdit(room, cabs, id, num) {
  const a = (room.appliances ?? []).find((x) => x.id === applianceState.edit);
  if (!a || a.kind !== "refrigerator") return {};
  const f = FRIDGE_FIELDS[/** @type {keyof typeof FRIDGE_FIELDS} */ (id)];
  const share = f.key === "freezer" || f.key === "sideFreezer";
  const look = { ...lookFor(a), [f.key]: share ? num / 100 : num };
  const why = lookError(a, look);
  if (why) return { error: why };
  return applianceEdit(room, cabs, { look: lookDiff(look) }, f.what);
}

/** A change of one field of the appliance being changed (a clearance patch names one side; the others are kept).
 * @param {Room} room @param {Cab[]} cabs @param {Patch} patch @param {string} what */
function applianceEdit(room, cabs, patch, what) {
  const a = (room.appliances ?? []).find((x) => x.id === applianceState.edit);
  if (!a) return {};
  const x = changeAppliance(room, cabs, a.id, patch);
  return "error" in x ? { error: x.error } : { room: x.room, title: `${what} · ${a.name}` };
}

/** The panel's buttons for appliances (`appAdd`, `appAdd_0` and on for a space picked, `appOver`, `appRemove`): the room with the change and its undo step's title,
 * or an error. @param {Room} room @param {Cab[]} cabs @param {string} id @param {ReturnType<typeof readHeights>} heights
 * @returns {{ room?: Room, title?: string, error?: string }} */
export function applianceAction(room, cabs, id, heights) {
  const st = applianceState;
  if (id === "appAdd") {
    const runId = runFor(room, st.kind, st.run);
    if (!runId) return { error: room.runs.some((r) => r.kind === KINDS[st.kind].run) ? PICK_RUN : `Draw ${A_RUN[KINDS[st.kind].run]} first: ${aKind(st.kind)} goes on one.` };
    const x = addAppliance(room, cabs, st.kind, runId);
    if ("error" in x) return x;
    st.edit = x.appliance.id;
    return { room: x.room, title: `Add ${x.appliance.name}` };
  }
  if (id.startsWith("appAdd_")) {
    const runId = runFor(room, st.kind, st.run);
    const g = runId ? gapsFor(room, cabs, st.kind, runId)[Number(id.slice(7))] : null;
    if (!runId || !g) return { error: "That space is not free any more: pick again." };
    const x = addAppliance(room, cabs, st.kind, runId, { at: g.a + startSize(st.kind).clear.left });
    if ("error" in x) return x;
    st.edit = x.appliance.id;
    return { room: x.room, title: `Add ${x.appliance.name}` };
  }
  const a = (room.appliances ?? []).find((x) => x.id === st.edit);
  if (!a) return { error: "Pick an appliance first." };
  if (id === "appRemove") {
    st.edit = 0;
    return { room: removeAppliance(room, a.id), title: `Remove ${a.name}` };
  }
  if (id === "appOver") {
    const x = overAppliance(room, a.id, st.overDepth, heights);
    if ("error" in x) return x;
    return { room: x.room, title: `Uppers over ${a.name}` };
  }
  return {};
}


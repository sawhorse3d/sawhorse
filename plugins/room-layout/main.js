// @ts-check
// Room layout: draw a kitchen's walls on the floor, mark its cabinet runs, doors, windows and
// walkways, then place the cabinet generator's cabinets on the runs, snapped and labelled.
//
// 0. Sketch (optional, first): the same drawing with the walls not raised: flat marks on the floor,
//    a wall solid, a half wall dotted, an invisible wall dashed, the lengths in the panel's plan.
//    Runs go on the sketch's lines too; "Raise the walls" makes them solid, "Back to the sketch" undoes that.
// 1. Walls: click the room's inside corners on the floor (type a length for an exact wall);
//    click the first corner to close the room, or double-click to stop at an open end. Half
//    walls stand anywhere on the floor (a peninsula's spine), with runs on either face.
// 2. Run: click along a wall where a run of cabinets starts and where it ends (base, wall or tall).
// 3. Opening: click a door's, window's or walkway's two edges on a wall.
// 4. Place: click a cabinet, then a run: its back goes on the wall, against its neighbour or on
//    the grid, and it is named by its place ("A2 · Drawer base 2"), so the cut list, the nesting
//    and the part labels say where each part goes.
//
// The room is one locked group, "Room", on the tag Room, left out of the cut list and the
// nesting: Nesting cuts every cabinet in the model and never a wall. Its sizes are kept in the
// document by the group's id, so an undo brings back the room it undid with its sizes.
import { events, model, plugin, storage, ui, units } from "sawhorse";
import { addSpot, alongRun, at, bareName, cabinetFrame, chainAt, chainsOf, check, clearOfDoors, defaults, emptyRoom, face, faces, floorFor, floorMoves, footprint, frameOnRun, frameUnder, halfOf, halvesAcross, IDENTITY, isLine, kindByPlace, kindFromParts, lineOf, kindOf, KIND_WORD, labelled, LABEL, MARK, membership, MIN_RUN, moveTo, movedBox, nearestWall, nextRunId, packPlan, readHeights, runLeft, readRoom, runEnds, runFor, runRect, seg, segs, snapOnWall, snapRuns, spansLeft, tops, TOL, uppersOver, wallCount, wallLabel, wallName, withProject, isPlain, looseRuns, withRun, applianceBox, withGrid } from "./room.js";
import { checkSlide, fitRuns, followUpper } from "./fit.js";
import { MOST, tips } from "./tips.js";
import { deletedFromRun, REFIT_TITLE, refitLine } from "./refit.js";
import { aimHeight, faceLines, wallUnderRay } from "./aim.js";
import { LOW_TAG, lowItems, lowWall } from "./lowwall.js";
import { roomItems } from "./items.js";
import { applianceAction, applianceChange, applianceFindings, applianceSection, applianceState, placeAppliance, standIn, withoutCarried } from "./appliances.js";
import { beside, besideKinds, besideOffers, besideSection } from "./beside.js";
import { besidePick, besidePress, besideSelect } from "./besidepanel.js";
import { flipWalls, goesLine, removeRoomLine, removeWall } from "./walledit.js";
import { CATCH_END_IN, penPoint, ring } from "./pen.js";
import { isOpeningKind, isPaintKind, PAINT_KINDS, paintRoom } from "./paint.js";
/** @typedef {import("./paint.js").PaintKind} PaintKind */
import { closeGap, lengthChange, sketchFindings } from "./closure.js";
import { facesOf, lengthOf, pickFrom, pickOf, pickStatus, wallUnder } from "./pick.js";
import { runsAlong } from "./runalong.js";
import { planPicture } from "./plan.js";
import { drawPlan } from "./planimage.js";
import { sayArea, topAreas, topCost, topFinish, topsStale } from "./countertops.js";
import { planLights, STRIPS, TIED_WHY } from "./lights.js";
import { afterRun, NO_WALL, NO_WALL_TO_PLACE, noRoomLine, onlyLeftLine, overlapLine, placeLabel, placeMore, placeNo, roomStatus, spanStatus, topSetLine, uppersMadeLine } from "./words.js";
import { createFill } from "./fillblock.js";
import { emptyLine, emptySpans, runNeeds, spanFree, withUnit } from "./fillrun.js";
import { against } from "./against.js";
import { tallButton, toTallRun } from "./tallrun.js";
import { spotFor as placeSpotFor } from "./placespot.js";
import { caughtLine, gridOf, nearOf, penTail, readSnap, sayAfter, snapDefaults } from "./snap.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").Run} Run */
/** @typedef {import("./room.js").Opening} Opening */
/** @typedef {import("./room.js").Cab & { node: import("sawhorse").Node }} Cab */
/** @typedef {import("./room.js").V2} V2 */
/** @typedef {import("./room.js").V3} V3 */
/** @typedef {import("./room.js").WallKey} WallKey */

const IN = 0.0254;
const ROOM = "Room";
/** The walls and the runs each on a tag of their own: hide the walls to see the cabinets inside. */
const WALLS_TAG = "Room walls";
const RUNS_TAG = "Room runs";
/** The countertops: hide them to see into the cabinets from above. */
const TOPS_TAG = "Room tops";
/** The appliances: placeholder boxes, never cut (the room's group is left out of the cut list). */
const APPLIANCES_TAG = "Room appliances";
/** The refusal when a wall button is clicked with no wall picked (Change wall). */
const PICK_WALL = "Pick the wall first (Change wall).";
/** The rooms kept in the document, by group id ("g12"): the newest last. */
const ROOMS = "rooms";
const KEEP = 20;
const MATERIALS = {
  wall: { name: "Room wall", color: /** @type {[number, number, number, number]} */ ([226, 222, 214, 255]) },
  base: { name: "Run, base", color: /** @type {[number, number, number, number]} */ ([214, 176, 120, 255]) },
  wall_run: { name: "Run, wall", color: /** @type {[number, number, number, number]} */ ([126, 160, 204, 255]) },
  tall: { name: "Run, tall", color: /** @type {[number, number, number, number]} */ ([164, 132, 190, 255]) },
  top: { name: "Countertop", color: /** @type {[number, number, number, number]} */ ([92, 92, 96, 255]) },
  appliance: { name: "Room appliance", color: /** @type {[number, number, number, number]} */ ([196, 186, 170, 255]) },
  appliance_door: { name: "Room appliance door", color: /** @type {[number, number, number, number]} */ ([208, 210, 214, 255]) },
  appliance_trim: { name: "Room appliance trim", color: /** @type {[number, number, number, number]} */ ([64, 66, 70, 255]) },
};
const KIND_LABEL = { base: "Base", wall: "Uppers", tall: "Tall", door: "Door", window: "Window", walkway: "Walkway" };

const metric = () => ["mm", "cm", "m"].includes(units.system());
/** A length as the document writes it, without the "~" of a rounded one. @param {number} m */
const fmt = (m) => units.format(m).replace(/^~\s*/, "");
/** A length as a person reads it, with the document's unit ("37 in", "940 mm"; feet and inches already say theirs). @param {number} m */
const fmtU = (m) => withUnit(fmt(m), units.system(), units.short());
/** Whether anything is drawn to put runs on: walls, or half and invisible walls (a sketch may start with those). @param {Room} [r] */
const hasPlan = (r = room) => wallCount(r.walls) > 0 || r.halves.length > 0;

// --- Settings: what a new run or opening gets --------------------------------------------

const d0 = defaults(metric());
const SETTINGS_KEY = "settings";
let settings = {
  runKind: /** @type {import("./room.js").RunKind} */ ("base"),
  base: { ...d0.base },
  wall: { ...d0.wall },
  tall: { ...d0.tall },
  openKind: /** @type {import("./room.js").OpeningKind} */ ("door"),
  door: { ...d0.door },
  window: { ...d0.window },
  walkway: { ...d0.walkway },
  wallHeight: d0.wallHeight,
  thickness: d0.thickness,
  half: { ...d0.half },
  grid: d0.grid,
  /** The Tips switch: design tips from standards and trade articles in the check list (tips.js). Off to start. */
  tipsOn: false,
  /** Snap: whether the tools catch on walls, ends and neighbours, and how near (a length). */
  ...snapDefaults(metric()),
  /** @type {string | null} The project's heights these sizes were last set from. */
  heightsSig: /** @type {string | null} */ (null),
};
{
  const saved = await storage.app.get(SETTINGS_KEY);
  if (saved && typeof saved === "object") settings = { ...settings, ...saved, ...readSnap(saved, settings) };
}
const saveSettings = () => storage.app.set(SETTINGS_KEY, settings).catch(() => {});

/** What the app keeps for the project (its heights, when it has them): the document's, else the app's. */
const projectNow = async () => withGrid((await storage.document.get("project").catch(() => null)) ?? (await storage.app.get("project").catch(() => null)), metric());
/** @type {unknown} */
let proj = null;
/** The panel's starting sizes follow the project's heights: when they are new (or changed) the sizes
 * of new runs and walls are the project's (withProject); with none they stay as they were. */
async function syncProject() {
  proj = await projectNow();
  const h = readHeights(proj);
  const sig = h ? JSON.stringify([h.ceiling, h.cabinetTop, h.upperBottom, h.upperHeight, h.upperTop]) : null;
  if (sig === (settings.heightsSig ?? null)) return;
  if (h) {
    const d = withProject(defaults(metric()), proj);
    settings = { ...settings, wallHeight: d.wallHeight, base: { ...settings.base, height: d.base.height }, wall: { ...settings.wall, bottom: d.wall.bottom, height: d.wall.height }, tall: { ...settings.tall, height: d.tall.height } };
  }
  settings.heightsSig = sig;
  saveSettings();
}
await syncProject();

// --- Under-cabinet lights, kept in the document --------------------------------------------

const LIGHTS = "lights";
/** @typedef {import("./lights.js").Strip} Strip */
/** The strip (a STRIPS key, or "other" with its numbers typed), the cabinet the driver goes in
 * (its label), and the cabinets left unlit (labels, "B5, C2"). */
const lightsStart = () => ({
  strip: "btf-ws2814",
  /** @type {Strip} */
  other: { label: "Other strip", volts: 24, wPerM: 0, cutMm: 0, widthMm: 10, feedM: 0, reelM: 5, data: false, source: "" },
  driverAt: "",
  skip: "",
});
let lights = lightsStart();
/** The lights as kept, each value checked (a document can come from anyone). @param {unknown} raw */
function readLights(raw) {
  const d = lightsStart();
  if (!raw || typeof raw !== "object") return d;
  const r = /** @type {Record<string, any>} */ (raw);
  const o = r.other && typeof r.other === "object" ? r.other : {};
  const pos = (/** @type {unknown} */ v, /** @type {number} */ dv) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : dv);
  return {
    strip: typeof r.strip === "string" && (r.strip === "other" || r.strip in STRIPS) ? r.strip : d.strip,
    other: { ...d.other, volts: [5, 12, 24].includes(o.volts) ? o.volts : d.other.volts, wPerM: pos(o.wPerM, 0), cutMm: pos(o.cutMm, 0), widthMm: pos(o.widthMm, d.other.widthMm), feedM: pos(o.feedM, 0), reelM: pos(o.reelM, 5) || 5, data: o.data === true },
    driverAt: typeof r.driverAt === "string" ? r.driverAt : "",
    skip: typeof r.skip === "string" ? r.skip : "",
  };
}
const saveLights = () => storage.document.set(LIGHTS, lights).catch((e) => ui.notify(`The lights could not be kept in the document (${e instanceof Error ? e.message : String(e)}).`, { kind: "warning" }));
/** @returns {Strip} */
const stripOf = () => (lights.strip === "other" ? lights.other : STRIPS[lights.strip]);

// --- The room, kept by its group ---------------------------------------------------------

/** A room not drawn yet: its countertops as thick as the project's slab, when it has heights. @returns {Room} */
const noRoom = () => ({ ...emptyRoom(metric()), top: { ...withProject(defaults(metric()), proj).top } });

/** @type {Room} */
let room = noRoom();
/** @type {number | null} */
let groupId = null;

/** @returns {Promise<Record<string, unknown>>} */
async function kept() {
  const v = await storage.document.get(ROOMS);
  return v && typeof v === "object" && !Array.isArray(v) ? /** @type {Record<string, unknown>} */ (v) : {};
}

/** Read the room that stands in the model: the kept room whose group is there. */
async function load() {
  const [all, nodes, lit] = await Promise.all([kept(), model.nodes(), storage.document.get(LIGHTS)]);
  lights = readLights(lit);
  const g = nodes.find((n) => n.kind === "group" && n.parent == null && all[`g${n.id}`] != null);
  const r = g ? readRoom(all[`g${g.id}`]) : null;
  if (g && r) {
    room = r;
    groupId = g.id;
  } else {
    room = noRoom();
    room.walls.thickness = settings.thickness;
    room.walls.height = settings.wallHeight;
    groupId = null;
  }
}

/** The countertop picked in Shop > Finishes. @type {ReturnType<typeof topFinish>} */
let finish = null;
const syncFinish = async () => {
  finish = topFinish(await storage.app.get("finishes").catch(() => null));
};
await syncFinish();

/** The materials the room uses that the model does not have yet. */
async function missingMaterials() {
  const have = new Set((await model.materials()).map((m) => m.name.toLowerCase()));
  return Object.values(MATERIALS).filter((m) => !have.has(m.name.toLowerCase()));
}

/** Replace the room in the model with `next`, one undo step named `title`. The old group goes
 * last (its ids are not free for the new one's), unlocked first: a locked group is not deleted. While the Walls control says
 * Low (`mode`, the control's own state unless the caller changes it) the group also holds the walls' low stand-ins (lowwall.js),
 * made here and nowhere else, so every rebuild of the room keeps them in step; with any other mode there are none, and the
 * tag they were on is deleted with them.
 * @param {Room} next @param {string} title @param {(b: import("sawhorse").Batch) => void} [more] more ops in the same step
 * @param {Cab[]} [cabsNow] the cabinets as they will stand after `more` (their countertops follow them)
 * @param {WallsMode} [mode] the Walls mode the room is built in */
async function build(next, title, more, cabsNow, mode = wallsMode) {
  const doc = await model.document();
  if (doc.context != null) {
    await ui.notify("Leave the cabinet you are inside first: click empty space with Select.", { kind: "warning" });
    return false;
  }
  await syncFinish();
  const b = model.batch(title);
  const tagOf = { walls: WALLS_TAG, runs: RUNS_TAG, tops: TOPS_TAG, appliances: APPLIANCES_TAG, low: LOW_TAG };
  const standIns = mode === "low" ? lowItems(next, lowWall(metric())) : [];
  const staleLow = !standIns.length && groupId != null && (await model.solids()).some((x) => x.tag === LOW_TAG);
  const items = [...roomItems(next, cabsNow ?? (await cabinets())), ...standIns].map(({ tag, mat, ...solid }) => ({ ...solid, group: ROOM, tag: tagOf[tag], material: MATERIALS[mat].name }));
  /** @type {import("sawhorse").Ref | null} */
  let made = null;
  if (items.length) {
    const mats = await missingMaterials();
    made = b.op({ op: "import", items, ...(mats.length ? { materials: mats.map((m) => ({ name: m.name, color: m.color })) } : {}) });
    const g = made.get("groups.0");
    b.op({ op: "set_include", part: { node: g }, include: false });
    b.op({ op: "set_locked", items: [{ node: g }], locked: true });
    // A countertop new to the model is the one picked in Finishes; one already there keeps its look.
    if (finish && mats.includes(MATERIALS.top)) {
      const { path, mime, data, size } = finish.texture;
      b.op({ op: "add_texture", path, mime, data });
      b.op({ op: "define_material", name: MATERIALS.top.name, color: finish.color, texture: path, size, rotation: 0, offset: [0, 0], stock: null });
    }
  }
  more?.(b);
  if (groupId != null) {
    b.op({ op: "set_locked", items: [{ node: groupId }], locked: false });
    b.op({ op: "delete_node", node: groupId });
    // The stand-ins' tag goes with them: a room that is not in Low leaves no trace of it.
    if (staleLow) b.op({ op: "delete_tag", tag: LOW_TAG });
  }
  try {
    const result = await b.commit();
    const id = made ? /** @type {number} */ (result.value(made.get("groups.0"))) : null;
    room = next;
    groupId = id;
    wallsMode = mode;
    if (id != null) {
      const all = await kept();
      delete all[`g${id}`];
      all[`g${id}`] = next;
      const keys = Object.keys(all);
      for (const k of keys.slice(0, Math.max(0, keys.length - KEEP))) delete all[k];
      await storage.document.set(ROOMS, all).catch((e) => ui.notify(`The room is drawn, but its sizes could not be kept in the document (${e instanceof Error ? e.message : String(e)}).`, { kind: "warning" }));
    }
    return true;
  } catch (e) {
    await ui.notify(`${title}: ${e instanceof Error ? e.message : String(e)}`, { kind: "error" });
    return false;
  }
}

// --- Cabinets ----------------------------------------------------------------------------

/** Every cabinet standing at the top of the model: component copies, shown, not the room, not a
 * base frame and not a test cut. @returns {Promise<Cab[]>} */
const cabinets = async () => (await scan()).cabs;

/** The cabinets, and the base frames (ladders) standing at the top of the model, in one read: a
 * cabinet's floor is its frame's top (room.js floorFor). `ids`: every node in the model, shown or not.
 * @returns {Promise<{ cabs: Cab[], frames: import("./room.js").FrameBox[], ids: Set<number> }>} */
async function scan() {
  const [nodes, defs, solids] = await Promise.all([model.nodes(), model.definitions(), model.solids()]);
  const byDef = new Map(defs.map((d) => [d.id, d]));
  const byNode = new Map(nodes.map((n) => [n.id, n]));
  // Every solid by the top-level node it is in (bounds are the model's, as the solids list gives them).
  /** @type {Map<number, import("sawhorse").Solid[]>} */
  const parts = new Map();
  for (const s of solids) {
    let top = s.parent;
    for (let hops = 0; top != null && hops < 64; hops++) {
      const up = byNode.get(top)?.parent;
      if (up == null) break;
      top = up;
    }
    if (top != null) parts.set(top, [...(parts.get(top) ?? []), s]);
  }
  /** @type {Cab[]} */
  const out = [];
  /** @type {import("./room.js").FrameBox[]} */
  const frames = [];
  for (const n of nodes) {
    if (n.kind !== "instance" || n.parent != null || !n.visible || n.id === groupId || n.tag === "Test cuts" || n.tag === WALLS_TAG || n.tag === RUNS_TAG || n.tag === TOPS_TAG) continue;
    const d = n.definition == null ? undefined : byDef.get(n.definition);
    if (!d || !(d.max[0] > d.min[0] && d.max[1] > d.min[1] && d.max[2] > d.min[2])) continue;
    if (/^Base frame\b/.test(n.label)) {
      frames.push({ id: n.id, name: n.name ?? n.label, min: d.min, max: d.max, world: n.transform });
      continue;
    }
    // Where it really stands: its parts say, since the generator builds a cabinet beside a neighbour already turned.
    // A farmhouse sink is drawn in its cabinet and is no part of it (the cabinet generator's SINK).
    const every = parts.get(n.id) ?? [];
    const mine = every.filter((x) => x.name !== "Farmhouse sink");
    // A stacked cabinet has a side a box ("Box 2 left side"): all of them are its side.
    const named = (/** @type {string} */ nm) => mine.filter((x) => x.name === nm || (x.name ?? "").replace(/^Box \d+ (.)/, (_m, /** @type {string} */ c) => c.toUpperCase()) === nm);
    const hull = (/** @type {import("sawhorse").Solid[]} */ list) => (list.length ? { min: /** @type {V3} */ ([0, 1, 2].map((k) => Math.min(...list.map((x) => x.min[k])))), max: /** @type {V3} */ ([0, 1, 2].map((k) => Math.max(...list.map((x) => x.max[k])))) } : undefined);
    const sink = hull(every.filter((x) => x.name === "Farmhouse sink"));
    const f = cabinetFrame(n.transform, d, { left: hull(named("Left side")), right: hull(named("Right side")), all: mine, shown: mine.length < every.length });
    // Its kind is said by its parts (kindFromParts): a 12 in deep base is a base, not an upper that its depth would make it. A cabinet
    // the parts call a base that hangs above 12 in is an upper by its place (kindByPlace).
    const kind = kindByPlace({ id: n.id, name: "", min: f.min, max: f.max, world: f.world }, kindFromParts(mine.map((x) => x.name ?? ""), f.max[2] - f.min[2]));
    out.push({ id: n.id, name: n.name ?? n.label, min: f.min, max: f.max, world: f.world, node: n, ...(sink ? { sink } : {}), ...(kind ? { kind } : {}) });
  }
  return { cabs: out, frames, ids: new Set(nodes.map((n) => n.id)) };
}

/** Name each run's cabinets by their place, and take the place off loose ones. @param {import("sawhorse").Batch} b @param {Cab[]} cabs @param {Room} r */
function relabel(b, cabs, r) {
  const { byRun, loose } = membership(r, cabs);
  let n = 0;
  for (const list of byRun.values())
    for (const m of list) {
      const want = labelled(m.label, m.cab.name);
      if (want !== m.cab.name) {
        b.rename({ node: m.cab.id }, want);
        n++;
      }
    }
  for (const c of loose)
    if (LABEL.test(c.name)) {
      b.rename({ node: c.id }, bareName(c.name));
      n++;
    }
  return n;
}

/** The cabinets moved as `moves` says, standing there, for labelling in the same step. @param {Cab[]} cabs @param {Map<number, import("./room.js").Frame>} moves */
const movedCabs = (cabs, moves) =>
  cabs.map((c) => {
    const to = moves.get(c.id);
    // Its farmhouse sink goes with it: the countertop is opened over the bowl where it will be.
    return to ? { ...c, world: to, ...(c.sink ? { sink: movedBox(c.sink, c.world, to) } : {}) } : c;
  });

/** Move cabinets on the room's runs (the Place tool's click, Add to run, Close gaps): one undo step, with their labels. When the
 * countertops in the model would not match the cabinets where they will stand, the room is built again in the same step (as
 * a run started by Place is), so the tops follow and no "Fit the countertops to the cabinets" is left to press. A room whose
 * tops stay as they are is not built again: the step is the moves and the labels alone, as it was. Inside an open group or
 * component the room cannot be built: the moves are made, and the room says the tops do not match.
 * @param {string} title @param {Cab[]} cabs @param {Map<number, import("./room.js").Frame>} moves where each moved cabinet will stand
 * @returns {Promise<boolean>} whether it was done (a refusal is said) */
async function moveOnRuns(title, cabs, moves) {
  const after = movedCabs(cabs, moves);
  const next = fitRuns(room, after, cabs);
  /** @param {import("sawhorse").Batch} b */
  const ops = (b) => {
    for (const c of cabs) {
      const to = moves.get(c.id);
      if (to) b.transform([{ node: c.id }], /** @type {import("sawhorse").Transform} */ (moveTo(IDENTITY, c.world, to)));
    }
    relabel(b, after, next);
  };
  if (groupId != null && (await model.document()).context == null && (next !== room || topsStale(tops(room, after), (await model.solids()).filter((x) => x.tag === TOPS_TAG)))) return build(next, title, ops, after);
  const b = model.batch(title);
  ops(b);
  try {
    await b.commit();
    return true;
  } catch (e) {
    await ui.notify(`${title}: ${e instanceof Error ? e.message : String(e)}`, { kind: "error" });
    return false;
  }
}

/** Pack a run: its cabinets side by side from its left end (against a corner cabinet that is in
 * another run's way, which never moves), in the order they stand, each on its own height, and
 * labelled again. @param {string} id */
async function packRun(id) {
  const r = room.runs.find((x) => x.id === id);
  if (!r) return;
  const cabs = await cabinets();
  const plan = packPlan(room, r, cabs, membership(room, cabs).byRun);
  const { list } = plan;
  if (!list.length) return;
  // Around what stands in the run's way, and never moving a cabinet that is in another run's way (a corner cabinet).
  const p = plan;
  if (!p.fits) return void (await ui.notify(`Run ${id}: its cabinets do not fit around the others, ${fmtU(p.short)} short: make one narrower.`, { kind: "error" }));
  if (!p.moves) return void (await ui.notify(`Run ${id}: nothing to pack.`));
  /** @type {Map<number, import("./room.js").Frame>} */
  const moves = new Map();
  list.forEach((m, k) => {
    if (plan.held.has(m.cab.id)) return;
    const back = alongRun(room, r, m.cab).back;
    // On the floor or its base frame (a wall run's cabinets keep their height).
    const off = back < -TOL && lineOf(room, r.wall) ? back : 0;
    const z0 = r.kind === "wall" ? footprint(m.cab).z0 : floorFor(m.cab, lastFrames, frameOnRun(room, r, m.cab, p.t[k], 0, off));
    moves.set(m.cab.id, frameOnRun(room, r, m.cab, p.t[k], z0, off));
  });
  if (await moveOnRuns(`Pack run ${id}`, cabs, moves)) await ui.notify(p.anyHeld ? `Run ${id} packed against its corner cabinet.` : `Run ${id} packed: ${fmtU(p.left)} left at its right end.`);
}

/** Put a cabinet on a run at the first space that fits it, labelled with the run in the same undo step (as the Place tool's click). @param {number} id @param {string} runId */
async function addToRun(id, runId) {
  const cabs = await cabinets();
  const c = cabs.find((x) => x.id === id);
  const r = room.runs.find((x) => x.id === runId);
  if (!c || !r || !isPlain(c.node.transform)) return;
  const spot = addSpot(room, r, c, cabs, lastFrames);
  if (!spot) return void (await ui.notify(`No room for ${bareName(c.name)} on run ${runId} now.`, { kind: "warning" }));
  await moveOnRuns(`Add ${bareName(c.name)} to run ${runId}`, cabs, new Map([[c.id, spot.frame]]));
}

/** Put a cabinet on the floor, or on its base frame (room.js floorMoves): it and the frame it stands on
 * move straight down (or up) together, one undo step. A plugin's batch is not followed by the cabinet
 * generator (model.followTransforms hears the person's tools only), so the frame is moved here, once.
 * @param {number} id */
async function putOnFloor(id) {
  const { cabs, frames } = await scan();
  const c = cabs.find((x) => x.id === id);
  if (!c) return;
  const moves = floorMoves(c, frames);
  if (!moves.length) return void (await ui.notify(`${bareName(c.name)} is where it belongs already.`));
  const b = model.batch(`Put ${bareName(c.name)} on the floor`);
  for (const m of moves) b.transform([{ node: m.id }], /** @type {import("sawhorse").Transform} */ ({ ...IDENTITY, translation: [0, 0, m.dz] }));
  try {
    await b.commit();
  } catch (e) {
    return void (await ui.notify(`Put on the floor: ${e instanceof Error ? e.message : String(e)}`, { kind: "error" }));
  }
  // Where it stands now, read from the model: in a document with ladder bases the Cabinet generator gives a cabinet moved onto
  // the bare floor a ladder of its own, in the same step.
  const after = await scan();
  const now = after.cabs.find((x) => x.id === id);
  const on = now ? frameUnder(now, after.frames) : null;
  await ui.notify(on ? `${bareName(c.name)} stands on ${on.name} now.` : `${bareName(c.name)} is on the floor now.`);
}

/**
 * After a fill, what the room puts right itself, as one step of its own, so it does not warn about what it asked for: a run
 * shallower than the cabinets just made on it (a wall cabinet is its box and its door, and a laminated door is thicker than a bare
 * one) is made as deep as they are; the countertops are fitted to the cabinets as they stand now; and the run's cabinets are
 * labelled by their place again (cabinets made in free space stand before others). Nothing is done when all three are right.
 * @param {string} id the run @param {Room} [paired] the layout for both rows or uppers alone
 * @returns {Promise<string>} the sentence about the depth, or ""
 */
async function settleRun(id, paired) {
  if (paired) {
    const cabs = await cabinets();
    const runs = paired.runs.map((r) => {
      if (r.id !== id && room.runs.includes(r)) return r;
      const depth = runNeeds(paired, r, cabs);
      return depth == null ? r : { ...r, depth };
    });
    const next = { ...paired, runs };
    if (!await build(next, "Fit the room to the new rows", (b) => void relabel(b, cabs, next), cabs))
      throw new Error("The cabinets were built. Undo the cabinets before trying this run again.");
    return "";
  }
  const r = room.runs.find((x) => x.id === id);
  if (!r) return "";
  const cabs = await cabinets();
  const to = runNeeds(room, r, cabs);
  const next = to == null ? room : { ...room, runs: room.runs.map((x) => (x.id === id ? { ...x, depth: to } : x)) };
  const stale = groupId != null && topsStale(tops(next, cabs), (await model.solids()).filter((x) => x.tag === TOPS_TAG));
  const named = (membership(next, cabs).byRun.get(id) ?? []).every((m) => labelled(m.label, m.cab.name) === m.cab.name);
  if (to == null && !stale && named) return "";
  const ok = await build(next, to != null ? `Run ${id} depth` : `Fit the room to run ${id}'s new cabinets`, (b) => void relabel(b, cabs, next), cabs);
  return ok && to != null ? `Run ${id} is ${fmtU(to)} deep now, as they are.` : "";
}

/** Uppers runs over these base runs, as one step: from **2 · Runs**, and from the question after a base run is filled. @param {import("./room.js").Run[]} under */
async function addUppers(under) {
  const ups = uppersOver(room, under, settings.wall);
  if (!ups.length) return ui.notify(`No uppers fit: each base run's free span is under ${fmtU(MIN_RUN)}, or a window or tall run is there.`);
  // One new run asks what to fill it with at the top of the panel, as a drawn one does; and what was made is said, with the sizes it was given.
  editRun = "";
  if (ups.length === 1) fill.drawn(ups[0].id);
  const sz = settings.wall;
  if (await rebuild({ ...room, runs: [...room.runs, ...ups] }, `Uppers ${ups.map((r) => r.id).join(", ")}`))
    await ui.notify(uppersMadeLine(ups.map((r) => ({ id: r.id, length: fmtU(r.to - r.from) })), { depth: fmtU(sz.depth), height: fmtU(sz.height), bottom: fmtU(sz.bottom) }));
}

async function relabelAll() {
  const b = model.batch("Label cabinets");
  const n = relabel(b, await cabinets(), room);
  if (!n) return ui.notify("Every cabinet's label is up to date.");
  try {
    await b.commit();
    await ui.notify(`Labelled ${n} cabinet${n === 1 ? "" : "s"} by run.`);
  } catch (e) {
    await ui.notify(`Label cabinets: ${e instanceof Error ? e.message : String(e)}`, { kind: "error" });
  }
}

/** Make one run that spans exactly these cabinets, standing against a wall with no run, and label them by it in the same undo
 * step (as the Place tool's drop does for a run it starts). Refused, in one line, as `runFor` says. @param {WallKey} wall @param {number[]} ids */
async function makeRunFor(wall, ids) {
  const cabs = await cabinets();
  const mine = cabs.filter((c) => ids.includes(c.id));
  if (!mine.length) return void (await ui.notify("Those cabinets are gone: the check is out of date.", { kind: "warning" }));
  const made = runFor(room, wall, mine);
  if ("error" in made) return void (await ui.notify(made.error, { kind: "warning" }));
  const next = { ...room, runs: [...room.runs, made.run] };
  const ok = await build(next, `Make run ${made.run.id} for ${mine.length} ${mine.length === 1 ? "cabinet" : "cabinets"}`, (b) => void relabel(b, cabs, next), cabs);
  if (ok) await ui.notify(`Run ${made.run.id}: ${fmtU(made.run.to - made.run.from)} on wall ${wallName(wall)}, with ${mine.length} ${mine.length === 1 ? "cabinet" : "cabinets"}.`);
}

/** Put the cabinets that stand against a wall with no run on runs (room.js looseRuns), labelled by them, as one undo step; what was
 * made is said when the button asked for it. `only`: do it only when one of these cabinets is among them (the ones just made or
 * moved), and say nothing: the tool that made or moved them writes the status line, and its line stays (the cabinet's new name,
 * the Runs table and the undo step's title say the run). Nothing is done, and nothing said, when no run can be made.
 * @param {Set<number>} [only] @returns {Promise<boolean>} whether the model was changed */
async function adoptLoose(only) {
  const cabs = await cabinets();
  const loose = membership(room, cabs).loose.filter((c) => isPlain(c.node.transform));
  const x = looseRuns(room, loose, fmtU);
  if (!x.made.length || (only && !x.on.some((id) => only.has(id)))) return false;
  const ids = [...new Set(x.made.map((r) => r.id))];
  const fitted = fitRuns(x.room, cabs, cabs.filter((c) => !x.on.includes(c.id)));
  const ok = await build(fitted, `Put ${x.on.length} ${x.on.length === 1 ? "cabinet" : "cabinets"} on ${ids.length === 1 ? `run ${ids[0]}` : "runs"}`, (b) => void relabel(b, cabs, fitted), cabs);
  if (ok && !only) await ui.notify(`${x.on.length} ${x.on.length === 1 ? "cabinet is" : "cabinets are"} on ${ids.length === 1 ? `run ${ids[0]}` : `runs ${ids.join(", ")}`} now.`);
  return ok;
}

/** Where each cabinet stood at the room's last look (its place, rounded), by its id: a cabinet new since then, or moved, that stands
 * against a wall with no run is put on one at once. Null until the first look at a document. @type {Map<number, string> | null} */
let stood = null;
// Fill already settles depth, labels and tops after the generator adds its ladder.
// Ignore intermediate document events until that command has finished.
let filling = false;
/** A cabinet's place as `stood` keeps it. @param {Cab} c */
const placeKey = (c) => [...c.world.translation, ...c.world.linear.flat(), ...c.min, ...c.max].map((v) => Math.round(v * 1e4)).join(",");

/** After a cabinet is made or moved against a wall with no run: its run is made, or the one it touches lengthened, as a step of
 * the room's own. Never on the first look at a document (the check offers a button), never after an undo (the person could not
 * get back past it), never inside an open group.
 * @param {Cab[]} previous @param {import("sawhorse").Solid[]} solids @returns {Promise<boolean>} whether the model was changed */
async function adoptNew(previous, solids) {
  const before = stood;
  stood = new Map(lastCabs.map((c) => [c.id, placeKey(c)]));
  if (!before || filling || groupId == null) return false;
  const fresh = new Set(lastCabs.filter((c) => before.get(c.id) !== placeKey(c)).map((c) => c.id));
  if (!fresh.size) return false;
  const doc = await model.document();
  if (doc.canRedo || doc.context != null) return false;
  const members = membership(room, lastCabs);
  const changed = [...members.byRun.values()].some((list) => list.some((m) => fresh.has(m.cab.id)));
  if (changed && !lastCabs.some((c) => fresh.has(c.id) && kindOf(c) !== "wall" && floorMoves(c, lastFrames).length)) {
    const next = fitRuns(room, lastCabs, previous);
    if (next !== room || topsStale(tops(room, lastCabs), solids.filter((x) => x.tag === TOPS_TAG))) {
      if (await build(next, "Fit runs and tops to the cabinets", (b) => void relabel(b, lastCabs, next), lastCabs)) return true;
    }
  }
  if (room.sketch) {
    // Sketch walls can collect a cabinet made beside an existing row or over an appliance.
    // A cabinet made apart at the edge of the drawing must stay loose.
    const adjacent = members.loose.filter((c) => fresh.has(c.id) && isPlain(c.world));
    const x = looseRuns(room, adjacent, fmtU);
    const next = fitRuns(x.room, lastCabs, previous);
    if (!x.made.length || !x.made.every((r) => room.runs.some((q) => q.id === r.id) || next.runs.some((q) => q.id === r.id && q.over != null))) return false;
    return build(next, "Extend the row", (b) => void relabel(b, lastCabs, next), lastCabs);
  }
  const done = await adoptLoose(fresh);
  if (done) stood = new Map((await cabinets()).map((c) => [c.id, placeKey(c)]));
  return done;
}

/** A tall cabinet on a base run goes on a tall run (tallrun.js): the base run stops at it, a tall run is lengthened or made under
 * it, and the labels follow, in one undo step. @param {number} id */
async function putOnTallRun(id) {
  const cabs = await cabinets();
  const x = toTallRun(room, cabs, id, fmtU, settings);
  if ("error" in x) return void (await ui.notify(x.error, { kind: "warning" }));
  const ok = await build(x.room, x.title, (b) => void relabel(b, cabs, x.room), cabs);
  if (ok) await ui.notify(x.said);
}

/** Split a base or tall run around the doors and walkways it crosses: the first piece keeps its letter. @param {string} id */
async function shortenRun(id) {
  const r = room.runs.find((x) => x.id === id);
  if (!r) return;
  // Everything the run may not pass: a door or walkway under a base or tall run, and a half wall standing in its strip.
  const doors = r.kind === "wall" ? [] : room.openings.filter((o) => o.wall === r.wall && o.kind !== "window").map((o) => /** @type {[number, number]} */ ([o.from - r.from, o.to - r.from]));
  const halves = halvesAcross(room, r).map((h) => /** @type {[number, number]} */ ([h.from - r.from, h.to - r.from]));
  // A piece under the shortest run is dropped, unless a cabinet stands on it (t is from the run's left end, a piece from the wall's).
  const { forward, length } = runEnds(room, r);
  const on = (membership(room, lastCabs).byRun.get(id) ?? []).map((m) => (forward ? [m.t0, m.t1] : [length - m.t1, length - m.t0]));
  const pieces = spansLeft(length, [...doors, ...halves]).filter(([a, b]) => b - a >= MIN_RUN - TOL || on.some(([t0, t1]) => t1 > a + TOL && t0 < b - TOL));
  /** @type {Run[]} */
  const runs = room.runs.filter((x) => x.id !== id);
  pieces.forEach(([a, b], k) => runs.push({ ...r, id: k === 0 ? r.id : nextRunId(runs), from: r.from + a, to: r.from + b }));
  const what = halves.length && doors.some(([a, b]) => b > TOL && a < r.to - r.from - TOL) ? "the door and the half wall" : halves.length ? "the half wall" : "the door";
  if (await build({ ...room, runs }, pieces.length > 1 ? `Split run ${id} at ${what}` : pieces.length ? `Shorten run ${id} to ${what}` : `Remove run ${id}: ${what} takes all of it`))
    await ui.notify(pieces.length > 1 ? `Run ${id} is split at ${what}: ${runs.slice(-pieces.length).map((x) => `run ${x.id} ${fmtU(x.to - x.from)}`).join(", ")}.` : pieces.length ? `Run ${id} stops at ${what}: ${fmtU(pieces[0][1] - pieces[0][0])} now.` : `Run ${id} is removed: ${what} took all of it.`);
}

// --- The panel ---------------------------------------------------------------------------

/** Which group of the panel is open. */
/** What the next stretch is: picked in the panel, kept while the line goes on. @type {PaintKind} */
let paintKind = "wall";
/** The kind the panel asked for when it started the tool (the rail's tools start with their own). @type {PaintKind | null} */
let askedKind = null;
/** The painter while it is the active tool, to redraw when the panel changes the kind. @type {import("sawhorse").Tool | null} */
let painter = null;
/** Whether the Pick tool is the active tool (its button is lit). */
let picking = false;
let open = /** @type {"room" | "runs" | "appliances" | "openings" | "cabinets" | "tops" | "lights" | null} */ ("room");
let editRun = "";
/** The block at the top of the panel that asks what to fill an empty run with (fillblock.js). */
const fill = createFill({ ask: (id, request, data) => plugin.ask(id, request, data), notify: (text, kind) => ui.notify(text, kind ? { kind } : undefined), fmt: fmtU, redraw: () => refresh(), metric, wall: () => settings.wall, after: settleRun, uppers: { can: (rm, run) => uppersOver(rm, rm.runs.filter((r) => r.id === run), settings.wall).length > 0, add: (run) => addUppers(room.runs.filter((r) => r.id === run)) } });
/** What the Walls control says, as the model has it (refresh reads it back): Full is the walls' tag shown, Low the tag hidden
 * with short stand-ins (lowwall.js) shown in their place, Hidden neither. @typedef {"full" | "low" | "hidden"} WallsMode
 * @type {WallsMode} */
let wallsMode = "full";
const WALLS_WORD = { full: "Full", low: "Low", hidden: "Hidden" };
let editOpening = "";
let editHalf = "";
let editWall = "";
/** The face "Fill wall 2 with a run" goes on: a room wall's number or a half wall's face ("h1a"), as the select holds it. */
let alongKey = "";
/** A face as the panel names it. @param {import("./room.js").Seg} g */
function faceLabel(g) {
  const h = halfOf(room, g.i);
  return `${h ? `${isLine(h.half) ? "Invisible wall" : "Half wall"} H${h.half.id}, side ${h.side}` : `Wall ${wallName(g.i)}`} · ${fmtU(g.len)}`;
}
/** The check's findings, as last shown (the fix buttons act on them). @type {import("./room.js").Finding[]} */
let findings = [];
/** The design tips for the room as last checked, when the Tips switch is on (else none): worked out with the check, never on a pointer move. @type {{ text: string, more: string }[]} */
let tipList = [];
/** @type {Cab[]} */
let lastCabs = [];
/** The base frames standing in the model, read with the cabinets: a cabinet's floor is one's top (room.js floorFor). @type {import("./room.js").FrameBox[]} */
let lastFrames = [];
/** What "Add to run" offers for the cabinets on no run: a button each, or a line saying why not. @type {{ offers: { cab: Cab, run: Run }[], none: Cab[] }} */
let adds = { offers: [], none: [] };
/** The loose cabinets "Add to run" is for: the selected ones, else the first five. @param {Cab[]} loose */
async function addCandidates(loose) {
  const sel = await model.selection();
  /** @type {Cab[]} */
  const picked = [];
  for (const it of sel) {
    const c = await cabinetOf(it, loose);
    if (c && !picked.includes(c)) picked.push(c);
  }
  return (picked.length ? picked : loose).slice(0, 5);
}

/** @param {string} id @param {string} label @param {string} summary @param {boolean} on */
const section = (id, label, summary, on) => ({ type: /** @type {const} */ ("section"), id, label, summary, value: on });
/** One short line of help; `why` (the reasons) is folded under "Why?". @param {string} text @param {string} [why] @param {string} [id] */
const help = (text, why, id) => ({ type: /** @type {const} */ ("note"), ...(id ? { id } : {}), text, ...(why ? { more: why } : {}), tone: /** @type {const} */ ("info") });
/** @param {string} id @param {string} label @param {number} value */
const length = (id, label, value) => ({ type: /** @type {const} */ ("number"), id, label, unit: /** @type {const} */ ("length"), value, min: 0 });

function roomSummary() {
  const n = wallCount(room.walls);
  const tag = room.sketch ? "Sketch · " : "";
  if (!n) return room.halves.length ? `${tag}${room.halves.length} half or invisible wall${room.halves.length === 1 ? "" : "s"}` : "Nothing drawn yet";
  const all = chainsOf(room.walls);
  const pts = all.flatMap((c) => c.pts);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return `${tag}${n} wall${n === 1 ? "" : "s"}${all.length > 1 ? `, ${all.length} pieces` : room.walls.closed ? "" : ", open"} · ${fmtU(Math.max(...xs) - Math.min(...xs))} × ${fmtU(Math.max(...ys) - Math.min(...ys))} · ${fmtU(room.walls.height)} high`;
}

/** The plan's picture, as last drawn, by what it shows (not drawn again when nothing changed). */
let planDrawn = { key: "", src: /** @type {string | null} */ (null) };
/** The panel's plan: the room from above, drawn as a picture; null with nothing drawn or no canvas. */
async function planSrc() {
  const plan = planPicture(room, 276, 360, fmt);
  if (!plan) return null;
  const key = JSON.stringify(plan);
  if (key !== planDrawn.key) planDrawn = { key, src: await drawPlan(plan) };
  return planDrawn.src;
}
/** @type {string | null} */
let planNow = null;

/** The one cabinet selected and what can go beside it, worked out once per redraw: null with none, two or a thing that is no cabinet
 * selected, or a room with no wall. @type {import("./besidepanel.js").Beside | null} */
let besideNow = null;
async function readBeside() {
  if (!faces(room).length) return null;
  const sel = await model.selection();
  if (!sel.length || sel.length > 8) return null;
  const ids = new Set();
  for (const it of sel) ids.add((await cabinetOf(it, lastCabs))?.id);
  const c = ids.size === 1 ? lastCabs.find((x) => ids.has(x.id)) : null;
  if (!c) return null;
  besideSelect(c.id);
  const kinds = besideKinds(room, lastCabs, c.id);
  return { id: c.id, name: c.name, tall: kindOf(c) === "tall", kinds, offers: besideOffers(room, lastCabs, c.id, kinds, fmtU, settings) };
}

let fitAvailable = false;
function body() {
  const { byRun, loose } = membership(room, lastCabs);
  /** @type {any[]} */
  const out = [];
  const errors = findings.filter((f) => f.tone === "error").length;
  const warnings = findings.filter((f) => f.tone === "warning").length;
  out.push({ type: "note", id: "status", text: roomStatus({ planned: hasPlan(), errors, warnings, placed: lastCabs.length - loose.length, runs: room.runs.length }), tone: errors ? "error" : "info" });
  out.unshift(...fill.fields(room, lastCabs, editRun));
  if (fitAvailable) out.push({ type: "button", id: "fitRuns", label: "Fit runs and tops to cabinets", primary: true });
  // A cabinet on no run: a button to put it on one, here where the eye lands (the Cabinets group may be shut).
  if (loose.length && !faces(room).length) out.push({ type: "note", id: "placeNoWall", text: NO_WALL_TO_PLACE, tone: "info" });
  else if (loose.length) {
    loose.slice(0, 3).forEach((c, k) => out.push({ type: "button", id: `placeIt_${c.id}`, label: placeLabel(bareName(c.name)), primary: k === 0 }));
    if (loose.length > 3) out.push({ type: "note", id: "placeMore", text: placeMore(loose.length - 3), tone: "info" });
  }
  out.push(...besideSection(besideNow));
  out.push({ type: "checkbox", id: "tips", label: "Tips", value: settings.tipsOn }, help("Tips from kitchen guidelines, woodwork standards and makers; Why? says who. Off: nothing changes.", undefined, "tipsNote"));
  if (planNow) out.push({ type: "image", id: "plan", src: planNow, alt: "The room from above: walls solid, half walls dotted, invisible walls dashed, runs filled", width: 276 });
  findings.slice(0, 12).forEach((f, k) => {
    out.push({ type: "note", id: `f${k}`, text: f.text, tone: f.tone });
    if (f.fill) out.push({ type: "button", id: `gap${k}`, label: `Fill the ${fmtU(f.fill.b - f.fill.a)}` });
    if (f.fix) out.push({ type: "button", id: `fix${k}`, label: f.fix.kind === "pack" ? `Close gaps in run ${f.fix.run}` : f.fix.kind === "shorten" ? (f.fix.half != null ? `Stop run ${f.fix.run} at half wall H${f.fix.half}` : `Stop run ${f.fix.run} at the ${f.fix.what ?? "door"}`) : f.fix.kind === "place" ? "Place it" : f.fix.kind === "change" ? `Change run ${f.fix.run}` : f.fix.kind === "lower" ? `Make H${f.fix.half} ${fmtU(f.fix.to ?? 0)} high` : f.fix.kind === "heights" ? "Set runs and top to the project's heights" : f.fix.kind === "close" ? "Close the room" : f.fix.kind === "tops" ? "Fit the countertops to the cabinets" : f.fix.kind === "run" ? `Make run ${f.fix.run} for them` : f.fix.kind === "runs" ? "Put them on runs" : f.fix.kind === "floor" ? (f.fix.what === "frame" ? "Put it on its base frame" : "Put it on the floor") : f.fix.kind === "depth" ? `Make run ${f.fix.run} ${fmtU(f.fix.to ?? 0)} deep` : f.fix.kind === "tall" ? tallButton(f.fix.what ?? "it") : "Label cabinets", primary: f.tone === "error" });
  });
  if (settings.tipsOn && hasPlan()) {
    out.push({ type: "note", id: "tipsHead", text: !tipList.length ? "Tips: none for this room." : tipList.length > MOST ? `Tips (first ${MOST} of ${tipList.length})` : "Tips", tone: "info" });
    tipList.slice(0, MOST).forEach((t, k) => out.push(help(t.text, t.more, `tip${k}`)));
  }

  out.push({ type: "checkbox", id: "snapOn", label: "Snap", value: settings.snapOn }, length("snapNear", "Catch within", settings.snapNear));
  if (hasPlan()) out.push({ type: "select", id: "walls", label: "Walls", value: wallsMode, options: Object.entries(WALLS_WORD).map(([value, label]) => ({ value, label })) });
  out.push(section("room", "1 · Room", roomSummary(), open === "room"));
  if (open === "room") {
    // The painter: one row of kinds, the one painting highlighted (Wall in a new room), its sizes under it.
    const lit = painter ? paintKind : hasPlan() ? null : "wall";
    out.push(...PAINT_KINDS.map(([k, label]) => ({ type: /** @type {const} */ ("button"), id: `paint_${k}`, label, primary: lit === k })));
    out.push({ type: /** @type {const} */ ("button"), id: "pick", label: "Pick", primary: picking });
    const k = paintKind;
    if (k === "wall") out.push(length("wallHeight", "Wall height", room.walls.height), length("thickness", "Wall thickness", room.walls.thickness));
    else if (k === "half") out.push(length("halfHeight", "Half wall height", settings.half.height), length("halfThickness", "Half wall thickness", settings.half.thickness));
    else if (isOpeningKind(k)) {
      if (k === "window") out.push(length("paintSill", "Sill above floor", settings.window.sill));
      out.push(length("paintHead", "Top above floor", settings[k].head));
    }
    out.push(
      help(
        painter ? "Click corners. Pick another kind as you go: the line carries on." : "Pick a kind, then click corners on the floor.",
        "Straight unless you hold Alt. A ring marks each end: the cursor is caught within 4 in. A door, window or walkway in line with a wall is a hole in it; started on a wall already drawn, click its two edges. A walkway with no wall in line is open floor. Half wall: a peninsula's spine, base runs on both faces under one top. An invisible wall has no thickness: the runs' backs meet on it.",
        "paintNote",
      ),
    );
    const walled = wallCount(room.walls) > 0;
    if (room.sketch) out.push({ type: "button", id: "raise", label: "Raise the walls", primary: hasPlan() && !painter });
    else if (hasPlan()) out.push({ type: "button", id: "unraise", label: "Back to the sketch" });
    if (walled && !room.walls.closed && !room.walls.more) out.push({ type: "button", id: "flip", label: "Room on the other side of the walls" });
    if (hasPlan()) out.push({ type: "button", id: "clearRoom", label: "Remove the room" });
    if (walled) {
      const walls = segs(room.walls);
      out.push({ type: "table", id: "wallTable", columns: ["Wall", "Length"], rows: walls.map((g) => [`${wallName(g.i)}`, fmtU(g.len)]), align: ["left", "right"] });
      out.push({ type: "select", id: "editWall", label: "Change wall", value: editWall, options: [{ value: "", label: "—" }, ...walls.map((g) => ({ value: `${g.i}`, label: `Wall ${wallName(g.i)} · ${fmtU(g.len)}` }))] });
      const g = walls.find((x) => `${x.i}` === editWall);
      if (g) {
        out.push(length("wallLength", "Length", g.len), { type: "button", id: "deleteWall", label: `Remove wall ${wallName(g.i)}` });
        if (room.walls.more && typeof g.i === "number" && !chainAt(room.walls, g.i).chain.closed) out.push({ type: "button", id: "flip", label: `Room on the other side of wall ${wallName(g.i)}` });
      }
    }
    if (room.halves.length) {
      out.push({ type: "select", id: "editHalf", label: "Change half wall", value: editHalf, options: [{ value: "", label: "—" }, ...room.halves.map((h) => ({ value: `${h.id}`, label: `H${h.id} · ${fmtU(Math.hypot(h.b[0] - h.a[0], h.b[1] - h.a[1]))}${isLine(h) ? " · invisible" : ""}` }))] });
      const h = room.halves.find((x) => `${x.id}` === editHalf);
      if (h) {
        const n = room.runs.filter((r) => halfOf(room, r.wall)?.half.id === h.id).length;
        out.push(length("halfEditLength", "Length", Math.hypot(h.b[0] - h.a[0], h.b[1] - h.a[1])), length("halfEditHeight", "Height", h.height), length("halfEditThickness", "Thickness", h.thickness), { type: "button", id: "deleteHalf", label: n ? `Remove H${h.id} and its ${n} run${n === 1 ? "" : "s"}` : `Remove H${h.id}` });
      }
    }
  }

  const runRows = room.runs.map((r) => {
    const list = byRun.get(r.id) ?? [];
    return [r.id, KIND_LABEL[r.kind], wallName(r.wall), fmtU(r.to - r.from), `${list.length}`, fmtU(runLeft(room, r, list))];
  });
  out.push(section("runs", "2 · Runs", room.runs.length ? room.runs.map((r) => `${r.id} ${fmtU(r.to - r.from)}`).join(" · ") : "None yet", open === "runs"));
  if (open === "runs") {
    const k = settings.runKind;
    out.push({ type: "select", id: "runKind", label: "New run", value: k, options: [{ value: "base", label: "Base" }, { value: "wall", label: "Uppers" }, { value: "tall", label: "Tall" }] });
    out.push(length("runDepth", "Depth of new runs", settings[k].depth), length("runHeight", "Cabinet height", settings[k].height));
    if (k === "wall") out.push(length("runBottom", "Bottom above floor", settings[k].bottom));
    const sides = faces(room);
    const along = sides.find((g) => `${g.i}` === alongKey) ?? sides[0];
    if (along) out.push({ type: "select", id: "alongKey", label: "Wall to fill", value: `${along.i}`, options: sides.map((g) => ({ value: `${g.i}`, label: faceLabel(g) })) }, { type: "button", id: "runAlong", label: `Fill ${faceLabel(along).split(" · ")[0].toLowerCase()} with a run` });
    out.push({ type: "button", id: "drawRun", label: "Draw a run", primary: hasPlan() && !room.runs.length, disabled: !hasPlan() });
    const free = uppersOver(room, room.runs, settings.wall);
    if (free.length) out.push({ type: "button", id: "addUppers", label: `Add uppers over the base runs (${free.map((r) => fmtU(r.to - r.from)).join(", ")})` });
    if (room.runs.length) {
      out.push({ type: "table", id: "runTable", columns: ["Run", "Kind", "Wall", "Length", "Cabs", "Left"], rows: runRows, align: ["left", "left", "right", "right", "right", "right"] });
      out.push({ type: "select", id: "editRun", label: "Change run", value: editRun, options: [{ value: "", label: "—" }, ...room.runs.map((r) => ({ value: r.id, label: `Run ${r.id}` }))] });
      const r = room.runs.find((x) => x.id === editRun);
      if (r) {
        out.push(length("runFrom", "Starts along the wall", r.from), length("runLength", "Length", r.to - r.from), length("runEditDepth", `Depth of run ${r.id}`, r.depth));
        if (uppersOver(room, [r], settings.wall).length) out.push({ type: "button", id: "addUppersOne", label: `Add uppers over run ${r.id}` });
        out.push({ type: "button", id: "deleteRun", label: `Remove run ${r.id} (its cabinets stay, off any run)` });
      }
    }
  }

  out.push(...applianceSection(room, open === "appliances", lastCabs, readHeights(proj)));

  out.push(section("openings", "3 · Doors and windows", room.openings.length ? room.openings.map((o) => `${KIND_LABEL[o.kind]} ${fmtU(o.to - o.from)}`).join(" · ") : "None yet", open === "openings"));
  if (open === "openings") {
    const k = settings.openKind;
    out.push({ type: "select", id: "openKind", label: "Kind", value: k, options: [{ value: "door", label: "Door" }, { value: "window", label: "Window" }, { value: "walkway", label: "Walkway" }] });
    if (k === "window") out.push(length("openSill", "Sill above floor", settings.window.sill));
    out.push(length("openHead", "Top above floor", settings[k].head));
    out.push({ type: "button", id: "drawOpening", label: `Mark a ${k}`, disabled: !wallCount(room.walls) });
    if (room.openings.length) {
      out.push({ type: "table", id: "openingTable", columns: ["#", "Kind", "Wall", "Width", "Height"], rows: room.openings.map((o) => [`${o.id}`, KIND_LABEL[o.kind], `${o.wall + 1}`, fmtU(o.to - o.from), o.kind === "window" ? `${fmtU(o.sill)} to ${fmtU(o.head)}` : fmtU(o.head)]), align: ["right", "left", "right", "right", "right"] });
      out.push({ type: "select", id: "editOpening", label: "Change", value: editOpening, options: [{ value: "", label: "—" }, ...room.openings.map((o) => ({ value: `${o.id}`, label: `${KIND_LABEL[o.kind]} ${o.id}` }))] });
      const o = room.openings.find((x) => `${x.id}` === editOpening);
      if (o) {
        out.push(length("openFrom", "Starts along the wall", o.from), length("openWidth", "Width", o.to - o.from));
        if (o.kind === "window") out.push(length("openEditSill", "Sill", o.sill));
        out.push(length("openEditHead", "Top", o.head), { type: "button", id: "deleteOpening", label: `Remove ${KIND_LABEL[o.kind].toLowerCase()} ${o.id}` });
      }
    }
  }

  const placed = [...byRun.values()].flat();
  out.push(section("cabinets", "4 · Cabinets", `${placed.length} placed${loose.length ? `, ${loose.length} not on a run` : ""}`, open === "cabinets"));
  if (open === "cabinets") {
    out.push({ type: "button", id: "place", label: "Place a cabinet", primary: room.runs.length > 0 && loose.length > 0, disabled: !faces(room).length });
    if (placed.length || loose.length)
      out.push({
        type: "table",
        id: "cabinetTable",
        columns: ["Label", "Cabinet", "Width", "Depth"],
        rows: [...placed.map((m) => [m.label, bareName(m.cab.name), fmtU(m.cab.max[0] - m.cab.min[0]), fmtU(m.cab.max[1] - m.cab.min[1])]), ...loose.map((c) => ["—", bareName(c.name), fmtU(c.max[0] - c.min[0]), fmtU(c.max[1] - c.min[1])])],
        align: ["left", "left", "right", "right"],
      });
    for (const o of adds.offers) out.push({ type: "button", id: `add_${o.cab.id}_${o.run.id}`, label: `Add ${bareName(o.cab.name)} to run ${o.run.id}` });
    for (const c of adds.none) if (room.runs.length) out.push({ type: "note", id: `addNone${c.id}`, text: noRoomLine(fmtU(c.max[0] - c.min[0]), bareName(c.name)), tone: "info" });
    if (placed.length) out.push({ type: "button", id: "relabel", label: "Label cabinets" });
    out.push({ type: "note", id: "nestNote", text: "The walls are not cut. Every cabinet is.", tone: "info" });
  }

  const slabs = topAreas(tops(room, lastCabs));
  const say = (/** @type {number} */ m2) => sayArea(m2, metric());
  out.push(section("tops", "5 · Countertops", slabs.lines.length ? say(slabs.total) : room.top.on ? "No base runs yet" : "Off", open === "tops"));
  if (open === "tops") {
    out.push({ type: "checkbox", id: "topOn", label: "Countertops on base runs", value: room.top.on });
    if (room.top.on) out.push(length("topThickness", "Top thickness", room.top.thickness), length("topOverhang", "Overhang past the fronts", room.top.overhang));
    if (slabs.lines.length) {
      out.push({ type: "table", id: "topTable", columns: ["Top", "Area"], rows: [...slabs.lines.map((l) => [l.name.replace(/^Top /, ""), say(l.area)]), ["Total", say(slabs.total)]], align: ["left", "right"] });
      out.push(help("A rough area for an estimate: cut-outs for a sink or cooktop are not taken off.", slabs.sum - slabs.total > 1e-6 ? `Where two tops overlap at a corner it counts once: the lines add to ${say(slabs.sum)}, the total is ${say(slabs.total)}.` : undefined, "areaNote"));
      const cost = topCost(slabs.total, finish);
      if (cost) out.push({ type: "note", id: "topCost", text: cost, tone: "info" });
    }
  }

  lightsBody(out, byRun);
  return out;
}

/** Section 6: the under-cabinet strips, planned (lights.js). @param {any[]} out @param {Map<string, import("./lights.js").Member[]>} byRun */
function lightsBody(out, byRun) {
  const strip = stripOf();
  const skip = lights.skip.split(/[\s,]+/).map((x) => x.trim().toUpperCase()).filter(Boolean);
  const p = planLights(room, byRun, { strip, driverAt: lights.driverAt, skip });
  const bad = p.lit.filter((l) => l.error).length;
  const summary = !p.lit.length ? "No uppers placed" : `${p.lit.length} length${p.lit.length === 1 ? "" : "s"} · ${p.lit.reduce((w, l) => w + (l.error ? 0 : l.watts), 0).toFixed(0)} W · ${p.drivers.length} driver${p.drivers.length === 1 ? "" : "s"}${bad || p.error ? " · fix" : ""}`;
  out.push(section("lights", "6 · Under-cabinet lights", summary, open === "lights"));
  if (open !== "lights") return;
  out.push({ type: "select", id: "lightStrip", label: "Strip", value: lights.strip, options: [...Object.entries(STRIPS).map(([k, x]) => ({ value: k, label: x.label })), { value: "other", label: "Other: type its numbers" }] });
  if (lights.strip === "other") {
    const o = lights.other;
    out.push(
      { type: "select", id: "lightVolts", label: "Volts", value: `${o.volts}`, options: [5, 12, 24].map((v) => ({ value: `${v}`, label: `${v} V` })) },
      { type: "number", id: "lightW", label: "Watts a metre", value: o.wPerM, unit: "none", min: 0 },
      length("lightCut", "Cut every", o.cutMm / 1000),
      length("lightWidth", "Strip width", o.widthMm / 1000),
      length("lightFeed", "One feed runs", o.feedM),
      length("lightReel", "Reel", o.reelM),
      { type: "checkbox", id: "lightData", label: "Addressable (data wire)", value: o.data },
    );
  }
  const labels = [...byRun.entries()].flatMap(([id, list]) => (typeof room.runs.find((r) => r.id === id)?.wall === "number" ? list.map((m) => m.label) : []));
  out.push({ type: "select", id: "driverAt", label: "Driver in", value: lights.driverAt, options: [{ value: "", label: "— pick a cabinet" }, ...labels.map((l) => ({ value: l, label: l }))] });
  out.push({ type: "text", id: "lightSkip", label: "Leave out", value: lights.skip, placeholder: "B5, C2" });
  if (p.error) out.push({ type: "note", id: "lightErr", text: p.error, tone: "error" });
  if (!p.lit.length) return;
  const wires = (/** @type {import("./lights.js").Lit} */ l) => (l.sections.some((x) => x.gauge) ? l.sections.map((x) => (x.gauge ? `${x.wire.toFixed(1)} m ${x.gauge.awg} AWG` : "—")).join(", ") : "—");
  out.push({
    type: "table",
    id: "lightTable",
    columns: ["Length", "Cabinets", "Strip", "Watts", "Feeds", "Wire"],
    rows: p.lit.map((l) => [l.id, `${l.labels[0]}${l.labels.length > 1 ? `–${l.labels[l.labels.length - 1]}` : ""}`, l.error ? "—" : fmtU(l.strip), l.error ? "—" : `${l.watts.toFixed(1)}`, l.error ? "refused" : `${l.sections.length}${l.parts > 1 ? ` on ${l.parts} drivers` : ""} · ${l.feedEnd === "both" ? "both ends" : `${l.feedEnd} end`}`, l.error ? "—" : wires(l)]),
    align: ["left", "left", "right", "right", "right", "left"],
  });
  p.lit.forEach((l, k) => {
    if (l.error) out.push({ type: "note", id: `lightE${k}`, text: l.error, tone: "error" });
    l.warnings.forEach((w, j) => out.push({ type: "note", id: `lightW${k}_${j}`, text: w, ...(/each on its own driver/.test(w) ? { more: TIED_WHY } : {}), tone: "warning" }));
  });
  if (p.drivers.length) out.push({ type: "note", id: "lightDrivers", text: `${p.drivers.length} × ${strip.volts} V ${p.driverWatts} W Class 2 driver${p.drivers.length > 1 ? "s" : ""}: ${p.drivers.map((d) => `${d.load.toFixed(1)} W (${Math.round((100 * d.load) / d.watts)}%)`).join(", ")}.${p.drivers.length > 1 ? ` Keep them apart: no wire joins two drivers' outputs${strip.data ? ", and each has its own controller" : ""}.` : ""}`, ...(p.drivers.length > 1 ? { more: TIED_WHY } : {}), tone: "info" });
  const gaps = [...new Map(p.lit.map((l) => [l.run, l])).values()].map((l) => `${l.run}: ${l.overCounter == null ? "" : `${fmtU(l.overCounter)} over the counter, `}${fmtU(l.underCeiling)} under the ceiling`);
  out.push({ type: "note", id: "lightGaps", text: gaps.join(" · "), tone: "info" });
  if (p.buy.length) out.push({ type: "table", id: "lightBuy", columns: ["Buy", "How much"], rows: p.buy.map((b) => [b.item, b.qty]), align: ["left", "right"] });
  out.push({ type: "note", id: "lightHow", text: "Put the power supply in a cabinet you can open, on a lighting circuit.", more: "Not a counter outlet. Use CL2-rated cable in the wall, out just under each cabinet at its feed end.", tone: "info" });
}

/** The cabinets as the room last saw them (refit.js): null until the first look at a document. @type {(import("./refit.js").Seen & { name: string | null }) | null} */
let seen = null;

/**
 * After a delete of a cabinet that stood on a run (refit.js says when), fit the room to the cabinets left as one step of its own:
 * the countertops as the cabinets stand now, and the labels by place. Nothing is done when both are right already.
 * @param {{ has(id: number): boolean }} ids every node in the model @returns {Promise<boolean>} whether the model was changed
 */
async function refitAfterDelete(ids) {
  const doc = await model.document();
  const { byRun, loose } = membership(room, lastCabs);
  const on = [...byRun.values()].flat();
  // A document of another name is another document: nothing was deleted from it.
  const before = seen && seen.name === doc.name ? seen : null;
  const now = { name: doc.name, all: lastCabs.map((c) => c.id), onRun: on.map((m) => m.cab.id) };
  seen = now;
  if (groupId == null) return false;
  if (!deletedFromRun(before, now.all, ids, { canRedo: doc.canRedo, inside: doc.context != null })) return false;
  const stale = topsStale(tops(room, lastCabs), (await model.solids()).filter((x) => x.tag === TOPS_TAG));
  // What `relabel` will rename: the step is made only when there is something to put right.
  const labels = on.filter((m) => labelled(m.label, m.cab.name) !== m.cab.name).length + loose.filter((c) => LABEL.test(c.name)).length;
  if (!stale && !labels) return false;
  if (!(await build(room, REFIT_TITLE, (b) => void relabel(b, lastCabs, room), lastCabs))) return false;
  await ui.notify(refitLine(stale, labels));
  return true;
}

/** @type {import("sawhorse").Panel | null} */
let panel = null;
let refreshing = Promise.resolve();
/** Read the model again and redraw the panel (one at a time, in order). */
function refresh() {
  refreshing = refreshing
    .then(async () => {
      await syncProject();
      await load();
      const previous = lastCabs;
      const look = await scan();
      ({ cabs: lastCabs, frames: lastFrames } = look);
      // A cabinet deleted from a run: the room fits itself to the ones left, and is read again as it then stands.
      if (await refitAfterDelete(look.ids)) ({ cabs: lastCabs, frames: lastFrames } = await scan());
      // A cabinet made or moved against a wall with no run: the room makes its run, and is read again as it then stands.
      let solids = await model.solids();
      if (await adoptNew(previous, solids)) {
        ({ cabs: lastCabs, frames: lastFrames } = await scan());
        solids = await model.solids();
      }
      fitAvailable = fitRuns(room, lastCabs) !== room;
      // As the model has it (an undo or the Tags pane may have changed it).
      const walls = solids.filter((x) => x.tag === WALLS_TAG);
      wallsMode = !walls.length || walls.some((x) => x.visible) ? "full" : solids.some((x) => x.tag === LOW_TAG && x.visible) ? "low" : "hidden";
      findings = [...sketchFindings(room, fmtU), ...check(room, lastCabs, fmtU, proj, lastFrames), ...applianceFindings(room, lastCabs, fmtU)];
      // A run with no cabinet on it says so, with the fill's button (not the run the block at the top is asking about already).
      const asking = fill.shown(room, lastCabs, editRun);
      for (const s of emptySpans(room, lastCabs)) if (s.run !== asking) findings.push({ tone: "info", text: emptyLine(s, fmtU), fill: s });
      // Tips are only a help: one that cannot be worked out must not stop the check from showing.
      tipList = [];
      if (settings.tipsOn)
        try {
          tipList = tips(room, lastCabs, fmtU, proj);
        } catch (e) {
          console.error("Room layout: the design tips could not be worked out:", e instanceof Error ? e.message : String(e));
        }
      // The tops in the model are as the cabinets stand when the room was last built: say so when they have moved since.
      if (groupId != null && topsStale(tops(room, lastCabs), solids.filter((x) => x.tag === TOPS_TAG))) findings.push({ tone: "info", text: "The countertops do not match the cabinets as they stand now.", fix: { kind: "tops" } });
      const loose = membership(room, lastCabs).loose.filter((c) => isPlain(c.node.transform));
      adds = { offers: [], none: [] };
      for (const c of await addCandidates(loose)) {
        const runs = room.runs.filter((r) => addSpot(room, r, c, lastCabs, lastFrames));
        if (runs.length) adds.offers.push(...runs.map((run) => ({ cab: c, run })));
        else adds.none.push(c);
      }
      fill.sync(room, lastCabs, editRun);
      besideNow = await readBeside();
      planNow = await planSrc();
      await panel?.setBody(body());
    })
    .catch((e) => console.error("Room layout: the panel could not be redrawn:", e instanceof Error ? `${e.message}\n${e.stack}` : String(e)));
  return refreshing;
}

/** @param {Room} next @param {string} title */
const rebuild = async (next, title) => {
  const ok = await build(next, title);
  await refresh();
  return ok;
};

/** Add the appliance beside the selected cabinet as one undo step, then change it in Appliances; a refusal shows under the buttons.
 * @param {"left" | "right"} side @param {boolean} [fit] sized to the gap beside it */
async function pressBeside(side, fit = false) {
  const x = besidePress(room, lastCabs, besideNow, side, (r, c, id, at, kind, width) => beside(r, c, id, at, kind, fmtU, settings, width), fit);
  if ("error" in x) return refresh();
  applianceState.edit = x.edit;
  if (await rebuild(x.room, x.title)) await ui.notify(x.said);
}

/** The Walls control: Full shows the walls' tag, Hidden hides it, Low hides it and builds the stand-ins (in the room's own build, one
 * undo step with the tag change). Full and Hidden of a room with no stand-ins change only the tag. @param {WallsMode} mode */
async function setWalls(mode) {
  if (mode === wallsMode) return;
  const title = `Walls: ${WALLS_WORD[mode]}`;
  const tag = (/** @type {import("sawhorse").Batch} */ b) => b.op({ op: "set_tag_visible", tag: WALLS_TAG, visible: mode === "full" });
  if (groupId != null && (mode === "low" || wallsMode === "low")) await build(room, title, tag, undefined, mode);
  else {
    const b = model.batch(title);
    tag(b);
    try {
      await b.commit();
    } catch (e) {
      await ui.notify(`Walls: ${e instanceof Error ? e.message : String(e)}`, { kind: "error" });
    }
  }
  await refresh();
}

/** A length the panel or the Pick tool asked for: rebuilt, or refused with why (one undo step each). @param {ReturnType<typeof lengthChange>} x */
const applyLength = (x) => ("error" in x ? ui.notify(x.error, { kind: "error" }) : rebuild(x.room, x.title));

panel = await ui.registerPanel({
  id: "room",
  body: body(),
  async onChange(id, values) {
    const v = values[id];
    if (id === "room" || id === "runs" || id === "appliances" || id === "openings" || id === "cabinets" || id === "tops" || id === "lights") {
      open = v ? id : null;
      return panel?.setBody(body());
    }
    if (id === "walls") return typeof v === "string" && v in WALLS_WORD ? setWalls(/** @type {WallsMode} */ (v)) : undefined;
    if (id === "tips") {
      settings.tipsOn = v === true;
      await saveSettings();
      return refresh();
    }
    const num = typeof v === "number" && Number.isFinite(v) ? v : null;
    if (id === "besideKind") {
      besidePick(besideNow, v);
      return panel?.setBody(body());
    }
    if (/^app[A-Z]/.test(id)) {
      const x = applianceChange(room, lastCabs, id, v, num);
      if (x.room) return rebuildAppliance(x.room, x.title ?? "Change appliance");
      if (x.error) await ui.notify(x.error, { kind: "error" });
      return panel?.setBody(body());
    }
    if (id.startsWith("light") || id === "driverAt") {
      if (id === "lightStrip" && typeof v === "string") lights.strip = v;
      else if (id === "lightVolts" && typeof v === "string") lights.other.volts = Number(v);
      else if (id === "lightW" && num != null && num >= 0) lights.other.wPerM = num;
      else if (id === "lightCut" && num != null && num >= 0) lights.other.cutMm = Math.round(num * 1e6) / 1e3;
      else if (id === "lightWidth" && num != null && num >= 0) lights.other.widthMm = Math.round(num * 1e6) / 1e3;
      else if (id === "lightFeed" && num != null && num >= 0) lights.other.feedM = num;
      else if (id === "lightReel" && num != null && num > 0) lights.other.reelM = num;
      else if (id === "lightData" && typeof v === "boolean") lights.other.data = v;
      else if (id === "driverAt" && typeof v === "string") lights.driverAt = v;
      else if (id === "lightSkip" && typeof v === "string") lights.skip = v;
      await saveLights();
      return panel?.setBody(body());
    }
    if (id === "wallHeight" && num && num > 0) {
      settings.wallHeight = num;
      await saveSettings();
      if (wallCount(room.walls)) return rebuild({ ...room, walls: { ...room.walls, height: num } }, "Wall height");
      room.walls.height = num;
    } else if (id === "thickness" && num && num > 0) {
      settings.thickness = num;
      await saveSettings();
      if (wallCount(room.walls)) return rebuild({ ...room, walls: { ...room.walls, thickness: num } }, "Wall thickness");
      room.walls.thickness = num;
    } else if ((id === "halfHeight" || id === "halfThickness") && num && num > 0) {
      settings.half[id === "halfHeight" ? "height" : "thickness"] = num;
      await saveSettings();
    } else if (id === "snapOn" && typeof v === "boolean") {
      settings.snapOn = v;
      await saveSettings();
    } else if (id === "snapNear" && num != null && num > 0) {
      settings.snapNear = num;
      await saveSettings();
    } else if (id === "alongKey" && typeof v === "string") alongKey = v;
    else if (id === "editWall" && typeof v === "string") editWall = v;
    else if (id === "wallLength" && num && num > 0) {
      const p = pickFrom(room, editWall, "");
      return p ? applyLength(lengthChange(room, p, num, fmtU)) : undefined;
    } else if (id === "editHalf" && typeof v === "string") editHalf = v;
    else if (id === "halfEditLength" && num != null && num > 0) {
      const p = pickFrom(room, "", editHalf);
      return p ? applyLength(lengthChange(room, p, num, fmtU)) : undefined;
    } else if ((id === "halfEditHeight" || id === "halfEditThickness") && num != null && (id === "halfEditThickness" ? num >= 0 : num > 0)) {
      const h = room.halves.find((x) => `${x.id}` === editHalf);
      if (!h) return;
      const next = { ...h, height: id === "halfEditHeight" ? num : h.height, thickness: id === "halfEditThickness" ? num : h.thickness };
      return rebuild({ ...room, halves: room.halves.map((x) => (x.id === h.id ? next : x)) }, `Change half wall H${h.id}`);
    } else if (id === "topOn" && typeof v === "boolean") return rebuild({ ...room, top: { ...room.top, on: v } }, v ? "Countertops on" : "Countertops off");
    else if ((id === "topThickness" || id === "topOverhang") && num != null && (id === "topOverhang" ? num >= 0 : num > 0)) return rebuild({ ...room, top: { ...room.top, [id === "topThickness" ? "thickness" : "overhang"]: num } }, id === "topThickness" ? "Top thickness" : "Top overhang");
    else if (id === "runKind" && typeof v === "string" && (v === "base" || v === "wall" || v === "tall")) {
      settings.runKind = v;
      await saveSettings();
    } else if ((id === "runDepth" || id === "runHeight" || id === "runBottom") && num != null && (id === "runBottom" ? num >= 0 : num > 0)) {
      const key = id === "runDepth" ? "depth" : id === "runHeight" ? "height" : "bottom";
      settings[settings.runKind][key] = num;
      await saveSettings();
    } else if (id === "openKind" && (v === "door" || v === "window" || v === "walkway")) {
      settings.openKind = v;
      await saveSettings();
    } else if ((id === "paintSill" || id === "paintHead") && num != null && isOpeningKind(paintKind)) {
      if (id === "paintSill") settings.window.sill = num;
      else settings[paintKind].head = num;
      await saveSettings();
    } else if ((id === "openSill" || id === "openHead") && num != null) {
      if (id === "openSill") settings.window.sill = num;
      else settings[settings.openKind].head = num;
      await saveSettings();
    } else if (id === "editRun" && typeof v === "string") editRun = v;
    else if (id === "editOpening" && typeof v === "string") editOpening = v;
    else if ((id === "runFrom" || id === "runLength" || id === "runEditDepth") && num != null) {
      const r = room.runs.find((x) => x.id === editRun);
      if (!r) return;
      const len = face(room, r.wall).len;
      let next = { ...r };
      if (id === "runFrom") next = { ...r, from: num, to: num + (r.to - r.from) };
      else if (id === "runLength") next = { ...r, to: r.from + num };
      else next = { ...r, depth: num };
      if (!(next.depth > 0)) return ui.notify(`Run ${r.id}'s depth must be more than 0.`, { kind: "error" });
      if (next.from < -TOL || next.to > len + TOL || next.to - next.from <= TOL) return ui.notify(`Run ${r.id} must stay on wall ${wallName(r.wall)} (${fmtU(len)} long).`, { kind: "error" });
      return rebuild({ ...room, runs: room.runs.map((x) => (x.id === r.id ? next : x)) }, `Change run ${r.id}`);
    } else if ((id === "openFrom" || id === "openWidth" || id === "openEditSill" || id === "openEditHead") && num != null) {
      const o = room.openings.find((x) => `${x.id}` === editOpening);
      if (!o) return;
      const len = seg(room.walls, o.wall).len;
      let next = { ...o };
      if (id === "openFrom") next = { ...o, from: num, to: num + (o.to - o.from) };
      else if (id === "openWidth") next = { ...o, to: o.from + num };
      else if (id === "openEditSill") next = { ...o, sill: num };
      else next = { ...o, head: num };
      if (next.from < -TOL || next.to > len + TOL || next.to - next.from <= TOL || next.head <= next.sill || next.head > room.walls.height + TOL) return ui.notify(`That ${o.kind} would not fit on wall ${o.wall + 1}.`, { kind: "error" });
      return rebuild({ ...room, openings: room.openings.map((x) => (x.id === o.id ? next : x)) }, `Change ${o.kind} ${o.id}`);
    }
    return panel?.setBody(body());
  },
  async onAction(id) {
    if (id === "fitRuns") {
      const cabs = await cabinets();
      const next = fitRuns(room, cabs);
      if (next !== room) await build(next, "Fit runs and tops to cabinets", (b) => void relabel(b, cabs, next), cabs);
      return refresh();
    }
    const fix = /^fix(\d+)$/.exec(id);
    if (fix) {
      const f = findings[Number(fix[1])]?.fix;
      if (f?.kind === "pack" && f.run) await packRun(f.run);
      else if (f?.kind === "shorten" && f.run) await shortenRun(f.run);
      else if (f?.kind === "relabel") await relabelAll();
      else if (f?.kind === "place" && f.cab != null) return placeCabinet(f.cab);
      else if (f?.kind === "change" && f.run) {
        open = "runs";
        editRun = f.run;
      }
      else if (f?.kind === "run" && f.wall != null && f.cabs) await makeRunFor(f.wall, f.cabs);
      else if (f?.kind === "runs") await adoptLoose();
      else if (f?.kind === "tops") await build(room, "Fit the countertops to the cabinets");
      else if (f?.kind === "floor" && f.cab != null) await putOnFloor(f.cab);
      else if (f?.kind === "tall" && f.cab != null) await putOnTallRun(f.cab);
      else if (f?.kind === "depth" && f.run && f.to) {
        const to = f.to;
        if (await rebuild({ ...room, runs: room.runs.map((r) => (r.id === f.run ? { ...r, depth: to } : r)) }, `Run ${f.run} depth`)) await ui.notify(`Run ${f.run} is ${fmtU(to)} deep now.`);
      }
      else if (f?.kind === "close") {
        const c = closeGap(room);
        if ("error" in c) await ui.notify(c.error, { kind: "error" });
        else await build(c.room, "Close the room");
      } else if (f?.kind === "heights") {
        const h = readHeights(proj);
        if (h) await build(snapRuns(room, h), "Set runs and top to the project's heights");
      } else if (f?.kind === "lower" && f.half != null && f.to) {
        const to = f.to;
        await build({ ...room, halves: room.halves.map((h) => (h.id === f.half ? { ...h, height: to } : h)) }, `Lower half wall H${f.half}`);
      }
      return refresh();
    }
    if (id.startsWith("paint_")) {
      const k = id.slice(6);
      if (!isPaintKind(k)) return;
      // While painting, only the kind changes: the line goes on.
      if (painter) {
        await setPaintKind(k);
        return panel?.setBody(body());
      }
      askedKind = k;
      return ui.activateTool(room.sketch || !hasPlan() ? "sketch" : "walls");
    }
    if (id === "raise" || id === "unraise") {
      const { sketch: _, ...rest } = room;
      await rebuild(id === "raise" ? rest : { ...rest, sketch: true }, id === "raise" ? "Raise the walls" : "Back to the sketch");
      return;
    }
    if (id === "drawRun") return ui.activateTool("run");
    if (id === "pick") return ui.activateTool("pick");
    if (id === "besideLeft" || id === "besideRight") return pressBeside(id === "besideLeft" ? "left" : "right");
    if (id === "besideFit_left" || id === "besideFit_right") return pressBeside(id === "besideFit_left" ? "left" : "right", true);
    if (id === "appPlace") return carryAppliance({ kind: applianceState.kind });
    if (id === "appMove") {
      const a = (room.appliances ?? []).find((x) => x.id === applianceState.edit);
      return a ? carryAppliance({ kind: a.kind, id: a.id }) : refresh();
    }
    if (/^app(Add|Add_\d+|Over|Remove)$/.test(id)) {
      const x = applianceAction(room, lastCabs, id, readHeights(proj));
      if (x.room) return rebuild(x.room, x.title ?? "Appliance");
      if (x.error) await ui.notify(x.error, { kind: "error" });
      return refresh();
    }
    if (id === "runAlong") {
      const sides = faces(room);
      const g = sides.find((x) => `${x.i}` === alongKey) ?? sides[0];
      if (!g) return;
      const k = settings.runKind;
      const { runs, why } = runsAlong(room, g.i, k, settings[k]);
      if (!runs.length) return ui.notify(`${faceLabel(g)}: ${why}`, { kind: "error" });
      editRun = "";
      if (runs.length === 1) fill.drawn(runs[0].id);
      if (await rebuild({ ...room, runs: [...room.runs, ...runs] }, `Run ${runs.map((r) => r.id).join(", ")}`)) await ui.notify(`Run ${runs.map((r) => `${r.id} ${fmtU(r.to - r.from)}`).join(", ")} on ${faceLabel(g).split(" · ")[0].toLowerCase()}. ${afterRun(runs.length > 1)}`);
      return;
    }
    if (id === "drawOpening") return ui.activateTool("opening");
    if (id === "addUppers" || id === "addUppersOne") return addUppers(id === "addUppers" ? room.runs : room.runs.filter((r) => r.id === editRun));
    if (id === "deleteHalf") {
      const h = room.halves.find((x) => `${x.id}` === editHalf);
      if (!h) return;
      editHalf = "";
      return rebuild({ ...room, halves: room.halves.filter((x) => x.id !== h.id), runs: room.runs.filter((r) => halfOf(room, r.wall)?.half.id !== h.id) }, `Remove half wall H${h.id}`);
    }
    if (id === "place") return ui.activateTool("place");
    if (id.startsWith("fillRun_")) {
      if (filling) return;
      filling = true;
      try {
        return await fill.press(id, room, await cabinets(), editRun, { frames: lastFrames, ladder: !!proj && typeof proj === "object" && /** @type {{ base?: unknown }} */ (proj).base === "frame" });
      } finally {
        filling = false;
      }
    }
    const gapOf = /^gap(\d+)$/.exec(id);
    if (gapOf) {
      // The same question as for an empty run, for this free space: it is asked at the top of the panel.
      const g = findings[Number(gapOf[1])]?.fill;
      // The whole of an empty run is asked for as a run just drawn is; free space on a run by where it is.
      editRun = "";
      if (g?.where) fill.gap(g.run, g.a, g.b, g.where);
      else if (g) fill.drawn(g.run);
      return refresh();
    }
    const placeIt = /^placeIt_(\d+)$/.exec(id);
    if (placeIt) return placeCabinet(Number(placeIt[1]));
    const add = /^add_(\d+)_([A-Z]{1,2})$/.exec(id);
    if (add) return addToRun(Number(add[1]), add[2]).then(refresh);
    if (id === "relabel") return relabelAll().then(refresh);
    if (id === "flip") {
      // With the walls in one piece there is nothing to pick: the piece turns. In several, the picked wall says which.
      const i = editWall === "" ? (room.walls.more ? -1 : 0) : Number(editWall);
      if (i < 0 || i >= wallCount(room.walls)) return void (await ui.notify(PICK_WALL, { kind: "warning" }));
      const what = room.walls.more ? `Room on the other side of wall ${wallName(i)}` : "Room on the other side of the walls";
      const goes = goesLine(room, i);
      if (goes && !(await ui.confirm({ title: `${what}?`, text: goes, ok: "Turn" }))) return;
      return rebuild(flipWalls(room, i), what);
    }
    if (id === "deleteWall") {
      const i = editWall === "" ? -1 : Number(editWall);
      if (i < 0 || i >= wallCount(room.walls)) return void (await ui.notify(PICK_WALL, { kind: "warning" }));
      const goes = goesLine(room, i, true);
      if (goes && !(await ui.confirm({ title: `Remove wall ${wallName(i)}?`, text: goes, ok: "Remove" }))) return;
      editWall = "";
      return rebuild(removeWall(room, i), `Remove wall ${wallName(i)}`);
    }
    if (id === "clearRoom") {
      if (!(await ui.confirm({ title: "Remove the room?", text: removeRoomLine(room), ok: "Remove" }))) return;
      return rebuild({ ...emptyRoom(metric()), walls: { ...emptyRoom(metric()).walls, thickness: room.walls.thickness, height: room.walls.height }, top: room.top }, "Remove the room");
    }
    if (id === "deleteRun") {
      const runs = room.runs.filter((r) => r.id !== editRun);
      const gone = editRun;
      editRun = "";
      return rebuild({ ...room, runs }, `Remove run ${gone}`);
    }
    if (id === "deleteOpening") {
      const openings = room.openings.filter((o) => `${o.id}` !== editOpening);
      editOpening = "";
      return rebuild({ ...room, openings }, "Remove an opening");
    }
  },
});

// --- Tools: shared ----------------------------------------------------------------------

/** A tool whose handlers say what went wrong in the status line instead of failing silently.
 * @param {import("sawhorse").ToolSpec} spec @returns {import("sawhorse").ToolSpec} */
function guarded(spec) {
  /** @param {((...a: any[]) => unknown) | undefined} f */
  const wrap = (f) =>
    f &&
    (async (/** @type {any[]} */ ...a) => {
      try {
        return await f(...a);
      } catch (e) {
        await ui.notify(`Something went wrong: ${e instanceof Error ? e.message : String(e)}`, { kind: "error" });
      }
    });
  return { ...spec, onActivate: wrap(spec.onActivate), onEvent: wrap(spec.onEvent), onValue: wrap(spec.onValue), onCancel: wrap(spec.onCancel) };
}

/** @type {import("sawhorse").Plane} */
const FLOOR = { origin: [0, 0, 0], normal: [0, 0, 1] };

/** Where the cursor is on the floor: the snap when it is on the floor, else (walls not shown) the foot of a wall the eye ray
 * meets first, else the eye ray down to the floor. @param {import("sawhorse").ToolEvent} e @returns {V2 | null} */
function floorPoint(e) {
  if (e.snap && Math.abs(e.snap.point[2]) < 1e-6) return [e.snap.point[0], e.snap.point[1]];
  if (wallsMode !== "full") {
    const w = wallUnderRay(room, e.ray, aimHeight(metric()));
    if (w) return w;
  }
  const { origin, dir } = e.ray;
  if (Math.abs(dir[2]) > 1e-9) {
    const t = -origin[2] / dir[2];
    if (t > 0) return [origin[0] + dir[0] * t, origin[1] + dir[1] * t];
  }
  // On a wall's face: straight down from the snap.
  return e.snap ? [e.snap.point[0], e.snap.point[1]] : null;
}
/** @param {V2} p @param {number} [z] @returns {V3} */
const v3 = (p, z = 0) => [p[0], p[1], z];
const lift = 2 * MARK;

/** A line on the floor along each wall face, worked out once per room: drawn while the walls are not, so there is a wall to aim at. @type {WeakMap<object, any[]>} */
const wallLineCache = new WeakMap();
function wallLines() {
  let c = wallLineCache.get(room);
  if (!c) {
    c = faceLines(room).map(([a, b]) => ({ kind: "segments", points: [v3(a, lift), v3(b, lift)], color: "muted", width: 2 }));
    wallLineCache.set(room, c);
  }
  return c;
}

/** The room's runs and openings, drawn and named, for a tool's picture; with the walls not shown, a line on the floor for each wall face. */
function roomPicture() {
  /** @type {any[]} */
  const overlay = wallsMode === "full" ? [] : [...wallLines()];
  /** @type {{ at: V3, text: string }[]} */
  const labels = [];
  for (const r of room.runs) {
    const z = r.kind === "wall" ? r.bottom : lift;
    const rect = runRect(room, r);
    overlay.push({ kind: "loop", points: rect.map((p) => v3(p, z)), color: "muted", width: 1 });
    const mid = at(face(room, r.wall), (r.from + r.to) / 2, r.depth / 2);
    labels.push({ at: v3(mid, z), text: `${r.id} · ${fmtU(r.to - r.from)}` });
  }
  return { overlay, labels };
}

const reach = () => 12 * IN;
/** How near a wall, an end or a neighbour catches: the panel's Catch within, 0 with Snap off. */
const near = () => nearOf(settings);
/** The grid a point rounds to: the room's step, none with Snap off. */
const grid = () => gridOf(settings);
/** How near a wall a click on it is: not a snap, so Snap off leaves it alone. */
const touch = () => (metric() ? 50 * 0.001 : 2 * IN);

// --- The pen: where a wall's corner goes ---------------------------------------------------

/** Where the eye ray meets the floor. The app's snaps are not used: in a sketch they are the corners of the marks, an
 * inch to one side of the line. @param {import("sawhorse").ToolEvent} e @returns {V2 | null} */
function rayFloor(e) {
  const { origin, dir } = e.ray;
  if (Math.abs(dir[2]) < 1e-9) return null;
  const t = -origin[2] / dir[2];
  return t > 0 ? [origin[0] + dir[0] * t, origin[1] + dir[1] * t] : null;
}
/** Every corner and end drawn, and every wall's face, worked out once per room. @type {WeakMap<object, { ends: V2[], faces: [V2, V2][] }>} */
const penCache = new WeakMap();
function penTargets() {
  let c = penCache.get(room);
  if (!c) {
    c = { ends: [...chainsOf(room.walls).flatMap((x) => x.pts), ...room.halves.flatMap((h) => [h.a, h.b])], faces: faces(room).map((g) => /** @type {[V2, V2]} */ ([g.a, g.b])) };
    penCache.set(room, c);
  }
  return c;
}
/** The pen's point for an event: straight from `from` (square to `prev`), caught by an end, lined up, on a face. Alt: any angle.
 * @param {import("sawhorse").ToolEvent} e @param {V2 | null} from @param {V2 | null} prev @param {V2[]} drawing corners of what is being drawn
 * @returns {import("./pen.js").Pen | null} */
function penAt(e, from, prev, drawing) {
  const p = rayFloor(e);
  if (!p) return null;
  const t = penTargets();
  return penPoint(p, { from, ends: drawing.length ? [...t.ends, ...drawing] : t.ends, faces: t.faces, prev, step: grid(), free: e.alt, catchEnd: metric() ? 0.1 : CATCH_END_IN * IN, catchLine: near() });
}
/** The overlay for the pen: a ring on every end it can catch, a larger one on the end it caught, a dashed line to the end a
 * corner lines up with. @param {import("./pen.js").Pen | null} pen @param {V2[]} drawing */
function penMarks(pen, drawing) {
  const r = metric() ? 0.04 : 1.5 * IN;
  /** @type {any[]} */
  const out = [...penTargets().ends, ...drawing].map((q) => ({ kind: "loop", points: ring(q, r).map((x) => v3(x, lift)), color: "muted", width: 1 }));
  if (pen?.end) out.push({ kind: "loop", points: ring(pen.end, 2 * r).map((x) => v3(x, lift)), color: "endpoint", width: 2.5 });
  if (pen?.guide) out.push({ kind: "segments", points: [v3(pen.guide, lift), v3(pen.p, lift)], color: "from-point", width: 1, dashed: true });
  return out;
}
/** The colour of a wall being drawn: red or green along the floor's axes, as the app's own line tool. @param {import("./pen.js").Pen | null} pen */
const penColor = (pen) => (pen?.dir && pen.how !== "free" ? (pen.dir[1] === 0 ? "axis-x" : pen.dir[0] === 0 ? "axis-y" : "accent") : "accent");
/** What the pen caught, for the status line. @param {import("./pen.js").Pen | null} pen */
const penSays = (pen) => (pen?.how === "end" ? "On an end. " : pen?.how === "lined" ? "Lined up. " : pen?.how === "face" ? "On a wall. " : "");
/** The direction of the last wall of a chain, for the next to keep square to it. @param {V2[]} pts @returns {V2 | null} */
const lastDir = (pts) => (pts.length >= 2 ? [pts[pts.length - 1][0] - pts[pts.length - 2][0], pts[pts.length - 1][1] - pts[pts.length - 2][1]] : null);

// --- Tools: Run and Opening (two clicks along a wall) ------------------------------------

/** @type {{ wall: WallKey, s: number } | null} */
let first = null;
/** @type {{ wall: WallKey, s: number } | null} */
let hover = null;
/** The last click was not near any wall: the status says so until the next move or click. */
let missed = false;

/** The span between the first click and the cursor on the first click's wall. @returns {[number, number] | null} */
function span() {
  if (!first || !hover || hover.wall !== first.wall) return null;
  return [Math.min(first.s, hover.s), Math.max(first.s, hover.s)];
}

/** Where the cursor is on a wall, snapped: any face for a run, a room wall for an opening.
 * @param {import("sawhorse").ToolEvent} e @param {string} [kind] the run's kind, none for an opening */
function onWall(e, kind) {
  const p = floorPoint(e);
  if (!p || !faces(room).length || (!kind && !wallCount(room.walls))) return null;
  const hit = nearestWall(room, p, reach(), !kind);
  if (!hit) return null;
  const wall = first ? first.wall : hit.wall;
  if (first && hit.wall !== first.wall) {
    // Past the wall's end: keep to the first click's wall.
    const g = face(room, wall);
    const s = Math.min(Math.max((p[0] - g.a[0]) * g.dir[0] + (p[1] - g.a[1]) * g.dir[1], 0), g.len);
    return { wall, s: snapOnWall(room, wall, s, grid(), near(), kind).s };
  }
  return { wall, s: snapOnWall(room, wall, hit.s, grid(), near(), kind).s };
}

/** A run being drawn, with the panel's sizes for its kind. @param {WallKey} wall @param {number} from @param {number} to @returns {Run} */
function draftRun(wall, from, to) {
  const k = settings.runKind;
  return { id: nextRunId(room.runs), wall, from, to, kind: k, depth: settings[k].depth, height: settings[k].height, bottom: k === "wall" ? settings[k].bottom : 0 };
}

/** @param {import("sawhorse").Tool} tool @param {"run" | "opening"} which */
async function showSpan(tool, which) {
  const pic = roomPicture();
  const sp = span();
  const kindName = which === "run" ? (settings.runKind === "wall" ? "uppers" : `${KIND_LABEL[settings.runKind].toLowerCase()} run`) : settings.openKind;
  if (hover) {
    const g = face(room, hover.wall);
    pic.overlay.push({ kind: "segments", points: [v3(g.a, lift), v3(g.b, lift)], color: "preview", width: 2 });
    pic.overlay.push({ kind: "segments", points: [v3(at(g, hover.s, -g.t), lift), v3(at(g, hover.s, which === "run" ? settings[settings.runKind].depth : 6 * IN), lift)], color: "accent", width: 2 });
  }
  if (sp && first) {
    const g = face(room, first.wall);
    if (which === "run") {
      const r = draftRun(first.wall, sp[0], sp[1]);
      const z = r.kind === "wall" ? r.bottom : lift;
      pic.overlay.push({ kind: "loop", points: runRect(room, r).map((p) => v3(p, z)), color: "accent", width: 2 });
    } else {
      const k = settings.openKind;
      const sill = k === "window" ? settings.window.sill : 0;
      const head = settings[k].head;
      const a = at(g, sp[0], 1 * MARK);
      const b = at(g, sp[1], 1 * MARK);
      pic.overlay.push({ kind: "loop", points: [v3(a, sill), v3(b, sill), v3(b, head), v3(a, head)], color: "accent", width: 2 });
    }
    pic.labels.push({ at: v3(at(g, (sp[0] + sp[1]) / 2, 3 * IN), lift), text: fmtU(sp[1] - sp[0]) });
  }
  await tool.setView({
    ...pic,
    busy: !!first,
    status: spanStatus({ walls: !(!faces(room).length || (which === "opening" && !wallCount(room.walls))), first: !!first, kindName, plural: kindName === "uppers", missed, reach: fmtU(reach()) }),
    value: sp ? fmt(sp[1] - sp[0]) : "",
    inference: { plane: FLOOR, grid: true },
  });
}

/** Select one cabinet and start the Place tool, which picks up the one selected. @param {number} id the cabinet's model id */
async function placeCabinet(id) {
  await model.select([{ kind: "instance", id }]);
  return ui.activateTool("place");
}

/** Add the run or opening from `a` to `b` on `wall`. @param {"run" | "opening"} which @param {WallKey} wall @param {number} a @param {number} b @param {number} keep where it was started */
async function addSpan(which, wall, a, b, keep) {
  if (b - a <= TOL) return;
  if (which === "run") {
    const h = halfOf(room, wall);
    if (h && settings.runKind === "wall") return ui.notify(`Uppers hang on a full wall, not on half wall H${h.half.id} (${fmtU(h.half.height)} high).`, { kind: "error" });
    const r = clearOfDoors(room, draftRun(wall, a, b), keep);
    if (!r) return ui.notify("Start the run past the door or walkway: base and tall runs stop at them.", { kind: "error" });
    const cut = r.to - r.from < b - a - TOL;
    // Re-measuring inside a run should fill that stretch, never stack two runs.
    const existing = room.runs.find((x) => x.wall === wall && x.kind === r.kind && x.from <= r.from + TOL && x.to >= r.to - TOL);
    if (existing) {
      const forward = runEnds(room, existing).forward;
      const start = forward ? r.from - existing.from : existing.to - r.to;
      const end = start + r.to - r.from;
      if (!spanFree(room, existing, await cabinets(), start, end))
        return ui.notify(`Run ${existing.id} already has cabinets or an appliance there. Measure the free space beside them.`, { kind: "warning" });
      editRun = "";
      if (start <= TOL && end >= existing.to - existing.from - TOL) fill.drawn(existing.id);
      else fill.gap(existing.id, start, end, "in the measured stretch");
      await refresh();
      await ui.notify(`Run ${existing.id} · ${fmtU(end - start)} free. Choose cabinets in Room.`);
      return;
    }
    editRun = "";
    fill.drawn(r.id);
    if (await rebuild({ ...room, runs: [...room.runs, r] }, `Run ${r.id}`)) await ui.notify(`Run ${r.id}: ${fmtU(r.to - r.from)} on wall ${wallName(wall)}${cut ? ", stopped at the door" : ""}. ${afterRun()}`);
    return;
  }
  const k = settings.openKind;
  if (typeof wall !== "number") return ui.notify("Click on a wall, not on open floor.", { kind: "error" });
  const hit = room.openings.find((o) => o.wall === wall && o.from < b - TOL && o.to > a + TOL);
  if (hit) return ui.notify(overlapLine(hit.kind, wallName(wall)), { kind: "error" });
  const head = Math.min(settings[k].head, room.walls.height);
  const sill = k === "window" ? settings.window.sill : 0;
  if (head <= sill) return ui.notify("Raise the top, or lower the sill.", { kind: "error" });
  const id = room.openings.reduce((m, o) => Math.max(m, o.id), 0) + 1;
  if (await rebuild({ ...room, openings: [...room.openings, { id, wall, from: a, to: b, kind: k, sill, head }] }, `Mark a ${k}`) && head < settings[k].head) await ui.notify(topSetLine(fmtU(head)));
}

/** @param {"run" | "opening"} which */
function spanTool(which) {
  return {
    id: which,
    onActivate: (/** @type {import("sawhorse").Tool} */ tool) => {
      first = null;
      hover = null;
      missed = false;
      return showSpan(tool, which);
    },
    onDeactivate: () => {
      first = null;
      hover = null;
      missed = false;
    },
    async onEvent(/** @type {import("sawhorse").ToolEvent} */ e, /** @type {import("sawhorse").Tool} */ tool) {
      if (e.type === "leave") {
        hover = null;
        return showSpan(tool, which);
      }
      hover = onWall(e, which === "run" ? settings.runKind : undefined);
      missed = e.type === "click" && !hover;
      if (e.type === "click" && hover) {
        if (!first) first = hover;
        else {
          const sp = span();
          const f = first;
          first = null;
          if (sp) await addSpan(which, f.wall, sp[0], sp[1], f.s);
        }
      }
      return showSpan(tool, which);
    },
    async onValue(/** @type {string} */ text, /** @type {import("sawhorse").Tool} */ tool) {
      if (!first) return ui.notify("Click on a wall where it starts, then type its length.", { kind: "warning" });
      const r = units.read(text);
      if (!r.ok || r.metres <= 0) return ui.notify(r.ok ? "It must be longer than zero." : r.error, { kind: "error" });
      const g = face(room, first.wall);
      const back = hover && hover.wall === first.wall && hover.s < first.s;
      const a = back ? Math.max(0, first.s - r.metres) : first.s;
      const b = back ? first.s : Math.min(g.len, first.s + r.metres);
      const f = first;
      first = null;
      if (b - a < r.metres - TOL) await ui.notify(onlyLeftLine(fmtU(b - a), wallName(f.wall), which === "run" ? "run" : settings.openKind), { kind: "warning" });
      await addSpan(which, f.wall, a, b, f.s);
      return showSpan(tool, which);
    },
    onCancel: (/** @type {import("sawhorse").Tool} */ tool) => {
      first = null;
      missed = false;
      return showSpan(tool, which);
    },
  };
}
await ui.registerTool(guarded(spanTool("run")));
await ui.registerTool(guarded(spanTool("opening")));

// --- Tool: the wall painter (Walls, Sketch, Half wall, Invisible wall) ---------------------

/** The corners clicked so far. @type {V2[]} */
let chain = [];
/** The kind of each stretch between them: `kinds[i]` runs from `chain[i]` to `chain[i + 1]`. @type {PaintKind[]} */
let kinds = [];
/** @type {V2 | null} */
let cursor = null;
/** What the pen did for the cursor. @type {import("./pen.js").Pen | null} */
let wallPen = null;
/** A door, window or walkway marked on a wall already drawn: the Opening tool's two clicks, inside the painter. */
const marking = spanTool("opening");

/** What the view keeps on screen: the last corners (a typed wall may end past the edge), or, with
 * no room yet, 12 ft of floor to draw one on. @returns {V3[]} */
const wallsInView = () => (chain.length ? chain.slice(-2).map((p) => v3(p)) : hasPlan() ? [] : [[0, 0, 0], [144 * IN, 144 * IN, 0]]);

/** A stretch drawn in the view as its kind is drawn in the sketch: a wall solid, a half wall dotted, an invisible wall
 * dashed, a door, window or walkway wide in the selection's colour. @param {V2} a @param {V2} b @param {PaintKind} k @param {string} color */
function stretch(a, b, k, color) {
  if (isOpeningKind(k)) return { kind: "segments", points: [v3(a, lift), v3(b, lift)], color: "preview", width: 5 };
  return { kind: "segments", points: [v3(a, lift), v3(b, lift)], color, width: k === "half" ? 3 : 2, dashed: k === "half" || k === "line" };
}
const KIND_NAME = Object.fromEntries(PAINT_KINDS);

/** @param {import("sawhorse").Tool} tool */
async function showWalls(tool) {
  const last = chain[chain.length - 1];
  const closing = cursor && chain.length >= 3 && Math.hypot(cursor[0] - chain[0][0], cursor[1] - chain[0][1]) <= TOL;
  const pic = roomPicture();
  const overlay = [...pic.overlay, ...penMarks(cursor ? wallPen : null, chain)];
  const labels = pic.labels;
  for (let i = 0; i < kinds.length; i++) {
    overlay.push(stretch(chain[i], chain[i + 1], kinds[i], closing ? "ok" : "accent"));
    if (isOpeningKind(kinds[i])) labels.push({ at: v3([(chain[i][0] + chain[i + 1][0]) / 2, (chain[i][1] + chain[i + 1][1]) / 2], lift), text: KIND_NAME[kinds[i]] });
  }
  if (last && cursor) {
    overlay.push(stretch(last, cursor, paintKind, closing ? "ok" : penColor(wallPen)));
    labels.push({ at: v3([(last[0] + cursor[0]) / 2, (last[1] + cursor[1]) / 2]), text: `${KIND_NAME[paintKind]} · ${fmtU(Math.hypot(cursor[0] - last[0], cursor[1] - last[1]))}` });
  }
  const what = KIND_NAME[paintKind];
  await tool.setView({
    overlay,
    labels,
    busy: chain.length > 0,
    status:
      (cursor ? penSays(wallPen) : "") +
      // Short: a status that wraps to two lines shrinks the view under the cursor.
      (!chain.length
        ? isOpeningKind(paintKind)
          ? `${what}: click its two edges on a wall, or start at an end.`
          : hasPlan()
            ? `${what}: click where it starts.`
            : "Click the room's first inside corner on the floor."
        : closing
          ? "Click to close the room."
          : `${what}: next corner, or type a length. Esc ends. Alt: any angle.`) +
      (cursor && wallPen ? sayAfter(penTail(wallPen.how, grid())) : ""),
    value: last && cursor ? fmt(Math.hypot(cursor[0] - last[0], cursor[1] - last[1])) : "",
    inference: { plane: FLOOR, grid: false },
    inView: wallsInView(),
  });
}

/** Whether what is painted into a new room is a sketch (the Sketch tool and the panel): a room already a sketch stays one. */
let drawingSketch = false;

/** Put what was painted in the room, with what is already there. @param {boolean} closed */
async function keepWalls(closed) {
  const pts = chain.slice();
  const ks = kinds.slice();
  chain = [];
  kinds = [];
  cursor = null;
  if (pts.length < 2) return;
  // Walls added to a raised room are raised; the first ones are a sketch when the Sketch tool or the panel draws them.
  const sketchy = hasPlan() ? !!room.sketch : drawingSketch;
  const { sketch: _, ...kept } = room;
  const start = wallCount(room.walls) ? room.walls : { ...room.walls, thickness: settings.thickness, height: settings.wallHeight };
  const strokes = ks.map((kind, i) => ({ kind, a: pts[i], b: pts[i + 1] }));
  const sizes = { door: { sill: 0, head: settings.door.head }, window: { sill: settings.window.sill, head: settings.window.head }, walkway: { sill: 0, head: settings.walkway.head } };
  const x = paintRoom({ ...kept, ...(sketchy ? { sketch: /** @type {const} */ (true) } : {}), walls: start }, strokes, { closed, half: settings.half, sizes });
  if ("error" in x) return ui.notify(x.error, { kind: "error" });
  if (!x.walls && !x.halves.length) return ui.notify("A walkway on its own is open floor: nothing to draw.", { kind: "info" });
  const n = wallCount(x.room.walls);
  const onlyHalves = !x.walls;
  const h = x.room.halves.find((y) => y.id === x.halves[0]);
  const halfName = h && isLine(h) ? "Invisible wall" : "Half wall";
  const title = onlyHalves ? `${halfName} H${x.halves.join(", H")}` : sketchy ? "Sketch the walls" : closed ? "Draw the room" : "Draw walls";
  if (!(await rebuild(x.room, title))) return;
  if (x.clamped !== null) await ui.notify(topSetLine(fmtU(x.clamped)));
  if (onlyHalves) await ui.notify(`${halfName} H${x.halves.join(", H")}. Draw a base run on each face for a peninsula; one top covers both.`);
  else await ui.notify(sketchy ? `${n} walls sketched. Check the lengths in the plan, add runs, then Raise the walls.` : `${n} walls drawn. Next: Run, along a wall.`);
}
/** @param {boolean} closed @param {import("sawhorse").Tool} tool */
async function finishWalls(closed, tool) {
  await keepWalls(closed);
  await showWalls(tool);
}

/** Whether a door, window or walkway starts on a wall already drawn, away from its ends: then it is marked on that wall.
 * @param {import("sawhorse").ToolEvent} e */
function onWallMiddle(e) {
  if (chain.length || !isOpeningKind(paintKind)) return false;
  if (first) return true;
  const p = rayFloor(e);
  const hit = p && nearestWall(room, p, touch(), true);
  if (!hit || typeof hit.wall !== "number") return false;
  const keep = metric() ? 0.1 : CATCH_END_IN * IN;
  return hit.s > keep && hit.s < seg(room.walls, hit.wall).len - keep;
}

/** Set the next stretch's kind from the panel: the line goes on, the view follows. @param {PaintKind} k */
async function setPaintKind(k) {
  paintKind = k;
  if (isOpeningKind(k)) settings.openKind = k;
  if (painter) await showWalls(painter);
}

/** The painter, under each of its rail names: Walls draws raised walls in a new room, the others a sketch; Half wall and
 * Invisible wall start on that kind. @param {"walls" | "sketch" | "half" | "line"} id @returns {import("sawhorse").ToolSpec} */
const wallsTool = (id) => ({
  id,
  onActivate: (tool) => {
    drawingSketch = id !== "walls";
    paintKind = askedKind ?? (id === "half" || id === "line" ? id : "wall");
    askedKind = null;
    if (isOpeningKind(paintKind)) settings.openKind = paintKind;
    painter = tool;
    chain = [];
    kinds = [];
    cursor = null;
    first = null;
    hover = null;
    void panel?.setBody(body());
    return showWalls(tool);
  },
  // Another tool picked: what was drawn stays.
  onDeactivate: () => {
    painter = null;
    first = null;
    void panel?.setBody(body());
    return keepWalls(false);
  },
  async onEvent(e, tool) {
    if (onWallMiddle(e)) return marking.onEvent(e, tool);
    if (e.type === "leave") {
      cursor = null;
      return showWalls(tool);
    }
    const pen = penAt(e, chain[chain.length - 1] ?? null, lastDir(chain), chain.slice(0, -1));
    if (!pen) return;
    const p = pen.p;
    cursor = p;
    wallPen = pen;
    if (e.type === "click") {
      if (chain.length >= 3 && Math.hypot(p[0] - chain[0][0], p[1] - chain[0][1]) <= TOL) {
        kinds.push(paintKind);
        chain.push(chain[0]);
        // The closing corner is the first: paintRoom is told the line is closed and leaves it out.
        return finishWalls(true, tool);
      }
      const last = chain[chain.length - 1];
      if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > TOL) {
        if (last) kinds.push(paintKind);
        chain.push(p);
      }
    } else if (e.type === "dblclick") return finishWalls(false, tool);
    return showWalls(tool);
  },
  async onValue(text, tool) {
    if (first) return marking.onValue?.(text, tool);
    const last = chain[chain.length - 1];
    if (!last) return ui.notify("Click the first corner, then type the length.", { kind: "warning" });
    const r = units.read(text);
    if (!r.ok || r.metres <= 0) return ui.notify(r.ok ? "It must be longer than zero." : r.error, { kind: "error" });
    // Toward the cursor, along the direction the pen kept it to.
    const dir = wallPen?.dir ?? (cursor ? [cursor[0] - last[0], cursor[1] - last[1]] : [1, 0]);
    const l = Math.hypot(dir[0], dir[1]) || 1;
    kinds.push(paintKind);
    chain.push([last[0] + (dir[0] / l) * r.metres, last[1] + (dir[1] / l) * r.metres]);
    return showWalls(tool);
  },
  onCancel: (tool) => {
    if (first) return marking.onCancel?.(tool);
    if (chain.length >= 2) return finishWalls(false, tool);
    chain = [];
    kinds = [];
    return showWalls(tool);
  },
});
await ui.registerTool(guarded(wallsTool("walls")));
await ui.registerTool(guarded(wallsTool("sketch")));
await ui.registerTool(guarded(wallsTool("half")));
await ui.registerTool(guarded(wallsTool("line")));

// --- Tool: Place -------------------------------------------------------------------------

/** The cabinet being placed, or a carried appliance's stand-in (`carryApp`). @type {import("./room.js").Cab | null} */
let carry = null;
/** The cabinets read when the carry was picked up, for the moves while `lastCabs` is empty. @type {Cab[]} */
let carryCabs = [];
/** Where it would go. `made`: over no run, so it starts one on its wall (or joins the run it touches). `refused`: the run under the
 * cursor does not take this kind of cabinet; `why` is the whole line. @type {{ run: Run, t: number, frame: import("./room.js").Frame, ok: boolean, why: string, made: boolean, refused?: boolean, caught?: import("./room.js").Caught } | null} */
let spot = null;

/** The top-level cabinet a picked thing is in. @param {import("sawhorse").SelectionItem | null | undefined} it @param {Cab[]} cabs */
async function cabinetOf(it, cabs) {
  if (!it) return null;
  /** @type {number | null} */
  let node = it.kind === "instance" || it.kind === "group" ? it.id : null;
  if (it.kind === "solid") node = (await model.solid(it.id))?.parent ?? null;
  else if (it.kind === "face") node = (await model.solid(it.solid))?.parent ?? null;
  if (node == null) return null;
  const nodes = new Map((await model.nodes()).map((n) => [n.id, n]));
  for (let n = nodes.get(node); n; n = n.parent == null ? undefined : nodes.get(n.parent)) {
    const c = cabs.find((x) => x.id === n?.id);
    if (c) return c;
  }
  return null;
}

/** The appliance Place carries in place of a cabinet (`carry` is then its stand-in): a new one of a kind, or the room's own being
 * moved. @type {import("./appliances.js").Carried | null} */
let carryApp = null;
/** The appliance Place picks up as it starts (a panel button asked for it). @type {import("./appliances.js").Carried | null} */
let askedApp = null;
/** The Place tool while it is the active tool. @type {import("sawhorse").Tool | null} */
let placer = null;

/** Carry an appliance with Place: a new one of a kind, or the room's own. @param {import("./appliances.js").Carried} what */
async function carryAppliance(what) {
  if (!faces(room).length) return void (await ui.notify(NO_WALL, { kind: "warning" }));
  if (placer) {
    carryApp = what;
    carry = standIn(room, what);
    spot = null;
    return showPlace(placer);
  }
  askedApp = what;
  return ui.activateTool("place");
}

/** The room's appliance a picked thing is part of (its solids are in the room's group, on the appliances' tag), or null.
 * @param {import("sawhorse").SelectionItem | null | undefined} it */
async function applianceOf(it) {
  if (!it || (it.kind !== "solid" && it.kind !== "face")) return null;
  const sd = await model.solid(it.kind === "solid" ? it.id : it.solid);
  if (!sd || sd.tag !== APPLIANCES_TAG) return null;
  const mid = /** @type {V2} */ ([(sd.min[0] + sd.max[0]) / 2, (sd.min[1] + sd.max[1]) / 2]);
  const dot2 = (/** @type {V2} */ a, /** @type {V2} */ b) => a[0] * b[0] + a[1] * b[1];
  for (const a of room.appliances ?? []) {
    const poly = applianceBox(room, a)?.space.poly;
    if (!poly) continue;
    // Inside the rectangle: between its two pairs of sides.
    const u = /** @type {V2} */ ([poly[1][0] - poly[0][0], poly[1][1] - poly[0][1]]);
    const v = /** @type {V2} */ ([poly[3][0] - poly[0][0], poly[3][1] - poly[0][1]]);
    const d = /** @type {V2} */ ([mid[0] - poly[0][0], mid[1] - poly[0][1]]);
    const x = dot2(d, u) / dot2(u, u);
    const y = dot2(d, v) / dot2(v, v);
    if (x >= -1e-6 && x <= 1 + 1e-6 && y >= -1e-6 && y <= 1 + 1e-6) return a;
  }
  return null;
}

/** Where the carried cabinet goes for the cursor at `p` (placespot.js: over a run, or against a wall it starts or lengthens a run).
 * An upper standing low hangs at the uppers' bottom (the project's, or the Runs group's). A carried appliance of the room's own is
 * not in its own way. @param {V2} p @param {import("./room.js").Cab} c @param {Cab[]} cabs */
const spotFor = (p, c, cabs) => placeSpotFor({ room: carryApp ? withoutCarried(room, carryApp) : room, frames: lastFrames, reach: reach(), grid: grid(), near: near(), hangAt: settings.wall.bottom }, p, c, cabs);
/** @param {import("sawhorse").Tool} tool */
async function showPlace(tool) {
  const pic = roomPicture();
  if (carry && spot) {
    const fp = footprint({ ...carry, world: spot.frame });
    pic.overlay.push({ kind: "loop", points: fp.corners.map((p) => v3(p, fp.z0 + lift)), color: spot.ok ? "ok" : "warning", width: 2 });
    pic.overlay.push({ kind: "loop", points: fp.corners.map((p) => v3(p, fp.z1)), color: spot.ok ? "ok" : "warning", width: 1, dashed: true });
    // The first edge is the front. A bolder line makes the turn visible even on a square cabinet.
    if (!spot.refused) pic.overlay.push({ kind: "segments", points: fp.corners.slice(0, 2).map((p) => v3(p, fp.z1)), color: spot.ok ? "ok" : "warning", width: 4 });
    const cx = fp.corners.reduce((s, p) => s + p[0], 0) / 4;
    const cy = fp.corners.reduce((s, p) => s + p[1], 0) / 4;
    if (!spot.refused) pic.labels.push({ at: [cx, cy, fp.z1], text: `${spot.run.id} · ${wallLabel(spot.run.wall)} · ${fmtU(spot.t)} from its left${spot.ok ? "" : ` · ${spot.why}`}` });
  }
  await tool.setView({
    ...pic,
    busy: !!carry,
    status: !faces(room).length ? NO_WALL : !carry ? "Click a cabinet or an appliance to place it." : spot ? (spot.ok ? `Click to put ${bareName(carry.name)} on run ${spot.run.id}.${sayAfter(caughtLine(spot.caught))}` : spot.refused ? `${spot.why} Move it over a ${KIND_WORD[kindOf(carry)]} run or against a wall.` : `${placeNo(bareName(carry.name), spot.why)}${sayAfter(caughtLine(spot.caught))}`) : carryApp ? `Move the ${carry.name.toLowerCase()} against a wall or beside a cabinet.${carryApp.id == null ? " Esc drops it." : " Esc leaves it where it is."}` : `Move ${bareName(carry.name)} over a run or against a wall. Esc leaves it where it is.`,
    inference: { plane: FLOOR, grid: false },
  });
}

/** @param {Room} next @param {string} title */
async function rebuildAppliance(next, title) {
  const plan = followUpper(room, next, lastCabs);
  if ("error" in plan) {
    await ui.notify(plan.error, { kind: "warning" });
    await refresh();
    return false;
  }
  if (!plan.moves.size) return rebuild(plan.room, title);
  const after = movedCabs(lastCabs, plan.moves);
  const ok = await build(plan.room, title, (b) => {
    for (const c of lastCabs) {
      const to = plan.moves.get(c.id);
      if (to) b.transform([{ node: c.id }], /** @type {import("sawhorse").Transform} */ (moveTo(IDENTITY, c.world, to)));
    }
    relabel(b, after, plan.room);
  }, after);
  await refresh();
  return ok;
}

/** Put the carried appliance where the spot says: one undo step with the run made or lengthened for it. @param {import("./appliances.js").Carried} what @param {NonNullable<typeof spot>} s */
async function dropAppliance(what, s) {
  const x = placeAppliance(room, await cabinets(), what, s.run, s.t);
  if ("error" in x) return void (await ui.notify(x.error, { kind: "warning" }));
  applianceState.edit = x.appliance.id;
  if (await rebuildAppliance(x.room, `${what.id == null ? "Add" : "Move"} ${x.appliance.name}`)) await ui.notify(`${x.appliance.name} is on run ${s.run.id}, wall ${wallName(s.run.wall)}.`);
}

/** @param {import("./room.js").Cab} c @param {NonNullable<typeof spot>} s */
async function drop(c, s) {
  const cabs = await cabinets();
  const me = cabs.find((x) => x.id === c.id);
  if (!me) return;
  const title = `Place ${bareName(c.name)} on run ${s.run.id}`;
  if (s.made) {
    // A run started or joined here: the room and the cabinet move in one undo step.
    const moves = new Map([[c.id, s.frame]]);
    const next = fitRuns(withRun(room, s.run), movedCabs(cabs, moves), cabs, s.run.id);
    const ok = await build(next, title, (b) => {
      b.transform([{ node: c.id }], /** @type {import("sawhorse").Transform} */ (moveTo(IDENTITY, me.world, s.frame)));
      relabel(b, movedCabs(cabs, moves), next);
    }, movedCabs(cabs, moves));
    if (ok) await ui.notify(`Run ${s.run.id}: ${fmtU(s.run.to - s.run.from)} on wall ${wallName(s.run.wall)}.`);
    await refresh();
    return;
  }
  await moveOnRuns(title, cabs, new Map([[c.id, s.frame]]));
  await refresh();
}

await ui.registerTool(guarded({
  id: "place",
  async onActivate(tool) {
    spot = null;
    carry = null;
    carryApp = null;
    placer = tool;
    // An appliance the panel asked for is the one to place.
    if (askedApp) {
      carryApp = askedApp;
      askedApp = null;
      carry = standIn(room, carryApp);
      if (!carry) carryApp = null;
      return showPlace(tool);
    }
    // A cabinet already selected is the one to place.
    const sel = await model.selection();
    if (sel.length === 1) {
      carryCabs = await cabinets();
      carry = await cabinetOf(sel[0], carryCabs);
    }
    return showPlace(tool);
  },
  onDeactivate: () => {
    carry = null;
    carryApp = null;
    placer = null;
    spot = null;
  },
  async onEvent(e, tool) {
    if (e.type === "leave") {
      spot = null;
      return showPlace(tool);
    }
    if (!carry) {
      if (e.type === "click") {
        const cabs = await cabinets();
        carryCabs = cabs;
        const it = e.picked?.entity ?? e.snap?.entity;
        carry = await cabinetOf(it, cabs);
        if (!carry) {
          // One of the room's appliances: it is carried as a cabinet is.
          const a = await applianceOf(it);
          if (a) {
            carryApp = { kind: a.kind, id: a.id };
            carry = standIn(room, carryApp);
          }
        }
        if (!carry) await ui.notify("Click a cabinet or an appliance, not a wall.", { kind: "warning" });
      }
      return showPlace(tool);
    }
    const p = floorPoint(e);
    // The cabinets as last read (refresh keeps them; carryCabs from the click that picked the carry): no model read per move.
    spot = p ? spotFor(p, carry, lastCabs.length ? lastCabs : carryCabs) : null;
    if (e.type === "click") {
      if (spot?.ok) {
        const c = carry;
        const s = spot;
        const app = carryApp;
        carry = null;
        carryApp = null;
        spot = null;
        if (app) await dropAppliance(app, s);
        else await drop(c, s);
      } else if (spot) await ui.notify(spot.refused ? spot.why : placeNo(bareName(carry.name), spot.why), { kind: "warning" });
    }
    return showPlace(tool);
  },
  onCancel: (tool) => {
    carry = null;
    carryApp = null;
    spot = null;
    return showPlace(tool);
  },
}));

// --- Right-click a face: the selected cabinet goes against it ----------------------------

/** The face a right-click landed on, as against.js reads it: a wall solid of the room (full or low), a cabinet's solid, or anything else.
 * @param {import("sawhorse").SurfaceHit | null | undefined} surface @param {Cab[]} cabs @returns {Promise<import("./against.js").Face | null>} */
async function faceOf(surface, cabs) {
  if (!surface || surface.at.kind !== "face") return null;
  const solid = await model.solid(surface.at.solid);
  const base = { normal: surface.frame.normal, point: surface.point };
  if (solid && groupId != null && solid.parent === groupId && (solid.tag === WALLS_TAG || solid.tag === LOW_TAG)) return { ...base, part: "wall" };
  const cab = await cabinetOf({ kind: "solid", id: surface.at.solid }, cabs);
  return cab ? { ...base, part: "cabinet", cab: cab.id } : { ...base, part: "other" };
}

await ui.registerCommand({
  id: "against-face",
  /** @param {import("sawhorse").ViewClick} [click] */
  run: async (click) => {
    try {
      const { cabs, frames } = await scan();
      const sel = click?.selection ?? [];
      const mine = sel.length === 1 ? await cabinetOf(sel[0], cabs) : null;
      const found = against(room, cabs, frames, mine?.id ?? null, mine ? await faceOf(click?.snap?.surface, cabs) : null, { reach: reach(), grid: grid(), near: near(), hangAt: settings.wall.bottom });
      if ("error" in found) return void (await ui.notify(found.error, { kind: "warning" }));
      await drop(found.cab, found.spot);
      await model.select([{ kind: "instance", id: found.cab.id }]);
    } catch (e) {
      await ui.notify(`Something went wrong: ${e instanceof Error ? e.message : String(e)}`, { kind: "error" });
    }
  },
});

// --- Tool: Pick a wall to change its length ------------------------------------------------

/** The wall under the cursor, as a face key, while the Pick tool is active. @type {import("./room.js").WallKey | null} */
let pickHover = null;

/** The status line, the picked wall's length in the value box (else the wall under the cursor's), and the picked wall drawn.
 * @param {import("sawhorse").Tool} tool */
async function showPick(tool) {
  const pic = roomPicture();
  const p = pickFrom(room, editWall, editHalf);
  if (p) for (const g of facesOf(room, p)) pic.overlay.push({ kind: "segments", points: [v3(g.a, lift), v3(g.b, lift)], color: "accent", width: 4 });
  const under = pickHover == null ? null : pickOf(room, pickHover);
  if (under) for (const g of facesOf(room, under)) pic.overlay.push({ kind: "segments", points: [v3(g.a, lift), v3(g.b, lift)], color: "preview", width: 3 });
  const len = p ? lengthOf(room, p) : under ? lengthOf(room, under) : null;
  await tool.setView({ ...pic, busy: p != null, status: pickStatus(room, p, pickHover), value: len == null ? "" : fmt(len) });
}

const pickTool = guarded({
  id: "pick",
  onActivate(tool) {
    picking = true;
    pickHover = null;
    void panel?.setBody(body());
    return showPick(tool);
  },
  onDeactivate() {
    picking = false;
    pickHover = null;
    void panel?.setBody(body());
  },
  async onEvent(e, tool) {
    if (e.type === "leave") {
      pickHover = null;
      return showPick(tool);
    }
    const p = rayFloor(e);
    pickHover = p ? wallUnder(room, p, reach()) : null;
    const hit = pickHover == null ? null : pickOf(room, pickHover);
    if (e.type === "click" && hit) {
      // The panel's own selects hold the pick: the same Change wall or Change half wall the panel would set.
      editWall = "wall" in hit ? `${hit.wall}` : "";
      editHalf = "half" in hit ? `${hit.half}` : "";
      open = "room";
      await panel?.setBody(body());
    }
    return showPick(tool);
  },
  async onValue(text, tool) {
    const p = pickFrom(room, editWall, editHalf);
    if (!p) return ui.notify("Click a wall first, then type its length.", { kind: "warning" });
    const r = units.read(text);
    if (!r.ok || r.metres <= 0) return ui.notify(r.ok ? "It must be longer than zero." : r.error, { kind: "error" });
    await applyLength(lengthChange(room, p, r.metres, fmtU));
    return showPick(tool);
  },
  onCancel(tool) {
    editWall = "";
    editHalf = "";
    void panel?.setBody(body());
    return showPick(tool);
  },
});
await ui.registerTool(pickTool);

// Measurements only. Match the live room group, even between a drop and the panel refresh.
await plugin.answer("openings", async (data, from) => {
  if (from.id !== "com.sawhorse3d.cabinet-generator" || groupId == null) return [];
  if (data && typeof data === "object" && "ids" in data && "delta" in data && "group" in data && data.group === groupId &&
      Array.isArray(data.ids) && data.ids.every(Number.isSafeInteger) && typeof data.delta === "number" && Number.isFinite(data.delta)) {
    return checkSlide(room, await cabinets(), data.ids, data.delta);
  }
  if (data !== groupId) return [];
  const { byRun } = membership(room, lastCabs);
  return (room.appliances ?? []).map((a) => {
    const list = byRun.get(a.run) ?? [];
    const left = a.at - a.clear.left;
    const right = a.at + a.width + a.clear.right;
    return {
      name: a.name, kind: a.kind, width: a.width, ...a.clear,
      uppers: room.runs.filter((r) => r.over === a.id).flatMap((r) => (byRun.get(r.id) ?? []).filter((m) => {
        const b = alongRun(room, r, m.cab);
        return Math.abs(b.z0 - a.bottom - a.height - a.clear.above) <= TOL && Math.abs(b.z1 - r.bottom - r.height) <= TOL;
      }).map((m) => m.cab.id)),
      before: list.find((m) => Math.abs(m.t1 - left) <= TOL)?.cab.id ?? null,
      after: list.find((m) => Math.abs(m.t0 - right) <= TOL)?.cab.id ?? null,
    };
  });
});

// --- Keeping up with the model -----------------------------------------------------------

let pending = /** @type {ReturnType<typeof setTimeout> | null} */ (null);
const later = () => {
  if (pending) clearTimeout(pending);
  pending = setTimeout(() => {
    pending = null;
    refresh();
  }, 150);
};
events.on("documentChanged", later);
events.on("selectionChanged", later);
events.on("documentOpened", () => {
  // Walls half drawn belong to the document that closed.
  chain = [];
  kinds = [];
  fill.reset();
  editRun = "";
  // And so do the cabinets last seen: nothing was deleted from this one, and none of its cabinets is new.
  seen = null;
  stood = null;
  later();
});
events.on("unitsChanged", later);

await refresh();

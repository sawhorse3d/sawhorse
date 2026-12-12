// @ts-check
// Cabinet generator: a frameless cabinet from its sizes, ready for a CNC router.
//
// The panel is laid out like a cabinet shop's order form: a starting point, a name, then
// numbered groups (size, layout, fronts, materials, construction, hardware, CNC, cuts), each
// saying in one line what is in it while closed.
//
// Two modes. With nothing of ours selected the panel holds the settings for a NEW cabinet,
// and Generate adds it beside the model. Select a cabinet this plugin made (a click, or a
// double-click into it) and the panel shows THAT cabinet's settings (kept in the document by
// its instance id); every change rebuilds it in place, one undo step each. New cabinet (or a
// click on empty space) goes back to a new cabinet.
//
// Every part is a named component on a plywood material with its grain set (doors, faces and
// sides as asked, the hidden parts free to turn), so the cut list nests it as sheet goods, and
// carries the hardware it takes (hinges on a door, runners on a drawer front, pins on a shelf)
// for the shopping list.
//
// Sizes are metres inside; the panel shows and reads them in the document's units.
import { events, model, plugin, storage, ui, units } from "sawhorse";
import { fitSections, hasBoxes, hasDoors as doorsIn, hasFaces, hasShelves as shelvesIn, MOST_SECTIONS, sectionsOf, sectionsText, takesShelves } from "./sections.js";
import { apronOn, apronPull, APRONS, SINK, sinkShown } from "./sinkbase.js";
import { applyPreset, backClearance, shopStepOf, shopStepStart, BAND, bandList, END_NOTCH, BINS, TRASH_KITS, binRoom, CONFIRMAT, CONFIRMAT_LAYOUT, doorThick, exactThickness, flatImportOp, frontZones, isMetric, issue, materialsFor, MATERIALS, phrase, plan, normalize, PRESETS, runnerLine, stockMaterial, summary } from "./cabinet.js";
import { BUDGET, describes, keep, keptFor, keptMetric, liveKeysOf, migrateDraft, pack, prune, stampOf, strangers, unpack, validFrame } from "./keep.js";
import { clearanceText, areaText, fitFromPicks, ladderRecord, liveLadders, partArea, pickOptions, testCut, TEST_TAG, TEST_TITLES, validLadderRecord } from "./testcuts.js";
import { apply, applyVector, BASE_LUMBER, boxesOf, cncLength, edgesOf, floorRow, freeName, ladderPicture, nextName, rigid, sawStripDefaults, compose, cutRows, IDENTITY, invert, lineUp, lumberDefaults, normalizeBase, placeNext, planBase, reach, rightOf, rowLayout, rowOf, TOUCH, translation, unturned } from "./row.js";
import { APPLIANCES, finishedLine, KCMA, openingStart, OTR, planCabinet, trimChecks, trimEnds } from "./trim.js";
import { blindOn } from "./blind.js";
import { fillerStart } from "./trimsizes.js";
import { followXform, offFloor, planFollow, standsOn } from "./follow.js";
import { fingerprint, ladderNote, ladderState } from "./ladderfit.js";
import { blindFixes, checksAround, cornerPlace, stripDefault } from "./blindrow.js";
import { deadCorner, deadSide } from "./deadcorner.js";
import { fillOffers } from "./filloffers.js";
import { writers } from "./unitsay.js";
import { withNext } from "./nextstep.js";
import { nextDraft } from "./nextdraft.js";
import { generateLabel, readLength, readPlace } from "./placing.js";
import { sheetNamed } from "./sheetname.js";
import { differences } from "./differ.js";
import { pullPatch } from "./pulls.js";
import { facingPatch, heightKind, heightsOf, inFinish, ladderFor, ladderStart, projectHeight, readProject, shopPatch, withoutKick } from "./project.js";
import { runUnder, solidBlocker, stripBox } from "./runfill.js";
import { frameOver, overFridgeSpace } from "./overfridge.js";
import { overRowOffer } from "./overrowplan.js";
import { planMake, runOffers } from "./runmake.js";
import { frontLines, obstaclesOf } from "./clearance.js";

const IN = 0.0254;
const MM = 0.001;

/** @typedef {import("./cabinet.js").Sizes} Sizes */
/** @typedef {import("sawhorse").Field} Field */

const metric = () => isMetric(units.system());

/** The project Project setup stored (docs/PROJECT-DEFAULTS.md), checked: the document's, else the app's; null when there is none.
 * Read again at each sync, as the app writes it, not the plugin. */
const projectNow = async () => readProject((await storage.document.get("project")) ?? (await storage.app.get("project")), metric());
let project = await projectNow();

/** The settings for a new cabinet (kept for next time). */
// The remembered draft, moved to the current clearance default once (keep.js migrateDraft).
const draftStamp = Number(await storage.app.get("sizesVersion")) || 0;
const migrated = migrateDraft(await storage.app.get("sizes"), draftStamp, metric());
let draft = migrated.draft;
if (migrated.changed) void storage.app.set("sizes", draft);
if (draftStamp < migrated.version) void storage.app.set("sizesVersion", migrated.version);
/** What the panel shows: the draft, or the selected cabinet's settings. */
let sizes = draft;
/** The cabinet being edited (its instance id), or null for a new one. */
let editing = /** @type {number | null} */ (null);
/** The entry the panel was filled from ("n12|40": its key and first part): when an Undo brings
 * back an earlier state of the same instance, this changes and the panel is filled again. */
let editingKey = /** @type {string | null} */ (null);
/** Whether the width was typed since the last Start from pick: a pick then keeps it. */
let typedWidth = false;
/** The Start from pick this cabinet's settings began as ("" for none yet, or for a cabinet that was selected): the select keeps showing it. */
let presetId = "";
/** The edited cabinet's settings as built (null when they were never kept), and its units. */
let kept = /** @type {Sizes | null} */ (null);
let keptUnits = false;
/** The row checks for the cabinet being edited (trim.js rowChecks), as of the last sync. @type {string[]} */
let aroundChecks = [];
/** The fixes for the blind-corner warnings among them (blindrow.js blindFixes), as of the last sync: one button each. @type {{ id: number, name: string, side: "left" | "right", width: number }[]} */
let aroundFixes = [];
/** The ends of the row the new cabinet goes against (the first and last cabinet of the anchor's row), as of the last sync. @type {{ left: Placed, right: Placed } | null} */
let rowEnds = null;
/** The filler strip tick as the user set it, or null: it follows the cabinet it goes round (blind at that end: on). */
let stripChoice = /** @type {boolean | null} */ (null);
/** Why the edited cabinet is not rebuilt as the panel changes (null: it is), and whether a
 * press of "replace" rebuilds it anyway. */
let why = /** @type {string | null} */ (null);
let replace = /** @type {string | null} */ (null);
/** The units the panel's settings are planned in: the edited cabinet's own, else the document's. */
const planMetric = () => (editing !== null ? keptUnits : metric());
/** The names of the cabinets in the model, so a new one gets a name of its own. */
let taken = /** @type {Set<string>} */ (new Set());
/** What the Room layout plugin's room holds, as of the last sync (nextstep.js): none, runs, or a room without runs. @type {import("./nextstep.js").NextState["room"]} */
let roomHolds = "none";

/** Whether a Room group is in the model and has run strips (the same strips fillFor reads); a read that fails counts as no runs. @param {Snapshot} snap @returns {Promise<import("./nextstep.js").NextState["room"]>} */
async function roomOf(snap) {
  const room = snap.nodes.find((n) => n.kind === "group" && n.parent == null && (n.name === "Room" || n.label === "Room"));
  if (!room) return "none";
  try {
    return (await model.solids()).some((x) => x.tag === "Room runs" && x.parent === room.id) ? "runs" : "bare";
  } catch {
    return "bare";
  }
}
/** Which group is open ("" for none). */
let view = /** @type {string} */ ((await storage.app.get("view")) ?? "");

/** The test the Test cuts group shows (kept for next time). @type {import("./testcuts.js").TestKind} */
let testKind = /** @type {import("./testcuts.js").TestKind} */ ("machine");
{
  const saved = await storage.app.get("testKind");
  if (saved === "machine" || saved === "ladders" || saved === "drawer" || saved === "door") testKind = saved;
}
/** The last joint ladders added to this model, as cut (kept in the document), while they are in it; or null. */
let ladderCut = /** @type {import("./testcuts.js").LadderRecord | null} */ (null);
/** The dado picked on each ladder: "1" to "5", "tight", "loose", or "" (not tried). */
let picks = /** @type {Record<string, string>} */ ({});
/** The Test cuts group's own fields: not settings of the cabinet. */
const TEST_FIELDS = ["testKind", "fit_dado", "fit_back", "fit_bottom"];
const LADDERS = "ladders";

/** @typedef {import("./row.js").Frame} Frame */

/** Each cabinet's settings (what differs from the baseline, keep.js), frame (where its own
 * origin is, in its component's coordinates) and the parts it was made with, by instance id
 * ("n12"), in the document. Old ids stay while there is room, so an undone update finds its
 * cabinet again; so do the earlier states of a cabinet rebuilt in place ("n12/40").
 * @typedef {import("./keep.js").Kept} Kept */
const CABINETS = "cabinets";
async function cabinets() {
  const all = await storage.document.get(CABINETS);
  return /** @type {Record<string, Kept>} */ (all && typeof all === "object" && !Array.isArray(all) ? all : {});
}
/** Each node's children (ids), by its id. @param {import("sawhorse").Node[]} nodes */
function childrenOf(nodes) {
  /** @type {Map<number, number[]>} */
  const kids = new Map();
  for (const n of nodes) if (n.parent != null) kids.set(n.parent, [...(kids.get(n.parent) ?? []), n.id]);
  return kids;
}
/** A cabinet's entry as kept: its settings in its own units, its frame, the parts it is made with.
 * @param {Sizes} s @param {boolean} m @param {Frame} frame @param {number[]} kids @returns {Kept} */
const entry = (s, m, frame, kids) => ({ ...pack(s, m), frame, ...stampOf(kids) });
/** Keep cabinets' entries, in one write. Rejects when the document's store is full even after
 * the entries for cabinets no longer in the model went: the caller says so, as a warning.
 * @param {[number, Kept][]} list */
async function remember(list) {
  const all = await cabinets();
  for (const [id, e] of list) keep(all, id, e);
  await storage.document.set(CABINETS, prune(all, liveKeysOf(all, await model.nodes()), BUDGET.cabinets));
}
/** Keep them, and say so if they cannot be kept (the cabinet is made either way). @param {string} name @param {[number, Kept][]} list */
async function rememberOrWarn(name, list) {
  try {
    await remember(list);
    return true;
  } catch (e) {
    await ui.notify(`${name} is made, but its settings could not be kept in the document (${e instanceof Error ? e.message : String(e)}): it will not be edited as a cabinet. Delete cabinets you no longer need, or save and reopen.`, { kind: "warning" });
    return false;
  }
}

/** A store record read from the document, or an empty one. @param {unknown} v */
const record = (v) => /** @type {Record<string, any>} */ (v && typeof v === "object" && !Array.isArray(v) ? v : {});

/**
 * Everything a sync reads, read once and together (the calls go out at once): the groups and
 * instances, the selection (each item as the node it starts from), the open context, and what
 * is kept in the document. A sync used to ask for the whole node list three times and the
 * store five times for each click.
 * @typedef {{ nodes: import("sawhorse").Node[], byId: Map<number, import("sawhorse").Node>, kids: Map<number, number[]>, copies: Map<number, number[]>, starts: (number | null)[], context: number | null, cabinets: Record<string, Kept>, bases: Record<string, any>, last: number | null, legacy: number | null, ladders: import("./testcuts.js").LadderRecord | null, project: import("./project.js").Project | null }} Snapshot
 * @returns {Promise<Snapshot>}
 */
async function snapshot() {
  const [nodes, sel, doc, cabs, bs, last, legacy, ladders, proj] = await Promise.all([
    model.nodes(),
    model.selection(),
    model.document(),
    storage.document.get(CABINETS),
    storage.document.get(BASES),
    storage.document.get(LAST),
    storage.document.get("cabinet"),
    storage.document.get(LADDERS),
    projectNow(),
  ]);
  // A solid or a face selected starts from the group or instance it is in.
  const starts = await Promise.all(
    sel.map(async (it) => {
      if (it.kind === "instance" || it.kind === "group") return it.id;
      if (it.kind === "solid") return (await model.solid(it.id))?.parent ?? null;
      if (it.kind === "face") return (await model.solid(it.solid))?.parent ?? null;
      return null;
    }),
  );
  /** The instances of each component definition. @type {Map<number, number[]>} */
  const copies = new Map();
  for (const n of nodes) if (n.kind === "instance" && n.definition != null) copies.set(n.definition, [...(copies.get(n.definition) ?? []), n.id]);
  return {
    nodes,
    byId: new Map(nodes.map((n) => [n.id, n])),
    kids: childrenOf(nodes),
    copies,
    starts,
    context: doc.context,
    cabinets: record(cabs),
    bases: record(bs),
    last: typeof last === "number" ? last : null,
    legacy: typeof legacy === "number" ? legacy : null,
    ladders: validLadderRecord(ladders),
    project: proj,
  };
}

/**
 * What is kept for an instance, if it is a cabinet of ours: its own entry (or, after an edit
 * in place was undone, the earlier one that describes its parts now), or, for a copy of a
 * cabinet (Move with Ctrl, copy and paste: another instance of its component), the
 * cabinet's. `owner` is the instance the entry is kept under.
 * @param {Snapshot} snap @param {import("sawhorse").Node} node
 * @returns {{ key: string, kept: Kept, owner: number } | null}
 */
function entryOf(snap, node) {
  if (node.kind !== "instance") return null;
  const own = keptFor(snap.cabinets, node.id, snap.kids.get(node.id) ?? []);
  if (own) return { ...own, owner: node.id };
  if (node.definition == null) return null;
  for (const other of snap.copies.get(node.definition) ?? []) {
    if (other === node.id) continue;
    const o = keptFor(snap.cabinets, other, snap.kids.get(other) ?? []);
    if (o) return { ...o, owner: other };
  }
  return null;
}

/** A cabinet of ours as the panel edits it: its node, its settings (null for a cabinet whose
 * settings were never kept), its frame, its own units, and the entry it was read from.
 * @typedef {{ node: import("sawhorse").Node, sizes: Sizes | null, frame: Frame, metric: boolean, key: string, owner: number, kept: Kept | null }} Focus */
/** @param {Snapshot} snap @param {import("sawhorse").Node} node @returns {Focus | null} */
function focusOf(snap, node) {
  const e = entryOf(snap, node);
  // A document from before settings were kept per cabinet names its one cabinet.
  if (!e) return node.kind === "instance" && node.id === snap.legacy ? { node, sizes: null, frame: IDENTITY, metric: metric(), key: "legacy", owner: node.id, kept: null } : null;
  const m = keptMetric(e.kept, metric());
  const s = unpack(e.kept, m);
  // A cabinet made before frames were kept was one assembly: its parts sit at its origin.
  return s ? { node, sizes: { ...s, name: node.name ?? s.name }, frame: validFrame(e.kept.frame) ?? IDENTITY, metric: m, key: `${e.key}|${e.kept.p ?? ""}`, owner: e.owner, kept: e.kept } : null;
}

/** The cabinet of ours the selection is in (or, with nothing selected, the one open for
 * editing), with its settings; null when the selection is anything else.
 * @param {Snapshot} [snap] @returns {Promise<Focus | null>} */
async function focused(snap) {
  const sn = snap ?? (await snapshot());
  const { byId, starts, context } = sn;
  /** @param {number | null | undefined} id */
  const climb = (id) => {
    for (let n = id == null ? undefined : byId.get(id); n; n = n.parent == null ? undefined : byId.get(n.parent)) {
      const f = focusOf(sn, n);
      if (f) return f;
    }
    return null;
  };
  /** @type {Focus | null} */
  let hit = null;
  for (const start of starts) {
    const f = climb(start);
    // Anything else in the selection, or two cabinets: not one cabinet to edit.
    if (!f || (hit && hit.node.id !== f.node.id)) return null;
    hit = f;
  }
  if (!starts.length) hit = climb(context);
  return hit;
}

/** A node's frame in the model: its parents' transforms, outermost first, then its own.
 * @param {Map<number, import("sawhorse").Node>} byId @param {number | null | undefined} id @returns {Frame} */
function worldOf(byId, id) {
  let m = IDENTITY;
  for (let n = id == null ? undefined : byId.get(id); n; n = n.parent == null ? undefined : byId.get(n.parent)) m = compose(/** @type {Frame} */ (n.transform), m);
  return m;
}

/** A cabinet of ours where it stands: its box and its own axes in the model (`world`), its
 * node, settings (in its own units, `metric`), kept frame, its parent's frame in the model,
 * and the entry it was read from.
 * @typedef {import("./row.js").Cab & { node: import("sawhorse").Node, sizes: Sizes, frame: Frame, parent: Frame, metric: boolean, owner: number, kept: Kept }} Placed */
/** The cabinets already read from a snapshot: one change or click asks for them several times over, and a snapshot never changes.
 * @type {WeakMap<Snapshot, Placed[]>} */
const placedIn = new WeakMap();
/** Every cabinet of ours in the model (copies too), and the nodes by id. The list is shared: copy it to change it. @param {Snapshot} [snap] */
async function placed(snap) {
  const sn = snap ?? (await snapshot());
  const { byId } = sn;
  const known = placedIn.get(sn);
  if (known) return { list: known, byId };
  /** @type {Placed[]} */
  const list = [];
  for (const node of sn.nodes) {
    const e = node.kind === "instance" ? focusOf(sn, node) : null;
    if (!e || !e.sizes || !e.kept) continue;
    // A frame that cannot be read (a damaged or hand-made document): its parts sit at its origin.
    const frame = e.frame;
    const parent = worldOf(byId, node.parent);
    const world = compose(compose(parent, /** @type {Frame} */ (node.transform)), frame);
    const s = e.sizes;
    list.push({ id: node.id, name: s.name, width: s.width, depth: s.depth, height: s.height, world, ends: trimEnds(s), node, sizes: s, frame, parent, metric: e.metric, owner: e.owner, kept: e.kept });
  }
  placedIn.set(sn, list);
  return { list, byId };
}

/** The transform op that moves a cabinet to stand at `world` (in its parent's axes, as ops take it). @param {Placed} c @param {Frame} world */
const moveTo = (c, world) => /** @type {import("sawhorse").Transform} */ (compose(compose(compose(invert(c.parent), world), invert(c.frame)), invert(/** @type {Frame} */ (c.node.transform))));
/** The transform op that slides a node by `v` (model axes). @param {Frame} parent @param {[number, number, number]} v */
const slide = (parent, v) => /** @type {import("sawhorse").Transform} */ (compose(compose(invert(parent), translation(v)), parent));

/** Where a new cabinet goes: against the last cabinet worked on, or apart. Kept for next time.
 * `deadRight` and `deadLeft`: at a dead corner, a filler strip on each row closing the corner (deadcorner.js).
 * @typedef {import("./row.js").Place | "deadRight" | "deadLeft" | "apart"} PlaceNew */
let place = /** @type {PlaceNew} */ ("right");
let filler = 0;
/** The depth of a cabinet over the room's refrigerator (kept for next time): 24 in to start, the owner's figure. */
let overDepth = 24 * IN;
/** A setting kept with the document, and in the app for the next new document: the document's own value, else the app's
 * (written to the document then), else nothing. Checked by the caller. @param {string} key @returns {Promise<unknown>} */
async function keptSetting(key) {
  const own = await storage.document.get(key);
  if (own !== undefined) return own;
  const app = await storage.app.get(key);
  if (app !== undefined) void storage.document.set(key, app);
  return app;
}
/** Write a setting to both stores. @param {string} key @param {unknown} value */
function keepSetting(key, value) {
  void storage.app.set(key, value);
  void storage.document.set(key, value);
}
/** Where the next cabinet goes, the corner filler and the depth over the fridge, as this document keeps them. */
async function loadPlacing() {
  place = /** @type {PlaceNew} */ (readPlace(await keptSetting("place")));
  filler = readLength(await keptSetting("filler"), fillerStart(metric()), true);
  overDepth = readLength(Number(await keptSetting("overDepth")), 24 * IN);
}
await loadPlacing();
/** The cabinet a new one goes against (the one edited, else the last made or edited), named. @type {{ id: number, name: string } | null} */
let anchor = null;
const LAST = "last";

/** The last update sent to each panel, as JSON: one saying nothing new is not sent (most syncs
 * change nothing a panel shows). Forgotten when the panel's body is replaced. */
const lastSent = new Map();
/** @param {import("sawhorse").Panel} p @param {Record<string, Record<string, unknown>>} fields */
async function send(p, fields) {
  const key = JSON.stringify(fields);
  if (lastSent.get(p.id) === key) return;
  lastSent.set(p.id, key);
  await p.update({ fields });
}

/** A drawer box of any kind (drawers, or the trash pull-out). */
const hasDrawers = () => hasFaces(sizes);
const isTrash = () => sizes.layout === "trash";
/** A bought trash pull-out (TRASH_KITS): no drawer box and no runners of ours. */
const isKit = () => isTrash() && sizes.trashUnit !== "built";
/** A drawer box built here, on Blum runners. */
const builtDrawers = () => hasBoxes(sizes) && !isKit();
const hasDoors = () => doorsIn(sizes);
const hasShelves = () => takesShelves(sizes);
const drawerHoles = () => sizes.drawerPull === "center" || sizes.drawerPull === "top";

/** The runner lengths of the chosen runner and catalogue, with Automatic first. */
const runnerOptions = () => [
  { value: "0", label: "Automatic: longest that fits" },
  ...runnerLine(sizes).lengths.map((r) => ({ value: String(r.nl), label: `${r.nl} mm${sizes.catalog === "us" ? ` (${Math.round(r.nl / 25.4)} in)` : ""} · ${r.part}` })),
];
/** Panel values into sizes: a select's value is text, and two selects stand for two settings. @param {Record<string, unknown>} values */
const read = (values) => {
  const v = { ...values };
  if (typeof v.runner === "string") v.runner = Number(v.runner) || 0;
  if (typeof v.bandCount === "string") v.bandCount = Number(v.bandCount) || 1;
  // Blum's boring distance is in millimetres whatever the document's units.
  if (typeof v.cupDistance === "string") v.cupDistance = Number(v.cupDistance) * MM;
  if (typeof v.confirmatLength === "string") v.confirmatLength = Number(v.confirmatLength) || 0;
  // Shop sizes: the box stands for the step (1/32 in, 1 mm), kept on the cabinet; off, none.
  if (typeof v.shopOn === "boolean") v.shopStep = v.shopOn ? shopStepOf(sizes) || shopStepStart(metric()) : 0;
  // One select stands for the dados and the fastener: blind dados, butt joints, dowels or Confirmat.
  if (v.joinery === "dado" || v.joinery === "butt") Object.assign(v, { dados: v.joinery === "dado", fastener: "none" });
  else if (v.joinery === "dowels" || v.joinery === "confirmat") Object.assign(v, { dados: false, fastener: v.joinery });
  if (v.backType === "groove" || v.backType === "butt") Object.assign(v, { back: true, backMount: v.backType });
  else if (v.backType === "none") v.back = false;
  for (const k of ["preset", "sheet", "view", "joinery", "backType", "shopOn", "place", "filler", "stripOn", ...TEST_FIELDS, ...SECTIONS.map((x) => x.id)]) delete v[k];
  return normalize({ ...sizes, .../** @type {Partial<Sizes>} */ (v) }, metric());
};

/** The project's sheets as a select: each by name and measured thickness, or "Typed by hand" (the
 * thicknesses under it are whatever is typed). Picking one sets the carcass and drawer face
 * thickness and the cabinet's `stock` together. @param {Sizes} s @returns {Field} */
function sheetField(s) {
  const sheets = project?.stocks ?? [];
  const at = sheets.findIndex((x) => x.name === s.stock && Math.abs(x.thickness - s.thickness) < 1e-9 && Math.abs(x.thickness - s.frontThickness) < 1e-9);
  return pick("sheet", "Sheet", at < 0 ? "typed" : String(at), [...sheets.map((x, i) => /** @type {[string, string]} */ ([String(i), `${x.name || "Carcass"} · ${exactThickness(x.thickness, metric())}`])), ["typed", "Typed by hand"]]);
}

/** The doors' and drawer faces' sheet as a select: "As the box", a project sheet (its thickness
 * and name for the doors and the faces), or "Typed by hand". @param {Sizes} s @returns {Field} */
function frontsField(s) {
  const sheets = project?.stocks ?? [];
  const same = (/** @type {number} */ a, /** @type {number} */ b) => Math.abs(a - b) < 1e-9;
  const box = !(s.doorThickness > 0) && !s.doorStock && same(s.frontThickness, s.thickness);
  const at = sheets.findIndex((x) => s.doorStock === x.name && same(x.thickness, doorThick(s)) && same(x.thickness, s.frontThickness) && s.doorThickness > 0);
  return pick("frontsSheet", "Fronts sheet", box ? "box" : at < 0 ? "typed" : String(at), [["box", "As the box"], ...sheets.map((x, i) => /** @type {[string, string]} */ ([String(i), `${x.name || "Carcass"} · ${exactThickness(x.thickness, metric())}`])), ["typed", "Typed by hand"]]);
}

/** @param {string} id @param {string} label @param {number} value */
const len = (id, label, value) => /** @type {Field} */ ({ type: "number", id, label, unit: "length", value, min: 0 });
/** @param {string} id @param {string} label @param {string} value @param {[string, string][]} options */
const pick = (id, label, value, options) => /** @type {Field} */ ({ type: "select", id, label, value, options: options.map(([v, l]) => ({ value: v, label: l })) });
/** The shelf type, and the slots' spacing when they are chosen. @param {import("./cabinet.js").Sizes} s @returns {Field[]} */
const shelfTypeFields = (s) => [
  pick("shelfType", "Shelf type", s.shelfType, [["adjustable", "Adjustable, on 5 mm pins"], ["fixed", "Fixed, in dados"], ["slots", "Slots: slide in from the front"]]),
  ...(s.shelfType === "slots"
    ? [len("slotStep", "Slot spacing", s.slotStep ?? 0), help("Dados open at the front, stopped at the back.", "A row of slots up each side, a shelf's thickness wide, cut at Dado depth. Any shelf goes in any slot. None is cut across a hinge plate or a joint. The spacing is a starting value: 2 in (50 mm).")]
    : []),
];
/** One short line of help under a field; `why` (the reasons, sources, standards) is folded under "Why?". @param {string} text @param {string} [why] */
const help = (text, why) => /** @type {Field} */ (why ? { type: "note", text, more: why, tone: "info" } : { type: "note", text, tone: "info" });
/** A small heading inside a group, in capitals so it reads apart from help. @param {string} text */
const heading = (text) => /** @type {Field} */ ({ type: "note", text: text.toUpperCase() });

const f = (/** @type {number} */ m) => units.format(m);
/** A length for a sentence that stands alone, with the document's unit (f has none: the fields carry it), and text of such lengths with the unit once after it. */
const { said, unit } = writers(units);
const stock = (/** @type {number} */ m) => exactThickness(m, metric()).replace(/ (in|mm)$/, "");
/** A length as the document writes it, but exact where its precision would round ("~ 24" for 23 31/32 in). */
const exact = (/** @type {number} */ m) => {
  const t = f(m);
  return t.startsWith("~ ") ? stock(m) : t;
};
/** A sheet's thickness exactly, with its unit: "23/32 in" (inch documents), "18 mm" (metric). */
const thick = (/** @type {number} */ m) => exactThickness(m, metric());
/** The same, with the document's unit: "23 31/32 in". */
const exactSaid = (/** @type {number} */ m) => unit(exact(m));

/** What the Joinery select says for each choice. */
const JOINERY = { dado: "Blind dados", butt: "Butt joints", dowels: "Dowels", confirmat: "Confirmat screws" };
/** Which Joinery choice the settings are. @param {Sizes} s @returns {keyof typeof JOINERY} */
const joineryOf = (s) => (s.dados ? "dado" : s.fastener === "none" ? "butt" : s.fastener);

/** A closed group's one line: its first three items, then "…" when there are more (items are joined by " · "). @param {string} text */
const capSummary = (text) => {
  const items = text.split(" · ");
  return items.length > 3 ? `${items.slice(0, 3).join(" · ")} · …` : text;
};

/** The panel's groups, in a cabinet shop's order. Each says what is in it while closed. */
const SECTIONS = [
  { id: "secSize", label: "1 · Size", applies: () => true, summary: () => `${unit(`${f(sizes.width)} × ${f(sizes.height)} × ${f(sizes.depth)}`)} · ${sizes.base === "toekick" ? `${said(sizes.toeKick)} toe kick` : "no toe kick"}` },
  {
    id: "secLayout",
    label: "2 · Layout",
    applies: () => true,
    summary: () => {
      const s = sizes;
      const shelves = s.shelves ? `${s.shelves} ${s.shelfType === "slots" ? "slotted" : s.shelfType === "adjustable" ? "adjustable" : "fixed"} ${s.shelves === 1 ? "shelf" : "shelves"}` : "no shelves";
      const drawers = `${s.drawers} ${s.drawers === 1 ? "drawer" : "drawers"}`;
      if (s.layout === "sections") return sectionsText(s);
      if (s.layout === "doors") return `Doors · ${shelves}`;
      if (s.layout === "shelves") return `Open · ${shelves}`;
      if (s.layout === "drawers") return `${drawers} · ${s.drawerFronts === "graduated" ? `${said(s.drawerFront)} top, rest equal` : "equal fronts"}`;
      if (s.layout === "mixed") return `${drawers} over a door · ${shelves}`;
      if (s.trashUnit !== "built") return `Trash · ${TRASH_KITS[s.trashUnit].label}`;
      return `Trash · ${s.trashBins === "one" ? "one bin" : s.trashBins === "side" ? "two side by side" : "two front to back"} · ${s.bin === "custom" ? "measured bins" : BINS[s.bin].label.replace("Rev-A-Shelf ", "")}`;
    },
  },
  {
    id: "secFronts",
    label: "3 · Fronts and pulls",
    applies: () => sizes.layout !== "shelves",
    summary: () => `${sizes.front === "overlay" ? "Full overlay" : "Inset"} · ${said(sizes.gap)} gaps${sizes.grainMatch ? " · grain-matched" : ""}${hasDoors() ? ` · hinged ${blindOn(sizes) ? (sizes.blind === "right" ? "left" : "right") : sizes.doors === "two" ? "both sides" : sizes.hingeSide}` : ""}`,
  },
  {
    id: "secMaterials",
    label: "4 · Materials",
    applies: () => true,
    summary: () => [`${thick(sizes.thickness)} carcass`, ...(hasDoors() && sizes.doorThickness > 0 ? [`${thick(sizes.doorThickness)} doors`] : []), ...(hasDrawers() ? [`${thick(sizes.frontThickness)} faces`, `${thick(sizes.drawerThickness)} boxes`] : []), `${thick(sizes.backThickness)} back`].join(" · "),
  },
  {
    id: "secBuild",
    label: "5 · Construction",
    applies: () => true,
    summary: () => [JOINERY[joineryOf(sizes)], ...(sizes.dados && sizes.dadoEnd === "through" ? ["through dados"] : []), ...(shelvesIn(sizes) && sizes.shelfType === "adjustable" && sizes.lineBoring === "full" ? ["full-height pins"] : []), !sizes.back ? "no back" : sizes.backMount === "groove" ? "back in a groove" : "back between the sides", sizes.top === "stretchers" ? "stretchers" : "full top", ...(sizes.nailers !== "none" ? ["nailers"] : [])].join(" · "),
  },
  {
    id: "secHardware",
    label: "6 · Hardware",
    applies: () => sizes.layout !== "shelves" || sizes.shelfType === "adjustable",
    summary: () => [sizes.hardware ? "Holes drilled" : "No hardware holes", ...(builtDrawers() ? [runnerLine(sizes).name] : []), ...(hasDoors() ? [sizes.hingeClose === "push" ? "Push to open · no pull" : "Blum CLIP top"] : [])].join(" · "),
  },
  { id: "secCnc", label: "7 · CNC", applies: () => true, summary: () => `${exactThickness(sizes.bit, metric())} bit · ${exactThickness(sizes.fit, metric())} joint clearance` },
  { id: "secCuts", label: "8 · Cuts and holes", applies: () => true, summary: () => "Every cut and hole, and how it is made" },
  { id: "secTests", label: "9 · Test cuts", applies: () => true, summary: () => `${TEST_TITLES[testKind]} · prove the setup before the real sheet` },
  { id: "secBand", label: "10 · Edge banding", applies: () => true, summary: () => bandSummary() },
  { id: "secTrim", label: "11 · Ends, fillers and openings", applies: () => true, summary: () => trimSummary() },
];

/** What the Ends, fillers and openings group says while closed. */
function trimSummary() {
  const s = sizes;
  /** @type {string[]} */
  const out = [];
  for (const [side, kind, w] of /** @type {const} */ ([["left", s.endLeft, s.fillerLeft], ["right", s.endRight, s.fillerRight]])) {
    if (kind === "panel") out.push(`${side} end panel`);
    else if (kind === "laminate") out.push(`${side} laminate ${exactThickness(s.endLaminate, metric())}`);
    else if (kind === "filler" || kind === "scribe") out.push(`${side} ${kind === "scribe" ? "scribe filler" : "filler"} ${said(w)}`);
  }
  for (const [side, kind, w] of /** @type {const} */ ([["left", s.openLeft, s.openLeftWidth], ["right", s.openRight, s.openRightWidth]])) if (kind !== "none") out.push(`${APPLIANCES[kind].short.toLowerCase()} ${side}${w > 0 ? ` ${said(w)}` : ""}`);
  if (blindOn(s)) out.push(`blind ${s.blind} ${said(s.blindWidth)}`);
  if (s.base === "toekick" && s.kickSkin !== "none") out.push("kick skin");
  if (apronOn(s)) out.push("farmhouse sink");
  else if (s.sinkWidth > 0 || s.sinkApron) out.push(s.sinkApron ? "farmhouse sink" : `${said(s.sinkWidth)} sink`);
  if (s.otr) out.push("over a microwave");
  if (!out.length) return "Nothing beside it: no end panels, fillers or openings";
  const text = out.join(" · ");
  return text[0].toUpperCase() + text.slice(1);
}

/** What the Edge banding group says while closed: off, or which parts take which band. */
function bandSummary() {
  const s = sizes;
  if (!s.band) return "Off · cut at the finished sizes, no edges banded";
  const list = bandList(s, planMetric());
  const mm = (/** @type {import("./cabinet.js").BandPick} */ p) => {
    const b = list[Number(p) - 1];
    return b ? thick(b.thickness) : "?";
  };
  const on = /** @type {[import("./cabinet.js").BandPick, string][]} */ ([
    [s.bandFronts, "fronts"],
    [s.bandCarcass, "carcass edges"],
    [s.bandShelves, "shelves"],
  ]).filter(([p]) => p !== "none");
  return on.length ? on.map(([p, w]) => `${w} ${mm(p)}`).join(" · ") : "On · no part picked";
}

/** The fields of the open group. @returns {Field[]} */
function details() {
  const s = sizes;
  /** @type {Field[]} */
  const out = [];
  if (view === "secSize") {
    out.push(len("width", "Width", s.width), len("height", "Height", s.height), len("depth", "Depth", s.depth));
    out.push(pick("base", "Toe kick", s.base, [["toekick", "Notched into the sides"], ["none", "None (on a separate base)"]]));
    if (s.base === "toekick") out.push(len("toeKick", "Kick height", s.toeKick), len("toeSetback", "Kick setback", s.toeSetback));
    out.push(help("Height includes the toe kick. Depth is the box, without the doors."));
    out.push({ type: "note", id: "finishedSize", text: finishedLine(s, exactSaid), tone: "info" });
    if (project?.base === "frame") out.push(help("Project: ladder base, no toe kicks."));
    if (project?.heights) out.push(help(`Project: counter ${said(project.heights.counter)}, uppers to ${said(heightsOf(project.heights, project.base, project.grid).upperTop)}.`));
  } else if (view === "secLayout") {
    out.push(pick("layout", "Style", s.layout, [["doors", "Doors and shelves"], ["drawers", "Drawers"], ["mixed", "Drawers over a door"], ["trash", "Trash pull-out"], ["shelves", "Open shelves"], ["sections", "Sections, each its own"]]));
    if (s.layout === "sections") out.push(...sectionFields(s));
    else if (hasShelves()) {
      out.push({ type: "number", id: "shelves", label: "Shelves", unit: "count", value: s.shelves, min: 0, max: 20 });
      if (s.shelves) out.push(...shelfTypeFields(s));
    }
    if (s.layout === "drawers" || s.layout === "mixed") out.push({ type: "number", id: "drawers", label: "Drawers", unit: "count", value: s.drawers, min: 0, max: 8 });
    if (s.layout === "drawers") out.push(pick("drawerFronts", "Drawer heights", s.drawerFronts, [["equal", "All equal"], ["graduated", "Short top drawer, rest equal"]]));
    if (s.layout === "mixed" || (s.layout === "drawers" && s.drawerFronts === "graduated")) out.push(len("drawerFront", s.layout === "mixed" ? "Drawer face height" : "Top face height", s.drawerFront));
    if (hasDoors() && blindOn(s)) out.push(help("Blind corner: one door, hinged away from the corner."));
    else if (hasDoors()) {
      out.push(pick("doors", "Doors", s.doors, [["auto", `Automatic: a pair over ${metric() ? "609.6 mm" : "24 in"}`], ["one", "Single"], ["two", "Double"]]));
      if (s.doors !== "two") out.push(pick("hingeSide", "Hinge side", s.hingeSide, [["left", "Left"], ["right", "Right"]]));
    }
    if (s.layout === "doors" && (s.top === "stretchers" || apronOn(s))) out.push(...sinkFields(s));
    if (isTrash()) out.push(pick("trashUnit", "Pull-out", s.trashUnit, [["built", "Built here · Blum runners"], ...Object.entries(TRASH_KITS).map(([k, x]) => /** @type {[string, string]} */ ([k, `${x.label} · bought, ${x.open.width} in inside`]))]));
    if (isKit()) {
      const k = TRASH_KITS[/** @type {keyof typeof TRASH_KITS} */ (s.trashUnit)];
      out.push(help(`Needs ${k.open.width} × ${k.open.depth} × ${k.open.height} in inside. One 50 qt bin; screws to the bottom, front on its brackets.`));
    } else if (isTrash()) {
      out.push(pick("trashBins", "Bins", s.trashBins, [["deep", "Two, front to back"], ["side", "Two, side by side"], ["one", "One"]]));
      out.push(pick("bin", "Bin", s.bin, [...Object.entries(BINS).map(([k, b]) => /** @type {[string, string]} */ ([k, b.label])), ["custom", "Other: measure it"]]));
      if (s.bin === "custom") {
        out.push(len("binWidth", "Cutout, side to side", s.binWidth), len("binLength", "Cutout, front to back", s.binLength), len("binHeight", "Frame height", s.binHeight));
        const room = binRoom(s, metric());
        out.push(help("Measure the bin just under its rim for the cutout.", `Measure the rim's height with the bin standing on the floor for the frame.${room ? ` This cabinet takes cutouts up to ${unit(`${f(room.across)} × ${f(room.deep)}`)}.` : ""}`));
      } else {
        const b = BINS[s.bin];
        out.push(help("Each bin hangs by its rim in a cutout.", `The cutout is sized from Rev-A-Shelf's drawing (${b.cut[0]} × ${b.cut[1]} in minimum opening), its bottom 1/4 in off the tray floor. Other brands differ: pick Other and measure.`));
      }
      out.push(len("trayHeight", "Tray side height", s.trayHeight));
    }
  } else if (view === "secFronts") {
    out.push(pick("front", "Mounting", s.front, [["overlay", "Full overlay"], ["inset", "Inset"]]), len("gap", "Reveal gap", s.gap));
    out.push(help(s.front === "overlay" ? "Gap between fronts; half of it at the cabinet's edges." : "Gap all round each front, inside the opening."));
    out.push({ type: "checkbox", id: "grainMatch", label: "Grain-matched fronts", value: s.grainMatch });
    out.push(
      s.grainMatch
        ? help(
            "Fronts are cut from one panel, so the grain runs on between them.",
            "Cut from one panel in the order they stand, a kerf apart: the grain runs on from front to front, jumping only by the gap the router leaves between them (Nesting's Kerf; the reveal gap is a separate number). Needs one column of fronts, the grain one way (Materials › Grain) and one thickness. Vertical grain is cut end to end, grain across side by side. A stack longer than the sheet is reported in Nesting, never split.",
          )
        : help("Off: each front is nested on its own."),
    );
    if (hasDoors()) {
      out.push(heading("Door pull"));
      if (s.hingeClose === "push") out.push(help("Handleless · Push to open is selected in Hardware."));
      else out.push(pick("doorPull", "Pull", s.doorPull, [["vertical", "Vertical"], ["horizontal", "Horizontal"], ["none", "None"]]));
      if (s.hingeClose !== "push" && s.doorPull !== "none") {
        const several = sectionsOf(s).filter((x) => x.inside !== "drawers" && x.front === "door").length > 1;
        if (several) out.push(help("The top door is pulled at its bottom, the ones under it at their tops."));
        else out.push(pick("doorPullFrom", "Measure from", s.doorPullFrom, [["top", "Top (base cabinets)"], ["bottom", "Bottom (wall cabinets)"]]));
        out.push(len("doorPullEnd", several ? "From that end" : s.doorPullFrom === "top" ? "From the top" : "From the bottom", s.doorPullEnd), len("doorPullEdge", "From the edge", s.doorPullEdge), len("doorPullSpacing", "Hole spacing", s.doorPullSpacing));
        out.push(help("To the nearer hole, on the edge away from the hinges. Spacing is centre to centre."));
      }
    }
    if (hasDrawers()) {
      out.push(heading("Drawer pull"));
      out.push(pick("drawerPull", "Pull", s.drawerPull, [["center", "Centred"], ["top", "Near the top"], ["notch", "Finger notch"], ["none", "None"]]));
      if (s.drawerPull === "notch") out.push(len("notchWidth", "Notch width", s.notchWidth), len("notchDepth", "Notch depth", s.notchDepth));
      else if (drawerHoles()) {
        if (s.drawerPull === "top") out.push(len("drawerPullFromTop", "From the top", s.drawerPullFromTop));
        out.push(len("pullSpacing", "Hole spacing", s.pullSpacing));
        out.push(len("drawerTwoAt", "Two pulls from (0: never)", s.drawerTwoAt));
      }
    }
    if ((hasDoors() && s.hingeClose !== "push" && s.doorPull !== "none") || (hasDrawers() && drawerHoles())) {
      out.push(len("pullHole", "Pull hole", s.pullHole));
      if (!s.hardware) out.push(help("Pull holes are drilled when Drill hinge, runner and pull holes (6 · Hardware) is on."));
    }
  } else if (view === "secMaterials") {
    if (project?.stocks.length) out.push(sheetField(s));
    out.push(len("thickness", hasDoors() ? "Carcass, doors" : "Carcass", s.thickness));
    if (hasDoors()) out.push(/** @type {Field} */ ({ type: "number", id: "doorThickness", label: "Doors (0: as the box)", unit: "length", min: 0, ...(s.doorThickness > 0 ? { value: s.doorThickness } : {}) }));
    if (hasDrawers()) out.push(len("frontThickness", "Drawer faces", s.frontThickness));
      if (builtDrawers()) out.push(len("drawerThickness", "Drawer boxes", s.drawerThickness));
    out.push(len("backThickness", hasDrawers() ? "Back, bottoms" : "Back", s.backThickness));
    if (project?.stocks.length && (hasDoors() || hasDrawers())) out.push(frontsField(s));
    out.push(help("Measure each sheet: every joint is cut to it.", `"3/4" plywood is usually 23/32. For a 4 × 4 bed: Nesting › Stock › Use 4 × 4 plywood.`));
    out.push({ type: "checkbox", id: "shopOn", label: metric() ? "Sizes to the whole mm" : "Sizes to 1/32 in", value: shopStepOf(s) > 0 });
    out.push(help(`Every part you measure is a whole ${metric() ? "millimetre" : "1/32 in"}: no 22.9566 in.`, `Rails, shelves, backs, fronts, kicks and drawer bottoms are rounded down, never up: a joint only gets looser, by at most half a step a side, and the gaps between fronts a hair wider. A part banded only at its front loses it at its back edge, by the wall: fronts stay flush. A sanded 3/4 in sheet may itself be 1/64 in off (the US plywood standard, PS 1-22).${!metric() && s.catalog !== "eu" ? ` Drawer sides are Blum's whole inch (533 mm is "21 in" on Blum's sheet).` : ""} A drawer box's inside width stays the opening less 42 mm, as Blum asks.`));
    out.push(heading("Grain"));
    if (hasDoors() || isTrash()) out.push(pick("grainDoors", isTrash() ? "Pull-out front" : "Doors", s.grainDoors, [["vertical", "Vertical"], ["horizontal", "Across"]]));
    if (hasDrawers() && !isTrash()) out.push(pick("grainFronts", "Drawer faces", s.grainFronts, [["horizontal", "Across"], ["vertical", "Vertical"]]));
    out.push(pick("grainSides", "Sides", s.grainSides, [["vertical", "Vertical"], ["any", "Free to turn"]]));
    out.push(pick("grainHidden", "Inside parts", s.grainHidden, [["any", "Free to turn"], ["length", "Along their length"]]));
    out.push(help("Free to turn lets nesting rotate a part to save plywood.", "The parts: the bottom, stretchers, back, toe kick, nailers and drawer boxes. Shelves always run along their span, where plywood is stiffest."));
  } else if (view === "secBuild") {
    out.push(pick("joinery", "Joinery", joineryOf(s), /** @type {[string, string][]} */ (Object.entries(JOINERY))));
    if (s.dados) {
      out.push(pick("dadoEnd", "Dado ends", s.dadoEnd, [["stopped", "Stopped short of the front"], ["through", "Through, out the front"]]));
      out.push(len("dadoDepth", "Dado depth", s.dadoDepth));
      // A through dado has no stop: the field is left out.
      if (s.dadoEnd === "stopped") out.push(len("dadoStop", "Dado stop", s.dadoStop));
      out.push(s.dadoEnd === "through" ? help("Dados run out of the front, so the rails are plain rectangles (no notches).", "Not with inset fronts, fixed shelves or edge banding on the carcass: those are refused.") : help("Dados stop short of the front so they don't show; the rails are notched to match."));
    } else if (s.fastener === "dowels") {
      out.push(help("8 mm dowels where the top, bottom and fixed shelves meet the sides.", `Häfele's layout: 37 mm from the front and back edges, at least 3 up to 18 in deep, 4 up to 24 in, those between on the 32 mm grid. The router drills the sides' holes, 11 mm deep; the rails' end holes, 25 mm deep, are listed for a doweling jig (Cuts and holes). The depths are Häfele's for its 8 mm assembly dowel.`));
    } else if (s.fastener === "confirmat") {
      out.push(pick("confirmatLength", "Confirmat length", String(s.confirmatLength), Object.entries(CONFIRMAT.lengths).map(([l, x]) => /** @type {[string, string]} */ ([l, `7 x ${l} mm · Häfele ${x.sku}`]))));
      out.push(help("Self-countersinking Confirmat screws: no countersink cut.", `The router drills a 7 mm through hole in the sides; the rails' 5 mm end pilots are listed for a jig, as deep as the screw maker's instructions give. Placed by ${CONFIRMAT_LAYOUT}.`));
    }
    out.push(pick("top", "Top", s.top, [["full", "Full panel"], ["stretchers", "Two stretchers"]]));
    if (s.top === "stretchers") out.push(len("stretcher", "Stretcher width", s.stretcher), help("Front and rear, under the countertop: open for a sink.", !s.dados && s.fastener !== "none" ? `With dowels or Confirmat they are made at least ${said(117 * MM)} wide: Häfele's pattern of three dowels in each end.` : undefined));
    out.push(pick("backType", "Back", !s.back ? "none" : s.backMount, [["groove", "In a groove"], ["butt", "Between the sides"], ["none", "None"]]));
    if (s.back && s.backMount === "groove") {
      out.push(len("backGrooveDepth", "Groove depth", s.backGrooveDepth), len("backInset", "Back inset", s.backInset));
      out.push(help("How far the groove sits in from the rear edge."));
      // The bit's width plus 1/64 in, for a 1/4 in bit to cut the groove (the drawer bottoms keep theirs).
      const c = backClearance(s);
      out.push({ type: "checkbox", id: "wideGroove", label: "Wide back groove, for the bit", value: !!s.wideGroove });
      out.push(help(`Groove ${exactThickness(s.backThickness + c, metric())} for the ${exactThickness(s.backThickness, metric())} back: ${exactThickness(c / 2, metric())} play each side${s.wideGroove ? ", wide enough for the bit" : ""}.`));
    }
    out.push(pick("nailers", "Rear nailers", s.nailers, [["none", "None"], ["top", "Top"], ["both", "Top and bottom"]]));
    if (s.nailers !== "none") out.push(len("nailerHeight", "Nailer height", s.nailerHeight), help("Boards behind the back, to screw the cabinet to the wall."));
    if (hasShelves() && s.shelves && s.shelfType === "adjustable") {
      out.push(pick("lineBoring", "Line boring", s.lineBoring, [["shelves", "Around each shelf"], ["full", "Full height"]]));
      if (s.lineBoring === "full") out.push(help("Shelf-pin rows the full height on the 32 mm grid.", "The lowest hole 46.5 mm above the bottom of the box, none nearer the top than 56.5 mm (Blum Process 32's 775 mm side, generalised). Holes that would meet a hinge plate, a runner screw or a joint are left out."));
    }
  } else if (view === "secHardware") {
    out.push({ type: "checkbox", id: "hardware", label: "Drill hinge, runner and pull holes", value: s.hardware });
    if (builtDrawers()) {
      out.push(heading("Drawer runners"));
      out.push(pick("slides", "Runners", s.slides, [["tandem", "Blum TANDEM"], ["movento", "Blum MOVENTO"]]));
      out.push(pick("catalog", "Catalogue", s.catalog, [["us", "Blum Inc. (US, inch lengths)"], ["eu", "Blum Europe (mm lengths)"]]));
      out.push({ type: "select", id: "runner", label: "Length", value: String(s.runner), options: runnerOptions() });
    }
    if (hasDoors()) {
      out.push(heading("Hinges"));
      out.push(len("hingeInset", "From top, bottom", s.hingeInset));
      const k = String(Math.round((s.cupDistance / MM) * 2) / 2);
      const ks = ["3", "3.5", "4", "4.5", "5", "5.5", "6", "6.5", "7"];
      out.push(pick("cupDistance", "Boring distance", k, (ks.includes(k) ? ks : [...ks, k]).map((x) => [x, `${x} mm${x === "5" ? " · 16 mm overlay" : ""}`])));
      out.push(help("The cup's edge to the door's edge. Cuts and holes compares the overlay it gives with your door's."));
      out.push(pick("hingeClose", "Hinges", s.hingeClose, [["soft", "BLUMOTION (soft close)"], ["self", "Self-closing"], ["push", "Push to open · Blum TIP-ON"]]));
      out.push(s.hingeClose === "push"
        ? help("No door pull · 2 mm behind the door. Fit the latch by hand.", "For single overlay doors up to 1300 mm tall, 650 mm wide and 12 kg. A free-swing 70T3550.TL works with the short magnetic 956.1004. Mount its 956.1201 adapter opposite the hinges at the press point. See Cuts and holes for the screw positions. Verify finished weight and try the release with the actual hardware.")
        : help("Which CLIP top hinge the shopping list names: the holes are the same."));
    }
    if (s.shelfType === "adjustable" && hasShelves() && s.shelves) out.push(heading("Shelf pins"), help("5 mm shelf-pin holes, 32 mm apart.", `5 mm holes, 10 deep, 32 mm apart, ${s.lineBoring === "full" ? "the full height (Construction › Line boring)" : "five around each shelf"}: a row 37 mm from the front and a rear row on the same 32 mm grid. Drilled whenever shelves are adjustable.`));
  } else if (view === "secCnc") {
    out.push(len("bit", "Bit diameter", s.bit), len("fit", "Joint clearance", s.fit));
    out.push(help("Clearance is added to every dado and groove over the stock.", "Grooves and holes smaller than the bit are listed in Cuts and holes, for a smaller bit."));
    out.push(help("To cut: Nesting › CNC spacing, then CNC files for a DXF per sheet."));
  } else if (view === "secCuts") {
    out.push({ type: "table", id: "holes", columns: ["Part", "What", "Hole", "Depth", "How"], rows: [], align: ["left", "left", "right", "right", "left"] });
  } else if (view === "secTests") {
    out.push(...testFields());
  } else if (view === "secBand") {
    out.push(...bandFields());
  } else if (view === "secTrim") {
    out.push(...trimFields());
  }
  return out;
}

/** A cabinet in sections: each one's inside, count, height and front, the top one first, as it stands. @param {import("./cabinet.js").Sizes} s @returns {Field[]} */
function sectionFields(s) {
  /** @type {Field[]} */
  const out = [{ type: "number", id: "sections", label: "Sections", unit: "count", value: s.sections, min: 2, max: MOST_SECTIONS }];
  out.push(pick("stack", "Boxes", s.stack, [["one", "One box"], ["boxes", "One per section, stacked"]]));
  if (s.stack === "boxes") out.push(help("Each section is its own box: shorter sides and backs.", "For a cabinet taller than the sheet or the bed. Each box has its own sides, top, bottom, back and nailer; two panels meet where a fixed shelf stood. A door shared with the section below covers the seam. Stack the boxes and fasten each to the one under it and to the wall: no maker's instructions for stacked frameless boxes were found, so no screw is named."));
  const all = sectionsOf(s);
  for (let i = all.length - 1; i >= 0; i--) {
    const x = all[i];
    const id = `sec${i + 1}`;
    out.push(heading(`Section ${i + 1}${i === all.length - 1 ? " · top" : i ? "" : " · bottom"}`));
    out.push(pick(`${id}In`, "Inside", x.inside, [["trays", "Pull-out trays, no faces"], ["shelves", "Shelves"], ["drawers", "Drawers with faces"]]));
    out.push({ type: "number", id: `${id}Count`, label: "How many", unit: "count", value: x.count, min: 0, max: 12 });
    if (i < all.length - 1) out.push(len(`${id}High`, "Height inside", x.high));
    if (x.inside !== "drawers") out.push(pick(`${id}Front`, "Door", x.front, [["door", "Its own"], ...(i ? [/** @type {[string, string]} */ (["shared", "Shared with the section below"])] : []), ["open", "None: it shows"]]));
  }
  if (all.some((x) => x.inside === "trays")) out.push(heading("Trays and shelves"), len("trayHigh", "Tray height", s.trayHigh));
  if (all.some((x) => x.inside === "shelves" && x.count)) out.push(...shelfTypeFields(s));
  out.push(help("The top section takes the height that is left.", "A fixed shelf stands between two sections. Behind a door, trays run on strips that keep them clear of the open hinges, each side a thickness narrower."));
  return out;
}

/** A farmhouse sink over the doors: which one, and another's sizes. @param {import("./cabinet.js").Sizes} s @returns {Field[]} */
function sinkFields(s) {
  /** @type {Field[]} */
  const out = [pick("apron", "Farmhouse sink", s.apron, [["none", "None"], ...Object.entries(APRONS).map(([k, a]) => /** @type {[string, string]} */ ([k, a.label])), ["other", "Another: type its sizes"]])];
  if (s.apron === "other") {
    out.push(len("apronBody", "Body width", s.apronBody), len("apronDeep", "Body depth", s.apronDeep), len("apronHigh", "Sink height", s.apronHigh), len("apronDoors", "Top to doors", s.apronDoors), len("apronRail", "Rail below top", s.apronRail));
    out.push(help("From the sink's own sheet.", "Body: the part behind the apron, side to side and front to back. Top to doors: the least the maker asks from the cabinet's top to the doors. Rail below top: the rim's thickness and a little, so the rim is not above the cabinet."));
  } else if (apronOn(s)) out.push(help("The apron shows over the doors. Two rails and four posts carry the sink.", "Sizes from Kohler's spec sheets and installation guides. Have the sink in hand before the rails are fixed."));
  return out;
}

/** The Ends, fillers and openings group's fields. @returns {Field[]} */
function trimFields() {
  const s = sizes;
  const m = metric();
  /** @type {Field[]} */
  const out = [heading("Sides")];
  /** @type {[string, string][]} */
  const sideOptions = [["none", "Nothing: a cabinet or the bare side"], ["panel", "Finished end panel"], ["filler", "Filler"], ["scribe", "Scribe filler: cut wider, scribed by hand"], ["laminate", "Laminated by hand"]];
  out.push(pick("endLeft", "Left side", s.endLeft, sideOptions));
  if (s.endLeft === "filler" || s.endLeft === "scribe") out.push(len("fillerLeft", "Left filler width", s.fillerLeft));
  out.push(pick("endRight", "Right side", s.endRight, sideOptions));
  if (s.endRight === "filler" || s.endRight === "scribe") out.push(len("fillerRight", "Right filler width", s.fillerRight));
  if (s.endLeft === "laminate" || s.endRight === "laminate")
    out.push(len("endLaminate", "Laminate thickness", s.endLaminate), help("Inside the cabinet's width: the box is narrower by this.", "The laminate is glued to the side's outer face by hand after the cabinet is built: no plywood part is cut. The cabinet's width is its finished width, laminate included, so the carcass is that much narrower. High-pressure laminate is about 0.9 mm thick: measure yours. Buy it by the side's depth and height."));
  const panels = s.endLeft === "panel" || s.endRight === "panel";
  const fillers = [s.endLeft, s.endRight].some((k) => k === "filler" || k === "scribe");
  const scribes = panels || s.endLeft === "scribe" || s.endRight === "scribe";
  if (panels || fillers) out.push(pick("endStock", panels && fillers ? "End panel and filler stock" : panels ? "End panel stock" : "Filler stock", s.endStock, [["carcass", "Carcass plywood"], ["doors", "Door plywood"]]));
  if (panels) {
    if (s.base === "toekick") out.push(pick("endDown", "Panel bottom", s.endDown, [["floor", "To the floor, over the toe kick"], ["box", "Flush with the cabinet's bottom"]]));
    out.push(pick("endFront", "Panel front", s.endFront, [["doors", "Flush with the door faces"], ["carcass", "Flush with the carcass front"]]));
    out.push(pick("endBand", "Panel edges banded", s.endBand, [["front", "Front edge"], ["frontBottom", "Front and bottom edges"], ["frontTopBottom", "Front, bottom and top edges"], ["none", "None"]]));
    out.push(help("An end panel is a part of its own on the side's outer face.", `Its grain is up, ${exactThickness(s.thickness, m)} thick (the stock's thickness in 4 · Materials). Screw it on from inside the cabinet, with 1-1/8 in screws, as Decor Cabinets' installation guide does (a cabinet maker's guide). It is not drilled: no source gives a hole pattern. Its edges take the band the carcass front edges take (10 · Edge banding${s.band ? "" : ", off now"}). On a base frame the panel stops at the cabinet's bottom: set the frame's showing end back (Rows and base frames › Ends) so the toe space turns the corner.`));
  }
  if (scribes) {
    out.push(len("endScribe", "Scribe allowance", s.endScribe));
    out.push(help("Extra width cut for scribing to the wall by hand.", "Your setting, not a standard: how much wider a scribe filler is cut, and how much deeper an end panel is cut at its back edge, to scribe to the wall by hand. Wider than 1-1/2 in (38.1 mm) is warned of (the figure is from the Architectural Woodwork Standards, AWS, a standard that architects specify cabinetwork to, for scribes at wall-to-wall installations)."));
  }
  if (fillers) out.push(help("A filler strip keeps doors and drawers clear of a wall.", `A filler is a strip ${s.base === "toekick" ? "above the toe kick" : "the cabinet's height"}, its face flush with the carcass front, so doors and drawers clear a wall or the next cabinet: the row counts its width. KraftMaid ships a 3 in filler with each blind corner base; IKEA's planning guide puts at least 50 mm between a cabinet and a wall (its Canadian checklist says 1 in). No general table of filler widths was found. Screw through the cabinet's side into the filler (IKEA's planning guide); not drilled.`));
  out.push(heading("Blind corner"));
  out.push(pick("blind", "Blind corner", s.blind, [["none", "None"], ["left", "Left end in the corner"], ["right", "Right end in the corner"]]));
  if (blindOn(s)) out.push(len("blindWidth", "Blind width", s.blindWidth), help("The next cabinet's depth plus the corner filler."), len("blindPanel", "Blind panel width", s.blindPanel));
  out.push(heading("Appliance openings"));
  /** @type {[string, string][]} */
  const openOptions = [["none", "None"], ...Object.entries(APPLIANCES).map(([k, a]) => /** @type {[string, string]} */ ([k, a.label]))];
  for (const [side, kind, w] of /** @type {const} */ ([["Left", s.openLeft, s.openLeftWidth], ["Right", s.openRight, s.openRightWidth]])) {
    out.push(pick(`open${side}`, `Opening on the ${side.toLowerCase()}`, kind, openOptions));
    if (kind !== "none") out.push(len(`open${side}Width`, `${side} opening width`, w), help("Preset width from the maker's installation guide.", `${APPLIANCES[kind].source} Check your appliance's installation guide: models differ.`));
  }
  out.push(help("An opening is space in the row where no cabinet goes.", "The next cabinet stands past it, and nothing is cut. Picking a preset sets its width; every check is a warning."));
  if (s.base === "toekick") {
    out.push(heading("Toe kick"));
    out.push(pick("kickSkin", "Toe-kick skin", s.kickSkin, [["none", "None"], ["carcass", "Carcass plywood"], ["doors", "Door plywood"], ["back", "Back plywood"]]));
    if (s.kickSkin !== "none") out.push(help("A strip in front of the toe kick, as tall as the kick.", `It goes under the cabinet and its fillers. KCMA A161.1 (the Kitchen Cabinet Manufacturers Association's cabinet standard) asks a toe kick to be at least ${m ? `${KCMA.height.mm} mm` : `${KCMA.height.in} in`} high and ${m ? `${KCMA.depth.mm} mm` : `${KCMA.depth.in} in`} deep: less is warned of, never refused.`));
  }
  out.push(heading("Sink and microwave"));
  // A farmhouse sink's own sizes are checked where it is picked.
  if (!apronOn(s)) {
    out.push(len("sinkWidth", "Sink width (0: no sink)", s.sinkWidth), { type: "checkbox", id: "sinkApron", label: "Farmhouse (apron-front) sink", value: s.sinkApron });
    out.push(help("Narrower than the sink needs is warned of.", "Kohler's spec sheets: a 24 to 25 in sink needs a base at least 27 in (686 mm) wide; 32 to 33 in, 36 in; its 35 in sink, 36 in (which may need modifications); a farmhouse sink, at least 36 in (914 mm). A narrower cabinet is warned of. Check your sink's own spec sheet."));
  }
  if (s.base === "none") {
    out.push({ type: "checkbox", id: "otr", label: "A microwave over the range hangs under this cabinet", value: s.otr });
    if (s.otr) out.push(help("Space limits from GE's installation guide.", `${OTR.source} Check your microwave's installation guide.`));
  }
  out.push(heading("Checks"), { type: "note", id: "trimChecks", text: "" }, ...blindFixFields(editing !== null ? aroundFixes : []));
  return out;
}

/** The button that makes a cabinet blind at one end: the Blind corner select's own words. @param {string} name @param {string} side */
const blindFixLabel = (name, side) => `Make ${name} blind: ${side} end in the corner`;
/** A button under the checks for each cabinet that a blind-corner warning is cured by making blind. @param {{ id: number, name: string, side: string }[]} fixes @returns {Field[]} */
const blindFixFields = (fixes) => fixes.map((f) => ({ type: "button", id: `blind_${f.id}_${f.side}`, label: blindFixLabel(f.name, f.side) }));

/** The Edge banding group's fields. @returns {Field[]} */
function bandFields() {
  const s = sizes;
  /** @type {Field[]} */
  const out = [
    { type: "checkbox", id: "band", label: "Band the edges", value: s.band },
    help("Each banded edge is cut short by its band.", "The cut is short by the band's thickness, so the part comes out at its size with the band on. Holes, dados and notches stay where they are in the finished part: Blum gives the boring distance from the door's edge and the 37 mm lines from the side's front edge, and with a band on, that edge is the band's face. No maker's rule for this was found: it is the geometry. The model shows the blanks: a banded edge stands a band short, and a size measured in the model is the cut size."),
  ];
  if (!s.band) return out;
  out.push(pick("bandCount", "Bands", String(s.bandCount), [["1", "One band"], ["2", "Two bands"], ["3", "Three bands"]]));
  const raw = /** @type {const} */ ([
    ["band1", s.band1Size, s.band1Thick, s.band1Name, s.band1Width],
    ["band2", s.band2Size, s.band2Thick, s.band2Name, s.band2Width],
    ["band3", s.band3Size, s.band3Thick, s.band3Name, s.band3Width],
  ]).slice(0, Math.max(1, Math.min(3, s.bandCount)));
  raw.forEach(([id, size, thick, name, width], i) => {
    out.push(heading(`Band ${i + 1}`));
    out.push(pick(`${id}Size`, "Thickness", size, [...BAND.sizes.map(([v, , label]) => /** @type {[string, string]} */ ([v, label])), ["custom", "Measured: type it"]]));
    if (size === "custom") out.push({ type: "number", id: `${id}Thick`, label: "Measured thickness", unit: "length", value: thick, min: BAND.minThick, max: BAND.maxThick });
    out.push({ type: "text", id: `${id}Name`, label: "Name or colour", value: name, placeholder: "White PVC" }, len(`${id}Width`, "Width", width));
  });
  out.push(help("Measure the band with calipers and type its thickness.", `As you did the plywood: REHAU's 1 mm band is made to +-0.1 mm. REHAU sells 0.018 in (0.457 mm), 1, 2 and 3 mm, 15/16 in wide among other widths. Sawhorse's own limits, not sourced rules: at most 1/4 in thick, and at least as wide as the stock it covers.`));
  const list = bandList(s, planMetric());
  const which = [["none", "No banding"], ...list.map((b) => /** @type {[string, string]} */ ([String(b.n), `Band ${b.n} · ${b.label}`]))];
  out.push(heading("Which edges"));
  out.push(pick("bandFronts", "Doors and drawer fronts, all four edges", s.bandFronts, /** @type {[string, string][]} */ (which)));
  out.push(pick("bandCarcass", "Front edges of the sides, top, bottom, fixed shelves and front stretcher", s.bandCarcass, /** @type {[string, string][]} */ (which)));
  out.push(pick("bandShelves", "Adjustable shelves, front edge", s.bandShelves, /** @type {[string, string][]} */ (which)));
  out.push(help("Pick which band goes on which edges.", "The starting choices follow the AWS standard (2009): it counts the \"visible front edges of stretchers, ends, divisions, tops, bottoms, shelves, and nailers\" as exposed, and an adjustable shelf's three hidden edges as concealed. Nailers are not banded here: they sit behind the back, at the rear edge. Doors and drawer fronts are banded all round, as one owner's spec asks (all exposed edges, 3 mm on fronts and 1 mm elsewhere: one spec, not a standard). The rear stretcher, the back, the toe kick, nailers and drawer boxes are never banded. An applied end panel (11 · Ends, fillers and openings) takes the carcass front edges' band on the edges picked there."));
  out.push(heading("Edgebander and waste"));
  out.push(len("bandPremill", "Edgebander pre-mill", s.bandPremill));
  out.push(help("Extra left on each edge for the jointing cutter. Iron-on: 0.", "Edgebanders only: what the jointing cutter takes off each edge before the band goes on (Felder and SCM: 0 to 3 mm). Each banded edge's blank is cut that much larger. Iron-on banding: 0."));
  out.push(len("bandWasteEnd", "Waste per banded side", s.bandWasteEnd));
  out.push(help("Band waste per banded side; 5% more is added once.", `Microvellum's default, not a standard: ${metric() ? "25.4 mm" : "1 in"} per banded side, then 5% of the total. Each part carries the ${metric() ? "25.4 mm" : "1 in"} a side; the 5% is the shopping list's banding overage, added once. An edge with a notch at its end (the toe kick, a rail's tongues) counts its whole run: the band runs across the notch and is trimmed by hand at its inside corner.`));
  out.push(heading("Banded parts"), { type: "table", id: "bandRows", columns: ["Part", "Qty", "Banded edges", "Band", "Finished", "Cut", "Band each"], rows: [], align: ["left", "right", "left", "left", "right", "right", "right"] });
  out.push({ type: "note", id: "bandTotal", text: "" });
  return out;
}

/** Fill in the Edge banding group's table: each banded part, finished and cut, and its band.
 * @param {Record<string, Record<string, unknown>>} fields @param {ReturnType<typeof plan> | null} planned */
function explainBand(fields, planned) {
  if (!sizes.band) return;
  const m = planMetric();
  const face = (/** @type {[number, number, number]} */ v) => {
    const thin = v.indexOf(Math.min(...v));
    return v.filter((_, k) => k !== thin).map((x) => (m ? `${Math.round((x / MM) * 10) / 10}` : `${(x / IN).toFixed(3)}`)).join(" × ") + (m ? " mm" : " in");
  };
  const banded = (planned?.parts ?? []).filter((p) => p.bands);
  fields.bandRows = {
    rows: banded.map((p) => {
      const on = /** @type {import("./cabinet.js").PartBand[]} */ (p.bands);
      const metres = (p.bom ?? []).filter((x) => x.unit === "m").reduce((t, x) => t + x.qty, 0);
      const notched = on.some((e) => e.span[0] > 1e-9 || e.span[1] < e.run - 1e-9);
      return [p.name, p.copies.length, `${on.length === 4 ? "all four" : on.map((e) => e.edge).join(", ")}${notched ? " (notched end: trim by hand)" : ""}`, [...new Set(on.map((e) => e.band))].map((n) => `Band ${n}`).join(", "), face(/** @type {[number, number, number]} */ (p.finished)), face(p.blank), `${metres.toFixed(3)} m`];
    }),
  };
  /** @type {Map<string, number>} */
  const total = new Map();
  for (const p of banded) for (const x of p.bom ?? []) if (x.unit === "m") total.set(x.item, (total.get(x.item) ?? 0) + x.qty * p.copies.length);
  fields.bandTotal = {
    text: planned
      ? banded.length
        ? `In all, with waste: ${[...total].map(([item, q]) => `${q.toFixed(2)} m of ${item.replace(/^Edge banding, /, "")}`).join("; ")}. Cut sizes are what the CNC files draw, and what the model shows; the shopping list counts the band.${banded.some((p) => (p.bands ?? []).some((e) => e.span[0] > 1e-9 || e.span[1] < e.run - 1e-9)) ? ` ${END_NOTCH}.` : ""}`
        : "No part of this cabinet is banded: pick a band for a kind of part above."
      : "",
  };
}

// --- test cuts ------------------------------------------------------------------------------
//
// Small pieces that prove a setup before the real sheet (testcuts.js): each planned from the
// panel's settings, through the same planner and mesh builder as the cabinet.

/** The test the group shows, planned from the panel's settings (kept until they change). */
let testMemo = { key: "", value: /** @type {import("./testcuts.js").TestCut | null} */ (null) };
function currentTest() {
  const m = planMetric();
  const key = JSON.stringify([testKind, sizes, m]);
  if (testMemo.key !== key || !testMemo.value) testMemo = { key, value: testCut(testKind, sizes, m) };
  return /** @type {import("./testcuts.js").TestCut} */ (testMemo.value);
}
/** The ladders the picks name: those added to this model (as cut: each dado's width, and the
 * mating stock then), else those Add would make now. */
const pickLadders = () => {
  if (ladderCut) return ladderCut.ladders;
  const t = currentTest();
  return testKind === "ladders" && !t.error ? t.coupons.map((c) => ({ kind: c.kind, name: c.name, mating: c.mating, widths: c.widths })) : [];
};

/** The Test cuts group's fields. @returns {Field[]} */
function testFields() {
  const t = currentTest();
  const m = planMetric();
  /** @type {Field[]} */
  const out = [
    pick("testKind", "Test", testKind, [
      ["machine", `Machine check · scrap, about ${m ? "130 × 130 mm" : "5 × 5 in"}`],
      ["ladders", "Joint ladders · the real sheets"],
      ["drawer", "Mini drawer · its runner and holes"],
      ["door", "Mini door · hinges and shelf pins"],
    ]),
    { type: "note", id: "testProves", text: "", tone: "info" },
    { type: "note", id: "testStock", text: "" },
    heading("Measure"),
    { type: "table", id: "testRows", columns: ["Measure", "Expected", "If it is off"], rows: [], align: ["left", "left", "left"] },
  ];
  if (t.columns.length) out.push({ type: "table", id: "testCuts", columns: t.columns, rows: [], align: t.columns.map(() => /** @type {"left"} */ ("left")) });
  // The picks stay while ladders are in the model, even when the settings now could not make them.
  const ladders = testKind === "ladders" ? pickLadders() : [];
  if (ladders.length) {
    out.push(heading("Which dado fits"));
    for (const l of ladders) out.push(pick(`fit_${l.kind}`, l.name, picks[l.kind] ?? "", pickOptions(l, sizes, m)));
    out.push({ type: "button", id: "applyFit", label: "Set Joint clearance" }, { type: "note", id: "fitStatus", text: "" });
  }
  out.push({ type: "note", id: "testArea", text: "" });
  out.push({ type: "button", id: "makeTest", label: `Add the ${TEST_TITLES[testKind].toLowerCase()} to the model` });
  out.push({ type: "note", id: "testStatus", text: "" });
  return out;
}

/** What the ladders' picks come to (testcuts.js fitFromPicks), and which ladders they name. */
function fitAdvice() {
  const m = planMetric();
  const a = fitFromPicks(pickLadders(), picks, sizes, m);
  const t = currentTest();
  const c = (/** @type {number} */ v) => clearanceText(v, m);
  const steps = ladderCut?.steps;
  const which = !ladderCut
    ? " No ladders were added to this model: the dados named are those Add makes now."
    : !t.error && steps && steps.some((v, k) => Math.abs(v - t.steps[k]) > 1e-9)
      ? ` The ladders in the model were cut at ${c(steps[0])} to ${c(steps[steps.length - 1])} over their stock; Add makes ${c(t.steps[0])} to ${c(t.steps[t.steps.length - 1])} now.`
      : "";
  return { ...a, text: `${a.text}${which}` };
}

/** Fill in the Test cuts group. @param {Record<string, Record<string, unknown>>} fields @param {ReturnType<typeof plan> | null} planned */
function explainTests(fields, planned) {
  const t = currentTest();
  const m = planMetric();
  fields.testProves = { text: t.proves };
  fields.testStock = { text: [t.stock ? `Stock: ${t.stock}` : "", t.skipped.length ? `Not made, nothing to fit with these settings: ${t.skipped.join(" ")}` : ""].filter(Boolean).join(" ") };
  fields.testRows = { rows: t.error ? [] : t.rows };
  if (t.columns.length) fields.testCuts = { rows: t.error ? [] : t.holes };
  const cab = planned ? partArea(planned.parts) : 0;
  const size = t.sizes ? ` (${unit(`${f(t.sizes.width)} × ${f(t.sizes.height)} × ${f(t.sizes.depth)}`)})` : "";
  const pieces = t.parts.reduce((n, p) => n + p.copies.length, 0);
  const pct = cab ? (t.area / cab) * 100 : 0;
  fields.testArea = { text: t.error ? "" : `${t.name}${size}: ${pieces} ${pieces === 1 ? "part" : "parts"}, ${areaText(t.area, m)} of plywood${cab ? `, ${pct < 1 ? pct.toFixed(1) : Math.round(pct)}% of the ${areaText(cab, m)} in ${sizes.name}` : ""}.` };
  fields.makeTest = { label: `Add the ${TEST_TITLES[testKind].toLowerCase()} to the model`, disabled: !!t.error };
  fields.testStatus = t.error
    ? { text: t.error, more: "", tone: "warning" }
    : { text: `It goes beside the model as ${t.name}, on the tag ${TEST_TAG}.`, more: `It nests with everything shown. To cut one test alone: hide the cabinets, the base frames and the other tests (Outliner), and tick Visible only in the Cut list. For a test cut from MDF, add your MDF sheet at its measured thickness (Stock…) and give the test's parts that sheet (Cut list, right-click, Stock / material…), or it nests on your plywood. To cut only the cabinets: hide the tag ${TEST_TAG} (Tags pane) and tick Visible only.`, tone: "info" };
  if (testKind === "ladders" && pickLadders().length) {
    const a = fitAdvice();
    fields.fitStatus = { text: a.text, tone: a.tone };
    fields.applyFit = { label: a.value === null ? "Set Joint clearance" : `Set Joint clearance to ${clearanceText(a.value, m)} (${editing === null ? "new cabinets" : sizes.name})`, disabled: a.value === null };
  }
}

/**
 * Add a test to the model, beside it, as its own assembly on the tag Test cuts: one undo step.
 * The selection stays where it is, so the panel keeps the cabinet it was showing.
 * @param {import("./testcuts.js").TestKind} kind @param {Sizes} s
 */
async function makeTestNow(kind, s) {
  const m = planMetric();
  const snap = await snapshot();
  // Made in the open context, a test inside one of ours would go with it at its next rebuild.
  const holder = openPath(snap).find((n) => focusOf(snap, n) || baseOf(snap, n));
  if (holder) {
    await ui.notify(`Leave ${holder.name ?? holder.label} first (Esc): a test cut cannot be made inside a cabinet or a base frame.`, { kind: "warning" });
    return;
  }
  const t = testCut(kind, s, m);
  if (t.error) {
    await ui.notify(t.error, { kind: "warning" });
    return;
  }
  const b = await model.bounds();
  /** @type {Frame} */
  const world = { ...IDENTITY, translation: b ? [b.max[0] + (metric() ? 50 * MM : 2 * IN), b.min[1], 0] : [0, 0, 0] };
  const frame = compose(invert(await contextFrame()), world);
  const batch = model.batch(`Test cuts: ${TEST_TITLES[kind]}`);
  const items = addParts(batch, t.parts, frame, (await materialsToAdd())(materialsFor(s.stock, s.doorStock)));
  const label = t.sizes ? `${t.name} ${f(t.sizes.width)} x ${f(t.sizes.height)} x ${f(t.sizes.depth)}` : t.name;
  const ref = batch.makeComponent(items, label);
  batch.rename({ node: ref.node }, t.name);
  batch.setTag([{ node: ref.node }], TEST_TAG);
  /** @type {import("sawhorse").BatchResult} */
  let result;
  try {
    result = await batch.commit();
  } catch (e) {
    await ui.notify(`Could not add ${t.name}: ${e instanceof Error ? e.message : String(e)}`, { kind: "error" });
    await syncOnce();
    return;
  }
  if (kind === "ladders") {
    // The picks name the dados of the ladders just made, by the node they were added as: an
    // Undo of the Add, or the ladders deleted, and the record is no longer used.
    const record = ladderRecord(t, /** @type {number} */ (result.value(ref.node)));
    ladderCut = record;
    picks = {};
    try {
      await storage.document.set(LADDERS, record);
    } catch {
      // Not kept (the store is full): this session still names these ladders while they are in the model.
    }
  }
  await syncOnce();
  const parts = t.parts.map((p) => (p.copies.length > 1 ? `${p.name} x ${p.copies.length}` : p.name)).join(", ");
  await ui.notify(`Added ${t.name} beside the model, on the tag ${TEST_TAG}: ${parts}.`);
}

/**
 * Set Joint clearance to the one the ladders agree on: to the cabinet the panel edits (one
 * rebuild, one undo step, as a change typed in 7 · CNC) or to new cabinets. Says what happened:
 * a cabinet that is not rebuilt from the panel (an older one, one scaled by hand), or whose
 * rebuild was refused, keeps its build, and the message says why.
 * @param {import("sawhorse").Values} values
 */
async function applyFit(values) {
  const a = fitAdvice();
  if (a.value === null) return;
  const v = a.value;
  sizes = { ...read(values), fit: v };
  picks = {};
  const c = clearanceText(v, planMetric());
  if (editing === null) {
    draft = sizes;
    void storage.app.set("sizes", sizes);
    shown = "";
    await refresh();
    await ui.notify(`Joint clearance is ${c} for new cabinets. Cabinets already made keep theirs: select each and set it in 7 · CNC.`);
    return;
  }
  const name = sizes.name;
  if (why) {
    shown = "";
    await refresh();
    await ui.notify(`Joint clearance is ${c} in the panel, but ${name} is not rebuilt: ${why}`, { kind: "warning" });
    return;
  }
  liveUpdate();
  // Built now, not in a moment, so the message says what was built.
  await flushEdit();
  shown = "";
  await refresh();
  const built = editing !== null && kept && Math.abs(kept.fit - v) < 1e-12;
  if (built) await ui.notify(`Joint clearance is ${c} for ${name}, rebuilt with it (Ctrl+Z undoes it). Other cabinets keep theirs: select each and set it in 7 · CNC.`);
  else await ui.notify(`${name} is not rebuilt with a Joint clearance of ${c}: ${why ?? issue({ ...sizes, fit: v }, planMetric()) ?? "the change was refused (the note under Generate says why)"}`, { kind: "warning" });
}

/** The whole panel for the sizes and the open group. @returns {Field[]} */
function body() {
  /** @type {Field[]} */
  const out = [];
  // While a cabinet is selected the panel edits it: New cabinet leaves it and starts the next one.
  if (editing !== null) out.push({ type: "button", id: "newCabinet", label: "New cabinet" });
  out.push(
    {
      type: "select",
      id: "preset",
      label: "Start from",
      value: presetId,
      options: [{ value: "", label: "Choose a cabinet..." }, ...PRESETS.map((p) => ({ value: p.id, label: p.label }))],
    },
    { type: "text", id: "name", label: "Name", value: sizes.name, placeholder: "Sink base 1" },
  );
  if (anchor) {
    const by = anchor.name;
    out.push(
      pick("place", "Where it goes", place, [
        ["right", `Right of ${by} (the end of its row)`],
        ["left", `Left of ${by} (the start of its row)`],
        ["cornerRight", `Around the corner, right of ${by}'s row`],
        ["cornerLeft", `Around the corner, left of ${by}'s row`],
        ["deadRight", `Closing a dead corner, right of ${by}`],
        ["deadLeft", `Closing a dead corner, left of ${by}`],
        ["apart", "Not on a row: beside the model"],
      ]),
    );
    if (place === "cornerRight" || place === "cornerLeft") out.push(len("filler", "Corner filler", filler), help("From the corner cabinet's carcass front to the new one's side, for its doors and pulls to clear."), { type: "checkbox", id: "stripOn", label: "Add the filler strip", value: stripOn() });
    else if (deadSide(place)) out.push(len("filler", "Corner filler", filler), help("Each row's fronts stop this far short of the other's."));
  }
  for (const sec of SECTIONS) {
    if (!sec.applies()) continue;
    out.push({ type: "section", id: sec.id, label: sec.label, summary: capSummary(sec.summary()), value: view === sec.id });
    if (view === sec.id) out.push(...details());
  }
  // Over the room's refrigerator, with nothing of ours selected: its depth, then the button that makes the cabinet.
  if (editing === null) out.push(len("overDepth", "Depth over the fridge", overDepth), { type: "button", id: "overFridge", label: "Cabinet over the fridge" });
  out.push({ type: "button", id: "generate", label: generateLabel(place, anchor?.name ?? null, editing !== null), primary: true });
  if (editing !== null && replace) out.push({ type: "button", id: "replace", label: replace });
  out.push({ type: "note", id: "status", text: "" }, { type: "note", id: "summary", text: "" });
  return out;
}

/** The ids the panel shows now, to rebuild it only when they change. */
let shown = "";
// A select's options by value and label: a label that changes (a ladder's dado, its clearance now) is redrawn.
const idsOf = (/** @type {Field[]} */ fields) => fields.map((x) => ("id" in x && x.id ? `${x.id}:${x.type === "select" ? x.options.map((o) => `${o.value}=${o.label}`).join("|") : ""}` : "")).join(",");

/** Rebuild the panel when what it shows changes, then say what Generate will do. */
async function refresh() {
  const b = body();
  const ids = idsOf(b);
  if (ids !== shown) {
    shown = ids;
    lastSent.delete("cabinet");
    await panel.setBody(b);
  }
  await explain();
}

const panel = await ui.registerPanel({
  id: "cabinet",
  title: "Cabinet",
  body: body(),
  onChange: (id, values) => {
    // A group's heading: open it (closing the one that was), or close it.
    if (SECTIONS.some((x) => x.id === id)) {
      view = values[id] ? id : "";
      void storage.app.set("view", view);
      return refresh();
    }
    // The Test cuts group's own fields: not settings of the cabinet.
    if (id === "testKind") {
      const k = String(values.testKind);
      if (k === "machine" || k === "ladders" || k === "drawer" || k === "door") testKind = k;
      void storage.app.set("testKind", testKind);
      shown = "";
      return refresh();
    }
    if (id.startsWith("fit_")) {
      picks = { ...picks, [id.slice(4)]: String(values[id] ?? "") };
      return refresh();
    }
    // Where the next cabinet goes: not a setting of this one.
    if (id === "overDepth") {
      if (typeof values.overDepth === "number" && values.overDepth > 0) {
        overDepth = values.overDepth;
        keepSetting("overDepth", overDepth);
      }
      return;
    }
    if (id === "stripOn") {
      stripChoice = values.stripOn === true;
      return refresh();
    }
    if (id === "place" || id === "filler") {
      if (id === "place") {
        place = /** @type {PlaceNew} */ (String(values.place));
        stripChoice = null;
      }
      else if (typeof values.filler === "number" && values.filler >= 0) filler = values.filler;
      keepSetting(id, id === "place" ? place : filler);
      shown = "";
      return refresh();
    }
    const before = sizes;
    if (id === "preset") {
      const p = String(values.preset ?? "");
      if (!p) return;
      presetId = PRESETS.some((x) => x.id === p) ? p : "";
      // On a ladder base (the project's) a cabinet starts with no toe kick, its box the kick shorter: the base frame's own arithmetic.
      const typed = read(values);
      let started = applyPreset(typed, p, metric());
      // A width typed before the pick stays: the pick sets the rest.
      if (typedWidth) started = { ...started, width: typed.width };
      typedWidth = false;
      sizes = project?.base === "frame" ? withoutKick(started) : started;
      // With the project's heights, it starts at the height the project gives its kind (wall, tall or base); the planner then takes or refuses it as always.
      const h = projectHeight(project, heightKind(started));
      if (h !== null) sizes = { ...sizes, height: h };
      // The project's pulls for its kind (pulls.js), when it sets them.
      sizes = { ...sizes, ...pullPatch(sizes, project?.pulls ?? null) };
      sizes = { ...sizes, ...shopPatch(project) };
      // Its values are new: rebuild with them.
      shown = "";
    } else {
      sizes = read(values);
      if (id === "width") typedWidth = true;
      // A sheet of the project: its thickness for the carcass and the drawer faces, and its name on the materials.
      if (id === "sheet") {
        const x = project?.stocks[Number(values.sheet)];
        sizes = x ? { ...sizes, thickness: x.thickness, frontThickness: x.thickness, stock: x.name } : { ...sizes, stock: "" };
        shown = "";
      } else if (id === "frontsSheet") {
        // The doors' and drawer faces' sheet in one pick; "As the box" is the carcass's thickness and sheet.
        const x = project?.stocks[Number(values.frontsSheet)];
        if (values.frontsSheet === "box") sizes = { ...sizes, doorThickness: 0, doorStock: "", frontThickness: sizes.thickness };
        else if (x) sizes = { ...sizes, doorThickness: x.thickness, frontThickness: x.thickness, doorStock: x.name };
        shown = "";
      } else if (id === "doorThickness" && sizes.doorStock && !project?.stocks.some((x) => x.name === sizes.doorStock && Math.abs(x.thickness - sizes.doorThickness) < 1e-9)) {
        // Typed by hand to what is no project sheet: no sheet is named for the doors.
        sizes = { ...sizes, doorStock: "" };
      } else if (id === "thickness" || id === "frontThickness") {
        // The sheet's name stays while the thicknesses are a project sheet's; typed to anything else, no sheet is named.
        const named = sheetNamed(project, sizes);
        if (named !== sizes.stock) sizes = { ...sizes, stock: named };
      }
      // Fewer bands: a kind of part that took one no longer listed takes band 1.
      if (id === "bandCount") {
        const n = sizes.bandCount;
        for (const k of /** @type {const} */ (["bandFronts", "bandCarcass", "bandShelves"])) if (sizes[k] !== "none" && Number(sizes[k]) > n) sizes = { ...sizes, [k]: "1" };
      }
      // Another runner has other lengths: back to Automatic.
      if ((id === "slides" || id === "catalog") && sizes.runner && !runnerLine(sizes).lengths.some((r) => r.nl === sizes.runner)) sizes = { ...sizes, runner: 0 };
      // Fields whose label or options name another choice are rebuilt with it.
      if (id === "layout" || id === "sections" || id === "stack") sizes = fitSections(sizes);
      // A farmhouse sink fills its cabinet: no shelf, an open top, and the hinges near the ends of its short doors.
      if (id === "apron" && apronOn(sizes) && !apronOn(before)) {
        const p = applyPreset(sizes, "farmhouse", planMetric());
        sizes = { ...sizes, shelves: 0, top: "stretchers", sinkWidth: 0, sinkApron: false, hingeInset: p.hingeInset, doorPullFrom: p.doorPullFrom };
      }
      if (id === "apron" && apronOn(sizes)) sizes = { ...sizes, doorPullEnd: apronPull(sizes) * (planMetric() ? 0.0255 : 0.0254) };
      // A new opening starts at its preset's width (the maker's), or none to type.
      if (id === "openLeft" && sizes.openLeft !== before.openLeft) sizes = { ...sizes, openLeftWidth: openingStart(sizes.openLeft, planMetric()) };
      if (id === "openRight" && sizes.openRight !== before.openRight) sizes = { ...sizes, openRightWidth: openingStart(sizes.openRight, planMetric()) };
      // The first laminated side starts at the project's facing, when it has one.
      if ((id === "endLeft" || id === "endRight") && sizes[id] === "laminate" && before.endLeft !== "laminate" && before.endRight !== "laminate" && project?.facing) sizes = { ...sizes, endLaminate: project.facing.thickness };
      if (/^sec(tions|\d(In|Count|Front))$/.test(id) || ["hingeClose", "apron", "doorPullFrom", "layout", "slides", "catalog", "front", "trashBins", "trashUnit", "shelves", "drawerFronts", "top", "backType", "joinery", "lineBoring", "nailers", "base", "drawerPull", "doorPull", "doors", "endLeft", "endRight", "openLeft", "openRight", "kickSkin", "otr", "sinkApron", "grainMatch", "blind"].includes(id) || before.runner !== sizes.runner) shown = "";
    }
    if (!SECTIONS.some((x) => x.id === view && x.applies())) view = "";
    if (editing === null) {
      draft = sizes;
      void storage.app.set("sizes", sizes);
    } else if (!why) liveUpdate();
    return refresh();
  },
  onAction: (id, values) =>
    press(async () => {
      if (id === "generate") {
        sizes = read(values);
        // A change still waiting is made first, to the cabinet it was made for.
        await flushEdit();
        return generate("new", sizes);
      }
      if (id === "newCabinet") return startNew();
      if (id === "makeTest") {
        sizes = read(values);
        await flushEdit();
        const s = sizes;
        const kind = testKind;
        return exclusive(() => makeTestNow(kind, s));
      }
      if (id === "overFridge") {
        sizes = read(values);
        const s = sizes;
        const depth = typeof values.overDepth === "number" ? values.overDepth : overDepth;
        await flushEdit();
        return exclusive(() => overFridgeNow(depth, s));
      }
      if (id === "applyFit") return applyFit(values);
      const blind = /^blind_(\d+)_(left|right)$/.exec(id);
      if (blind) return fixCabinet(Number(blind[1]), "blind", /** @type {"left" | "right"} */ (blind[2]));
      if (id === "replace" && editing !== null && replace) {
        sizes = read(values);
        const s = sizes;
        const target = editing;
        await flushEdit();
        return exclusive(() => generateNow("update", s, target, true));
      }
    }),
});
shown = idsOf(body());

/** Whether the filler strip is on: as ticked, else on when the cabinet the new one goes round the corner of is blind at that end. */
function stripOn() {
  if (stripChoice !== null) return stripChoice;
  const end = rowEnds?.[place === "cornerRight" ? "right" : "left"];
  return !!end && !!end.sizes && stripDefault(end.sizes, /** @type {import("./row.js").Place | "apart"} */ (place));
}

/** How a new cabinet would go round a corner now (its filler strip, where it stands), or null when it is not going round one. @param {Sizes} s */
function cornerNow(s) {
  if (editing !== null || !anchor || (place !== "cornerRight" && place !== "cornerLeft")) return null;
  const end = rowEnds?.[place === "cornerRight" ? "right" : "left"];
  return end && end.sizes ? cornerPlace({ ...end, sizes: end.sizes }, s, place, filler, stripOn(), planMetric(), said) : null;
}

/** How a new cabinet would stand at a dead corner now (its strip, the anchor's, where it stands), or null when it is not going to one. @param {Sizes} s */
function deadNow(s) {
  const side = deadSide(place);
  if (editing !== null || !anchor || !side) return null;
  const end = rowEnds?.[side];
  return end && end.sizes ? deadCorner({ ...end, sizes: end.sizes }, s, side, filler, planMetric(), said) : null;
}

/** What the next step is chosen from (nextstep.js), now. */
const stepState = () => ({ cabinets: taken.size, hasProject: project !== null, room: roomHolds, selected: editing !== null });

/** Keep the note, the summary and the button saying what Generate will do. */
async function explain() {
  const m = planMetric();
  // Planned once, with its ends, fillers and skin: what cannot be built among them is refused too.
  const round = cornerNow(sizes);
  const corner = round ?? deadNow(sizes);
  const all = planCabinet(corner && !corner.error ? corner.sizes : sizes, m);
  const wrong = corner?.error ?? all.error;
  const what = phrase(sizes, units.format, m, unit);
  const planned = wrong ? null : all;
  /** @type {Record<string, Record<string, unknown>>} */
  const fields = {
    generate: { label: generateLabel(place, anchor?.name ?? null, editing !== null), disabled: !!wrong },
    status:
      editing !== null && why
        ? { text: why, tone: "warning" }
        : wrong
          ? { text: editing === null ? wrong : `${wrong} The cabinet keeps its last good build.`, tone: "warning" }
          : editing === null
            ? { text: withNext(`Adds ${freeName(sizes.name, taken)}: ${what}${anchor && place !== "apart" ? `, ${place === "right" ? "right of" : place === "left" ? "left of" : deadSide(place) ? "at a dead corner, " + deadSide(place) + " of" : "around the corner from"} ${anchor.name}'s row` : ""}.`, stepState()), tone: "info" }
            : { text: withNext(`${sizes.name} is selected: this panel edits it. New cabinet starts the next one.`, stepState()), tone: "info" },
    summary: { text: planned ? summary(sizes, planned, m) : "" },
  };
  if (editing !== null && replace) fields.replace = { disabled: !!wrong };
  // The strip's tick follows the cabinet it goes round (that one may have been made blind since).
  if (round) fields.stripOn = { value: stripOn() };
  // The Sheet select follows the thicknesses (typed by hand, it says so) without redrawing the field being typed in.
  if (project?.stocks.length && view === "secMaterials") {
    fields.sheet = { value: /** @type {{ value: string }} */ (sheetField(sizes)).value };
    if (sizes.layout !== "shelves") fields.frontsSheet = { value: /** @type {{ value: string }} */ (frontsField(sizes)).value };
  }
  // Each group's heading says what is in it now.
  for (const sec of SECTIONS) if (sec.applies()) fields[sec.id] = { summary: capSummary(sec.summary()) };
  if (view === "secSize") fields.finishedSize = { text: finishedLine(sizes, exactSaid) };
  if (view === "secCuts") fields.holes = { rows: planned ? planned.rows : [] };
  if (view === "secTests") explainTests(fields, planned);
  if (view === "secBand") explainBand(fields, planned);
  if (view === "secTrim") {
    const warn = [...trimChecks(sizes, m, said), ...(editing !== null ? aroundChecks : [])];
    fields.trimChecks = warn.length ? { text: warn.join(" "), tone: "warning" } : { text: editing !== null ? "Nothing to warn of." : "Nothing to warn of in its own settings. The cabinets beside and over its openings are checked once it is made.", tone: "info" };
    if (editing !== null) for (const f of aroundFixes) fields[`blind_${f.id}_${f.side}`] = { label: blindFixLabel(f.name, f.side) };
  }
  await send(panel, fields);
}

/** The sync running now, and whether another was asked for while it ran. */
let syncing = /** @type {Promise<void> | null} */ (null);
let syncAgain = false;
/**
 * The selection moved or the model changed: bring both panels up to date. One at a time: the
 * events come in bursts (a rebuild is a selection change and a document change), and two
 * syncs reading the model at once could finish out of order, the older one last, leaving the
 * panel saying what was true before (a row changed under its base frame, shown unchanged).
 * One asked for while one runs makes one more run after it, with the model as it is then.
 */
function sync() {
  // A cabinet or frame being made: it syncs when it is done, and once more after that.
  if (holds) {
    syncAgain = true;
    return Promise.resolve();
  }
  if (syncing) {
    syncAgain = true;
    return syncing;
  }
  syncing = (async () => {
    try {
      do {
        syncAgain = false;
        await syncOnce();
      } while (syncAgain);
    } finally {
      syncing = null;
    }
  })();
  return syncing;
}

/** Changes to the model under way (a cabinet or frame made, cabinets lined up), and the last
 * one queued: each waits for the one before it. */
let holds = 0;
let chain = /** @type {Promise<unknown>} */ (Promise.resolve());
/**
 * Make a change with no sync in the middle of it: a sync that read the model between the
 * batch and the settings kept for it saw a cabinet with no settings, took it for someone
 * else's, and put the new-cabinet draft in the panel, which the update then kept (a cabinet
 * edited live came out named and sized as the next new one). One at a time, in the order
 * asked: two at once both read the model before either changed it (a double-click on
 * Generate made two cabinets in one place). Waits for a sync running now; syncs asked for
 * meanwhile run once, after.
 * @template T @param {() => Promise<T>} fn @returns {Promise<T>}
 */
async function exclusive(fn) {
  holds++;
  const run = chain.then(async () => {
    while (syncing) await syncing;
    return fn();
  });
  chain = run.then(
    () => {},
    () => {},
  );
  try {
    return await run;
  } finally {
    holds--;
    if (!holds && syncAgain) void sync();
  }
}

/** A button press (or the frame tool's click, or the command) being handled: a second one
 * meanwhile is dropped, so a double-click does it once. */
let pressing = false;
/** @template T @param {() => Promise<T>} fn @returns {Promise<T | undefined>} */
async function press(fn) {
  if (pressing) return undefined;
  pressing = true;
  try {
    return await fn();
  } finally {
    pressing = false;
  }
}

/** Why a cabinet is not rebuilt as the panel changes, or null. @param {Focus} f @param {Snapshot} snap */
function whyNot(f, snap) {
  const name = f.node.name ?? "This cabinet";
  if (!f.sizes) return `${name} was made by an older version of this plugin, which did not keep its settings: the panel shows the settings for a new cabinet. Set them to what it should be, then press Rebuild it.`;
  if (!rigid(worldOf(snap.byId, f.node.id))) return `${name} was scaled or mirrored by hand, so it cannot be rebuilt from its settings: undo that (or delete it and make it again) to change it here.`;
  return null;
}

/** Edit the cabinet the selection is in, or go back to a new one; then the rows panel. */
async function syncOnce() {
  const snap = await snapshot();
  // A project changed in the app since the last sync: the panels are drawn again.
  if (JSON.stringify(snap.project) !== JSON.stringify(project)) {
    project = snap.project;
    shown = "";
    if (rowsReady) rowsShown = "";
  }
  const f = await focused(snap);
  const id = f ? f.node.id : null;
  const key = f ? f.key : null;
  const { list } = await placed(snap);
  taken = new Set(list.map((c) => c.name));
  roomHolds = await roomOf(snap);
  // What the cabinets around the edited one's openings, and over them, say (Ends, fillers and openings).
  const around = id !== null && list.some((c) => c.id === id) ? rowOf(list, id) : [];
  aroundChecks = around.length ? checksAround(around, list, metric(), said) : [];
  aroundFixes = around.length ? blindFixes(around, list) : [];
  // The last joint ladders added, while they are in the model: what the picks name. This session's
  // record first (its write to the document may have failed), then the document's; one whose
  // ladders are gone (an Undo of the Add, deleted) names nothing.
  const cut = liveLadders(ladderCut, snap.ladders, (id) => snap.byId.get(id)?.kind === "instance");
  if (JSON.stringify(cut) !== JSON.stringify(ladderCut)) {
    ladderCut = cut;
    picks = {};
  }
  // The cabinet a new one goes against: this one, else the last one made or edited (kept in
  // the document only when one is made or rebuilt: a click writes nothing).
  if (id !== null) lastId = id;
  const was = anchor;
  anchor = anchorCabinet(id, snap, list);
  const anchorRow = anchor ? rowOf(list, anchor.id) : [];
  rowEnds = anchorRow.length ? { left: anchorRow[0], right: anchorRow[anchorRow.length - 1] } : null;
  if (was?.name !== anchor?.name) stripChoice = null;
  // The Where it goes labels name it: redraw only when that changes. A rebuilt cabinet has a new id
  // and the same name; redrawing then would throw away what is being typed in the panel.
  if (!!was !== !!anchor || was?.name !== anchor?.name) shown = "";
  // Another cabinet, or the same one with other parts (an edit in place undone or redone).
  if (id !== editing || key !== editingKey) {
    const same = id !== null && id === editing;
    // A change still waiting for the cabinet the panel showed is made to that cabinet now.
    if (pending && pending.id !== id) void flushEdit();
    editing = id;
    editingKey = key;
    typedWidth = false;
    presetId = "";
    kept = f?.sizes ?? null;
    keptUnits = f ? f.metric : metric();
    why = f ? whyNot(f, snap) : null;
    replace = f && !f.sizes ? "Rebuild it" : null;
    // The same cabinet with a change of the panel's still waiting: what was typed stays.
    if (!(same && pending?.id === id)) sizes = f ? (f.sizes ?? draft) : draft;
    if (!SECTIONS.some((x) => x.id === view && x.applies())) view = "";
    shown = "";
  }
  await refresh();
  await rowsSync(snap);
}

/** The cabinet selected or worked on last in this session (the document keeps the last made). */
let lastId = /** @type {number | null} */ (null);

/** The cabinet a new one goes against, if it is still in the model: the one edited, else the
 * last one worked on, else the newest kept that is still there (an Undo took the last away).
 * @param {number | null} editingId @param {Snapshot} snap @param {Placed[]} list */
function anchorCabinet(editingId, snap, list) {
  const byId = new Map(list.map((c) => [c.id, c]));
  for (const id of [editingId, lastId, snap.last]) {
    const c = id == null ? undefined : byId.get(id);
    if (c) return { id: c.id, name: c.name };
  }
  const keys = Object.keys(snap.cabinets);
  for (let i = keys.length - 1; i >= 0; i--) {
    const m = /^n(\d+)$/.exec(keys[i]);
    const c = m ? byId.get(Number(m[1])) : undefined;
    if (c) return { id: c.id, name: c.name };
  }
  return null;
}

/** Each material a batch adds, once: those the model lacks (so a stock chosen for one is kept). */
async function materialsToAdd() {
  const have = new Set((await model.materials()).map((m) => m.name));
  const finishes = await storage.app.get("finishes");
  return (/** @type {{ name: string, color: [number, number, number, number] }[]} */ list) => {
    const out = inFinish(list.filter((m) => !have.has(m.name)), finishes);
    for (const m of out) have.add(m.name);
    return out;
  };
}

/** The materials a cabinet's parts are in, with its sink's. @param {import("./cabinet.js").Sizes} s */
const sheetsOf = (s) => [...materialsFor(s.stock, s.doorStock), ...(sinkShown(s).length ? [SINK] : [])];

/** Add parts to a batch at `frame`, each part's grain and hardware (its `bom`, for the shopping
 * list) set through its first copy; returns the copies, to wrap into a component. Set on the
 * part's component, the hardware is counted once per copy: a copied cabinet doubles it, a
 * deleted one takes it away. A grain-matched front (match.js) is kept together with the
 * cabinet's other fronts (`set_together`); each is a part of one copy. @param {import("sawhorse").FollowBatch} batch
 * @param {import("./cabinet.js").Part[]} parts @param {Frame} frame
 * @param {{ name: string, color: [number, number, number, number] }[]} materials */
function addParts(batch, parts, frame, materials) {
  const imported = batch.op(flatImportOp(parts, frame, materials));
  /** @type {import("sawhorse").Item[]} */
  const items = [];
  let k = 0;
  for (const part of parts) {
    const first = imported.get(`groups.${k}`);
    for (let c = 0; c < part.copies.length; c++) items.push({ node: imported.get(`groups.${k++}`) });
    // "length" is every part's grain until said otherwise.
    if (part.grain !== "length") batch.op({ op: "set_grain", part: { node: first }, grain: part.grain });
    if (part.bom?.length) batch.op({ op: "set_bom", part: { node: first }, bom: part.bom });
    if (part.bought) batch.op({ op: "set_include", part: { node: first }, include: false });
    if (part.together) batch.op({ op: "set_together", part: { node: first }, together: part.together });
  }
  return items;
}

/** A rebuilt cabinet or frame keeps what was set on it by hand: its tag, and hidden.
 * @param {import("sawhorse").FollowBatch} batch @param {import("sawhorse").Ref} ref @param {import("sawhorse").Node} was */
function carryOver(batch, ref, was) {
  if (was.tag) batch.setTag([{ node: ref.node }], was.tag);
  if (was.hidden) batch.op({ op: "set_hidden", items: [{ node: ref.node }], hidden: true });
}

/** The open group or component's frame in the model (where new parts are made). */
async function contextFrame() {
  const ctx = (await model.document()).context;
  if (ctx == null) return IDENTITY;
  return worldOf(new Map((await model.nodes()).map((n) => [n.id, n])), ctx);
}

/** Whether the selection now is all in one node (the cabinet or frame about to be rebuilt): it
 * is selected again once rebuilt. Not when nothing is selected (empty space was clicked
 * meanwhile), or something else is. @param {Snapshot} snap @param {number} id */
async function selectedIn(snap, id) {
  const sel = await model.selection();
  if (!sel.length) return false;
  for (const it of sel) {
    const start = it.kind === "instance" || it.kind === "group" ? it.id : it.kind === "solid" ? ((await model.solid(it.id))?.parent ?? null) : it.kind === "face" ? ((await model.solid(it.solid))?.parent ?? null) : null;
    let n = start == null ? undefined : snap.byId.get(start);
    while (n && n.id !== id) n = n.parent == null ? undefined : snap.byId.get(n.parent);
    if (!n) return false;
  }
  return true;
}

/** The open group or component and each one holding it, innermost first. @param {Snapshot} snap */
function openPath(snap) {
  const out = [];
  for (let n = snap.context == null ? undefined : snap.byId.get(snap.context); n; n = n.parent == null ? undefined : snap.byId.get(n.parent)) out.push(n);
  return out;
}

/** What the plugin did not make inside a cabinet or frame (it is rebuilt from its settings,
 * and these would go with it), named: nodes not among the parts it was made with, and, when
 * the whole instance is replaced, solids drawn straight into it.
 * @param {Snapshot} snap @param {import("./keep.js").Stamp} stamp @param {number} id @param {boolean} solidsToo */
async function strangersIn(snap, stamp, id, solidsToo) {
  const out = strangers(stamp, snap.kids.get(id) ?? []).map((c) => snap.byId.get(c)?.label ?? "a group");
  if (solidsToo && typeof stamp.p === "number") for (const sol of await model.solids()) if (sol.parent === id) out.push("a solid");
  return out;
}
/** "Cabinet 1 holds a solid and Drawer this plugin did not make" and the rest. @param {string} name @param {string[]} what @param {string} out the way to rebuild anyway */
function holdsText(name, what, out) {
  const list = what.length > 3 ? `${what.slice(0, 3).join(", ")} and ${what.length - 3} more` : what.join(", ");
  return `${name} holds ${what.length === 1 ? "something" : `${what.length} things`} this plugin did not make (${list}): rebuilding it would delete ${what.length === 1 ? "it" : "them"}. Move ${what.length === 1 ? "it" : "them"} out first, or ${out}.`;
}

let timer = /** @type {ReturnType<typeof setTimeout> | null} */ (null);
/** A change made in the panel, not yet built: the cabinet it is for (its id, which follows it
 * through rebuilds), the settings, and the document it was made in. Bound to its cabinet, not
 * to the panel: a click on another cabinet before it is built does not lose it, or send it
 * there. @type {{ id: number, sizes: Sizes, doc: number } | null} */
let pending = null;
/** Changes handed on to be built and not built yet (their ids follow rebuilds, as pending's). */
const queued = /** @type {Set<{ id: number, sizes: Sizes, doc: number }>} */ (new Set());
/** Counts documents opened: a change made in one is never built in the next. */
let docCount = 0;
/** A cabinet rebuilt from outside has a new id: what is waiting for it follows. @param {number} from @param {number} to */
function retarget(from, to) {
  if (pending && pending.id === from) pending.id = to;
  for (const q of queued) if (q.id === from) q.id = to;
}
/** Rebuild the cabinet being edited a moment after the last change. */
function liveUpdate() {
  if (editing === null) return;
  pending = { id: editing, sizes, doc: docCount };
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void flushEdit(), 250);
}
/** Build the change waiting now, if any (after whatever is being built). */
function flushEdit() {
  if (timer) clearTimeout(timer);
  timer = null;
  const p = pending;
  pending = null;
  if (!p) return Promise.resolve();
  queued.add(p);
  return exclusive(async () => {
    if (p.doc === docCount) await generateNow("update", p.sizes, p.id);
  })
    .catch((e) => ui.notify(`Could not update the cabinet: ${e instanceof Error ? e.message : String(e)}`, { kind: "error" }))
    .finally(() => queued.delete(p));
}

/**
 * New cabinet: the panel leaves the cabinet it edits and shows the next cabinet's draft,
 * numbered on. A change still waiting is built first, on the cabinet it was made for. The
 * selection is cleared with it, so the next change is the draft's, not that cabinet's (a click
 * on empty space does the same through the selection).
 */
async function startNew() {
  await flushEdit();
  if (editing !== null) {
    editing = null;
    editingKey = null;
    typedWidth = false;
    presetId = "";
    kept = null;
    why = null;
    replace = null;
    sizes = draft;
    if (!SECTIONS.some((x) => x.id === view && x.applies())) view = "";
    shown = "";
    await model.select([]);
  }
  await refresh();
  await ui.notify(`New cabinet: ${freeName(draft.name, taken)}. Generate adds it.`);
}

/** A change to a cabinet was refused: the panel goes back to what the model is. @param {number} id */
async function restore(id) {
  if (pending && pending.id === id) {
    pending = null;
    if (timer) clearTimeout(timer);
    timer = null;
  }
  if (editing === id && kept) {
    sizes = kept;
    shown = "";
  }
  await syncOnce();
}

/**
 * Make a new cabinet beside the model. One batch, one undo step: the parts at the top level
 * (so each part's grain is set through its instance), then wrapped into the cabinet's component.
 * @param {"new"} mode @param {Sizes} s
 */
function generate(mode, s) {
  return exclusive(() => generateNow(mode, s));
}

/**
 * The anchor of a dead corner, to be rebuilt with its strip in the same batch as the new cabinet:
 * what the batch needs of it, or null after saying (a warning) why not. As a rebuild in place from
 * outside refuses: a cabinet scaled or mirrored by hand, one made before settings were kept, one open
 * for editing, one holding what the plugin did not make.
 * @param {Snapshot} snap @param {Placed} end @param {Sizes} sizes the anchor's settings with the strip
 */
async function anchorRebuild(snap, end, sizes) {
  const refuse = async (/** @type {string} */ text) => {
    await ui.notify(text, { kind: "warning" });
    return null;
  };
  const own = end.node;
  const f0 = focusOf(snap, own);
  const scaled = f0 ? whyNot(f0, snap) : null;
  if (!f0 || !f0.sizes || !f0.kept) return refuse(scaled ?? `${end.name} cannot be rebuilt from its settings: change Where it goes.`);
  if (scaled) return refuse(`${scaled} The dead corner needs it rebuilt with its strip: change Where it goes.`);
  if (openPath(snap).some((n) => n.id === own.id)) return refuse(`Leave ${end.name} first (Esc): the dead corner rebuilds it with its strip.`);
  const extra = await strangersIn(snap, f0.kept, f0.owner, true);
  if (extra.length) return refuse(holdsText(end.name, extra, "change Where it goes"));
  const planned = planCabinet(sizes, f0.metric);
  if (planned.error) return refuse(planned.error);
  const f = units.format;
  const label = `${sizes.name} ${f(sizes.width)} x ${f(sizes.height)} x ${f(sizes.depth)}`;
  // Its copies keep the old component, and go on as cabinets with the settings it had.
  const adopt = f0.owner === own.id && own.definition != null ? (snap.copies.get(own.definition) ?? []).filter((c) => c !== own.id) : [];
  return { own, f0, sizes, m: f0.metric, planned, frame: compose(/** @type {Frame} */ (own.transform), f0.frame), label, adopt };
}

/**
 * Make a cabinet: a new one, or `target` again in its place (one undo step either way). A
 * cabinet open for editing (double-clicked) is rebuilt from inside instead: new parts in, old
 * parts out, the same cabinet.
 * @param {"new" | "update"} mode @param {Sizes} s the settings, read once
 * @param {number | null} [target] the cabinet to rebuild
 * @param {boolean} [force] rebuild it although its settings were never kept, or it holds what the plugin did not make
 * @param {{ frame: Frame } | null} [over] a new cabinet at this frame (over a refrigerator), not against a row
 * @param {{ rowShift: number, lift?: number, fitOpening?: boolean } | null} [extra] a rebuilt cabinet's whole row moves this far along itself as well (filling the space left at a row's left end: the row grows left); `lift` raises the rebuilt cabinet (its toe kick taken off: the box stays where it was)
 */
async function generateNow(mode, s, target = null, force = false, extra = null, over = null) {
  const snap = await snapshot();
  /** @type {Focus | null} */
  let f0 = null;
  if (mode === "update") {
    const node = target == null ? undefined : snap.byId.get(target);
    f0 = node ? focusOf(snap, node) : null;
    // Gone (deleted, or undone): nothing to update.
    if (!f0) return;
  }
  const own = f0 ? f0.node : null;
  // A cabinet is planned in its own units, whatever the document's are now.
  const m = f0 ? f0.metric : metric();
  const { list } = await placed(snap);
  // Round a corner, the new cabinet may take a filler strip on its near side (blindrow.js).
  const typed = s;
  /** @type {ReturnType<typeof cornerPlace> | null} */
  let corner = null;
  /** At a dead corner: the strips and the new cabinet's frame, and the anchor to rebuild with its strip, in the same step. @type {ReturnType<typeof deadCorner> | null} */
  let dead = null;
  /** @type {Awaited<ReturnType<typeof anchorRebuild>>} */
  let rebuild = null;
  const deadAt = deadSide(place);
  if (mode === "new" && !over && anchor && place !== "apart") {
    const row = rowOf(list, anchor.id);
    const end = place === "right" || place === "cornerRight" || place === "deadRight" ? row[row.length - 1] : row[0];
    if (end && end.sizes && deadAt) {
      dead = deadCorner({ ...end, sizes: end.sizes }, s, deadAt, filler, m, said);
      if (dead.error) {
        await ui.notify(dead.error, { kind: "warning" });
        return;
      }
      s = dead.sizes;
      rebuild = await anchorRebuild(snap, end, dead.endSizes);
      if (!rebuild) return;
    } else if (end && end.sizes) {
      corner = cornerPlace({ ...end, sizes: end.sizes }, s, /** @type {import("./row.js").Place} */ (place), filler, stripOn(), m, said);
      if (corner.error) {
        await ui.notify(corner.error, { kind: "warning" });
        return;
      }
      s = corner.sizes;
    }
  }
  const planned = planCabinet(s, m);
  if (planned.error) {
    // A live change that cannot be made: the panel's note says why.
    if (mode === "new" || force) await ui.notify(planned.error, { kind: "warning" });
    return;
  }
  const path = openPath(snap);
  const inside = !!own && snap.context === own.id;
  if (own && f0) {
    const refuse = async (/** @type {string} */ text) => {
      await ui.notify(text, { kind: "warning" });
      await restore(own.id);
    };
    // Open deeper than the cabinet (a part of it double-clicked): it cannot be rebuilt from there.
    if (!inside && path.some((n) => n.id === own.id)) return refuse("Leave the part (Esc) to change the cabinet.");
    const scaled = whyNot(f0, snap);
    if (scaled && f0.sizes) return refuse(scaled);
    if (!f0.sizes && !force) return;
    if (!force && f0.kept) {
      // The parts of the instance the entry is kept under (a copy's are the same, by their component).
      const extra = await strangersIn(snap, f0.kept, f0.owner, !inside);
      if (extra.length) {
        const text = holdsText(own.name ?? s.name, extra, "press Rebuild it");
        if (editing === own.id) {
          why = text;
          replace = "Rebuild it";
          shown = "";
        }
        await ui.notify(text, { kind: "warning" });
        await refresh();
        return;
      }
    }
    // Open, a wider or narrower cabinet would move the cabinets right of it: they are not in it.
    if (inside && f0.sizes && Math.abs(s.width - f0.sizes.width) > 1e-9 && rightOf(list, own.id).length) return refuse("Close the cabinet (Esc) to change its width: the cabinets right of it move with it.");
    // So would what stands beside it (a filler, an end panel, an opening): one on its left moves the cabinet itself.
    if (inside && f0.sizes) {
      const was = { ends: trimEnds(f0.sizes) };
      const now = { ends: trimEnds(s) };
      const moves = Math.abs(reach(now, "left") - reach(was, "left")) > 1e-9 || (Math.abs(reach(now, "right") - reach(was, "right")) > 1e-9 && rightOf(list, own.id).length);
      if (moves) return refuse("Close the cabinet (Esc) to change what stands beside it: the cabinet, or the cabinets right of it, move with it.");
    }
  } else {
    // Made in the open context, a new cabinet inside one of ours would go with it at its next rebuild.
    const holder = path.find((n) => focusOf(snap, n) || baseOf(snap, n));
    if (holder) {
      await ui.notify(`Leave ${holder.name ?? holder.label} first (Esc): a new cabinet cannot be made inside a cabinet or a base frame.`, { kind: "warning" });
      return;
    }
  }
  const name = mode === "new" ? (editing !== null ? nextName(s.name, new Set(list.map((c) => c.name))) : freeName(s.name, new Set(list.map((c) => c.name)))) : s.name;
  const made = { ...s, name };
  const f = units.format;
  const label = `${name} ${f(made.width)} x ${f(made.height)} x ${f(made.depth)}`;
  const batch = model.batch(own ? "Update cabinet" : "Generate cabinet");
  /** The new positions of neighbours that slide with the edited cabinet. @type {Map<number, Frame>} */
  const moved = new Map();
  /** Where the cabinet's origin goes, in the coordinates the new parts are made in. @type {Frame} */
  let frame;
  /** Where a new cabinet went against another: the way its row goes on from there. @type {PlaceNew | null} */
  let turned = null;
  if (own && f0) {
    frame = inside ? f0.frame : compose(/** @type {Frame} */ (own.transform), f0.frame);
    const old = f0.sizes;
    if (old) {
      if (extra?.lift) frame = compose(frame, translation([0, 0, extra.lift]));
      // A deeper or shallower box keeps its back where it was: on the wall.
      if (Math.abs(old.depth - made.depth) > 1e-9) frame = compose(frame, translation([0, old.depth - made.depth, 0]));
      // A wider or narrower one moves the cabinets right of it in its row along with its side,
      // and so does more or less beside it (a filler, an end panel, an opening). More or less on
      // its left moves the cabinet itself, and those right of it, by that much.
      const was = { ends: trimEnds(old) };
      const now = { ends: trimEnds(made) };
      const dl = reach(now, "left") - reach(was, "left") + (extra?.rowShift ?? 0);
      const dw = dl + made.width + reach(now, "right") - old.width - reach(was, "right");
      if (Math.abs(dl) > 1e-9) frame = compose(frame, translation([dl, 0, 0]));
      if (Math.abs(dw) > 1e-9) {
        const me = list.find((c) => c.id === own.id);
        const shift = rightOf(list, own.id);
        if (me && extra?.fitOpening) {
          // Keep paired uppers exactly over the bases they matched before the shift.
          const paired = list.filter((upper) => heightKind(upper.sizes) === "wall" && shift.some((base) => {
            if (heightKind(base.sizes) !== "base" || Math.abs(base.width - upper.width) > TOUCH) return false;
            const rel = compose(invert(base.world), upper.world);
            return unturned(rel) && Math.abs(rel.translation[0]) < TOUCH && Math.abs(rel.translation[1] + upper.depth - base.depth) < TOUCH;
          }));
          for (const upper of paired) if (!shift.includes(upper)) shift.push(upper);
          const group = snap.nodes.find((n) => n.kind === "group" && n.parent == null && (n.name === "Room" || n.label === "Room"));
          const ids = shift.map((c) => c.id);
          if (Math.abs(dl) > TOUCH) ids.push(own.id);
          const error = await plugin.ask("com.sawhorse3d.room-layout", "openings", { group: group?.id, ids, delta: dw }).catch(() => false);
          if (error !== null) return void (await ui.notify(typeof error === "string" ? error : "Reopen Room layout to check the opening first.", { kind: "warning" }));
        }
        if (me) for (const c of shift) {
          const delta = applyVector(me.world, [dw, 0, 0]);
          moved.set(c.id, compose(translation(delta), c.world));
          batch.transform([{ node: c.id }], slide(c.parent, delta));
        }
      }
    }
  } else {
    const at = anchor && place !== "apart" ? list.find((c) => c.id === anchor?.id) : undefined;
    if (over) {
      // Over the refrigerator: where the space says, in the open context's axes (no row to go on from).
      frame = compose(invert(await contextFrame()), over.frame);
    } else if (at && place !== "apart") {
      // Against the anchor's row, at the end the place names.
      const row = rowOf(list, at.id);
      const end = place === "right" || place === "cornerRight" || place === "deadRight" ? row[row.length - 1] : row[0];
      frame = compose(invert(await contextFrame()), dead?.frame ?? corner?.frame ?? placeNext(end, { ...made, ends: trimEnds(made) }, /** @type {import("./row.js").Place} */ (place), filler));
      if ((place === "right" || place === "left") && heightKind(made) !== "wall") {
        const gap = besideOpening(await openings(snap), end.id, place);
        if (gap) {
          // A saved opening may already reserve some or all of the same space.
          const other = place === "right" ? "left" : "right";
          const reserved = [...(end.ends?.[place] ?? []), ...trimEnds(made)[other]].filter((x) => x.kind === "opening").reduce((n, x) => n + x.width, 0);
          if (reserved && Math.abs(reserved - gap.width) > TOUCH) return void (await ui.notify(`Allow ${said(gap.width)} for ${gap.name}. Fit the opening in Rows first.`, { kind: "warning" }));
          if (!reserved) frame = compose(frame, translation([place === "right" ? gap.width : -gap.width, 0, 0]));
        }
      }
      if (place === "cornerRight" || place === "deadRight") turned = "right";
      else if (place === "cornerLeft" || place === "deadLeft") turned = "left";
    } else {
      const b = await model.bounds();
      frame = { ...IDENTITY, translation: b ? [b.max[0] + (metric() ? 50 * MM : 2 * IN), b.min[1], 0] : [0, 0, 0] };
    }
  }
  const need = await materialsToAdd();
  const items = addParts(batch, [...planned.parts, ...sinkShown(made)], frame, need(sheetsOf(made)));
  // The old parts or the old cabinet go last: deleted first, their ids would be free for the
  // new parts, and the batch would number them differently from the same ops one by one.
  /** @type {import("sawhorse").Ref | null} */
  let cabinet = null;
  if (inside && own) {
    // Gathered into one group and deleted with it: one deletion inside an open component is
    // far quicker than one per part.
    const old = (snap.kids.get(own.id) ?? []).map((c) => ({ node: c }));
    if (old.length) {
      const g = batch.op({ op: "make_group", items: old });
      batch.op({ op: "delete_node", node: g.get("group") });
    }
  } else {
    cabinet = batch.makeComponent(items, label);
    batch.rename({ node: cabinet.node }, name);
    if (own) {
      carryOver(batch, cabinet, own);
    }
  }
  // A dead corner's anchor, rebuilt with its strip in the same batch: the same cabinet, its parts and its place.
  /** @type {import("sawhorse").Ref | null} */
  let anchorRef = null;
  if (rebuild) {
    const parts = addParts(batch, [...rebuild.planned.parts, ...sinkShown(rebuild.sizes)], rebuild.frame, need(sheetsOf(rebuild.sizes)));
    anchorRef = batch.makeComponent(parts, rebuild.label);
    batch.rename({ node: anchorRef.node }, rebuild.sizes.name);
    carryOver(batch, anchorRef, rebuild.own);
    batch.delete({ node: rebuild.own.id });
  }
  let afterFrames = null;
  if (own && !inside && f0?.sizes && Object.keys(snap.bases).length && (moved.size || made.width !== f0.sizes.width || made.depth !== f0.sizes.depth || JSON.stringify(trimEnds(made)) !== JSON.stringify(trimEnds(f0.sizes)))) {
    try {
      afterFrames = await resizeFrames(snap, list, own.id, made, frame, moved, batch, need);
    } catch (e) {
      await ui.notify(e instanceof Error ? e.message : String(e), { kind: "warning" });
      return restore(own.id);
    }
  }
  if (own && !inside) batch.delete({ node: own.id });
  // Rebuilt from outside, the cabinet gets a component of its own: its copies keep the old one,
  // and go on as cabinets with the settings it had.
  const adopt = own && f0?.kept && !inside && f0.owner === own.id && own.definition != null ? (snap.copies.get(own.definition) ?? []).filter((c) => c !== own.id) : [];
  // Selected now, it is selected again once rebuilt.
  const reselect = !!own && !!cabinet && (await selectedIn(snap, own.id));
  /** @type {import("sawhorse").BatchResult} */
  let result;
  try {
    result = await batch.commit();
  } catch (e) {
    await ui.notify(`Could not ${own ? "update" : "make"} the cabinet: ${e instanceof Error ? e.message : String(e)}`, { kind: "error" });
    if (own) await restore(own.id);
    else await syncOnce();
    return;
  }
  const id = cabinet ? /** @type {number} */ (result.value(cabinet.node)) : /** @type {number} */ (own?.id);
  // Selected before the panels say so: a click on empty space after the message is never
  // undone by the selection landing after it. A rebuilt cabinet is selected again only if it
  // was selected as it was rebuilt, and nothing else is selected since; at once, so a click
  // elsewhere just after is not overridden (no sync runs meanwhile: it waits for this).
  if (cabinet && (!own || (reselect && (await model.selection()).every((it) => it.kind === "instance" && it.id === own.id)))) await model.select([{ kind: "instance", id }]);
  // Open, the entry stays with the instance it is kept under (a copy opened changes the cabinet's component).
  const holder = cabinet || !f0 ? id : f0.owner;
  const kids = childrenOf(await model.nodes());
  // A new component's own coordinates are the model's: its origin is where the parts went.
  const mine = entry(made, m, frame, kids.get(holder) ?? []);
  /** @type {[number, Kept][]} */
  const keepList = [[holder, mine]];
  if (f0?.kept) {
    const { p: _p, n: _n, k: _k, ...was } = f0.kept;
    for (const c of adopt) if (kids.has(c)) keepList.push([c, { ...was, ...stampOf(kids.get(c) ?? []) }]);
  }
  if (rebuild && anchorRef) {
    // The anchor, rebuilt with its strip: kept as the update keeps a cabinet rebuilt from outside.
    const aid = /** @type {number} */ (result.value(anchorRef.node));
    keepList.push([aid, entry(rebuild.sizes, rebuild.m, rebuild.frame, kids.get(aid) ?? [])]);
    const { p: _p, n: _n, k: _k, ...was } = rebuild.f0.kept ?? /** @type {Kept} */ ({});
    if (rebuild.f0.kept) for (const c of rebuild.adopt) if (kids.has(c)) keepList.push([c, { ...was, ...stampOf(kids.get(c) ?? []) }]);
    retarget(rebuild.own.id, aid);
  }
  await rememberOrWarn(name, keepList);
  if (afterFrames) await afterFrames(result);
  if (own) {
    retarget(own.id, id);
    if (editing === own.id) {
      // Still the cabinet the panel shows: it is what was built (what is typed meanwhile stays).
      editing = id;
      editingKey = `n${holder}|${mine.p ?? ""}`;
      kept = made;
      why = null;
      replace = null;
      shown = "";
    }
    // Rebuilt, it has a new id: new cabinets still go against it.
    lastId = id;
    await storage.document.set(LAST, id);
  } else {
    // The next new cabinet gets the next number ("Base 1", then "Base 2"), and goes against this one.
    // It starts from the project, with this one's size, layout and doors carried (nextdraft.js), not from the strip this one took
    // nor from its end pieces, openings, blind corner or sink.
    // A cabinet over the refrigerator leaves the next new cabinet's settings as they were.
    if (!over) {
      draft = { ...nextDraft(typed, project, m), name: nextName(name, new Set([...list.map((c) => c.name), name])) };
      typedWidth = false;
      void storage.app.set("sizes", draft);
    }
    lastId = id;
    await storage.document.set(LAST, id);
    // Around a corner, the row goes on down the new wall: right of a right turn, left of a left one.
    if (turned) {
      place = turned;
      keepSetting("place", place);
    }
  }
  await syncOnce();
  if (!own) {
    const parts = planned.parts.map((p) => (p.copies.length > 1 ? `${p.name} x ${p.copies.length}` : p.name)).join(", ");
    await ui.notify(`Made ${name}: ${parts}.${rebuild && deadAt ? ` ${rebuild.sizes.name} now has its ${deadAt} filler.` : ""} It is selected, so changes now apply to it; New cabinet starts the next one.`);
    // Beside a row on a ladder base, the base is fitted to it at once; on a project whose cabinets stand on a ladder base, a row
    // with none gets one (a second step: Ctrl+Z takes the ladder back first).
    if (!over) await ladderForNew(id, name);
  }
}

/** The Room plugin owns appliance sizes. Ignore malformed replies and answers for a different group.
 * @param {Snapshot} snap */
async function openings(snap) {
  const group = snap.nodes.find((n) => n.kind === "group" && n.parent == null && (n.name === "Room" || n.label === "Room"));
  if (!group) return [];
  const raw = await plugin.ask("com.sawhorse3d.room-layout", "openings", group.id).catch(() => null);
  /** @type {{ name: string, kind: string, width: number, left: number, right: number, above: number, before: number | null, after: number | null, uppers: number[] }[]} */
  const valid = [];
  if (Array.isArray(raw)) for (const a of raw) {
    if (!a || typeof a.name !== "string" || typeof a.kind !== "string" || !(a.width > 0)) continue;
    if (![a.width, a.left, a.right, a.above].every((x) => Number.isFinite(x) && x >= 0) || !Number.isFinite(a.width + a.left + a.right)) continue;
    if (Array.isArray(a.uppers) && a.uppers.every(Number.isSafeInteger) && [a.before, a.after].every((x) => x === null || Number.isSafeInteger(x))) valid.push(a);
  }
  return valid;
}

/** @param {Awaited<ReturnType<typeof openings>>} all @param {number} id @param {"left" | "right"} side */
function besideOpening(all, id, side) {
  const match = all.filter((a) => (side === "right" ? a.before : a.after) === id);
  const a = match[0];
  return match.length === 1 ? { name: a.name, width: a.width + a.left + a.right, kind: a.kind } : null;
}

// --- a cabinet over the refrigerator -------------------------------------------------------
//
// The room's refrigerator (room-layout) is solids on the tag "Room appliances": its case, named as the appliance ("Refrigerator",
// "Refrigerator 2"), and its parts named after it ("Refrigerator, door 1"). Read from the model only. The cabinet goes between
// the cabinets either side (ours, on the same wall, reaching up into its height), from above the fridge's top and its clearance
// up to the project's upper top, its back on the wall line. Made as a new cabinet: one undo step. Its depth is then the panel's.

const APPLIANCE_TAG = "Room appliances";
const FRIDGE_CASE = /^Refrigerator( \d+)?$/;
const FRONT_PART = /, (door|drawer) \d+$/;

/** The refrigerator to go over: the one selected (or one of its parts), else the only one in the room. Null with the reason. */
/** @returns {Promise<{ error: string } | { case: import("sawhorse").Solid, parts: import("sawhorse").Solid[] }>} */
async function refrigeratorNow() {
  const solids = (await model.solids()).filter((x) => x.tag === APPLIANCE_TAG);
  const cases = solids.filter((x) => x.name !== null && FRIDGE_CASE.test(x.name));
  const sel = (await model.selection()).flatMap((it) => (it.kind === "solid" ? solids.filter((x) => x.id === it.id) : []));
  const picked = cases.find((c) => sel.some((x) => x.name !== null && (x.name === c.name || x.name.startsWith(`${c.name}, `))));
  if (picked) return { case: picked, parts: solids.filter((x) => x.name === picked.name || (x.name ?? "").startsWith(`${picked.name}, `)) };
  if (cases.length === 0) return { error: "No refrigerator found: draw one in Room layout (Appliances), or select it, then press the button again." };
  if (cases.length > 1) return { error: `There are ${cases.length} refrigerators: select the one to go over, then press the button again.` };
  const only = cases[0];
  return { case: only, parts: solids.filter((x) => x.name === only.name || (x.name ?? "").startsWith(`${only.name}, `)) };
}

/** Low and high of a box along a unit axis. @param {import("sawhorse").Bounds} b @param {number[]} a */
const extentOf = (b, a) => {
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < 3; i++) {
    lo += a[i] > 0 ? b.min[i] * a[i] : b.max[i] * a[i];
    hi += a[i] > 0 ? b.max[i] * a[i] : b.min[i] * a[i];
  }
  return [lo, hi];
};

/**
 * A new cabinet over the room's refrigerator, `depth` deep, made from `s` (the wall preset's layout). Refused with one line
 * saying what to change when the project has no heights, the fridge is not found or not upright, or there is no room above it.
 * @param {number} depth @param {Sizes} s
 */
async function overFridgeNow(depth, s) {
  const snap = await snapshot();
  const warn = (/** @type {string} */ text) => ui.notify(text, { kind: "warning" });
  const proj = snap.project;
  if (!proj?.heights) return warn("Set the project's heights first (Project setup): the cabinet over the fridge goes up to the upper top.");
  if (!(depth > 0)) return warn("The depth over the fridge must be more than 0: type a depth.");
  const fridge = await refrigeratorNow();
  if ("error" in fridge) return warn(fridge.error);
  const caseBox = await model.bounds([{ kind: "solid", id: fridge.case.id }]);
  if (!caseBox) return warn("The refrigerator has no box to go over: draw it again in Room layout.");
  const dims = [0, 1, 2].map((i) => caseBox.max[i] - caseBox.min[i]);
  const upright = Math.abs(fridge.case.volume - dims[0] * dims[1] * dims[2]) <= 1e-3 * dims[0] * dims[1] * dims[2] && dims[2] >= Math.max(dims[0], dims[1]);
  if (!upright) return warn(`${fridge.case.name ?? "The refrigerator"} is not upright (its box is turned or lies on its side): set it upright in Room layout, then press the button again.`);
  const fronts = fridge.parts.filter((x) => FRONT_PART.test(x.name ?? ""));
  if (!fronts.length) return warn(`The doors of ${fridge.case.name} cannot be found: draw it again in Room layout.`);
  const frontBoxes = await Promise.all(fronts.map((x) => model.bounds([{ kind: "solid", id: x.id }])));
  const mid = (/** @type {import("sawhorse").Bounds} */ b) => [0, 1].map((i) => (b.min[i] + b.max[i]) / 2);
  const cc = mid(caseBox);
  const fc = [0, 1].map((i) => frontBoxes.reduce((t, b) => t + mid(/** @type {import("sawhorse").Bounds} */ (b))[i], 0) / frontBoxes.length);
  const off = [fc[0] - cc[0], fc[1] - cc[1]];
  // The fronts face the room: the horizontal axis the doors are offset along, toward them.
  const F = Math.abs(off[0]) >= Math.abs(off[1]) ? [Math.sign(off[0]), 0, 0] : [0, Math.sign(off[1]), 0];
  if (Math.max(Math.abs(off[0]), Math.abs(off[1])) < 0.01) return warn(`The doors of ${fridge.case.name} do not stand out from its box: draw it again in Room layout.`);
  const want = frameOver(/** @type {[number, number, number]} */ (F), 0, 0, 0, 0);
  const X = [want.linear[0][0], want.linear[1][0], want.linear[2][0]];
  const Y = [want.linear[0][1], want.linear[1][1], want.linear[2][1]];
  const alongX = (/** @type {number[]} */ p) => p[0] * X[0] + p[1] * X[1] + p[2] * X[2];
  const alongY = (/** @type {number[]} */ p) => p[0] * Y[0] + p[1] * Y[1] + p[2] * Y[2];
  // The fridge's box (its parts): its sides along the wall and its top. Its back: the case's side away from its fronts.
  const all = await model.bounds(fridge.parts.map((x) => ({ kind: "solid", id: x.id })));
  if (!all) return warn("The refrigerator has no box to go over: draw it again in Room layout.");
  const [left, right] = extentOf(all, X);
  const top = all.max[2];
  const wallFridge = extentOf(caseBox, Y)[1];
  // The cabinets of ours standing on this wall, facing the room the same way, with their faces and backs.
  const { list } = await placed(snap);
  const same = (/** @type {number[][]} */ a) => a.every((row, r) => row.every((v, c) => Math.abs(v - want.linear[r][c]) < 1e-6));
  const beside = list
    .filter((c) => same(c.world.linear))
    .map((c) => ({
      name: c.name,
      from: alongX(apply(c.world, [-reach(c, "left"), 0, 0])),
      to: alongX(apply(c.world, [c.width + reach(c, "right"), 0, 0])),
      back: alongY(apply(c.world, [0, c.depth, 0])),
      z0: c.world.translation[2],
      z1: c.world.translation[2] + c.height,
    }));
  const heights = heightsOf(proj.heights, proj.base, proj.grid);
  const matching = (await openings(snap)).filter((a) => a.kind === "refrigerator" && a.name === fridge.case.name);
  const a = matching[0];
  if (matching.length !== 1 || Math.abs(right - left - a.width) > TOUCH) return warn("Enable Room layout and check the refrigerator dimensions before adding its upper.");
  const space = overFridgeSpace({ left: left - a.left, right: right + a.right, top, side: 0, above: a.above, upperTop: heights.upperTop, beside, fmt: said });
  if ("error" in space) return warn(space.error);
  if (beside.some((c) => Math.min(c.z1, heights.upperTop) - Math.max(c.z0, space.z0) > TOUCH && Math.min(c.to, space.x1) - Math.max(c.from, space.x0) > TOUCH && c.back > wallFridge - depth && c.back <= wallFridge + TOUCH)) return warn("Clear the space over the refrigerator before adding an upper.");
  const wall = (space.left ?? space.right)?.back ?? wallFridge;
  const frame = frameOver(/** @type {[number, number, number]} */ (F), space.x0, wall, depth, space.z0);
  const made = { ...applyPreset(s, "wall", metric()), width: space.width, height: space.height, depth };
  return generateNow("new", made, null, false, null, { frame });
}

// --- uppers over a row, a base under one -------------------------------------------------------
//
// "Uppers over it": for a selected row of base cabinets, one wall cabinet per base cabinet, the same width over the same place, at
// the project's upper bottom and height, its back on the row's back line; "Base under it" the same for a row of uppers. What is
// made, and what is refused, is worked out in overrowplan.js; here it is read from the model and made in one batch (one undo step).
// The note and its button are worked out when the selection changes (rowsSync), not on every pointer move.

/** What the offer is for the selected row now. @param {Snapshot} snap @param {Placed[]} row */
async function overRowFor(snap, row) {
  const { list } = await placed(snap);
  return overRowOffer({ row, others: list, project: snap.project, draft, metric: metric(), taken: new Set(list.map((c) => c.name)), say: said, depths: overDepths });
}

/** The depth typed for the new cabinets: kept, and the note and the cabinets' plans worked out again. @param {"uppers" | "base"} mode @param {unknown} value */
async function setOverDepth(mode, value) {
  if (typeof value !== "number" || !(value > 0) || !(value < 10)) return;
  overDepths[mode] = value;
  void storage.app.set(mode === "uppers" ? "overRowUppers" : "overRowBase", value);
  await syncOnce();
}

/** The rows panel's fields for an offer: its note, and, when it can be made, the depth and the button. @param {NonNullable<typeof overRow>} o @returns {Field[]} */
function overRowFields(o) {
  /** @type {Field[]} */
  const out = [{ type: "note", id: "overRow", text: "", tone: "info" }];
  if (o.error === undefined) {
    const up = o.mode === "uppers";
    out.push(len(`overDepth_${o.mode}`, up ? "Uppers depth" : "Base depth", o.depth), help(`A starting value: the ${up ? "wall" : "base"} cabinet's own depth. Kept for next time.`), { type: "button", id: `overGo_${o.mode}`, label: o.label });
  }
  return out;
}

/** Make the offer's cabinets for the selected row, all in one undo step, each kept as a cabinet of ours. @param {"uppers" | "base"} mode */
async function overRowNow(mode) {
  const snap = await snapshot();
  const v = await rowFocus(snap);
  if (v.kind !== "row") return;
  const o = await overRowFor(snap, v.row);
  if (!o || o.mode !== mode) return;
  if (o.error !== undefined) return void (await ui.notify(o.error, { kind: "warning" }));
  // Made in the open context, a new cabinet inside one of ours would go with it at its next rebuild.
  const holder = openPath(snap).find((n) => focusOf(snap, n) || baseOf(snap, n));
  if (holder) return void (await ui.notify(`Leave ${holder.name ?? holder.label} first (Esc): a new cabinet cannot be made inside a cabinet or a base frame.`, { kind: "warning" }));
  const batch = model.batch(mode === "uppers" ? "Uppers over the row" : "Base under the row");
  const add = await materialsToAdd();
  const ctx = invert(await contextFrame());
  const refs = o.made.map((m) => {
    const frame = compose(ctx, m.frame);
    const items = addParts(batch, [...m.planned.parts, ...sinkShown(m.sizes)], frame, add(sheetsOf(m.sizes)));
    const ref = batch.makeComponent(items, `${m.sizes.name} ${f(m.sizes.width)} x ${f(m.sizes.height)} x ${f(m.sizes.depth)}`);
    batch.rename({ node: ref.node }, m.sizes.name);
    return { m, frame, ref };
  });
  /** @type {import("sawhorse").BatchResult} */
  let result;
  try {
    result = await batch.commit();
  } catch (e) {
    await ui.notify(`Could not make the cabinets: ${e instanceof Error ? e.message : String(e)}`, { kind: "error" });
    await syncOnce();
    return;
  }
  const ids = refs.map((r) => /** @type {number} */ (result.value(r.ref.node)));
  const kids = childrenOf(await model.nodes());
  const m = metric();
  await rememberOrWarn(refs.map((r) => r.m.sizes.name).join(", "), refs.map((r, i) => /** @type {[number, Kept]} */ ([ids[i], entry(r.m.sizes, m, r.frame, kids.get(ids[i]) ?? [])])));
  await model.select(ids.map((id) => ({ kind: "instance", id })));
  await syncOnce();
  await ui.notify(o.done);
}

// --- a run's cabinets, for the Room layout plugin ------------------------------------------------
//
// Two requests the room asks (plugin.json `contributes.requests`; runmake.js works them out and checks everything it is sent):
// "run-offers", what widths of a cabinet fit a run (nothing is changed), and "make-on-run", the cabinets at the places the
// room worked out, named by its labels, in one batch (one undo step). On a ladder project a base or tall row is then put on a
// ladder base as "Put the row on a ladder base" does: its own batch, so a second undo step. A refusal throws one line.

/** "make-on-run". @param {unknown} data @returns {Promise<{ ids: number[], names: string[], ladder: string | null }>} */
function makeOnRun(data) {
  return exclusive(async () => {
    const snap = await snapshot();
    const { list } = await placed(snap);
    const run = planMake(data, { draft, project: snap.project, metric: metric(), others: list, taken: new Set(list.map((c) => c.name)) });
    // Made in the open context, a new cabinet inside one of ours would go with it at its next rebuild.
    const holder = openPath(snap).find((n) => focusOf(snap, n) || baseOf(snap, n));
    if (holder) throw new Error(`Leave ${holder.name ?? holder.label} first (Esc): a new cabinet cannot be made inside a cabinet or a base frame.`);
    const batch = model.batch(run.title);
    const add = await materialsToAdd();
    const ctx = invert(await contextFrame());
    const refs = run.made.map((m) => {
      const frame = compose(ctx, m.frame);
      const items = addParts(batch, [...m.planned.parts, ...sinkShown(m.sizes)], frame, add(sheetsOf(m.sizes)));
      const ref = batch.makeComponent(items, `${m.sizes.name} ${f(m.sizes.width)} x ${f(m.sizes.height)} x ${f(m.sizes.depth)}`);
      batch.rename({ node: ref.node }, m.name);
      return { m, frame, ref };
    });
    /** @type {import("sawhorse").BatchResult} */
    let result;
    try {
      result = await batch.commit();
    } catch (e) {
      await syncOnce();
      throw new Error(`Could not make the cabinets: ${e instanceof Error ? e.message : String(e)}`);
    }
    const ids = refs.map((r) => /** @type {number} */ (result.value(r.ref.node)));
    const kids = childrenOf(await model.nodes());
    await rememberOrWarn(refs.map((r) => r.m.sizes.name).join(", "), refs.map((r, i) => /** @type {[number, Kept]} */ ([ids[i], entry(r.m.sizes, metric(), r.frame, kids.get(ids[i]) ?? [])])));
    const row = ids.slice(0, run.lowerCount ?? ids.length);
    await model.select(row.map((id) => ({ kind: "instance", id })));
    const ladder = run.ladder ? await ladderUnder(row) : null;
    await syncOnce();
    return { ids, names: refs.map((r) => r.m.name), ladder };
  });
}

/** The row the cabinets just made stand in, on a ladder base: made as "Put the row on a ladder base" makes it, or, when the row
 * already stands on one, fitted to it as Generate fits it. The frame's name, or null when none was made (its own line says why).
 * Inside the exclusive section. @param {number[]} ids @returns {Promise<string | null>} */
async function ladderUnder(ids) {
  const snap = await snapshot();
  const v = await rowFocus(snap);
  if (v.kind !== "row") return null;
  if (!v.base) return (await buildBaseNow({ kind: "make", sizes: ladderFor(baseDraft, snap.project) }))?.name ?? null;
  await fitLadderToNew(ids[0]);
  return v.base.node.name ?? null;
}

// --- rows and base frames -------------------------------------------------------------------
//
// A second panel. Select a cabinet: it names the row the cabinet stands in (cabinets side by
// side, backs in line) and plans the base frame for it, with its cut list; select several to
// line them up. Select a base frame: its own settings, every change rebuilding it in place.

/** @typedef {import("./row.js").BaseSizes} BaseSizes */
/** Each base frame's settings and frame (as a cabinet's), the row it was made for (its
 * length, depth and fingerprint), and the parts it was made with (keep.js), by instance id,
 * in the document.
 * @typedef {{ sizes: Partial<BaseSizes>, frame: Frame, length: number, depth: number, fit: string, p?: number, n?: number, k?: number[] }} KeptBase */
const BASES = "bases";
async function bases() {
  const all = await storage.document.get(BASES);
  return /** @type {Record<string, KeptBase>} */ (all && typeof all === "object" && !Array.isArray(all) ? all : {});
}
/** @param {number} id @param {KeptBase} kept */
async function rememberBase(id, kept) {
  const all = await bases();
  delete all[`n${id}`];
  all[`n${id}`] = kept;
  await storage.document.set(BASES, prune(all, liveKeysOf(all, await model.nodes()), BUDGET.bases));
}
/** What is kept for an instance, if it is a base frame of ours (made with the parts it holds).
 * @param {Snapshot} snap @param {import("sawhorse").Node} node @returns {KeptBase | null} */
function baseOf(snap, node) {
  const kept = node.kind === "instance" ? snap.bases[`n${node.id}`] : undefined;
  return kept && typeof kept === "object" && describes(kept, snap.kids.get(node.id) ?? []) ? kept : null;
}

/** A base frame of ours where it stands. @typedef {{ id: number, node: import("sawhorse").Node, sizes: BaseSizes, world: Frame, parent: Frame, frame: Frame, kept: KeptBase }} PlacedBase */
/** @param {Map<number, import("sawhorse").Node>} byId @param {Snapshot} snap */
async function placedBases(byId, snap) {
  /** @type {PlacedBase[]} */
  const out = [];
  for (const key of Object.keys(snap.bases)) {
    const node = byId.get(Number(key.slice(1)));
    const kept = node ? baseOf(snap, node) : null;
    if (!node || !kept) continue;
    // Read with suspicion: a frame, a length and a depth, or it is not one of ours.
    const frame = validFrame(kept.frame);
    if (!frame || !(kept.length > 0 && Number.isFinite(kept.length)) || !(kept.depth > 0 && Number.isFinite(kept.depth))) continue;
    const world = compose(compose(worldOf(byId, node.parent), /** @type {Frame} */ (node.transform)), frame);
    out.push({ id: node.id, node, sizes: normalizeBase(kept.sizes, metric()), world, parent: worldOf(byId, node.parent), frame, kept: { ...kept, frame, fit: typeof kept.fit === "string" ? kept.fit : "" } });
  }
  return out;
}


/** What the rows panel shows: nothing of ours; a row (from a selected cabinet); or a base frame.
 * A row's `floor` is the part of it a ladder base runs under (row.js floorRow: the selected cabinet and its neighbours as far as
 * the first upper; empty when the selected cabinet is an upper), its `ladder` says which frames it stands on and which cabinets are on none (ladderfit.js), and the `base` of a row is its first frame. The `row` of
 * a base frame is the floor part it stands under.
 * @typedef {{ kind: "none" } | { kind: "row", row: Placed[], floor: Placed[], selected: Placed[], base: PlacedBase | null, ladder: import("./ladderfit.js").LadderState } | { kind: "base", base: PlacedBase, row: Placed[] }} RowView */
/** @type {RowView} */
let rowView = { kind: "none" };
/** The base frame settings for a new frame (kept for next time). */
const savedBase = /** @type {Partial<BaseSizes> | null} */ (await storage.app.get("base"));
let baseDraft = normalizeBase(savedBase, metric());
// On a ladder base with a laminate facing (the project's), a new frame starts with its front rails faced, unless a skin was ever chosen.
if (project?.base === "frame" && project.facing && !(savedBase && typeof savedBase === "object" && "skin" in savedBase)) baseDraft = { ...baseDraft, skin: "facing" };
// With the project's heights, a new frame starts at the project's ladder (and its lumber), for each field the saved draft never held.
if (project?.base === "frame" && project.heights) baseDraft = normalizeBase({ ...baseDraft, ...ladderStart(project, savedBase, lumberDefaults(metric())) }, metric());
/** What the fields show: the draft, or the selected frame's settings. */
let baseSizes = baseDraft;
/** The plan the rows panel shows now (null: none, or one that cannot be made). @type {ReturnType<typeof planBase> | null} */
let plannedNow = null;
/** The rows panel is registered: until then the selection has nothing to update. */
let rowsReady = false;
/** The preview tool while it is the active tool. @type {import("sawhorse").Tool | null} */
let previewing = null;

/** What the selection is, for the rows panel. @returns {Promise<RowView>} */
async function rowFocus(/** @type {Snapshot} */ snap) {
  const { list, byId } = await placed(snap);
  const frames = await placedBases(byId, snap);
  const ours = (/** @type {number} */ id) => list.some((c) => c.id === id) || frames.some((b) => b.id === id);
  /** @param {number | null | undefined} id */
  const climb = (id) => {
    for (let n = id == null ? undefined : byId.get(id); n; n = n.parent == null ? undefined : byId.get(n.parent)) if (n.kind === "instance" && ours(n.id)) return n.id;
    return null;
  };
  const ids = new Set();
  for (const start of snap.starts) {
    const id = climb(start);
    if (id == null) return { kind: "none" };
    ids.add(id);
  }
  if (!snap.starts.length) {
    const id = climb(snap.context);
    if (id != null) ids.add(id);
  }
  const base = frames.find((b) => ids.has(b.id));
  if (base) {
    return { kind: "base", base, row: ladderRowOf(base, list) };
  }
  const selected = list.filter((c) => ids.has(c.id));
  if (!selected.length) return { kind: "none" };
  const row = rowOf(list, selected[0].id);
  const floor = floorRow(row, selected[0].id);
  const ladder = ladderState(floor, frames);
  return { kind: "row", row, floor, selected, base: ladder.frames[0] ?? null, ladder };
}

/** The row a ladder base runs under, as the frame has it: the floor part of the row of a cabinet standing on it that is not
 * an upper. Empty when none stands on it (a frame made around uppers before they were left out is not refit).
 * @param {PlacedBase} base @param {Placed[]} list @returns {Placed[]} */
function ladderRowOf(base, list) {
  const on = list.find((c) => heightKind(c.sizes) !== "wall" && standsOn(base, c));
  return on ? floorRow(rowOf(list, on.id), on.id) : [];
}

/** The cabinets a ladder base is planned for in this view (empty: none, or an upper). @param {RowView} v @returns {Placed[]} */
const ladderRow = (v) => (v.kind === "row" ? v.floor : v.kind === "base" ? v.row : []);

/** The space left on the Room layout's run under the selected row, and what fills it (filloffers.js). @typedef {{ run: string, ends: import("./filloffers.js").End[] }} Fill */
/** @type {Fill | null} */
let fill = null;
/** What "Uppers over it" / "Base under it" would make for the selected row, as of the last sync (overrowplan.js); null for none. @type {import("./overrowplan.js").Offer | null} */
let overRow = null;
/** The depth typed for each, kept for next time; null: the starting point's own depth (12 in / 300 mm for an upper). */
const overDepths = { uppers: /** @type {number | null} */ (Number(await storage.app.get("overRowUppers")) || null), base: /** @type {number | null} */ (Number(await storage.app.get("overRowBase")) || null) };
/** The run strips of the Room layout plugin's room: solids named `Run A` on the tag `Room runs`, in the top-level
 * group named `Room` (plugins/room-layout/main.js). Read in the model's axes, so only while that group has not been
 * moved or turned by hand. Null when there is no room, or the row stands on no run (or anything is not as expected).
 * @param {Snapshot} snap @param {Placed[]} row @returns {Promise<Fill | null>} */
async function fillFor(snap, row) {
  try {
    const room = snap.nodes.find((n) => n.kind === "group" && n.parent == null && (n.name === "Room" || n.label === "Room"));
    if (!room || !row.length) return null;
    const home = worldOf(snap.byId, room.id);
    if (!unturned(home) || home.translation.some((v) => Math.abs(v) > 1e-9)) return null;
    const solids = await model.solids();
    const strips = solids.filter((x) => x.tag === "Room runs" && x.parent === room.id && /^Run [A-Z]{1,2}$/.test(x.name ?? ""));
    if (!strips.length) return null;
    // The room's appliances (placeholder boxes, never cut) stand in a run's way too: the space stops at them.
    const blockers = solids.filter((x) => x.tag === "Room appliances" && x.parent === room.id).map((x) => solidBlocker(row[0].world, x, x.name ?? "Appliance"));
    /** @type {(import("./runfill.js").RunBox)[]} */
    const runs = [];
    for (const x of strips) {
      const box = stripBox(x, await model.faces(x.id), row[0].world);
      if (box) runs.push({ name: /** @type {string} */ (x.name), ...box });
    }
    const run = runUnder(row, runs);
    if (!run) return null;
    const { list } = await placed(snap);
    const others = list.filter((c) => !row.some((r) => r.id === c.id));
    const ends = fillOffers({ row, run, others, metric: metric(), fmt: said, draft, blockers });
    return ends.length ? { run: run.name, ends } : null;
  } catch (e) {
    console.error("The space left on the run could not be read:", e instanceof Error ? e.message : String(e));
    return null;
  }
}

/** The base frame's fields. @param {BaseSizes} b @returns {Field[]} */
function baseFields(b) {
  /** @type {Field[]} */
  const out = [len("height", "Height", b.height), len("setback", "Toe setback", b.setback), len("backInset", "Back inset", b.backInset)];
  out.push(pick("ends", "Ends", b.ends, [["none", "Against walls or cabinets"], ["left", "Left end shows"], ["right", "Right end shows"], ["both", "Both ends show"]]));
  out.push(help("An end that shows is set back like the front, so the toe space turns the corner."));
  out.push(pick("stock", "Stock", b.stock, [["plywood", "Plywood strips (CNC)"], ["saw", "Plywood strips, long rails on the track saw"], ["lumber", "Lumber"]]), len("thickness", "Thickness", b.thickness));
  out.push(pick("joints", "Sleepers", b.joints, [["dado", "In dados in the rails"], ["butt", "Butted between the rails"]]));
  if (b.joints === "dado") out.push(len("dadoDepth", "Dado depth", b.dadoDepth));
  out.push(len("spacing", "Sleepers at most", b.spacing), len("maxLength", "Longest piece", b.maxLength));
  out.push(pick("skin", "Toe-kick skin", b.skin, [["none", "None"], ["carcass", "Carcass plywood"], ["doors", "Door plywood"], ["back", "Back plywood"], ...(project?.facing || b.skin === "facing" ? [/** @type {[string, string]} */ (["facing", "Laminate facing"])] : [])]));
  if (b.skin === "facing") out.push(help(project?.facing ? "The front rails are faced with laminate: no plywood part is made." : "The project has no laminate facing.", `${project?.facing ? `The front rails are faced with ${project.facing.name} laminate, ${exactThickness(project.facing.thickness, metric())}: no plywood part is made.` : "The project has no laminate facing."} The toe setback must be more than its thickness.`));
  else if (b.skin !== "none") out.push(help("A strip of the row's first cabinet's stock in front of each front rail.", `As long and as tall as the rail. KCMA A161.1 (the Kitchen Cabinet Manufacturers Association's cabinet standard) asks a toe kick to be at least ${metric() ? `${KCMA.height.mm} mm` : `${KCMA.height.in} in`} high and ${metric() ? `${KCMA.depth.mm} mm` : `${KCMA.depth.in} in`} deep: less is warned of, never refused.`));
  out.push(
    help(
      "Sleepers: centre to centre, and one under every joint between cabinets.",
      b.stock === "plywood"
        ? `Longest piece: ${said(cncLength(metric()))} fits a 4 × 4 sheet inside the CNC trim; a longer row is split into ladders at the joints between cabinets. Plywood strips nest with the carcass.`
        : b.stock === "saw"
          ? `Longest piece: ${said(sawStripDefaults(metric()).maxLength)} fits a 4 × 8 inside the track saw's trim. Rails longer than ${said(cncLength(metric()))} are ripped on the track saw (Nesting › Track saw what won't fit); the sleepers stay on the CNC.`
          : "Longest piece: the boards you buy; a longer row is split into ladders at the joints between cabinets.",
    ),
  );
  return out;
}

/** Whether anything stands beside a cabinet of the row (an end panel, a filler, an opening). @param {Placed[]} row */
const hasPieces = (row) => row.some((c) => c.ends && (c.ends.left.length || c.ends.right.length));

/** The cabinets that differ from the project, with their lines: as of the last sync. @type {{ id: number, name: string, lines: import("./differ.js").Difference[] }[]} */
let diffsNow = [];
/** The doors and drawers that cannot open, per cabinet, as of the last sync (clearance.js): one line per clash or
 * warning, and the cabinet's hinge side when hinging it the other way would clear its door. */
let clashesNow = /** @type {{ id: number, name: string, hinge: "left" | "right", lines: import("./clearance.js").Line[] }[]} */ ([]);
/** The base frames off the floor, from the last sync (follow.js offFloor). @type {ReturnType<typeof offFloor>} */
let floorNow = [];

/** The frames off the floor, a line each and a button that puts it down (or up) with the cabinets on it. @returns {Field[]} */
function floorFields() {
  /** @type {Field[]} */
  const out = [];
  if (!floorNow.length) return out;
  out.push(heading("Off the floor"));
  for (const o of floorNow) {
    const name = o.base.node.name ?? "A base frame";
    out.push({ type: "note", id: `floor_note_${o.base.id}`, text: `${name} is ${said(Math.abs(o.drop))} ${o.drop > 0 ? "above" : "below"} the floor${o.cabs.length ? `, with ${o.cabs.length === 1 ? o.cabs[0].name : `${o.cabs.length} cabinets`} on it` : ""}.`, more: "A frame is made on the floor. A move that carried a height (a Mate's clicked points, a vertical Move) took it off. The fix moves the frame and the cabinets standing on it straight down to the floor, one undo step.", tone: "warning" });
    out.push({ type: "button", id: `floor_${o.base.id}`, label: "Put it on the floor" });
  }
  return out;
}

/** Put a base frame on the floor, with the cabinets standing on it: one undo step. @param {number} id */
async function floorBase(id) {
  await flushEdit();
  return exclusive(async () => {
    const snap = await snapshot();
    const { list } = await placed(snap);
    const o = offFloor(await placedBases(snap.byId, snap), list).find((x) => x.base.id === id);
    if (!o) return void (await ui.notify("That frame is on the floor now.", { kind: "info" }));
    const name = o.base.node.name ?? "The base frame";
    const stuck = [o.base.node, ...o.cabs.map((c) => c.node)].find((n) => n.locked || (n.parent ?? null) !== (snap.context ?? null));
    if (stuck) return void (await ui.notify(`${stuck.name ?? stuck.label} is locked or inside a group: unlock it, or open the group, then put the frame on the floor.`, { kind: "warning" }));
    const batch = model.batch(`Put ${name} on the floor`);
    batch.transform([{ node: o.base.id }], slide(o.base.parent, [0, 0, -o.drop]));
    for (const c of o.cabs) batch.transform([{ node: c.id }], slide(c.parent, [0, 0, -o.drop]));
    try {
      await batch.commit();
      await ui.notify(`${name} is on the floor${o.cabs.length ? `, ${o.cabs.length === 1 ? o.cabs[0].name : `${o.cabs.length} cabinets`} with it` : ""}.`);
    } catch (e) {
      await ui.notify(`Could not move ${name}: ${e instanceof Error ? e.message : String(e)}`, { kind: "error" });
    }
    await syncOnce();
  });
}
/** The blind-corner fixes for the row the rows panel shows, as of the last sync (a button each). @type {{ id: number, name: string, side: "left" | "right", width: number }[]} */
let rowFixes = [];
/** The most cabinets the list names: a kitchen full of them is one change in Project setup, not a wall of buttons. */
const MOST_DIFFS = 8;
const FIXES = { kick: "Remove its toe kick", facing: "Use the laminate facing", height: "", pulls: "Use the project's pulls", shop: "Sizes to 1/32 in" };

/** What differs from the project, one line a cabinet's difference and a button under a line with a fix (none without a project or a difference).
 * Shop sizes is one line and one button for every cabinet without it: the same change, not a wall of buttons. @returns {Field[]} */
function diffFields() {
  /** @type {Field[]} */
  const out = [];
  if (!diffsNow.length) return out;
  out.push(heading("Differs from Project setup"));
  const shop = diffsNow.filter((d) => d.lines.some((l) => l.fix === "shop"));
  const rest = diffsNow.map((d) => ({ ...d, lines: d.lines.filter((l) => l.fix !== "shop") })).filter((d) => d.lines.length);
  for (const d of rest.slice(0, MOST_DIFFS))
    d.lines.forEach((l, i) => {
      out.push({ type: "note", id: `diff_${d.id}_${i}`, text: `${d.name}: ${l.text}`, tone: "warning" });
      if (l.fix) out.push({ type: "button", id: `fix_${d.id}_${l.fix}`, label: l.label ?? FIXES[l.fix] });
    });
  if (rest.length > MOST_DIFFS) out.push(help(`And ${rest.length - MOST_DIFFS} more cabinets.`));
  if (shop.length) {
    const line = /** @type {NonNullable<(typeof shop)[number]["lines"][number]>} */ (shop[0].lines.find((l) => l.fix === "shop"));
    out.push({ type: "note", id: "diff_shop", text: `${shop.length === 1 ? shop[0].name : `${shop.length} cabinets`}: ${line.text}`, tone: "warning" });
    out.push({ type: "button", id: "fixall_shop", label: `${line.label ?? FIXES.shop}${shop.length > 1 ? `: all ${shop.length}` : ""}` });
  }
  return out;
}

/** The most clashes the list names; the rest are counted. */
const MOST_CLASHES = 8;

/** The runner a cabinet's drawers take, by its settings: the whole cabinet is planned to find it, so it is planned once for each
 * set of settings and not again at every click. @type {Map<string, ReturnType<typeof planCabinet>["runner"]>} */
const runners = new Map();
/** @param {Sizes} s @param {boolean} inMetric */
function runnerOf(s, inMetric) {
  const key = JSON.stringify([inMetric, s]);
  let r = runners.get(key);
  if (r === undefined) {
    if (runners.size > 200) runners.clear();
    runners.set(key, (r = planCabinet(s, inMetric).runner));
  }
  return r;
}

/** The clashes of every cabinet, from clearance.js, on the model as it stands (once per sync; nothing is written). The
 * room's walls and appliances count when the Room group stands where it was drawn (fillFor's rule); when it is moved they
 * do not, and a cabinet's front may clash with a wall the check does not see.
 * @param {Snapshot} snap */
async function clashesOf(snap) {
  try {
    const { list } = await placed(snap);
    if (!list.length) return [];
    const room = snap.nodes.find((n) => n.kind === "group" && n.parent == null && (n.name === "Room" || n.label === "Room"));
    /** @type {{ name: string, min: number[], max: number[] }[]} */
    const solids = [];
    if (room) {
      const home = worldOf(snap.byId, room.id);
      if (unturned(home) && home.translation.every((v) => Math.abs(v) < 1e-9))
        for (const x of await model.solids()) if ((x.tag === "Room walls" || x.tag === "Room appliances") && x.parent === room.id) solids.push({ name: x.name ?? (x.tag === "Room walls" ? "a wall" : "an appliance"), min: x.min, max: x.max });
    }
    const say = said;
    return list.flatMap((c) => {
      const zones = frontZones(c.sizes, c.metric);
      if (!zones) return [];
      const runner = zones.drawers.length ? runnerOf(c.sizes, c.metric) : null;
      const s = c.sizes;
      const blind = blindOn(s) ? (s.blind === "right" ? { x0: s.width - s.blindWidth, x1: s.width } : { x0: 0, x1: s.blindWidth }) : null;
      const lines = frontLines({ name: c.name, zones, travel: runner ? runner.nl * MM : 0, runner: runner ? `${runner.part}, ${runner.nl} mm` : "", blind }, obstaclesOf(c, list, solids), say);
      const hinge = /** @type {"left" | "right"} */ (s.hingeSide === "left" ? "right" : "left");
      return lines.length ? [{ id: c.id, name: c.name, hinge, lines }] : [];
    });
  } catch (e) {
    console.error("The doors and drawers could not be checked:", e instanceof Error ? e.message : String(e));
    return [];
  }
}

/** The doors and drawers that cannot open: a line each, its reason under Why?, and one hinge button per cabinet whose
 * other hinge side clears its door. @returns {Field[]} */
function clashFields() {
  /** @type {Field[]} */
  const out = [];
  if (!clashesNow.length) return out;
  out.push(heading("Cannot open"));
  let shown = 0;
  let more = 0;
  for (const d of clashesNow) {
    let hinged = false;
    d.lines.forEach((l, i) => {
      if (shown++ >= MOST_CLASHES) return void more++;
      out.push({ type: "note", id: `clash_${d.id}_${i}`, text: l.text, ...(l.why ? { more: l.why } : {}), tone: "warning" });
      if (l.fix === "hinge" && !hinged) {
        hinged = true;
        out.push({ type: "button", id: `hinge_${d.id}`, label: `Hinges on the ${d.hinge}` });
      }
    });
  }
  if (more) out.push(help(`And ${more} more.`));
  return out;
}

/** What the rows panel says for an upper, where the ladder base would be. */
const NO_BASE = "Uppers hang on the wall: no ladder base.";

/** @param {Snapshot} snap @param {Awaited<ReturnType<typeof openings>>} all */
async function openingFixes(snap, all) {
  if (!all.length) return [];
  const { list } = await placed(snap);
  const withOpening = list.filter((c) => c.sizes.openRight !== "none" || c.sizes.openLeft !== "none");
  const frames = await placedBases(snap.byId, snap);
  return withOpening.flatMap((c) => (/** @type {const} */ (["left", "right"])).flatMap((side) => {
    const kind = side === "right" ? c.sizes.openRight : c.sizes.openLeft;
    const width = side === "right" ? c.sizes.openRightWidth : c.sizes.openLeftWidth;
    const gap = besideOpening(all, c.id, side);
    if (kind === "none" || !gap || Math.abs(width - gap.width) <= TOUCH) return [];
    const appliance = APPLIANCES[kind].kind;
    if ((appliance === "fridge" ? "refrigerator" : appliance === "cooler" ? "wine" : appliance) !== gap.kind) return [];
    const floor = floorRow(rowOf(list, c.id), c.id);
    const overlap = floor.some((box) => frames.filter((b) => standsOn(b, box)).length > 1);
    return [{ id: c.id, side, name: c.name, width, gap, overlap }];
  }));
}

/** @type {Awaited<ReturnType<typeof openingFixes>>} */
let gapFixes = [];
/** The rows panel for what is selected. @returns {Field[]} */
function rowsBody() {
  const v = rowView;
  /** @type {Field[]} */
  const out = [...floorFields(), ...diffFields(), ...clashFields()];
  for (const x of gapFixes) {
    const key = `${x.id}_${x.side}`;
    out.unshift({ type: "note", id: `gap_${key}`, text: `${x.name} allows ${said(x.width)} on the ${x.side}. ${x.gap.name} needs ${said(x.gap.width)} including clearances.`, tone: "error" },
      x.overlap ? { type: "button", id: `showFrames_${key}`, label: "Select row to join overlapping ladders first" }
        : { type: "button", id: `fitOpening_${key}`, label: `Fit opening to ${x.gap.name.toLowerCase()} and shift row with matching uppers` });
  }
  if (v.kind === "none") {
    out.push({ type: "note", id: "row", text: "Select a cabinet to see its row and plan the base frame it stands on. Select two or more to line them up.", tone: "info" });
    out.push(help("Build a row with Where it goes: each new cabinet goes against the last, backs in line."));
    return out;
  }
  out.push({ type: "note", id: "row", text: "", tone: "info" });
  // What stands beside the cabinets (end panels, fillers, openings), along the row, and what its checks say.
  if (hasPieces(v.row)) out.push({ type: "table", id: "rowItems", columns: ["Along the row", "What", "From", "Width"], rows: [], align: ["left", "left", "right", "right"] });
  out.push({ type: "note", id: "rowChecks", text: "" }, ...blindFixFields(rowFixes));
  // Space left on a Room run at either end of the row, and what fills it: one line and its buttons per end.
  if (v.kind === "row" && fill)
    for (const e of fill.ends) {
      out.push({ type: "note", id: `fill_${e.side}`, text: e.line, tone: "info" });
      for (const o of e.offers) {
        out.push({ type: "button", id: `fill_${e.side}_${o.id}`, label: o.label });
        if (o.help) out.push({ type: "note", id: `fillhelp_${e.side}_${o.id}`, text: o.help, tone: "info" });
      }
      if (e.why) out.push({ type: "note", id: `fillwhy_${e.side}`, text: e.why, tone: "warning" });
    }
  // One placed cabinet with one hinge side (not two doors, not blind): its hinges on the other side in one step.
  if (v.kind === "row" && v.selected.length === 1) {
    const c = v.selected[0];
    // Not twice: the Cannot open list above may already show this cabinet's hinge button.
    if (doorsIn(c.sizes) && c.sizes.doors !== "two" && !blindOn(c.sizes) && !out.some((f) => f.id === `hinge_${c.id}`)) out.push({ type: "button", id: `hinge_${c.id}`, label: `Hinges on the ${c.sizes.hingeSide === "left" ? "right" : "left"}` });
  }
  if (v.kind === "row" && v.selected.length > 1 && rowOf(v.selected, v.selected[0].id).length < v.selected.length) {
    out.push({ type: "button", id: "lineUp", label: "Line up the selected cabinets" }, help("The longest row among them stays put; the others butt against its ends in the order they stand, backs in line, on its floor."));
  }
  if (v.kind === "row" && overRow) out.push(...overRowFields(overRow));
  // An upper hangs on the wall: no ladder base block at all.
  if (v.kind === "row" && !v.floor.length) {
    out.push({ type: "note", id: "noBase", text: NO_BASE, tone: "info" });
    return out;
  }
  if (v.kind === "row" && v.base) {
    // A frame that does not reach every cabinet of the row (or two frames): what is wrong, and the one fix.
    const note = ladderNote(v.ladder);
    if (note) {
      out.push({ type: "note", id: "baseOff", text: note.text, ...(note.more ? { more: note.more } : {}), tone: "warning" });
      if (note.fit) out.push({ type: "button", id: "fitBase", label: "Fit the ladder to the row", primary: true });
      for (const j of note.join ?? []) out.push({ type: "button", id: `joinBase_${j.keep}`, label: j.label, primary: (note.join ?? []).length === 1 });
    }
    out.push({ type: "button", id: "selectBase", label: `Select ${v.base.node.name ?? "its base frame"}` });
    return out;
  }
  // The button and what it makes first, the sizes to change under them: the button was under fifteen fields.
  out.push(heading("Ladder base"));
  if (v.kind === "row") out.push({ type: "button", id: "makeBase", label: "Put the row on a ladder base", primary: true });
  else out.push({ type: "button", id: "refit", label: "Fit to the row again" });
  out.push({ type: "button", id: "previewBase", label: "Show it in the model" });
  out.push({ type: "note", id: "baseStatus", text: "" });
  out.push(...baseFields(baseSizes));
  if (typeof OffscreenCanvas !== "undefined") out.push({ type: "image", id: "ladderPic", src: BLANK_PNG, alt: "The base frame from above, dimensioned", width: 320 });
  out.push({ type: "table", id: "ladderLayout", columns: ["Ladder", "Length", "Sleeper centres from its left end"], rows: [], align: ["left", "right", "left"] });
  out.push(heading("Cut list"), { type: "table", id: "baseCuts", columns: ["Part", "Qty", "Length", "Width", "Thick"], rows: [], align: ["left", "right", "right", "right", "right"] });
  out.push({ type: "note", id: "baseTotal", text: "" });
  out.push({ type: "table", id: "baseNotes", columns: ["Step", "How"], rows: [], align: ["left", "left"] });
  return out;
}

/** The material of a base frame's plywood strips: the row's first cabinet's carcass material
 * (a project sheet when it names one). @param {Placed[]} row */
const rowCarcass = (row) => stockMaterial("carcass", row[0]?.sizes?.stock).name;

/** The project's laminate facing for a base frame whose front rails are faced (none otherwise), with how this document writes a length.
 * @param {BaseSizes} b */
const facingOf = (b) => (b.skin === "facing" && project?.facing ? { ...project.facing, say: f, thick: (/** @type {number} */ m) => exactThickness(m, metric()) } : null);

/** The stock a base frame's toe-kick skin is cut from: the row's first cabinet's carcass, door or
 * back plywood (its measured thickness), or none. @param {Placed[]} row @param {BaseSizes} b */
const skinOf = (row, b) => {
  if (b.skin === "none" || b.skin === "facing" || !row[0]) return undefined;
  const s0 = row[0].sizes;
  const of = b.skin === "back" ? MATERIALS.back : stockMaterial(b.skin === "doors" ? "doors" : "carcass", s0.stock, s0.doorStock);
  return { thickness: b.skin === "back" ? s0.backThickness : b.skin === "doors" ? doorThick(s0) : s0.thickness, material: of.name, of };
};

/** Each cabinet's top above the floor once on the frame (a toe kick comes off its box). @param {Placed[]} row @param {BaseSizes} b */
const topsOnFrame = (row, b) => {
  /** @type {Map<number, number>} the first exact top of each, by the half millimetre */
  const tops = new Map();
  for (const c of row) {
    const top = b.height + c.sizes.height - (c.sizes.base === "toekick" ? c.sizes.toeKick : 0);
    if (!tops.has(Math.round(top / TOUCH))) tops.set(Math.round(top / TOUCH), top);
  }
  return [...tops.values()];
};

/** Fill in the row line, the plan's status and its cut list. */
async function explainRows() {
  const v = rowView;
  plannedNow = null;
  if (v.kind === "none") return;
  /** @type {Record<string, Record<string, unknown>>} */
  const fields = {};
  const row = v.row;
  /** The cabinets a ladder base is for: the floor part of the row (an upper has none). */
  const lr = ladderRow(v);
  if (!row.length) fields.row = { text: `No cabinets stand on ${v.kind === "base" ? (v.base.node.name ?? "this frame") : "it"} now.`, tone: "warning" };
  else {
    const lay = rowLayout(row);
    const on = v.kind === "row" && v.base ? ` · on ${v.base.node.name ?? "a base frame"}` : "";
    fields.row = { text: `Row of ${row.length}: ${row.map((c) => c.name).join(", ")} · ${said(lay.length)} long, ${said(lay.depth)} deep${on}`, tone: "info" };
    if (v.kind === "row" && v.base) {
      const note = ladderNote(v.ladder);
      if (note) fields.baseOff = { text: note.text, more: note.more ?? "" };
    }
    const x0 = lay.items.length ? lay.items[0].x0 : 0;
    const word = { cabinet: "Cabinet", panel: "End panel", filler: "Filler", opening: "Opening" };
    // The table is there only when something stands beside a cabinet (rowsBody).
    if (hasPieces(row)) fields.rowItems = { rows: lay.items.map((it) => [it.label, it.kind === "cabinet" ? word.cabinet : `${word[it.kind]}, ${it.side} of ${row[it.cab].name}`, said(it.x0 - x0), said(it.x1 - it.x0)]) };
  }
  {
    const warn = row.length ? checksAround(row, (await placed()).list, metric(), said) : [];
    // KCMA's least toe space, against a frame with a skin: the draft frame, or the row's existing frame.
    const bs = v.kind === "row" && v.base ? v.base.sizes : baseSizes;
    const skin = skinOf(lr, bs);
    if (skin) {
      const m = metric();
      const h = m ? KCMA.height.mm * MM : KCMA.height.in * IN;
      const d = m ? KCMA.depth.mm * MM : KCMA.depth.in * IN;
      if (bs.height < h - 1e-6) warn.push(`The frame is ${said(bs.height)} tall: KCMA A161.1 (the Kitchen Cabinet Manufacturers Association's cabinet standard) asks a toe kick to be at least ${m ? `${KCMA.height.mm} mm` : `${KCMA.height.in} in`} high.`);
      if (bs.setback - skin.thickness < d - 1e-6 && bs.setback - skin.thickness > 0) warn.push(`With the skin on, the toe space is ${said(bs.setback - skin.thickness)} deep: KCMA A161.1 (the Kitchen Cabinet Manufacturers Association's cabinet standard) asks for at least ${m ? `${KCMA.depth.mm} mm` : `${KCMA.depth.in} in`}.`);
    }
    fields.rowChecks = warn.length ? { text: warn.join(" "), tone: "warning" } : { text: "" };
    if (v.kind === "row" && overRow) fields.overRow = overRow.error === undefined ? { text: overRow.line, tone: "info" } : { text: overRow.error, tone: "warning" };
    for (const f of rowFixes) fields[`blind_${f.id}_${f.side}`] = { label: blindFixLabel(f.name, f.side) };
    if (v.kind === "row" && fill)
      for (const e of fill.ends) {
        fields[`fill_${e.side}`] = { text: e.line };
        for (const o of e.offers) {
          fields[`fill_${e.side}_${o.id}`] = { label: o.label };
          if (o.help) fields[`fillhelp_${e.side}_${o.id}`] = { text: o.help };
        }
        if (e.why) fields[`fillwhy_${e.side}`] = { text: e.why };
      }
  }
  if (!(v.kind === "row" && (v.base || !v.floor.length))) {
    /** @type {ReturnType<typeof planBase> | null} */
    let p = null;
    /** Why planning failed outright (a row the plan's checks did not foresee), or null. */
    let broke = null;
    try {
      if (lr.length) p = planBase(lr, baseSizes, rowCarcass(lr), skinOf(lr, baseSizes), facingOf(baseSizes));
    } catch (e) {
      broke = `A base frame cannot be planned for this row: ${e instanceof Error ? e.message : String(e)}`;
    }
    /** @type {Record<string, unknown>} */
    let status;
    if (broke) status = { text: broke, tone: "warning" };
    else if (!p) status = { text: "Select the row's cabinets to make a frame for them.", tone: "warning" };
    else if (p.error) status = { text: p.error, tone: "warning" };
    else {
      const kicks = lr.filter((c) => c.sizes.base === "toekick");
      const tops = topsOnFrame(lr, baseSizes).map((t) => said(t));
      const parts = [`${p.ladders} ${p.ladders === 1 ? "ladder" : "ladders"}, ${p.sleepers} sleepers, ${said(baseSizes.height)} tall.`];
      if (kicks.length) parts.push(`${kicks.length === lr.length ? "The cabinets' toe kicks come off" : `${kicks.map((c) => c.name).join(", ")} ${kicks.length === 1 ? "loses its" : "lose their"} toe kick${kicks.length === 1 ? "" : "s"}`}: each box is its kick shorter and stays where it is.`);
      parts.push(`Tops at ${tops.join(", ")} above the floor.`);
      // Rails a 4 x 4 bed cannot take go to the track saw; their dados would be hand work.
      const bed = cncLength(metric());
      const long = baseSizes.stock !== "lumber" && p.layout.ladders.some((l) => l.x1 - l.x0 > bed + 1e-9);
      if (long) parts.push(`Rails over ${said(bed)} are cut on the track saw (Nesting › Track saw what won't fit)${baseSizes.joints === "dado" ? ", and their dados by hand (CNC files lists them)" : ""}.`);
      if (v.kind === "base") {
        const stale = fingerprint(lr) !== v.base.kept.fit;
        const held = baseHeld.get(v.base.id);
        fields.refit = { disabled: !stale && !held };
        status = held ? { text: held, tone: "warning" } : stale ? { text: "The row has changed since this frame was made: Fit to the row again.", tone: "warning" } : { text: `${parts.join(" ")} Changes apply as you make them (Ctrl+Z undoes each).`, tone: "info" };
      } else status = { text: parts.join(" "), tone: "info" };
    }
    if (v.kind === "row") fields.makeBase = { disabled: !p || !!p.error };
    fields.baseStatus = status;
    const cuts = p && !p.error ? cutRows(p.parts) : [];
    fields.baseCuts = { rows: cuts.map((r) => [r.name, r.qty, said(r.length), said(r.width), stock(r.thickness)]) };
    const pieces = cuts.reduce((n, r) => n + r.qty, 0);
    const run = cuts.reduce((n, r) => n + r.qty * r.length, 0);
    fields.baseTotal = { text: cuts.length ? `${pieces} pieces, ${said(run)} of ${said(baseSizes.height)} ${baseSizes.stock === "plywood" ? `strips of ${stock(baseSizes.thickness)} plywood` : `by ${stock(baseSizes.thickness)} lumber`}. They are in the Cut list too, as Base front rail, Base back rail and Base sleeper.` : "" };
    fields.baseNotes = { rows: p && !p.error ? p.notes : [] };
    fields.ladderLayout = { rows: p && !p.error ? p.layout.ladders.map((l) => [l.tag, said(l.x1 - l.x0), l.sleepers.map((x) => said(x + p.layout.thickness / 2 - l.x0)).join(", ")]) : [] };
    if (typeof OffscreenCanvas !== "undefined") {
      const src = p && !p.error ? await pictureOf(p.layout, p.length) : BLANK_PNG;
      if (src) fields.ladderPic = { src };
    }
    plannedNow = p && !p.error ? p : null;
  }
  await send(rowsPanel, fields);
}

/** A 1 x 1 white PNG: the picture's place before there is a frame to draw. */
const BLANK_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";
/** The last picture drawn, by what it shows, so an unchanged plan is not drawn again. */
let picture = { key: "", src: BLANK_PNG };

/** The frame from above, dimensioned, as a PNG data URL (twice the size it shows, for a sharp
 * picture; half that when it would be over the panel's 256 KB). Null when it cannot be drawn.
 * @param {import("./row.js").Layout} layout @param {number} length */
async function pictureOf(layout, length) {
  const key = JSON.stringify([layout, length, units.system()]);
  if (key === picture.key) return picture.src;
  for (const scale of [2, 1]) {
    try {
      const pic = ladderPicture(layout, length, f, 640);
      // The panel takes no image over 2048 px a side: a narrow, deep row (a 12 in cabinet is 1157 px tall at 640 wide) is drawn smaller.
      const k = Math.min(scale, 2040 / Math.max(pic.width, pic.height));
      const canvas = new OffscreenCanvas(Math.ceil(pic.width * k), Math.ceil(pic.height * k));
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.scale(k, k);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, pic.width, pic.height);
      for (const r of pic.rects) {
        if (r.kind === "outline") {
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = "#8a8a8a";
          ctx.lineWidth = 1;
          ctx.strokeRect(r.x, r.y, r.w, r.h);
          ctx.setLineDash([]);
        } else {
          ctx.fillStyle = r.kind === "rail" ? "#d9b98c" : "#e8d3b0";
          ctx.fillRect(r.x, r.y, r.w, r.h);
          ctx.strokeStyle = "#5a4630";
          ctx.lineWidth = 1;
          ctx.strokeRect(r.x, r.y, r.w, r.h);
        }
      }
      ctx.strokeStyle = "#333333";
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (const l of pic.lines) {
        ctx.moveTo(l.x1, l.y1);
        ctx.lineTo(l.x2, l.y2);
      }
      ctx.stroke();
      ctx.fillStyle = "#1a1a1a";
      for (const t of pic.texts) {
        ctx.font = `${t.size}px sans-serif`;
        ctx.textAlign = t.align;
        ctx.fillText(t.text, t.x, t.y);
      }
      const blob = await canvas.convertToBlob({ type: "image/png" });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const src = `data:image/png;base64,${btoa(bin)}`;
      if (src.length > 250_000 && scale > 1) continue;
      picture = { key, src };
      return src;
    } catch {
      return null;
    }
  }
  return null;
}

let rowsShown = "";
async function rowsRefresh() {
  const b = rowsBody();
  const ids = idsOf(b) + JSON.stringify(gapFixes) + JSON.stringify(diffsNow) + JSON.stringify(clashesNow) + JSON.stringify(floorNow.map((o) => [o.base.id, o.drop, o.cabs.length]));
  if (ids !== rowsShown) {
    rowsShown = ids;
    lastSent.delete("rows");
    await rowsPanel.setBody(b);
  }
  await explainRows();
  await showPreview();
}

/** The cabinets in the model that differ from the project (differ.js); none without a project. @param {Snapshot} snap */
async function projectDiffs(snap, uppers = new Set()) {
  if (!snap.project) return [];
  const { list } = await placed(snap);
  return list.flatMap((c) => {
    const lines = differences(c.sizes, snap.project, (m) => exactThickness(m, c.metric), said).filter((l) => l.fix !== "height" || !uppers.has(c.id));
    return lines.length ? [{ id: c.id, name: c.name, lines }] : [];
  });
}

/**
 * Settle a difference from the project on one cabinet: rebuild only it, in one undo step. "kick"
 * takes the toe kick off as a ladder base does (the box the kick shorter, kept where it stood);
 * "facing" sets its edge banding to the project's laminate; "blind" makes it blind at `side`,
 * its blind width what the warning of a cabinet standing round the corner in front of it names
 * (blindrow.js blindFixes, read again now); "pulls" sets its pulls to the project's (pulls.js).
 * A rebuild the planner refuses changes nothing and says why.
 * "hinge" puts its hinges on the other side. @param {number} id @param {"kick" | "facing" | "height" | "pulls" | "shop" | "hinge" | "blind"} fix @param {"left" | "right"} [side] the end, for "blind"
 */
async function fixCabinet(id, fix, side) {
  await flushEdit();
  return exclusive(async () => {
    const snap = await snapshot();
    const node = snap.byId.get(id);
    const f0 = node ? focusOf(snap, node) : null;
    const proj = snap.project;
    if (!node || !f0 || !f0.sizes || (!proj && fix !== "blind" && fix !== "hinge")) return;
    const name = node.name ?? f0.sizes.name;
    if (openPath(snap).some((n) => n.id === id)) return void (await ui.notify(`Leave ${name} first (Esc): it is rebuilt from outside.`, { kind: "warning" }));
    if (fix === "facing" && !proj?.facing) return void (await ui.notify("The project has no laminate facing.", { kind: "warning" }));
    /** @type {Sizes} */
    let s;
    if (fix === "blind") {
      const { list } = await placed(snap);
      const need = blindFixes(rowOf(list, id), list).find((x) => x.id === id && x.side === side);
      if (!need) return;
      s = { ...f0.sizes, blind: need.side, blindWidth: need.width };
    } else if (fix === "height") {
      // Its kind's height from the project's heights, as the base takes it (no toe kick under a ladder base).
      const want = projectHeight(proj, heightKind(f0.sizes));
      if (want === null) return;
      s = { ...f0.sizes, height: want };
    } else if (fix === "pulls") s = { ...f0.sizes, ...pullPatch(f0.sizes, proj?.pulls ?? null) };
    else if (fix === "shop") s = { ...f0.sizes, ...shopPatch(proj) };
    else if (fix === "hinge") s = { ...f0.sizes, hingeSide: f0.sizes.hingeSide === "left" ? "right" : "left" };
    else s = fix === "kick" ? withoutKick(f0.sizes) : { ...f0.sizes, ...facingPatch(/** @type {{ thickness: number, name: string }} */ (proj?.facing)) };
    if (s === f0.sizes) return;
    const planned = planCabinet(/** @type {Sizes} */ (s), f0.metric);
    if (planned.error) return void (await ui.notify(`${name}: ${planned.error}`, { kind: "warning" }));
    await generateNow("update", /** @type {Sizes} */ (s), id, false, fix === "kick" ? { rowShift: 0, lift: f0.sizes.toeKick } : null);
  });
}

/** The base frame the fields show (its id), or null for a new frame's. */
let editingBase = /** @type {number | null} */ (null);
/** The selection moved or the model changed: show the row or the base frame it is in. */
async function rowsSync(/** @type {Snapshot} */ snap) {
  if (!rowsReady) return;
  const gaps = roomHolds === "runs" ? await openings(snap) : [];
  gapFixes = await openingFixes(snap, gaps);
  diffsNow = await projectDiffs(snap, new Set(gaps.flatMap((a) => a.uppers)));
  clashesNow = await clashesOf(snap);
  floorNow = Object.keys(snap.bases).length ? offFloor(await placedBases(snap.byId, snap), (await placed(snap)).list) : [];
  rowView = await rowFocus(snap);
  rowFixes = rowView.kind === "none" || !rowView.row.length ? [] : blindFixes(rowView.row, (await placed(snap)).list);
  fill = rowView.kind === "row" ? await fillFor(snap, rowView.row) : null;
  overRow = rowView.kind === "row" ? await overRowFor(snap, rowView.row) : null;
  const isBase = rowView.kind === "base" ? rowView.base.id : null;
  // Another frame (a frame rebuilt for a change made here keeps what is typed meanwhile).
  if (isBase !== editingBase) {
    // A change still waiting for the frame the fields showed is made to that frame now.
    if (pendingBase && pendingBase.id !== isBase) void flushBase();
    editingBase = isBase;
    baseSizes = rowView.kind === "base" ? rowView.base.sizes : baseDraft;
    rowsShown = "";
  }
  await rowsRefresh();
}

/** Panel values into base frame sizes; picking lumber or plywood starts its thickness, length and joints over. @param {string} id @param {Record<string, unknown>} values */
function readBase(id, values) {
  /** @type {Record<string, unknown>} */
  const v = {};
  for (const k of Object.keys(baseSizes)) if (k in values) v[k] = values[k];
  let next = normalizeBase({ ...baseSizes, .../** @type {Partial<BaseSizes>} */ (v) }, metric());
  if (id === "stock") {
    const d = next.stock === "lumber" ? lumberDefaults(metric()) : next.stock === "saw" ? { ...normalizeBase(null, metric()), ...sawStripDefaults(metric()) } : normalizeBase(null, metric());
    // Plywood starts at the row's carcass stock.
    const first = ladderRow(rowView)[0];
    const carcass = first ? first.sizes.thickness : d.thickness;
    next = { ...next, thickness: next.stock === "lumber" ? d.thickness : carcass, maxLength: d.maxLength, joints: d.joints };
  }
  return next;
}

const rowsPanel = await ui.registerPanel({
  id: "rows",
  title: "Rows and base frames",
  body: rowsBody(),
  onChange: (id, values) => {
    const depth = /^overDepth_(uppers|base)$/.exec(id);
    if (depth) return setOverDepth(/** @type {"uppers" | "base"} */ (depth[1]), values[id]);
    baseSizes = readBase(id, values);
    if (["stock", "joints"].includes(id)) rowsShown = "";
    if (rowView.kind === "base") liveBase();
    else {
      baseDraft = baseSizes;
      void storage.app.set("base", baseDraft);
    }
    return rowsRefresh();
  },
  onAction: (id) =>
    press(async () => {
      const v = rowView;
      const show = gapFixes.find((x) => x.overlap && id === `showFrames_${x.id}_${x.side}`);
      if (show) return model.select([{ kind: "instance", id: show.id }]);
      if (id.startsWith("fitOpening_")) {
        await flushEdit();
        return exclusive(async () => {
          const snap = await snapshot();
          const x = (await openingFixes(snap, await openings(snap))).find((q) => id === `fitOpening_${q.id}_${q.side}`);
          const cab = x && (await placed(snap)).list.find((p) => p.id === x.id);
          if (!x || !cab) return syncOnce();
          const sizes = { ...cab.sizes, [x.side === "right" ? "openRightWidth" : "openLeftWidth"]: x.gap.width };
          return generateNow("update", sizes, cab.id, false, { rowShift: 0, fitOpening: true });
        });
      }
      const blind = /^blind_(\d+)_(left|right)$/.exec(id);
      if (blind) return fixCabinet(Number(blind[1]), "blind", /** @type {"left" | "right"} */ (blind[2]));
      // Shop sizes on every cabinet the list holds without it: one cabinet after another, each its own undo step.
      if (id === "fixall_shop") {
        for (const d of diffsNow.filter((x) => x.lines.some((l) => l.fix === "shop"))) await fixCabinet(d.id, "shop");
        return;
      }
      const fix = /^fix_(\d+)_(kick|facing|height|pulls|shop)$/.exec(id);
      if (fix) return fixCabinet(Number(fix[1]), /** @type {"kick" | "facing" | "height" | "pulls" | "shop"} */ (fix[2]));
      const over = /^overGo_(uppers|base)$/.exec(id);
      if (over && v.kind === "row") {
        await flushEdit();
        return exclusive(() => overRowNow(/** @type {"uppers" | "base"} */ (over[1])));
      }
      const hinge = /^hinge_(\d+)$/.exec(id);
      if (hinge) return fixCabinet(Number(hinge[1]), "hinge");
      const fl = /^floor_(\d+)$/.exec(id);
      if (fl) return floorBase(Number(fl[1]));
      if (id === "lineUp" && v.kind === "row") return lineUpCabinets(v.selected.map((c) => c.id));
      const fills = /^fill_(left|right)_(filler|scribe|wider|panel|new)$/.exec(id);
      if (fills && v.kind === "row") return fillRun(/** @type {"left" | "right"} */ (fills[1]), fills[2]);
      if (id === "selectBase" && v.kind === "row" && v.base) return model.select([{ kind: "instance", id: v.base.id }]);
      if (id === "makeBase" && v.kind === "row") return buildBase({ kind: "make", sizes: baseSizes });
      if (id === "fitBase" && v.kind === "row" && v.base && ladderNote(v.ladder)?.fit) return fitLadder(v.base);
      const join = /^joinBase_(\d+)$/.exec(id);
      if (join && v.kind === "row") {
        // The button as it would be drawn now: the frames may have changed since it was.
        const j = ladderNote(v.ladder)?.join?.find((x) => x.keep === Number(join[1]));
        return j ? joinLadders(v.ladder.frames, j.keep) : undefined;
      }
      if (id === "refit" && v.kind === "base") {
        // A change waiting for this frame is made by the refit itself.
        if (pendingBase?.id === v.base.id) {
          pendingBase = null;
          if (baseTimer) clearTimeout(baseTimer);
          baseTimer = null;
        }
        return buildBase({ kind: "refit", id: v.base.id, sizes: baseSizes });
      }
      if (id === "previewBase" && (v.kind === "row" || v.kind === "base")) return ui.activateTool("frame");
    }),
});
rowsShown = idsOf(rowsBody()) + JSON.stringify(diffsNow) + JSON.stringify(clashesNow) + JSON.stringify(floorNow.map((o) => [o.base.id, o.drop, o.cabs.length]));
rowsReady = true;

let baseTimer = /** @type {ReturnType<typeof setTimeout> | null} */ (null);
/** A change made to a base frame's fields, not yet built: bound to its frame (its id follows
 * rebuilds), as a cabinet's. @type {{ id: number, sizes: BaseSizes, doc: number } | null} */
let pendingBase = null;
const queuedBase = /** @type {Set<{ id: number, sizes: BaseSizes, doc: number }>} */ (new Set());
/** Frames not rebuilt for holding what the plugin did not make, with what the panel says. */
const baseHeld = /** @type {Map<number, string>} */ (new Map());
/** Rebuild the selected base frame a moment after the last change. */
function liveBase() {
  if (rowView.kind !== "base") return;
  pendingBase = { id: rowView.base.id, sizes: baseSizes, doc: docCount };
  if (baseTimer) clearTimeout(baseTimer);
  baseTimer = setTimeout(() => void flushBase(), 250);
}
/** Build the base frame change waiting now, if any (after whatever is being built). */
function flushBase() {
  if (baseTimer) clearTimeout(baseTimer);
  baseTimer = null;
  const p = pendingBase;
  pendingBase = null;
  if (!p) return Promise.resolve();
  queuedBase.add(p);
  return exclusive(async () => {
    if (p.doc === docCount) await buildBaseNow({ kind: "update", id: p.id, sizes: p.sizes });
  })
    .catch((e) => ui.notify(`Could not update the base frame: ${e instanceof Error ? e.message : String(e)}`, { kind: "error" }))
    .finally(() => queuedBase.delete(p));
}

// --- the frame drawn in the model before it is made -------------------------------------------


/** Draw the planned frame where it will go, and each cabinet where it will stand on it; or
 * nothing when the tool is not active or there is no plan. */
async function showPreview() {
  const tool = previewing;
  if (!tool) return;
  const v = rowView;
  const p = plannedNow;
  const row = ladderRow(v);
  if (!p || (v.kind !== "row" && v.kind !== "base") || !row.length || (v.kind === "row" && v.base)) {
    await tool.setView({ overlay: [], labels: [], status: "Select a cabinet of a row with no base frame (or a base frame) to see its frame here." });
    return;
  }
  const inv0 = invert(row[0].world);
  const bottom = (/** @type {Placed} */ c) => apply(inv0, c.world.translation)[2];
  const floor = v.kind === "base" ? apply(inv0, v.base.world.translation)[2] : Math.min(...row.map(bottom));
  const baseWorld = compose(row[0].world, translation([p.at[0], p.at[1], floor]));
  /** @type {[number, number, number][]} */
  const frame = [];
  for (const b of boxesOf(p.parts)) for (const [a, c] of edgesOf(b)) frame.push(apply(baseWorld, a), apply(baseWorld, c));
  // Each cabinet where it will stand: on the frame, its box its toe kick shorter.
  /** @type {[number, number, number][]} */
  const boxes = [];
  for (const c of row) {
    const h = c.sizes.base === "toekick" ? c.sizes.height - c.sizes.toeKick : c.sizes.height;
    const lift = floor + baseSizes.height - bottom(c);
    const at = compose(translation(applyVector(row[0].world, [0, 0, lift])), c.world);
    for (const [a, b] of edgesOf({ min: [0, 0, 0], max: [c.width, c.depth, h] })) boxes.push(apply(at, a), apply(at, b));
  }
  const labels = p.layout.ladders.map((l) => ({ at: apply(baseWorld, [(l.x0 + l.x1) / 2, p.layout.front, baseSizes.height]), text: `${l.tag}: ${said(l.x1 - l.x0)}, ${l.sleepers.length} sleepers` }));
  await tool.setView({
    overlay: [
      { kind: "segments", points: frame, color: "accent", width: 2 },
      { kind: "segments", points: boxes, color: "preview", dashed: true },
    ],
    labels,
    status: v.kind === "base" ? `${v.base.node.name ?? "The base frame"} as its settings now make it. Change them in Rows and base frames; Esc or another tool to leave.` : `The base frame for ${row.length} ${row.length === 1 ? "cabinet" : "cabinets"}, and where they will stand on it. Click to make it; Esc or another tool to leave.`,
  });
}

await ui.registerTool({
  id: "frame",
  onActivate: async (tool) => {
    previewing = tool;
    await showPreview();
  },
  onDeactivate: async (tool) => {
    previewing = null;
    await tool.setView({ overlay: [], labels: [], status: null });
  },
  onEvent: async (e) => {
    if (e.type !== "click") return;
    const v = rowView;
    if (v.kind === "row" && !v.base && plannedNow) await press(() => buildBase({ kind: "make", sizes: baseSizes }));
  },
});

/**
 * Fill the space left at one end of the selected row, as its panel offers: the end cabinet rebuilt with the change
 * (one undo step; the left end grows left, so the row moves along with it), or, for a new cabinet, the panel's
 * draft width and Where it goes set (nothing is made: Generate does). Offers are read again here, from the model as it is.
 * @param {"left" | "right"} side @param {string} what
 */
async function fillRun(side, what) {
  await flushEdit();
  await exclusive(async () => {
    const snap = await snapshot();
    const v = await rowFocus(snap);
    const now = v.kind === "row" ? await fillFor(snap, v.row) : null;
    const end = now?.ends.find((e) => e.side === side);
    const offer = end?.offers.find((o) => o.id === what);
    if (v.kind !== "row" || !now || !end || !offer) return void (await ui.notify("That no longer fits: the space has changed.", { kind: "warning" }));
    const edge = side === "right" ? v.row[v.row.length - 1] : v.row[0];
    if (offer.id === "new") {
      draft = { ...draft, width: /** @type {number} */ (offer.width) };
      void storage.app.set("sizes", draft);
      place = side;
      keepSetting("place", place);
      lastId = edge.id;
      await storage.document.set(LAST, edge.id);
      await model.select([]);
      await ui.notify(`Where it goes: ${side} of ${edge.name}'s row, the width ${said(/** @type {number} */ (offer.width))}. Generate to add it.`);
      return;
    }
    if (openPath(snap).some((n) => n.id === edge.id)) return void (await ui.notify(`Leave ${edge.name} first (Esc): the change rebuilds it.`, { kind: "warning" }));
    await generateNow("update", /** @type {Sizes} */ (offer.sizes), edge.id, false, { rowShift: offer.shift });
  });
}

/** Butt the selected cabinets into one row: one undo step. @param {number[]} ids */
function lineUpCabinets(ids) {
  return exclusive(() => lineUpNow(ids));
}
/** @param {number[]} ids */
async function lineUpNow(ids) {
  // Where they stand now, not when the button was pressed: one press lines them up once.
  const { list } = await placed(await snapshot());
  const selected = list.filter((c) => ids.includes(c.id));
  if (selected.length < 2) return;
  const moved = lineUp(selected, list);
  if (!moved.size) {
    await ui.notify("They stand in one row already.");
    return;
  }
  const batch = model.batch("Line up cabinets");
  for (const c of selected) {
    const world = moved.get(c.id);
    if (world) batch.transform([{ node: c.id }], moveTo(c, world));
  }
  try {
    await batch.commit();
    await ui.notify(`Lined up ${selected.length} cabinets in one row, backs in line.`);
  } catch (e) {
    await ui.notify(`Could not line them up: ${e instanceof Error ? e.message : String(e)}`, { kind: "error" });
  }
  await syncOnce();
}

/**
 * Put a row on a base frame (or make its frame again): one batch, one undo step. Each cabinet
 * with a toe kick is rebuilt without it, its box the kick shorter; every cabinet is lifted onto
 * the frame's top; the frame's parts go under them, wrapped into its component.
 * A refit may `drop` other frames of the row: they are deleted in the same batch (a row's ladders made one).
 * @typedef {{ kind: "make", sizes: BaseSizes } | { kind: "refit" | "update", id: number, sizes: BaseSizes, drop?: number[] }} BaseJob
 * @param {BaseJob} job
 */
function buildBase(job) {
  return exclusive(() => buildBaseNow(job));
}

/** "Fit the ladder to the row": the frame made again under its floor part of the row with its own saved settings (the refit
 * job), every cabinet of the row ending on its top. Says how many cabinets it runs under now; a refusal is the refit's own line.
 * @param {PlacedBase} base */
async function fitLadder(base) {
  const made = await buildBase({ kind: "refit", id: base.id, sizes: base.sizes });
  if (made) await ui.notify(`${made.name} now runs under ${made.count} ${made.count === 1 ? "cabinet" : "cabinets"}.`);
}

/** A row on several frames gets one: frame `keep` of them is made again under the whole floor part of the row with its own
 * settings (the refit job), and the others are deleted in the same batch, so one undo step brings them all back.
 * @param {PlacedBase[]} frames the row's frames, as the line names them @param {number} keep */
async function joinLadders(frames, keep) {
  const base = frames[keep];
  const rest = frames.filter((_, k) => k !== keep);
  const made = await buildBase({ kind: "refit", id: base.id, sizes: base.sizes, drop: rest.map((b) => b.id) });
  const gone = rest.map((b) => b.node.name ?? "a base frame");
  if (made) await ui.notify(`${made.name} now runs under ${made.count} ${made.count === 1 ? "cabinet" : "cabinets"}. Removed ${gone.join(", ")}.`);
}

/**
 * A cabinet just generated, not an upper, whose floor part of the row stands on exactly one base frame that does not run
 * under it: that frame is fitted to the row now (the refit job, the frame's own settings). Nothing with no frame or with
 * two (Fit the ladder to the row is offered, or the row says to delete one), and never for an edit of a cabinet. A refusal is
 * the refit's own line; the cabinet stays. Called inside the exclusive section Generate runs in.
 * @param {number} id the new cabinet
 */
async function fitLadderToNew(id) {
  // No base frame kept in the document: nothing to fit, and nothing else is read (as followMove).
  if (!Object.keys(await bases()).length) return;
  const snap = await snapshot();
  const { list } = await placed(snap);
  const floor = floorRow(rowOf(list, id), id);
  const state = ladderState(floor, await placedBases(snap.byId, snap));
  const c = floor.find((x) => x.id === id);
  if (!c || state.frames.length !== 1 || !state.off.some((x) => x.id === id)) return;
  const base = state.frames[0];
  const made = await buildBaseNow({ kind: "refit", id: base.id, sizes: base.sizes });
  if (made) await ui.notify(`${made.name} now runs under ${c.name}.`);
}

/** After Generate made cabinet `id`. A row already on a ladder base has it fitted (`fitLadderToNew`). On a project whose cabinets
 * stand on a ladder base (Project setup), a floor cabinet whose row has none gets one at once, as **Put the row on a ladder base**
 * makes it (docs/ONE-FLOW.md, F4), and the cabinet is selected again so the panel still edits it. An upper never gets one; a project
 * with toe kicks, and a row with a toe kick in it, are left as they were. Inside the exclusive section. @param {number} id @param {string} name */
async function ladderForNew(id, name) {
  const snap = await snapshot();
  if (snap.project?.base !== "frame") return fitLadderToNew(id);
  const v = await rowFocus(snap);
  if (v.kind !== "row" || !v.floor.some((c) => c.id === id)) return;
  // A toe kick in the row was chosen for it: making the ladder would rebuild that cabinet without it, which is the button's to do.
  if (v.base || v.floor.some((c) => c.sizes.base === "toekick")) return fitLadderToNew(id);
  const made = await buildBaseNow({ kind: "make", sizes: ladderFor(baseDraft, snap.project) });
  if (!made) return;
  // The frame was selected as it was made: back to the cabinet (rebuilt without a kick, it has a new id, which `lastId` follows).
  if (lastId != null) await model.select([{ kind: "instance", id: lastId }]);
  await syncOnce();
  await ui.notify(`Made ${name} on ${made.name}. ${name} is selected, so changes now apply to it; New cabinet starts the next one.`);
}

/** @param {BaseJob} job @returns {Promise<{ name: string, count: number } | void>} the frame as it was made; nothing when it was not */
async function buildBaseNow(job) {
  const b = job.sizes;
  // The row and its frame as they are now, not when the change was asked for: a second press
  // finds the frame made, and a change waiting for a frame rebuilt since finds its new id.
  const snap = await snapshot();
  const { list, byId } = await placed(snap);
  /** @type {PlacedBase | null} */
  let old = null;
  /** @type {Placed[]} */
  let row = [];
  if (job.kind === "make") {
    const v = await rowFocus(snap);
    if (v.kind !== "row" || v.base) return;
    row = v.floor;
    if (!row.length) return void (await ui.notify(NO_BASE, { kind: "warning" }));
  } else {
    old = (await placedBases(byId, snap)).find((x) => x.id === job.id) ?? null;
    if (!old) return;
    row = ladderRowOf(old, list);
  }
  if (!row.length) return;
  /** @param {string} text */
  const refuse = async (text) => {
    await ui.notify(text, { kind: "warning" });
    // The fields go back to what the frame is.
    if (old && editingBase === old.id) {
      baseSizes = old.sizes;
      rowsShown = "";
    }
    await syncOnce();
  };
  // Made in the open context, a frame inside one of ours would go with it at its next rebuild.
  const holder = openPath(snap).find((n) => focusOf(snap, n) || baseOf(snap, n));
  if (holder) return refuse(`Leave ${holder.name ?? holder.label} first (Esc): a base frame cannot be made or changed inside a cabinet or a base frame.`);
  // The row's other frames, to go in the same batch: each still under a cabinet of this row, and holding nothing made by hand.
  /** @type {PlacedBase[]} */
  const dropped = [];
  if (job.kind === "refit" && job.drop?.length) {
    const all = await placedBases(byId, snap);
    for (const d of job.drop) {
      const x = all.find((y) => y.id === d);
      if (!x || x.id === old?.id || !row.some((c) => standsOn(x, c))) return refuse("The row's ladders have changed: select a cabinet of the row again.");
      const extra = await strangersIn(snap, x.kept, x.id, true);
      if (extra.length) return refuse(holdsText(x.node.name ?? "A base frame", extra, "delete that frame yourself"));
      dropped.push(x);
    }
  }
  const p = planBase(row, b, rowCarcass(row), skinOf(row, b), facingOf(b));
  if (p.error) return refuse(p.error);
  const ctxId = snap.context;
  const kicks = row.filter((c) => c.sizes.base === "toekick");
  const nested = kicks.find((c) => c.node.parent !== ctxId);
  if (nested) return refuse(`${nested.name} has a toe kick and is inside a group: open the group, or take it out, to rebuild it without its kick.`);
  for (const c of kicks) {
    if (!rigid(worldOf(byId, c.id))) return refuse(`${c.name} was scaled or mirrored by hand, so it cannot be rebuilt without its toe kick: undo that first.`);
    const extra = await strangersIn(snap, c.kept, c.owner, true);
    if (extra.length) return refuse(holdsText(c.name, extra, "make it with no toe kick yourself"));
  }
  if (old && job.kind === "update") {
    const extra = await strangersIn(snap, old.kept, old.id, true);
    if (extra.length) {
      const text = holdsText(old.node.name ?? "This base frame", extra, "press Fit to the row again to rebuild it anyway");
      baseHeld.set(old.id, text);
      await ui.notify(text, { kind: "warning" });
      await syncOnce();
      return;
    }
  }
  const ctx = await contextFrame();
  const inv0 = invert(row[0].world);
  const bottom = (/** @type {Placed} */ c) => apply(inv0, c.world.translation)[2];
  // The floor, in the first cabinet's axes: under the old frame, else where the cabinets stand.
  const floor = old ? apply(inv0, old.world.translation)[2] : Math.min(...row.map(bottom));
  const baseWorld = compose(row[0].world, translation([p.at[0], p.at[1], floor]));
  const batch = model.batch(old ? "Update base frame" : "Base frame");
  const add = await materialsToAdd();
  /** @type {{ c: Placed, s: Sizes, frame: Frame, ref: import("sawhorse").Ref }[]} */
  const rebuilt = [];
  for (const c of row) {
    const up = applyVector(row[0].world, [0, 0, floor + b.height - bottom(c)]);
    if (c.sizes.base === "toekick") {
      const s = { ...withoutKick(c.sizes), name: c.name };
      // Planned in the cabinet's own units, as an edit of it would be.
      const planned = planCabinet(s, c.metric);
      if (planned.error) return refuse(`${c.name} without its toe kick: ${planned.error}`);
      // Its origin goes from the floor to the frame's top: the box stays put when the frame is its kick tall.
      const frame = compose(invert(ctx), compose(translation(up), c.world));
      const items = addParts(batch, [...planned.parts, ...sinkShown(s)], frame, add(sheetsOf(s)));
      const ref = batch.makeComponent(items, `${s.name} ${f(s.width)} x ${f(s.height)} x ${f(s.depth)}`);
      batch.rename({ node: ref.node }, c.name);
      carryOver(batch, ref, c.node);
      rebuilt.push({ c, s, frame, ref });
    } else if (Math.abs(up[0]) + Math.abs(up[1]) + Math.abs(up[2]) > 1e-9) batch.transform([{ node: c.id }], slide(c.parent, up));
  }
  // A new frame is numbered after the frames in the model, with a name not in use.
  const frames = await placedBases(byId, snap);
  const name = old?.node.name ?? freeName(`Base frame ${frames.length + 1}`, new Set(frames.map((x) => x.node.name ?? "")));
  const frame = compose(invert(ctx), baseWorld);
  const skin = skinOf(row, b);
  const items = addParts(batch, p.parts, frame, add([...(b.stock === "lumber" ? [BASE_LUMBER] : [stockMaterial("carcass", row[0]?.sizes.stock)]), ...(skin ? [skin.of] : [])]));
  const ref = batch.makeComponent(items, `${name} ${f(p.length)}`);
  batch.rename({ node: ref.node }, name);
  if (old) carryOver(batch, ref, old.node);
  // The old frame and the old cabinets go last (as in generate).
  if (old) batch.delete({ node: old.id });
  for (const d of dropped) batch.delete({ node: d.id });
  for (const r of rebuilt) batch.delete({ node: r.c.id });
  // A cabinet rebuilt without its kick gets a component of its own: its copies not in this
  // row keep the old one, and go on as cabinets with the settings it had.
  const rebuiltIds = new Set(rebuilt.map((r) => r.c.id));
  const adopt = rebuilt.flatMap((r) => (r.c.owner === r.c.id && r.c.node.definition != null ? (snap.copies.get(r.c.node.definition) ?? []).filter((x) => !rebuiltIds.has(x)).map((x) => /** @type {[number, Kept]} */ ([x, r.c.kept])) : []));
  const reselect = !!old && (await selectedIn(snap, old.id));
  /** @type {import("sawhorse").BatchResult} */
  let result;
  try {
    result = await batch.commit();
  } catch (e) {
    await ui.notify(`Could not ${old ? "update" : "make"} the base frame: ${e instanceof Error ? e.message : String(e)}`, { kind: "error" });
    if (old && editingBase === old.id) {
      baseSizes = old.sizes;
      rowsShown = "";
    }
    await syncOnce();
    return;
  }
  const id = /** @type {number} */ (result.value(ref.node));
  // A new frame is selected (it says so); a rebuilt one again only if it was selected as it was
  // rebuilt, and nothing else is selected since (at once, as a cabinet).
  if (!old || (reselect && (await model.selection()).every((it) => it.kind === "instance" && it.id === old?.id))) await model.select([{ kind: "instance", id }]);
  const kids = childrenOf(await model.nodes());
  const last = await storage.document.get(LAST);
  /** @type {[number, Kept][]} */
  const keepList = [];
  for (const r of rebuilt) {
    const id = /** @type {number} */ (result.value(r.ref.node));
    keepList.push([id, entry(r.s, r.c.metric, r.frame, kids.get(id) ?? [])]);
    retarget(r.c.id, id);
    if (last === r.c.id) await storage.document.set(LAST, id);
    if (lastId === r.c.id) lastId = id;
  }
  for (const [x, was] of adopt) {
    const { p: _p, n: _n, k: _k, ...rest } = was;
    if (kids.has(x)) keepList.push([x, { ...rest, ...stampOf(kids.get(x) ?? []) }]);
  }
  if (keepList.length) await rememberOrWarn(rebuilt.map((r) => r.c.name).join(", ") || "The cabinet", keepList);
  try {
    await rememberBase(id, { sizes: b, frame, length: p.length, depth: p.depth, fit: fingerprint(row), ...stampOf(kids.get(id) ?? []) });
  } catch (e) {
    await ui.notify(`${name} is made, but its settings could not be kept in the document (${e instanceof Error ? e.message : String(e)}): it will not be edited as a base frame.`, { kind: "warning" });
  }
  for (const d of dropped) {
    baseHeld.delete(d.id);
    if (editingBase === d.id) editingBase = null;
  }
  if (old) {
    baseHeld.delete(old.id);
    // A change typed while this one was built goes to the new frame, and the fields keep it.
    for (const q of [pendingBase, ...queuedBase]) if (q && q.id === old.id) q.id = id;
    if (editingBase === old.id) editingBase = id;
  }
  await syncOnce();
  if (!old) await ui.notify(`Made ${name} under ${row.length} ${row.length === 1 ? "cabinet" : "cabinets"}: ${p.ladders} ${p.ladders === 1 ? "ladder" : "ladders"}, ${p.sleepers} sleepers. It is selected: its cut list is in Rows and base frames, and changes apply to it.`);
  return { name, count: row.length };
}

await plugin.answer("run-offers", async (data) => runOffers(data, { draft, project: await projectNow(), metric: metric() }));
await plugin.answer("make-on-run", (data) => makeOnRun(data));

await ui.registerCommand({
  id: "generate",
  run: () =>
    press(async () => {
      await flushEdit();
      return generate("new", sizes);
    }),
});
events.on("selectionChanged", () => sync());
events.on("documentChanged", () => sync());
events.on("documentOpened", () => {
  // Ids start over in another document: nothing of this one's is carried into it.
  docCount++;
  pending = null;
  pendingBase = null;
  if (timer) clearTimeout(timer);
  if (baseTimer) clearTimeout(baseTimer);
  timer = baseTimer = null;
  lastId = null;
  editing = null;
  editingKey = null;
  presetId = "";
  editingBase = null;
  baseHeld.clear();
  picks = {};
  // This document's own place, filler and fridge depth (the app's for one that has none).
  return loadPlacing().then(() => sync());
});
// Lengths in the summaries and the rows panel are in the document's units: say them again.
events.on("unitsChanged", () => {
  shown = "";
  rowsShown = "";
  lastSent.clear();
  return sync();
});
// A transform the person commits (Move, Rotate ...) carries the base frames under the cabinets it
// moves: they go with them, in the same undo step (the app asks followers before it applies one,
// see docs/PLUGINS.md "Following a transform"). A frame under cabinets that did not move is refit
// to what is left; a cabinet that lands flush with a frame joins it, else it gets a frame of its own.
/** @param {import("sawhorse").TransformMove} move @param {import("sawhorse").FollowBatch} batch the follower adds to it; the app commits it with the transform */
async function followMove(move, batch) {
  // No base frame kept in the document: nothing to follow, and nothing else is read (a document
  // without frames pays one storage read per committed move, not the whole snapshot).
  if (!Object.keys(await bases()).length) return null;
  const snap = await snapshot();
  const bases_ = await placedBases(snap.byId, snap);
  if (!bases_.length) return null;
  const { list: cabs } = await placed(snap);
  // What moves: the nodes the transform names and everything inside them (a cabinet in a moved group moves too).
  const moved = new Set();
  const stack = [...move.nodes];
  while (stack.length) {
    const id = /** @type {number} */ (stack.pop());
    if (moved.has(id)) continue;
    moved.add(id);
    for (const k of snap.kids.get(id) ?? []) stack.push(k);
  }
  // The transform is in the moved nodes' parent's axes (the open context's).
  const axes = worldOf(snap.byId, snap.byId.get(move.nodes[0])?.parent);
  const xform = /** @type {Frame} */ (move.transform);
  const plan = planFollow({ cabs, bases: bases_, moved, xform, axes });
  if (plan.refused) throw new Error(plan.refused);
  if (!plan.translate.length && !plan.rebuild.length) return null;
  // A frame can be moved or made again only where the kernel lets a batch work: directly in the open context, unlocked. One
  // in a closed group under a cabinet outside it is refused with the way round, so the cabinet is never carried off alone.
  const reach = (/** @type {PlacedBase} */ f) => {
    if (f.node.locked) return `${f.node.name ?? "A base frame"} is locked: unlock it first, or move the cabinet with it.`;
    if ((f.node.parent ?? null) !== (snap.context ?? null)) return `${f.node.name ?? "A base frame"} is inside ${snap.byId.get(/** @type {number} */ (f.node.parent))?.label ?? "a group"}: open that group and move the cabinet there, or move the group.`;
    return null;
  };
  for (const id of plan.translate) {
    const f = /** @type {PlacedBase} */ (bases_.find((x) => x.id === id));
    const why = reach(f);
    if (why) throw new Error(why);
    batch.transform([{ node: id }], /** @type {import("sawhorse").Transform} */ (followXform(f, xform, axes)));
  }
  for (const r of plan.rebuild) {
    const why = r.old ? reach(r.old.base) : null;
    if (why) throw new Error(why);
  }
  return rebuildLadders(batch, bases_, plan.rebuild);
}

/** Rebuild each affected ladder under the cabinets it supported BEFORE the width change.
 * Keep neighbouring independent frames independent. Never overwrite hand work or a locked frame.
 * @param {Snapshot} snap @param {Placed[]} list @param {number} id @param {Sizes} sizes @param {Frame} frame
 * @param {Map<number, Frame>} moved @param {import("sawhorse").Batch} batch @param {Awaited<ReturnType<typeof materialsToAdd>>} need */
async function resizeFrames(snap, list, id, sizes, frame, moved, batch, need) {
  const bases = await placedBases(snap.byId, snap);
  /** @type {ReturnType<typeof planFollow>["rebuild"]} */
  const rebuild = [];
  const floor = list.filter((c) => heightKind(c.sizes) !== "wall");
  for (const base of bases) {
    const old = floor.filter((c) => standsOn(base, c));
    if (!old.some((c) => c.id === id || moved.has(c.id))) continue;
    const name = base.node.name ?? base.node.label;
    if (base.node.locked || base.node.parent !== snap.context) throw new Error(`Unlock ${name} and edit the cabinet from the same group.`);
    if (old.some((c) => bases.some((b) => b !== base && standsOn(b, c)))) throw new Error("Overlapping base frames. Select the row and join its ladders first.");
    const extra = await strangersIn(snap, base.kept, base.id, true);
    if (extra.length) throw new Error(holdsText(name, extra, "move the added parts out before resizing"));
    const after = old.map((c) => c.id === id
      ? { ...c, width: sizes.width, depth: sizes.depth, height: sizes.height, sizes, ends: trimEnds(sizes), world: compose(c.parent, frame) }
      : { ...c, world: moved.get(c.id) ?? c.world });
    const row = rowOf(after, after[0].id);
    if (row.length !== old.length) throw new Error(`Separate the rows on ${name} before resizing.`);
    rebuild.push({ cabs: row, old: { base, world: base.world } });
  }
  return rebuild.length ? rebuildLadders(batch, bases, rebuild, need) : null;
}

/** Shared by Move and live cabinet edits. Frame parts and the box are committed together.
 * @param {import("sawhorse").FollowBatch} batch @param {PlacedBase[]} bases_
 * @param {ReturnType<typeof planFollow>["rebuild"]} rebuild @param {Awaited<ReturnType<typeof materialsToAdd>>} [add] */
async function rebuildLadders(batch, bases_, rebuild, add) {
  const materials = add ?? await materialsToAdd();
  const ctx = await contextFrame();
  /** @type {{ ref: import("sawhorse").Ref, name: string, frame: Frame, b: BaseSizes, p: ReturnType<typeof planBase>, row: Placed[], was: PlacedBase | null }[]} */
  const made = [];
  const taken = new Set(bases_.map((x) => x.node.name ?? ""));
  const replaced = new Set();
  for (const r of rebuild) {
    const row = /** @type {Placed[]} */ (r.cabs);
    const old = r.old;
    const b = old ? old.base.sizes : baseDraft;
    const p = planBase(row, b, rowCarcass(row), skinOf(row, b), facingOf(b));
    if (p.error) throw new Error(p.error);
    // A refit frame keeps its height above the floor, as an update does. A cabinet's own new frame
    // goes under it, on the floor: a cabinet that stood on a frame keeps its height (its bottom a
    // frame high); one that stood on the floor is lifted onto the frame, as Make does. Never below the floor.
    const inv0 = invert(row[0].world);
    let floor;
    if (old) floor = apply(inv0, old.world.translation)[2];
    else {
      const zc = Math.min(...row.map((c) => c.world.translation[2]));
      const zf = zc - b.height >= -TOUCH ? zc - b.height : 0;
      floor = zf - row[0].world.translation[2];
      for (const c of row) {
        const lift = zf + b.height - c.world.translation[2];
        if (Math.abs(lift) > 1e-9) batch.transform([{ node: c.id }], slide(c.parent, [0, 0, lift]));
      }
    }
    const baseWorld = compose(row[0].world, translation([p.at[0], p.at[1], floor]));
    const frame = compose(invert(ctx), baseWorld);
    const skin = skinOf(row, b);
    const items = addParts(batch, p.parts, frame, materials([...(b.stock === "lumber" ? [BASE_LUMBER] : [stockMaterial("carcass", row[0]?.sizes.stock)]), ...(skin ? [skin.of] : [])]));
    // The first frame a frame is refit to keeps its name; the rest (a split) are numbered after the frames.
    /** @type {string} */
    let name;
    if (old && !made.some((m) => m.was?.id === old.base.id)) name = old.base.node.name ?? freeName(`Base frame ${bases_.length + 1}`, taken);
    else name = freeName(`Base frame ${bases_.length + made.length + 1}`, taken);
    taken.add(name);
    const ref = batch.makeComponent(items, `${name} ${f(p.length)}`);
    batch.rename({ node: ref.node }, name);
    if (old) {
      carryOver(batch, ref, old.base.node);
      replaced.add(old.base.id);
    }
    made.push({ ref, name, frame, b, p, row, was: old?.base ?? null });
  }
  for (const id of replaced) batch.delete({ node: id });
  if (!made.length) return null;
  // What the document keeps once the step is applied: each new frame's settings, by its new id.
  return async (/** @type {import("sawhorse").BatchResult} */ result) => {
    const kids = childrenOf(await model.nodes());
    for (const m of made) {
      const id = /** @type {number} */ (result.value(m.ref.node));
      try {
        await rememberBase(id, { sizes: m.b, frame: m.frame, length: m.p.length, depth: m.p.depth, fit: fingerprint(m.row), ...stampOf(kids.get(id) ?? []) });
      } catch (e) {
        await ui.notify(`${m.name} is made, but its settings could not be kept in the document (${e instanceof Error ? e.message : String(e)}): it will not be edited as a base frame.`, { kind: "warning" });
      }
    }
    if (!add) await syncOnce();
  };
}
await model.followTransforms(followMove);
await sync();

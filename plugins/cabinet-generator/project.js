// @ts-check
// The project Project setup stores for this plugin (docs/PROJECT-DEFAULTS.md): the carcass sheets,
// the base, the laminate facing. A document can come from anyone, so nothing read is used before it
// is checked here. Pure; no imports (cabinet.js reads `cleanName`).

const IN = 0.0254;
const MM = 0.001;
/** The longest sheet or facing name (Project setup's own limit). */
export const NAME_MAX = 30;
/** A sheet's thickness: more than 0 and at most 2 in (what the planner takes of any stock). */
const SHEET_MAX = 2 * IN;
/** A facing's thickness: 0.1 mm to 1/4 in (the plugin's limits for a measured band). */
const FACING_MIN = 0.1 * MM;
const FACING_MAX = 0.25 * IN;
/** Carcass sheets in a project: the main one and three more. */
export const MAX_STOCKS = 4;

/** A name as it may be kept: text of at most 30 characters, no control characters, not padded
 * with spaces. Null when it is not. @param {unknown} v @returns {string | null} */
export function cleanName(v) {
  if (typeof v !== "string" || v.length > NAME_MAX || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(v) || v !== v.trim()) return null;
  return v;
}

/** @param {unknown} v @param {number} lo @param {number} hi @returns {number | null} */
const within = (v, lo, hi) => (typeof v === "number" && Number.isFinite(v) && v >= lo - 1e-9 && v <= hi + 1e-9 ? v : null);

/** The shortest base box a project's heights may give: 12 in (305 mm). */
const BASE_MIN = 12 * IN;

/** @typedef {{ ceiling: number, ceilingGap: number, counter: number, counterThickness: number, ladder: number, ladderStock: "plywood" | "lumber", upperBottom: number }} Heights */

/**
 * What follows from the room's heights (metres). `base` is the project's: a ladder base ("frame")
 * takes its height off each box, a toe-kick cabinet's height includes its kick. Pure.
 * @param {Heights} h @param {"toekick" | "frame"} base
 */
export function heightsOf(h, base, grid = 0) {
  const upperTop = h.ceiling - h.ceilingGap;
  const lift = base === "frame" ? h.ladder : 0;
  // Each box rounded down to the grid (none when 0): a height a person can measure, shimmed up to the line, never over it.
  const down = (/** @type {number} */ m) => (grid > 0 ? Math.floor(m / grid + 1e-6) * grid : m);
  const baseBox = down(h.counter - h.counterThickness - lift);
  return { cabinetTop: lift + baseBox, baseBox, upperTop, upperHeight: down(upperTop - h.upperBottom), tallBox: down(upperTop - lift) };
}

/** The step a project's heights are rounded down to: 1/16 in, or 1 mm in a metric document. A starting value (docs/research/shop-tolerance-sources.md). @param {boolean} metric */
export const heightGrid = (metric) => (metric ? MM : IN / 16);

/** The heights as the app stored them, or null when any of it makes no sense (all of it is ignored, never half used).
 * @param {unknown} raw @param {"toekick" | "frame"} base @returns {Heights | null} */
function readHeights(raw, base) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = /** @type {Record<string, unknown>} */ (raw);
  const num = (/** @type {string} */ k) => (typeof o[k] === "number" && Number.isFinite(o[k]) && /** @type {number} */ (o[k]) > 0 ? /** @type {number} */ (o[k]) : null);
  const ceiling = num("ceiling"), ceilingGap = num("ceilingGap"), counter = num("counter"), counterThickness = num("counterThickness"), ladder = num("ladder"), upperBottom = num("upperBottom");
  if (ceiling === null || ceilingGap === null || counter === null || counterThickness === null || ladder === null || upperBottom === null) return null;
  if (o.ladderStock !== "plywood" && o.ladderStock !== "lumber") return null;
  /** @type {Heights} */
  const h = { ceiling, ceilingGap, counter, counterThickness, ladder, ladderStock: o.ladderStock, upperBottom };
  const r = heightsOf(h, base);
  if (!(ceilingGap < ceiling) || !(upperBottom > counter) || !(r.upperHeight > 0) || !(r.baseBox >= BASE_MIN - 1e-9)) return null;
  return h;
}

/** The pulls' limits: the hole at most 12 mm (1/2 in); a saved pull or a spacing up to 10 m. */
const PULL_HOLE_MAX = 12 * MM;
/** @typedef {{ type: "vertical" | "horizontal" | "none", spacing: number, end: number, edge: number }} DoorPull */
/** @typedef {{ type: "center" | "top" | "none", spacing: number, fromTop: number, twoAt: number }} DrawerPull */
/** @typedef {{ hole: number, base: DoorPull, wall: DoorPull, tall: DoorPull, drawer: DrawerPull, saved: { name: string, spacing: number }[] }} ProjectPulls */

/** A length from 0 up to under 10 m, or null. @param {unknown} v */
const dist = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 10 ? v : null);
/** A spacing: more than 0, under 10 m, or null. @param {unknown} v */
const spacing = (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 && v < 10 ? v : null);

/** One door's pull as stored, or null. @param {unknown} v @returns {DoorPull | null} */
function readDoorPull(v) {
  if (!v || typeof v !== "object") return null;
  const o = /** @type {Record<string, unknown>} */ (v);
  const type = o.type === "vertical" || o.type === "horizontal" || o.type === "none" ? o.type : null;
  const sp = spacing(o.spacing), end = dist(o.end), edge = dist(o.edge);
  return type && sp !== null && end !== null && edge !== null ? { type, spacing: sp, end, edge } : null;
}

/** The drawers' pull as stored, or null. @param {unknown} v @returns {DrawerPull | null} */
function readDrawerPull(v) {
  if (!v || typeof v !== "object") return null;
  const o = /** @type {Record<string, unknown>} */ (v);
  const type = o.type === "center" || o.type === "top" || o.type === "none" ? o.type : null;
  const sp = spacing(o.spacing), fromTop = dist(o.fromTop), twoAt = dist(o.twoAt);
  return type && sp !== null && fromTop !== null && twoAt !== null ? { type, spacing: sp, fromTop, twoAt } : null;
}

/** The project's pulls as stored: all of them good, or null (ignored whole). Saved pulls that are
 * not usable are dropped; a name is kept once. @param {unknown} raw @returns {ProjectPulls | null} */
export function readPulls(raw) {
  if (!raw || typeof raw !== "object") return null;
  const o = /** @type {Record<string, unknown>} */ (raw);
  const hole = typeof o.hole === "number" && Number.isFinite(o.hole) && o.hole > 0 && o.hole <= PULL_HOLE_MAX + 1e-9 ? o.hole : null;
  const base = readDoorPull(o.base), wall = readDoorPull(o.wall), tall = readDoorPull(o.tall), drawer = readDrawerPull(o.drawer);
  if (hole === null || !base || !wall || !tall || !drawer) return null;
  /** @type {{ name: string, spacing: number }[]} */
  const saved = [];
  if (Array.isArray(o.saved)) {
    for (const x of o.saved.slice(0, 12)) {
      const r = x && typeof x === "object" ? /** @type {Record<string, unknown>} */ (x) : null;
      const name = r ? cleanName(r.name) : null;
      const sp = r ? spacing(r.spacing) : null;
      if (name && sp !== null && !saved.some((k) => k.name === name)) saved.push({ name, spacing: sp });
    }
  }
  return { hole, base, wall, tall, drawer, saved };
}

/**
 * The project as the app stored it, or null when it is not one (no object, not version 1).
 * Anything inside that is wrong is dropped, not repaired: a sheet with a bad name or thickness,
 * a second sheet of a name already taken, a fifth sheet, a facing with a bad thickness or name,
 * a drawer box or back thickness out of range. Any base but "frame" is "toekick". `heights` is
 * there only when the stored project has some: all of them good, or null (ignored whole).
 * @param {unknown} raw @param {boolean} [metric] the document's units: when given, `grid` is the step its heights are rounded down to
 * @returns {{ v: 1, stocks: { name: string, thickness: number }[], base: "toekick" | "frame", facing: { thickness: number, name: string } | null, box: number | null, back: number | null, heights?: Heights | null, pulls?: ProjectPulls, grid?: number, shopStep?: number } | null}
 */
export function readProject(raw, metric) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = /** @type {Record<string, unknown>} */ (raw);
  if (o.v !== 1) return null;
  /** @type {{ name: string, thickness: number }[]} */
  const stocks = [];
  if (Array.isArray(o.stocks)) {
    for (const x of o.stocks) {
      if (stocks.length >= MAX_STOCKS) break;
      if (!x || typeof x !== "object") continue;
      const name = cleanName(/** @type {Record<string, unknown>} */ (x).name);
      const thickness = within(/** @type {Record<string, unknown>} */ (x).thickness, 0, SHEET_MAX);
      if (name === null || thickness === null || !(thickness > 0) || stocks.some((s) => s.name === name)) continue;
      stocks.push({ name, thickness });
    }
  }
  const f = o.facing && typeof o.facing === "object" ? /** @type {Record<string, unknown>} */ (o.facing) : null;
  const ft = f ? within(f.thickness, FACING_MIN, FACING_MAX) : null;
  const fn = f ? cleanName(f.name) : null;
  const base = o.base === "frame" ? "frame" : "toekick";
  const pulls = readPulls(o.pulls);
  return {
    v: 1,
    stocks,
    base,
    facing: ft !== null && fn ? { thickness: ft, name: fn } : null,
    box: (() => { const b = within(o.box, 0, SHEET_MAX); return b !== null && b > 0 ? b : null; })(),
    back: (() => { const b = within(o.back, 0, SHEET_MAX); return b !== null && b > 0 ? b : null; })(),
    ...(o.heights === undefined || o.heights === null ? {} : { heights: readHeights(o.heights, base) }),
    ...(pulls ? { pulls } : {}),
    // The document's units give the step its heights are rounded down to; read without them, none.
    ...(typeof metric === "boolean" ? { grid: heightGrid(metric) } : {}),
    // New cabinets on Shop sizes' step (cabinet.js shopStepStart: 1/32 in, 1 mm), when the project says so and the units are known.
    ...(o.shop === true && typeof metric === "boolean" ? { shopStep: metric ? MM : IN / 32 } : {}),
  };
}

/** What a new cabinet takes from the project's Shop sizes: its step, or nothing. @param {{ shopStep?: number } | null} project */
export const shopPatch = (project) => (project?.shopStep ? { shopStep: project.shopStep } : {});

/**
 * A cabinet with no toe kick and its box the kick shorter: how a ladder base takes a cabinet
 * (the base frame rebuilds each cabinet this way, and a preset picked under a "frame" project
 * starts this way). A cabinet with no toe kick is returned as it is.
 * @template {{ base: string, height: number, toeKick: number }} S @param {S} s @returns {S}
 */
export function withoutKick(s) {
  return s.base === "toekick" ? { ...s, base: "none", height: s.height - s.toeKick } : s;
}

/**
 * Materials in the owner's finish (the app's `finishes`): the door and drawer front plywoods in its
 * colour, every other as it is. Only what is seen; names, cuts and nesting do not read a colour.
 * @template {{ name: string, color: [number, number, number, number] }} M
 * @param {M[]} list @param {unknown} finishes @returns {M[]}
 */
export function inFinish(list, finishes) {
  const c = finishes && typeof finishes === "object" ? /** @type {{ fronts?: unknown }} */ (finishes).fronts : null;
  if (!Array.isArray(c) || c.length !== 4 || !c.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)) return list;
  return list.map((m) => (/^(Door|Drawer front) plywood( · |$)/.test(m.name) ? { ...m, color: /** @type {[number, number, number, number]} */ ([...c]) } : m));
}

/** The edge-banding settings that make a cabinet's edges the project's laminate facing: the
 * same keys and values the app sets in a new cabinet's draft (docs/PROJECT-DEFAULTS.md).
 * @param {{ thickness: number, name: string }} facing */
export const facingPatch = (facing) => ({ band: true, bandCount: 1, band1Size: "custom", band1Thick: facing.thickness, band1Name: facing.name, bandFronts: "1", bandCarcass: "1", bandShelves: "1" });

/**
 * Which of the project's three heights a cabinet's height is: "wall", "tall" or "base", from its
 * own settings (a preset's fields or a built cabinet's; the same rule for both). A cabinet whose
 * top is two stretchers is a base; nailers on its top or a height of 1.5 m or more is a tall one;
 * nailers top and bottom a wall one; any other is a base (open shelves, a ladder base's cabinet).
 * @param {{ top: string, nailers: string, height: number }} s @returns {"base" | "wall" | "tall"}
 */
export function heightKind(s) {
  if (s.top === "stretchers") return "base";
  if (s.nailers === "top" || s.height >= 1.5) return "tall";
  return s.nailers === "both" ? "wall" : "base";
}

/** The height the project gives a cabinet of this kind, rounded down to its grid, or null when it has no heights.
 * @param {{ heights?: Heights | null, base: "toekick" | "frame", grid?: number } | null} project @param {"base" | "wall" | "tall"} kind @returns {number | null} */
export function projectHeight(project, kind) {
  if (!project?.heights) return null;
  const r = heightsOf(project.heights, project.base, project.grid ?? 0);
  return kind === "wall" ? r.upperHeight : kind === "tall" ? r.tallBox : r.baseBox;
}

/**
 * What a new base frame starts at under the project's heights: the ladder's height and, for
 * lumber, the stock with `lumber` (row.js lumberDefaults: its thickness, longest piece, joints),
 * for each field `kept` (the frame draft the app stored) never held. Nothing without a frame
 * base and heights.
 * @param {{ heights?: Heights | null, base: "toekick" | "frame" } | null} project @param {unknown} kept @param {Record<string, unknown>} lumber
 * @returns {Record<string, unknown>}
 */
export function ladderStart(project, kept, lumber) {
  if (project?.base !== "frame" || !project.heights) return {};
  const had = kept && typeof kept === "object" ? kept : {};
  const want = { height: project.heights.ladder, ...(project.heights.ladderStock === "lumber" ? { stock: "lumber", ...lumber } : {}) };
  return Object.fromEntries(Object.entries(want).filter(([k]) => !(k in had)));
}

/**
 * The settings of a ladder made for the project without the person pressing for it (Generate on a ladder project, a run the Room
 * layout fills): the frame draft, at the project's ladder height when the project has heights. The project's cabinets are sized
 * to stand on that ladder, so a draft kept from before the project was opened would leave their tops off its height.
 * Without a frame base or heights, the draft as it is.
 * @template {{ height: number }} T
 * @param {T} draft @param {{ heights?: Heights | null, base: "toekick" | "frame" } | null} project @returns {T}
 */
export function ladderFor(draft, project) {
  const h = project?.base === "frame" ? project.heights?.ladder : undefined;
  return typeof h === "number" && Number.isFinite(h) && h > 0 && h !== draft.height ? { ...draft, height: h } : draft;
}

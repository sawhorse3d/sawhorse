// Project setup: the questions asked once at the start of a project (which machines, router or
// spindle, the sheet and its caliper thickness, the bits in hand), and what each answer
// changes. One answer sets every place that used to be set by hand: the stock library and the
// nesting (the model), CNC setup (this device) and the cabinet panel's thicknesses and bit (the
// cabinet plugin's store). Pure, so it is tested on its own; the last answers are kept on this
// device so the next project starts from them.
import type { KernelOp, Nesting, StockDef, StockLibrary } from "../kernel/types";
import { THICKNESS_TOLERANCE } from "../nesting/cnc";
import { SAME_THICKNESS, feet, millimetres, same, sawDefaults, sawSheet } from "../nesting/sheetset";
import { patchSettings, type NestSettingsPatch } from "../nesting/settingsQueue";
import { renestPatch, trimMin } from "../nesting/spacingFix";
import type { BitType } from "./chipload";
import { COMPACT_ROUTER, SHAPEOKO_5_PRO_4X4 } from "./data";
import { CUSTOM_ROUTER, type Shop } from "./store";
import { pastUpcut, type Tool } from "./tools";

const IN = 0.0254;
const MM = 0.001;
export const PROJECT_KEY = "sawhorse.project-setup";
export const CABINET_PLUGIN = "com.sawhorse3d.cabinet-generator";
export const ROOM_PLUGIN = "com.sawhorse3d.room-layout";

/** Carcass sheets besides the main one. */
export const MORE_CARCASS = 3;
/** The longest sheet or facing name: the library takes 64 characters, and the footprint,
 * nominal size and a "(2)" go round it. */
export const NAME_MAX = 30;
/** A facing's measured thickness: the cabinet plugin's limits for a measured band (`BAND`). */
export const FACING_MIN = 0.1 * MM;
export const FACING_MAX = IN / 4;
export const FACING_NAME = "Laminate";

/** What turns the bit: the Carbide Compact Router, or a VFD spindle (its RPM typed). */
export type Head = "router" | "spindle";
/** The sheets a cabinet is cut from. */
export type SheetRole = "carcass" | "box" | "back";

export const ROLES: { id: SheetRole; label: string; uses: string; nominal: [string, string] }[] = [
  { id: "carcass", label: "Carcass and doors", uses: "sides, top, bottom, shelves, doors, drawer faces", nominal: ["3/4", "18 mm"] },
  { id: "box", label: "Drawer boxes", uses: "drawer sides, fronts and backs", nominal: ["1/2", "12 mm"] },
  { id: "back", label: "Backs and drawer bottoms", uses: "the back, drawer bottoms", nominal: ["1/4", "6 mm"] },
];

/** The room's vertical numbers (metres), all from the floor unless said: where the uppers start,
 * and where every upper and tall cabinet stops. The ladder is the default for every row. */
export interface ProjectHeights {
  /** Floor to ceiling. */
  ceiling: number;
  /** Upper cabinets and tall cabinets stop this far below the ceiling. */
  ceilingGap: number;
  /** The finished counter's top. */
  counter: number;
  /** The countertop slab. */
  counterThickness: number;
  /** The ladder base's height. */
  ladder: number;
  ladderStock: "plywood" | "lumber";
  /** The upper cabinets' bottoms. */
  upperBottom: number;
}

/** Starting values when heights are turned on (inch documents, metric ones): an 8 ft ceiling, a
 * 3 in gap, a 36 in counter, a 3 cm slab (1 3/16 in) and a ladder of 2x4s on edge (3 1/2 in),
 * uppers 18 in above the counter. The slab and the 18 in are starting values, to be confirmed
 * against the slab bought. */
export function startHeights(metric: boolean): ProjectHeights {
  return metric
    ? { ceiling: 2440 * MM, ceilingGap: 75 * MM, counter: 915 * MM, counterThickness: 30 * MM, ladder: 89 * MM, ladderStock: "lumber", upperBottom: 1370 * MM }
    : { ceiling: 96 * IN, ceilingGap: 3 * IN, counter: 36 * IN, counterThickness: 30 * MM, ladder: 3.5 * IN, ladderStock: "lumber", upperBottom: 54 * IN };
}

/** The step a project's heights are rounded down to: 1/16 in, or 1 mm in a metric document. A
 * starting value: no standard gives one (docs/research/shop-tolerance-sources.md). The plugins
 * round the same way (cabinet-generator/project.js, room-layout/room.js). */
export const heightGrid = (metric: boolean) => (metric ? MM : IN / 16);

/** What follows from the heights (metres): the one place the arithmetic lives on the app side.
 * With a toe kick the base cabinet's height includes its kick; on a ladder it stands on it.
 * With a `grid` each box is rounded down to it: a height a person can measure, shimmed up to the
 * counter or the ceiling line, never over it (a 3 cm slab under a 36 in counter leaves a 31.3189 in
 * box; on the 1/16 in grid it is 31 5/16). */
export function heightsOf(h: ProjectHeights, base: "toekick" | "frame", grid = 0) {
  const upperTop = h.ceiling - h.ceilingGap;
  const lift = base === "frame" ? h.ladder : 0;
  const down = (m: number) => (grid > 0 ? Math.floor(m / grid + 1e-6) * grid : m);
  const baseBox = down(h.counter - h.counterThickness - lift);
  return { cabinetTop: lift + baseBox, baseBox, upperTop, upperHeight: down(upperTop - h.upperBottom), tallBox: down(upperTop - lift) };
}

/** A door's pull, for one kind of cabinet (base, wall or tall). `end` is from the door's top on a
 * base cabinet and from its bottom on a wall or tall one: the nearer hole. `edge` is from the
 * opening edge, away from the hinges. Spacing is centre to centre. */
export interface DoorPull {
  type: "vertical" | "horizontal" | "none";
  spacing: number;
  end: number;
  edge: number;
}

/** A drawer's pull. `fromTop` is the holes' height down from the front's top (centred: unused).
 * `twoAt` is the front width at or above which a drawer takes two pulls, one centred over each
 * half of the front; 0 means never. */
export interface DrawerPull {
  type: "center" | "top" | "none";
  spacing: number;
  fromTop: number;
  twoAt: number;
}

/** A pull kept under a name, so the next door or drawer takes its spacing without retyping. */
export interface SavedPull {
  name: string;
  spacing: number;
}

/** The project's pulls (metres): the hole for every pull, one rule for each kind of door and for
 * drawers, and the saved pulls. `null` in the setup: the project does not set pulls. */
export interface ProjectPulls {
  hole: number;
  base: DoorPull;
  wall: DoorPull;
  tall: DoorPull;
  drawer: DrawerPull;
  saved: SavedPull[];
}

/** Most saved pulls a project keeps. */
export const SAVED_PULLS_MAX = 12;

/** Starting values when pulls are turned on (inch documents, metric ones). Not from a maker: the
 * spacing is the 3 in (96 mm) the cabinet panel has always started at, the rest its starting
 * positions, and a tall door's 30 in (760 mm) from its bottom is the tall pantry preset's. Nothing here is a maker's figure; type the pull you bought. Two pulls on a drawer
 * start off (twoAt 0): no source gives a width. */
export function startPulls(metric: boolean): ProjectPulls {
  const door: DoorPull = metric ? { type: "vertical", spacing: 96 * MM, end: 64 * MM, edge: 38 * MM } : { type: "vertical", spacing: 3 * IN, end: 2.5 * IN, edge: 1.5 * IN };
  // A tall door's nearer hole is 30 in (760 mm) up from its bottom, as the tall pantry preset has it: 2 1/2 in would sit at the floor.
  const tall: DoorPull = { ...door, end: metric ? 760 * MM : 30 * IN };
  return {
    hole: metric ? 5 * MM : (3 / 16) * IN,
    base: door,
    wall: { ...door },
    tall,
    drawer: metric ? { type: "center", spacing: 96 * MM, fromTop: 38 * MM, twoAt: 0 } : { type: "center", spacing: 3 * IN, fromTop: 1.5 * IN, twoAt: 0 },
    saved: [],
  };
}

const HEIGHT_KEYS = ["ceiling", "ceilingGap", "counter", "counterThickness", "ladder", "upperBottom"] as const;

export interface ProjectSetup {
  version: 1;
  cnc: boolean;
  tableSaw: boolean;
  trackSaw: boolean;
  /** With the table saw: the CNC cuts the holes, dados and notches and scores the outlines;
   * the straight outlines are cut on the saw (`NestSettings.finishSaw`). */
  finishOnSaw: boolean;
  head: Head;
  /** The spindle's RPM (null: not typed; feeds then say they do not know). */
  spindleRpm: number | null;
  /** The CNC's sheet (metres). */
  sheet: { width: number; length: number };
  /** Each sheet's thickness as the calipers read it (metres); null: none in this project. */
  thickness: Record<SheetRole, number | null>;
  /** A name for the main carcass sheet ("Laminated birch"); "" keeps the sheet's own name. */
  carcassName: string;
  /** Whether the main carcass sheet has no grain (laminate both sides): its parts may turn 90
   * degrees on it when nested (`StockDef.grain` "none"). Off: the sheet keeps the grain it has. */
  carcassNoGrain: boolean;
  /** Other carcass sheets (at most `MORE_CARCASS`), each named, with its caliper thickness
   * (metres; null: not typed yet, and then nothing is applied). `noGrain` as `carcassNoGrain`. */
  moreCarcass: { name: string; thickness: number | null; noGrain?: boolean }[];
  /** "frame": no toe kicks, every row stands on a ladder base. */
  base: "toekick" | "frame";
  /** The room's heights (null: not used; each cabinet says). */
  heights: ProjectHeights | null;
  /** Laminate faced on the plywood edges instead of edge banding: its measured thickness
   * (metres; null: not typed yet) and name. null: each cabinet says how its edges are done. */
  facing: { thickness: number | null; name: string } | null;
  /** The pulls for doors and drawers (null: not used; each cabinet says). */
  pulls: ProjectPulls | null;
  /** New cabinets' parts on a whole 1/32 in (1 mm metric), what a person can measure and set a saw to (the cabinet's Shop
   * sizes). On unless turned off: a setup saved before it reads as on. */
  shopSizes: boolean;
  /** The bits in hand (tool ids), and the bit for each job. */
  owned: string[];
  profile: string | null;
  pocket: string | null;
  narrow: string | null;
  hole: string | null;
}

/** What is known of a bit beyond its name and diameter (metres). A field nobody has measured is
 * left out: CNC setup asks for it, and nothing is cut with a guess. */
type Measured = Partial<Pick<Tool, "flutes" | "shank" | "cuttingLength" | "upcut" | "upcutTol">>;

/**
 * The user's own bits. The Sharpro bits as the user measured and counted them (2026-11-29): the
 * compression bit's up-cut part is 5 mm from the tip (read by eye, so 0.5 mm is allowed either
 * way) and its flutes end 20 mm above that; the down-cut's flutes are 15 mm long; both have two
 * flutes and a 1/4 in shank. The Carbide 3D bits as Carbide Create's own tool library has them
 * (the #201: 3 flutes, 3/4 in of flute, a 1/4 in shank; the 8 mm bits: a 26 mm flute length, an
 * 8 mm shank); the #214's up-cut length is in no source, so it is still asked for.
 */
export const PROJECT_BITS: { id: string; name: string; type: BitType; diameter: number; head: Head | "both"; note: string; measured: Measured }[] = [
  { id: "sharpro-compression-14", name: "Sharpro 1/4 in compression (SPWS2FLX14141212C)", type: "compression", diameter: IN / 4, head: "both", note: "Outlines, cutouts and the dados deeper than its up-cut part. Measured: up-cut 5 mm, flutes 25 mm.", measured: { flutes: 2, shank: IN / 4, cuttingLength: 25 * MM, upcut: 5 * MM, upcutTol: 0.5 * MM } },
  { id: "sharpro-downcut-18", name: "Sharpro 1/8 in down-cut (SPWS2LXD14116122)", type: "downcut", diameter: IN / 8, head: "both", note: "Holes, narrow grooves and shallow dados: a clean top edge. Measured: flutes 15 mm.", measured: { flutes: 2, shank: IN / 4, cuttingLength: 15 * MM } },
  { id: "c3d-201-endmill-14", name: "Carbide 3D #201 1/4 in end mill", type: "upcut", diameter: IN / 4, head: "both", note: "An up-cut end mill, in hand but on no job to start: fine in plain plywood, lifts a laminate or melamine face. Sizes from Carbide Create's tool library.", measured: { flutes: 3, shank: IN / 4, cuttingLength: 0.75 * IN } },
  { id: "c3d-213-rougher-8", name: "Carbide 3D #213 8 mm rougher (C3D213E)", type: "upcut", diameter: 8 * MM, head: "spindle", note: "For the VFD spindle. A roughing end mill, kept as an up-cut: it lifts a laminate face. Sizes from Carbide Create's tool library.", measured: { flutes: 3, shank: 8 * MM, cuttingLength: 26 * MM } },
  { id: "c3d-214-compression-8", name: "Carbide 3D #214 8 mm compression (C3D214E)", type: "compression", diameter: 8 * MM, head: "spindle", note: "For the VFD spindle: outlines and cutouts. Sizes from Carbide Create's tool library: count its flutes when it arrives, and measure its up-cut length (CNC setup › Bits).", measured: { flutes: 2, shank: 8 * MM, cuttingLength: 26 * MM } },
];

const bitTool = (b: (typeof PROJECT_BITS)[number]): Tool => ({
  confirmedOwned: false,
  id: b.id,
  name: b.name,
  type: b.type,
  maker: null,
  diameter: b.diameter,
  flutes: null,
  shank: null,
  cuttingLength: null,
  upcut: null,
  upcutTol: null,
  ...b.measured,
  from: {},
  note: b.note,
});

/** The collets each head has: the Compact Router's 1/4 and 1/8 in; the VFD spindle's ER-16 kit
 * (1/8, 1/4, 3/8 in) and the 8 mm collet bought for the 8 mm bits. */
export const HEAD_COLLETS: Record<Head, number[]> = { router: [IN / 8, IN / 4], spindle: [IN / 8, IN / 4, (3 * IN) / 8, 8 * MM] };

/** The bits for a head: what goes on each job when nothing was chosen. The compression bit cuts
 * the dados it can (wide enough, deep enough past its up-cut part, a square end at the part's
 * edge) and the 1/8 in down-cut the rest (src/nesting/jobsheet.ts `smallPockets`). */
export function defaultBits(head: Head): Pick<ProjectSetup, "owned" | "profile" | "pocket" | "narrow" | "hole"> {
  const profile = head === "spindle" ? "c3d-214-compression-8" : "sharpro-compression-14";
  const down = "sharpro-downcut-18";
  return { owned: PROJECT_BITS.filter((b) => b.head === "both" || b.head === head).map((b) => b.id), profile, pocket: profile, narrow: down, hole: down };
}

export function defaultSetup(): ProjectSetup {
  return {
    version: 1,
    cnc: true,
    tableSaw: false,
    trackSaw: false,
    finishOnSaw: false,
    head: "router",
    spindleRpm: null,
    sheet: { width: 48 * IN, length: 48 * IN },
    // Nothing assumed: the carcass is measured before the setup can be applied.
    thickness: { carcass: null, box: null, back: null },
    carcassName: "",
    carcassNoGrain: false,
    moreCarcass: [],
    base: "toekick",
    heights: null,
    facing: null,
    pulls: null,
    shopSizes: true,
    ...defaultBits("router"),
  };
}

/** What Project setup starts from in this fork when nothing is kept on the device: the shop it
 * is built for, a Shapeoko 5 Pro on 4 x 4 sheets with a track saw for what does not fit the bed.
 * It stands every row on a ladder base (no toe kicks). `defaultSetup` stays the plain start
 * everything else is measured against, and a setup kept on the device is read as it was saved. */
export function shopSetup(): ProjectSetup {
  return { ...defaultSetup(), trackSaw: true, base: "frame" };
}

const len = (v: unknown, hi: number): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 && v <= hi ? v : null);
/** A name as typed: no control characters, trimmed, at most NAME_MAX; "" when it is not text. */
const label = (v: unknown): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim() : "");
const nameOf = (v: unknown): string => {
  const n = label(v);
  return n.length <= NAME_MAX ? n : "";
};
const idOr = (v: unknown, d: string | null) => (v === null ? null : typeof v === "string" && v.length <= 200 ? v : d);

const PULL_HOLE_MAX = 12 * MM;
const DOOR_PULL_TYPES = ["vertical", "horizontal", "none"] as const;
const DRAWER_PULL_TYPES = ["center", "top", "none"] as const;
/** A distance in a pull's setting: 0 or more, under 10 m (the heights' limit). */
const dist = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 10 ? v : null);

/** One door's pull read back, or null when any of it is not a length or a known type. */
function readDoorPull(v: unknown): DoorPull | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const spacing = len(o.spacing, 10), end = dist(o.end), edge = dist(o.edge);
  const type = DOOR_PULL_TYPES.find((t) => t === o.type);
  return spacing !== null && end !== null && edge !== null && type ? { type, spacing, end, edge } : null;
}

/** One drawer's pull read back; `twoAt` 0 is never. Null when any of it is not usable. */
function readDrawerPull(v: unknown): DrawerPull | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const spacing = len(o.spacing, 10), fromTop = dist(o.fromTop), twoAt = dist(o.twoAt);
  const type = DRAWER_PULL_TYPES.find((t) => t === o.type);
  return spacing !== null && fromTop !== null && twoAt !== null && type ? { type, spacing, fromTop, twoAt } : null;
}

/** The project's pulls read back: all of them good, or null (ignored whole). Saved pulls that are
 * not usable are dropped; a name is kept once. */
export function readPulls(v: unknown): ProjectPulls | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const hole = len(o.hole, PULL_HOLE_MAX);
  const base = readDoorPull(o.base), wall = readDoorPull(o.wall), tall = readDoorPull(o.tall), drawer = readDrawerPull(o.drawer);
  if (hole === null || !base || !wall || !tall || !drawer) return null;
  const saved: SavedPull[] = [];
  if (Array.isArray(o.saved)) {
    for (const x of o.saved) {
      if (saved.length >= SAVED_PULLS_MAX) break;
      const r = x && typeof x === "object" ? (x as Record<string, unknown>) : null;
      const name = r ? nameOf(r.name) : "";
      const spacing = r ? len(r.spacing, 10) : null;
      if (name && spacing !== null && !saved.some((s) => s.name === name)) saved.push({ name, spacing });
    }
  }
  return { hole, base, wall, tall, drawer, saved };
}

const facingThickness = (v: unknown): number | null => (typeof v === "number" && v >= FACING_MIN - 1e-9 && v <= FACING_MAX + 1e-9 ? v : null);

/** Heights read back: all six lengths positive and under 10 m, a known ladder stock; else null. */
function readHeights(v: unknown): ProjectHeights | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const n = Object.fromEntries(HEIGHT_KEYS.map((k) => [k, len(o[k], 10)]));
  if (HEIGHT_KEYS.some((k) => n[k] === null) || (o.ladderStock !== "plywood" && o.ladderStock !== "lumber")) return null;
  return { ...(n as Record<(typeof HEIGHT_KEYS)[number], number>), ladderStock: o.ladderStock };
}

/** Answers read back from storage: anything that does not make sense is the default's. */
export function readSetup(x: unknown): ProjectSetup {
  const d = defaultSetup();
  if (!x || typeof x !== "object") return d;
  const o = x as Record<string, unknown>;
  if (o.version !== 1) return d;
  const s = (o.sheet && typeof o.sheet === "object" ? o.sheet : {}) as Record<string, unknown>;
  const t = (o.thickness && typeof o.thickness === "object" ? o.thickness : {}) as Record<string, unknown>;
  const w = len(s.width, 4);
  const l = len(s.length, 4);
  const bool = (v: unknown, b: boolean) => (typeof v === "boolean" ? v : b);
  return {
    version: 1,
    cnc: bool(o.cnc, d.cnc),
    tableSaw: bool(o.tableSaw, d.tableSaw),
    trackSaw: bool(o.trackSaw, d.trackSaw),
    finishOnSaw: bool(o.finishOnSaw, d.finishOnSaw),
    head: o.head === "spindle" ? "spindle" : "router",
    spindleRpm: len(o.spindleRpm, 100000),
    sheet: w && l ? { width: w, length: l } : d.sheet,
    thickness: { carcass: len(t.carcass, 2 * IN), box: len(t.box, 2 * IN), back: len(t.back, 2 * IN) },
    carcassName: nameOf(o.carcassName),
    carcassNoGrain: bool(o.carcassNoGrain, d.carcassNoGrain),
    moreCarcass: Array.isArray(o.moreCarcass)
      ? o.moreCarcass
          .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
          .slice(0, MORE_CARCASS)
          .map((x) => ({ name: nameOf(x.name), thickness: len(x.thickness, 2 * IN), ...(x.noGrain === true ? { noGrain: true } : {}) }))
      : [],
    base: o.base === "frame" ? "frame" : "toekick",
    heights: readHeights(o.heights),
    facing: o.facing && typeof o.facing === "object" ? { thickness: facingThickness((o.facing as Record<string, unknown>).thickness), name: nameOf((o.facing as Record<string, unknown>).name) || FACING_NAME } : null,
    pulls: readPulls(o.pulls),
    shopSizes: bool(o.shopSizes, d.shopSizes),
    owned: Array.isArray(o.owned) ? o.owned.filter((v): v is string => typeof v === "string").slice(0, 100) : d.owned,
    profile: idOr(o.profile, d.profile),
    pocket: idOr(o.pocket, d.pocket),
    narrow: idOr(o.narrow, d.narrow),
    hole: idOr(o.hole, d.hole),
  };
}

export function loadSetup(): ProjectSetup | null {
  try {
    const raw = localStorage.getItem(PROJECT_KEY);
    return raw ? readSetup(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function saveSetup(s: ProjectSetup): void {
  try {
    localStorage.setItem(PROJECT_KEY, JSON.stringify(s));
  } catch {
    /* storage blocked: asked again next time */
  }
}

/** The shop's bits with the project bits added (those missing). One already there keeps what was
 * typed for it and gains what is measured for a field still empty. */
export function withProjectBits(tools: Tool[]): Tool[] {
  const known = (t: Tool): Tool => {
    const b = PROJECT_BITS.find((x) => x.id === t.id);
    if (!b) return t;
    const fill = Object.fromEntries(Object.entries(b.measured).filter(([k]) => t[k as keyof Measured] == null));
    return Object.keys(fill).length ? { ...t, ...fill, note: b.note } : t;
  };
  return [...tools.map(known), ...PROJECT_BITS.filter((b) => !tools.some((t) => t.id === b.id)).map(bitTool)];
}

/** Why the heights cannot be used, in one short line, or null. */
function heightsProblem(h: ProjectHeights, base: "toekick" | "frame"): string | null {
  if (!HEIGHT_KEYS.every((k) => h[k] > 0)) return "Heights: each more than 0.";
  if (h.ceilingGap >= h.ceiling) return "Below the ceiling: less than the ceiling.";
  if (h.upperBottom <= h.counter) return "Uppers start above the counter.";
  const r = heightsOf(h, base);
  if (r.upperHeight <= 0) return "Uppers start below the cabinet tops.";
  if (r.baseBox < 12 * IN) return "Base boxes: at least 12 in (305 mm).";
  if (h.counterThickness > 4 * IN) return "Countertop: at most 4 in.";
  return null;
}

/** Why the answers cannot be applied yet, or null. */
export function setupProblem(s: ProjectSetup, tools: Tool[]): string | null {
  if (!(s.sheet.width > 0 && s.sheet.length > 0)) return "Type the sheet's width and length.";
  if (s.thickness.carcass === null) return "Measure the carcass sheet with calipers and type it.";
  if (s.thickness.back !== null && s.thickness.back >= s.thickness.carcass) return "The back must be thinner than the carcass.";
  if (s.thickness.box !== null && s.thickness.box > s.thickness.carcass) return "The drawer-box sheet cannot be thicker than the carcass.";
  const names = new Set<string>(s.carcassName.trim() ? [s.carcassName.trim().toLowerCase()] : []);
  for (const m of s.moreCarcass) {
    if (!m.name.trim()) return "Name each extra carcass sheet.";
    if (m.thickness === null) return `Measure the ${m.name.trim()} sheet and type it.`;
    if (names.has(m.name.trim().toLowerCase())) return "Two carcass sheets have the same name.";
    names.add(m.name.trim().toLowerCase());
  }
  if (s.facing && !(s.facing.thickness !== null && s.facing.thickness >= FACING_MIN - 1e-9 && s.facing.thickness <= FACING_MAX + 1e-9)) return "Facing: measure it, from 0.1 mm to 1/4 in.";
  const hp = s.heights ? heightsProblem(s.heights, s.base) : null;
  if (hp) return hp;
  if (s.pulls && !readPulls(s.pulls)) return "Pulls: each hole spacing more than 0, the hole at most 12 mm (1/2 in), each distance 0 or more.";
  if (!s.cnc) return null;
  const owned = (id: string | null) => id !== null && s.owned.includes(id) && tools.some((t) => t.id === id && t.diameter !== null);
  if (!owned(s.profile)) return "Pick a bit you have for the outlines.";
  for (const [id, what] of [
    [s.pocket, "dados and grooves"],
    [s.narrow, "narrow grooves"],
    [s.hole, "holes"],
  ] as const)
    if (id !== null && !owned(id)) return `The bit for ${what} is not one you have: check it under Bits, or pick another.`;
  return null;
}

/** CNC setup with the answers in: the Shapeoko 5 Pro, the router or spindle, the bits in hand,
 * and the bit for each job. Bits not in hand stay in the library, unchecked. */
export function applyToShop(shop: Shop, s: ProjectSetup): Shop {
  const tools = withProjectBits(shop.tools).map((t) => ({ ...t, confirmedOwned: s.owned.includes(t.id) }));
  const router = s.head === "spindle" ? CUSTOM_ROUTER : COMPACT_ROUTER.id;
  const table = s.head === "spindle" ? shop.table : COMPACT_ROUTER.tables.some((t) => t.id === shop.table) ? shop.table : COMPACT_ROUTER.tables[0].id;
  const has = (id: string | null) => (id !== null && tools.some((t) => t.id === id) ? id : null);
  const outline = tools.find((t) => t.id === s.profile) ?? null;
  // The head's collets, with any others already typed.
  const collets = [...(shop.collets ?? []), ...HEAD_COLLETS[s.head]].filter((c, i, all) => all.findIndex((x) => Math.abs(x - c) <= 1e-6) === i);
  return {
    ...shop,
    collets,
    machine: s.cnc ? SHAPEOKO_5_PRO_4X4.id : shop.machine,
    router,
    table,
    rpm: s.head === "spindle" ? (s.spindleRpm ?? shop.rpm) : shop.rpm,
    tools,
    profileTool: has(s.profile),
    feeds: { ...shop.feeds, tool: has(s.profile) ?? shop.feeds.tool },
    // A compression outline bit whose up-cut length is known scores with its own first pass.
    jobs: { ...shop.jobs, tools: { cutout: null, pocket: has(s.pocket), narrow: has(s.narrow), hole: has(s.hole) }, scoreWithProfile: !!outline && pastUpcut(outline) !== null },
  };
}

/** CNC setup as a device that has none kept starts: the user's own bits on the Compact Router,
 * each on its job, with nothing to type (`applyToShop` of the starting answers). The sheets and
 * their caliper thickness are still Project setup's to ask: they are the model's. */
export function starterShop(shop: Shop): Shop {
  return applyToShop(shop, defaultSetup());
}

const fits = (s: StockDef, size: { width: number; length: number }) => s.kind === "sheet" && ((same(s.width, size.width) && same(s.length, size.length)) || (same(s.width, size.length) && same(s.length, size.width)));

export interface StockPlan {
  op: KernelOp;
  /** One line per sheet: "4 x 4 sheet, 3/4: 23/32 in → 0.752 in". `was` is there when the sheet
   * was also renamed (a carcass sheet given a name); `grain` "none" when it was set to no grain. */
  lines: { name: string; from: number | null; to: number; was?: string; grain?: "none" }[];
  /** The router's sheets as measured (stock name and thickness), for the caliper check. */
  measured: { stock: string; thickness: number }[];
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The carcass sheets, the main one first, as typed: a name ("" for none), the thickness and
 * whether it has no grain. */
export function carcassSheets(s: ProjectSetup): { name: string; thickness: number; noGrain: boolean }[] {
  const out: { name: string; thickness: number; noGrain: boolean }[] = [];
  if (s.thickness.carcass === null) return out;
  out.push({ name: s.carcassName.trim(), thickness: s.thickness.carcass, noGrain: s.carcassNoGrain });
  for (const m of s.moreCarcass) if (m.thickness !== null && m.name.trim()) out.push({ name: m.name.trim(), thickness: m.thickness, noGrain: m.noGrain === true });
  return out;
}

/**
 * The model's side, as one batch (one undo step): each sheet measured, at the CNC's footprint
 * (and 4 x 8 for the track saw), set to its caliper thickness. A sheet of the footprint within
 * 1.5 mm of it is that sheet (23/32 in becomes 0.752 in, its name kept); else one is added.
 * A named carcass sheet is called "4 x 4 sheet, 3/4 (Baltic birch)": a sheet already of that name
 * is it, else the nearest unclaimed one within 1.5 mm is renamed; two carcass sheets never claim
 * the same sheet, the nearest pairs first. Then the nesting: sheet goods on the CNC's sheet,
 * spaced for the profile bit, finished on the table saw or not, the track saw on or off.
 */
export function stockPlan(lib: StockLibrary, s: ProjectSetup, metric: boolean, profileDiameter: number | null): StockPlan {
  const ops: KernelOp[] = [];
  const lines: StockPlan["lines"] = [];
  const measured: StockPlan["measured"] = [];
  const stocks = [...lib.stocks];
  const footprints = [{ size: s.sheet, router: true }, ...(s.trackSaw ? [{ size: sawSheet(metric), router: false }] : [])];
  const carcass = ROLES[0];
  for (const fp of footprints) {
    const used = new Set<string>();
    const baseOf = (nominal: string) => `${metric ? millimetres(fp.size.width, fp.size.length) : feet(fp.size.width, fp.size.length)} sheet, ${nominal}`;
    const nearest = (t: number) =>
      stocks
        .filter((x) => fits(x, fp.size) && !used.has(x.name) && Math.abs(x.thickness - t) <= SAME_THICKNESS)
        .sort((a, b) => Math.abs(a.thickness - t) - Math.abs(b.thickness - t))[0];
    /** One sheet wanted: `near` is the existing sheet that becomes it (or none: one is added). */
    // A sheet with no grain is set so; one without it keeps the grain it has (a sheet set by hand stays).
    const make = (t: number, nominal: string, tag: string, near: StockDef | undefined, noGrain: boolean) => {
      const base = baseOf(nominal);
      const want = tag ? `${base} (${tag})` : base;
      let name: string;
      if (near) {
        name = tag ? want : near.name;
        const renamed = name !== near.name;
        const grain = noGrain ? "none" : near.grain;
        const regrained = grain !== near.grain;
        if (renamed || regrained || Math.abs(near.thickness - t) > 1e-9) {
          ops.push({ op: "define_stock", stock: { ...near, name, thickness: t, grain }, replace: near.name });
          lines.push({ name, from: near.thickness, to: t, ...(renamed ? { was: near.name } : {}), ...(regrained ? { grain: "none" as const } : {}) });
        }
      } else {
        name = want;
        for (let k = 2; stocks.some((x) => sameName(x.name, name)); k++) name = `${want} (${k})`;
        const stock: StockDef = { name, kind: "sheet", width: fp.size.width, length: fp.size.length, thickness: t, nominal: metric ? null : nominal, grain: noGrain ? "none" : "length" };
        stocks.push(stock);
        ops.push({ op: "define_stock", stock, replace: null });
        lines.push({ name, from: null, to: t, ...(noGrain ? { grain: "none" as const } : {}) });
      }
      used.add(near ? near.name : name);
      if (fp.router) measured.push({ stock: name, thickness: t });
    };
    // The carcass sheets claim theirs together: a sheet of the name first, then the nearest pairs.
    const group = carcassSheets(s);
    const nominal = carcass.nominal[metric ? 1 : 0];
    const claimed = new Map<number, StockDef>();
    group.forEach((w, i) => {
      const e = w.name ? stocks.find((x) => fits(x, fp.size) && !used.has(x.name) && sameName(x.name, `${baseOf(nominal)} (${w.name})`)) : undefined;
      if (e) {
        claimed.set(i, e);
        used.add(e.name);
      }
    });
    const pairs = group.flatMap((w, i) => (claimed.has(i) ? [] : stocks.filter((x) => fits(x, fp.size) && Math.abs(x.thickness - w.thickness) <= SAME_THICKNESS).map((x) => ({ i, x, d: Math.abs(x.thickness - w.thickness) }))));
    for (const p of pairs.sort((a, b) => a.d - b.d || a.i - b.i)) {
      if (claimed.has(p.i) || used.has(p.x.name)) continue;
      claimed.set(p.i, p.x);
      used.add(p.x.name);
    }
    group.forEach((w, i) => make(w.thickness, nominal, w.name, claimed.get(i), w.noGrain));
    for (const role of ROLES.slice(1)) {
      const t = s.thickness[role.id];
      if (t !== null) make(t, role.nominal[metric ? 1 : 0], "", nearest(t), false);
    }
  }
  const patch: NestSettingsPatch = { sheetSize: { ...s.sheet } };
  if (s.cnc) {
    const trim = Math.max(lib.settings.trim, trimMin(metric));
    patch.algorithm = "maxrects";
    if (profileDiameter !== null) Object.assign(patch, renestPatch(profileDiameter, metric, trim));
    else Object.assign(patch, metric ? { kerf: 0.01, trim } : { kerf: 0.375 * IN, trim });
    patch.finishSaw = s.tableSaw && s.finishOnSaw ? true : undefined;
  }
  patch.overflow = s.trackSaw ? (lib.settings.overflow ? {} : { sheetSize: sawSheet(metric), ...sawDefaults(metric) }) : null;
  ops.push({ op: "set_nest_settings", settings: patchSettings(lib.settings, patch) });
  return { op: { op: "batch", ops }, lines, measured };
}

/** The facing as the project holds it when it can be used (a measured thickness), else null. */
function usableFacing(s: ProjectSetup): { thickness: number; name: string } | null {
  const f = s.facing;
  if (!f || f.thickness === null || f.thickness < FACING_MIN - 1e-9 || f.thickness > FACING_MAX + 1e-9) return null;
  return { thickness: f.thickness, name: nameOf(f.name) || FACING_NAME };
}

/** What the project says to the cabinet plugin (docs/PROJECT-DEFAULTS.md). Plain JSON. */
export interface CabinetProject {
  v: 1;
  /** The carcass sheets, the project's main one first. `name` is "" for an unnamed main sheet. */
  stocks: { name: string; thickness: number }[];
  base: "toekick" | "frame";
  facing: { thickness: number; name: string } | null;
  /** Drawer box and back thicknesses, null when the project has none. */
  box: number | null;
  back: number | null;
  /** The room's heights, null when the project does not use them. */
  heights: ProjectHeights | null;
  /** The pulls, null when the project does not set them. */
  pulls: ProjectPulls | null;
  /** New cabinets take Shop sizes (the plugin picks the step by the document's units); absent: they do not. */
  shop?: true;
}

/** The project as the cabinet plugin reads it: stored under the key `project` in the plugin's app
 * store (new documents start from it) and its document store (saved in the .shz). Empty `stocks`
 * when the main carcass thickness is not typed; a facing not yet measured is null. */
export function cabinetProject(s: ProjectSetup): CabinetProject {
  return { v: 1, stocks: carcassSheets(s).map(({ name, thickness }) => ({ name, thickness })), base: s.base, facing: usableFacing(s), box: s.thickness.box, back: s.thickness.back, heights: s.heights ? { ...s.heights } : null, pulls: s.pulls ? structuredClone(s.pulls) : null, ...(s.shopSizes ? { shop: true as const } : {}) };
}

/** A setting of the cabinet panel for new cabinets (`sizes` in its app store). */
export type DraftValue = number | string | boolean;

/** The cabinet panel's settings for new cabinets: the measured thicknesses (and the main sheet's name), the bit that
 * cuts the dados (its notches and "Change bit" notes read it), and, with a laminate facing, edge
 * banding on with one measured band of that thickness and name on the edges the panel bands by
 * default (band 1 on the doors and fronts, the carcass's front edges and the shelves). With pulls,
 * the base door and drawer rules and the hole. */
export function cabinetDraft(s: ProjectSetup, tools: Tool[]): Record<string, DraftValue> {
  const out: Record<string, DraftValue> = {};
  const t = s.thickness;
  if (t.carcass !== null) {
    out.thickness = t.carcass;
    out.frontThickness = t.carcass;
    // The main sheet's name, when it has one: the default sheet is named on the materials.
    if (s.carcassName.trim()) out.stock = s.carcassName.trim();
  }
  if (t.box !== null) out.drawerThickness = t.box;
  if (t.back !== null) out.backThickness = t.back;
  const bit = tools.find((x) => x.id === s.pocket)?.diameter ?? null;
  // The panel takes 3 mm to 1/2 in.
  if (s.cnc && bit !== null && bit >= 3 * MM - 1e-9 && bit <= IN / 2) out.bit = bit;
  const facing = usableFacing(s);
  if (facing) Object.assign(out, { band: true, bandCount: 1, band1Size: "custom", band1Thick: facing.thickness, band1Name: facing.name, bandFronts: "1", bandCarcass: "1", bandShelves: "1" });
  // The pulls for a base cabinet (the panel's starting kind) and for drawers; a wall or tall one takes its rule when the plugin makes it (pulls.js).
  if (s.pulls) {
    const p = s.pulls;
    Object.assign(out, { pullHole: p.hole, doorPull: p.base.type, doorPullFrom: "top", doorPullEnd: p.base.end, doorPullEdge: p.base.edge, doorPullSpacing: p.base.spacing, drawerPull: p.drawer.type, drawerPullFromTop: p.drawer.fromTop, pullSpacing: p.drawer.spacing, drawerTwoAt: p.drawer.twoAt });
  }
  return out;
}

/**
 * The runner that was ordered (Blum 563H5330B, 21 in), for new cabinets: a cabinet too shallow for
 * it is refused, where Automatic would take a shorter runner nobody bought. Only in an inch
 * document, and only when the panel's draft has no other runner chosen.
 * @param kept the panel's settings as stored
 */
export function orderedRunner(kept: unknown, metric: boolean): Record<string, DraftValue> {
  const k = (kept && typeof kept === "object" ? kept : {}) as Record<string, unknown>;
  if (metric || k.catalog === "eu" || k.slides === "movento" || k.runner) return {};
  return { catalog: "us", slides: "tandem", runner: 533 };
}

export interface DrawnCheck {
  /** The thickness the parts are drawn at. */
  drawn: number;
  parts: string[];
  /** The measured sheet it is closest to, within 1/16 in (null: none). */
  sheet: number | null;
  status: "ok" | "off" | "none";
}

/** The model's sheet parts by drawn thickness, against the measured sheets: "ok" within 0.1 mm
 * (what CNC files allow), "off" within 1/16 in (nested on it, but every dado is cut to the
 * drawn thickness), "none" when no sheet is near. */
export function drawnCheck(n: Nesting | null, s: ProjectSetup): DrawnCheck[] {
  if (!n) return [];
  const sheets = [...carcassSheets(s).map((c) => c.thickness), ...ROLES.slice(1).map((r) => s.thickness[r.id])].filter((t): t is number => t !== null);
  const out: DrawnCheck[] = [];
  const add = (drawn: number, name: string) => {
    let m = out.find((x) => Math.abs(x.drawn - drawn) <= 1e-9);
    if (!m) {
      const near = [...sheets].sort((a, b) => Math.abs(a - drawn) - Math.abs(b - drawn))[0];
      const d = near === undefined ? Infinity : Math.abs(near - drawn);
      m = { drawn, parts: [], sheet: d <= IN / 16 + 1e-9 ? near : null, status: d <= THICKNESS_TOLERANCE ? "ok" : d <= IN / 16 + 1e-9 ? "off" : "none" };
      out.push(m);
    }
    if (!m.parts.includes(name)) m.parts.push(name);
  };
  for (const p of n.pieces) if (p.kind === "sheet") for (const q of p.placements) add(q.size[0], q.name);
  for (const u of n.unplaced) if (u.sheet) add(u.size[0], u.name);
  return out.sort((a, b) => b.drawn - a.drawn);
}

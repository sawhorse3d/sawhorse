// The packet's fixed text and its plain sections: the readme for the agent, the project (machines,
// bits, stock), the cut list and the nesting. Everything is copied as it is: lengths in metres.
import type { ProjectSetup } from "../cam/project";
import type { Shop } from "../cam/store";
import type { CutList, Nesting, StockLibrary, UnplacedReason } from "../kernel/types";

/** For an agent reading the file cold. */
export const README = [
  "This is a review file from Sawhorse, a cabinet design app for a one-person frameless cabinet shop.",
  "It describes one kitchen: its room, its cabinets, the stock and the cut list.",
  "You are the reviewer: find what looks wrong or is missing, and say so plainly.",
  "Every length is in metres, exact and never rounded; angles are degrees; z is up. Say lengths back in the units of the `units` field and in mm.",
  "A cabinet's own axes: x across from its left side as seen from the front, y back from the carcass front (door fronts stand at negative y), z up from its bottom.",
  "`stand.turnDegrees` turns x about z from the model's +x; the cabinet's front faces (sin turn, -cos turn). `box` is the whole component in the model, doors, end panels and fillers included.",
  "Room walls are numbered from 0. A run's from and to are metres along its wall; leftEnd and rightEnd are its ends in plan as you face its wall; `facing` is the way into the room.",
  "A cabinet's run.from and run.to are metres along the run from its left end.",
  "`trimEnds` is what stands beside a cabinet's sides: end panels and fillers (inside its box) and appliance openings (empty space, outside it).",
  "`plan` is what the planner makes of the settings: parts, doors (hinge side, hinge count), drawer fronts, hardware, its own warnings. A part's `blank` is x, y, z in the cabinet's axes.",
  "`fitCheck` is what the app's own fit check says now: runs too short, cabinets in each other or in walls, doors and windows, labels, appliance sizes. Do not repeat it; look further.",
  "`scripts/review-check.mjs` recomputes the basics from these raw numbers on its own. Run it first: node review-check.mjs <this file>. It is a second opinion: judge its findings.",
  "The file holds no meshes and no hole positions, and does not model appliances, ceilings or how the room is walked through. Say what you could not check for that reason.",
  "The owner wants errors first (it would not fit, or would be built wrong), then doubts (it looks odd; the owner decides), then suggestions.",
  "Name each cabinet by its label and name, for example 'A2 · Base 2'. Give numbers: what the file says, what you expect, how far apart.",
  "Do not invent measurements, part numbers or sources. If the file lacks what a check needs, say so.",
  "`notes` lists what could not be read when the file was made. docs/REVIEW.md in the Sawhorse repository is the field by field guide.",
];

const bit = (shop: Shop | null, id: string | null) => {
  if (id === null) return null;
  const t = shop?.tools.find((x) => x.id === id);
  return t ? { id, name: t.name, type: t.type, diameter: t.diameter } : { id };
};

/** The project: machines and sheet, what the calipers read, the bit for each job, and the stock. */
/** The project as Project setup stored it in the document for the cabinet plugin
 * (docs/PROJECT-DEFAULTS.md), checked: the carcass sheets by name and thickness, the base and the
 * edge facing every cabinet is meant to follow. Null when none is stored or it makes no sense. */
export function cabinetDefaults(raw: unknown) {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.v !== 1 || !Array.isArray(o.stocks)) return null;
  const len = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 && v < 0.1 ? v : null);
  const stocks = o.stocks.slice(0, 4).flatMap((x) => {
    const t = x && typeof x === "object" ? len((x as { thickness?: unknown }).thickness) : null;
    const name = x && typeof x === "object" && typeof (x as { name?: unknown }).name === "string" ? ((x as { name: string }).name).slice(0, 30) : "";
    return t === null ? [] : [{ name, thickness: t }];
  });
  const f = o.facing && typeof o.facing === "object" ? (o.facing as Record<string, unknown>) : null;
  const ft = f ? len(f.thickness) : null;
  return { stocks, base: o.base === "frame" ? ("frame" as const) : ("toekick" as const), facing: f && ft !== null ? { thickness: ft, name: typeof f.name === "string" ? f.name.slice(0, 30) : "" } : null };
}

export function projectSection(setup: ProjectSetup | null, shop: Shop | null, library: StockLibrary | null, projectStore: unknown = null) {
  return {
    cabinetDefaults: cabinetDefaults(projectStore),
    setup: setup
      ? { cnc: setup.cnc, tableSaw: setup.tableSaw, trackSaw: setup.trackSaw, finishOnSaw: setup.finishOnSaw, head: setup.head, spindleRpm: setup.spindleRpm, sheet: setup.sheet, measuredThickness: setup.thickness }
      : null,
    bits: setup ? { profile: bit(shop, setup.profile), pocket: bit(shop, setup.pocket), narrow: bit(shop, setup.narrow), hole: bit(shop, setup.hole) } : shop ? { profile: bit(shop, shop.profileTool) } : null,
    shop: shop ? { machine: shop.machine, router: shop.router, rpm: shop.rpm } : null,
    stock: library
      ? { stocks: library.stocks.map((s) => ({ name: s.name, kind: s.kind, length: s.length, width: s.width, thickness: s.thickness, grain: s.grain })), defaults: library.defaults ?? {}, kerf: library.settings.kerf, trim: library.settings.trim }
      : null,
  };
}

/** The cut list's counted rows: size is thickness, width, length. */
export function cutListSection(c: CutList | null) {
  if (!c) return null;
  return {
    rows: c.rows.filter((r) => r.included !== false).map((r) => ({ name: r.name, quantity: r.qty, size: { thickness: r.size[0], width: r.size[1], length: r.size[2] }, material: r.material, grain: r.grain })),
    sheets: c.totals.sheet_count,
  };
}

const WHY: Record<UnplacedReason, string> = {
  no_stock: "no stock in the library takes it",
  thickness: "no sheet of its thickness",
  too_large: "larger than the stock",
  grain: "its grain does not fit the sheet's",
  flat: "a flat face with no thickness",
  not_a_board: "not a board",
  whole_piece: "a whole piece drawn as one block",
  hollow: "too hollow to be a board",
  too_wide: "wider than any board",
  together: "kept together with a part that found no place",
  together_too_large: "its kept-together block is larger than the stock",
};

/** Per stock the sheets and yield, and what could not be placed and why. */
export function nestingSection(n: Nesting | null) {
  if (!n) return null;
  return {
    sheets: n.totals.sheets,
    boards: n.totals.boards,
    yield: n.totals.efficiency,
    stocks: n.totals.groups.map((g) => ({ stock: g.stock, kind: g.kind, material: g.material, thickness: g.thickness, count: g.count, parts: g.parts, yield: g.efficiency })),
    unplaced: n.unplaced.map((u) => ({ name: u.name, size: u.size, material: u.material, stock: u.stock, reason: u.reason, why: WHY[u.reason] ?? u.reason })),
  };
}

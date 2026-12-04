// Finishes: the cabinets' colour, the countertop and the pulls, picked once and kept on this device.
// The cabinet and room plugins read their part of it from their own stores (`finishes`). Prices are
// what a listing showed on `PRICED`, never a live price. A pull's hole spacing is set for new
// cabinets only where its listing states millimetres: "5 inch" alone may be 127 or 128 mm.
import { defOf } from "../components/MaterialsPane";
import type { KernelOp, MaterialInfo } from "../kernel/types";
import { hexRgb, rgbHex } from "../lib/looks";
import { MARBLE_JPEG } from "./marble";

const IN = 0.0254;
const MM = 0.001;
export const FINISHES_KEY = "sawhorse.finishes";
/** The day the prices below were read. */
export const PRICED = "2026-12-03";

export interface Top {
  id: string;
  name: string;
  look: string;
  /** Dollars a square foot, installed; null: the page read gives none. */
  perSqFt: number | null;
  url: string;
}
/** White quartz with marble veins. Sources in docs/research/finishes-sources.md. */
export const TOPS: Top[] = [
  { id: "miraggio", name: "MSI Calacatta Miraggio", look: "cool white marble", perSqFt: 65, url: "https://graniteselection.com/stone/calacatta-miraggio" },
  { id: "luccia", name: "MSI Calacatta Luccia", look: "creamy white, dramatic gray veins", perSqFt: 75, url: "https://graniteselection.com/msi-quartz-countertops/calacatta-luccia/" },
  { id: "carrara-marmi", name: "MSI Carrara Marmi", look: "bright white, soft gray veins; MSI's cheapest tier", perSqFt: null, url: "https://www.msisurfaces.com/BLOGS/post/2022/05/12/calculate-your-countertop-cost-for-10-popular-quartz-countertop-colors.aspx" },
];

export interface Pull {
  id: string;
  name: string;
  shop: string;
  /** Dollars for a pack of `pack`. */
  price: number;
  pack: number;
  /** Hole centres (metres), when the listing states them in millimetres. */
  spacing: number | null;
  url: string;
}
/** Champagne bronze pulls about 5 in between the holes, cheapest each first. */
export const PULLS: Pull[] = [
  { id: "monument", name: "Amerock Monument BP36571CZ, bar", shop: "Lowe's", price: 3.79, pack: 1, spacing: 128 * MM, url: "https://www.lowes.com/pd/Amerock-Monument-5-1-16-in-128-mm-Center-to-Center-Champagne-Bronze-Cabinet-Pull/1003012268" },
  { id: "zh0041", name: "Amerdeco ZH0041", shop: "Amazon", price: 37.99, pack: 10, spacing: 128 * MM, url: "https://www.amazon.com/Amerdeco-Champagne-Hardware-Cabinets-Cupboard/dp/B0BWN49DQY" },
  { id: "cabdm-honey", name: "CABDM, honey bronze", shop: "Amazon", price: 39.99, pack: 10, spacing: null, url: "https://www.amazon.com/CABDM-Center-Champagne-Bronze-Cabinet/dp/B0F43FTJD8" },
  { id: "zh0021", name: "Amerdeco ZH0021, darker, T bar", shop: "Amazon", price: 42.99, pack: 10, spacing: null, url: "https://www.amazon.com/Amerdeco-Champagne-Cabinet-Hardware-Bathroom/dp/B0B1PYP4VN" },
  { id: "cabdm", name: "CABDM, champagne bronze", shop: "Amazon", price: 45.99, pack: 10, spacing: null, url: "https://www.amazon.com/CABDM-Champagne-Pulls-Heavy-Suitable-Cabinets/dp/B0F321YFX3" },
  { id: "composite", name: "Amerock Composite", shop: "Walmart", price: 69.17, pack: 10, spacing: 128 * MM, url: "https://www.walmart.com/ip/Amerock-Composite-5-1-16-inch-128mm-Center-to-Center-Champagne-Bronze-Cabinet-Pull-10-Pack/15445263940" },
];

export const LAMINATE_URL = "https://www.merinolaminates.com/en/design/27112-shibori-blue/";

export interface Finishes {
  /** The doors and drawer fronts on screen: a name, and "#rrggbb". */
  cabinet: { name: string; color: string };
  top: string;
  /** A pull's id; null: none picked. */
  pull: string | null;
}

/** The owner's choices. The blue is an approximation: the maker's page could not be read. */
export const DEFAULT_FINISHES: Finishes = { cabinet: { name: "Merino 27112 Shibori Blue, matte", color: "#34506f" }, top: "miraggio", pull: null };

/** Finishes as stored, each part checked; a part that makes no sense is the default. */
export function readFinishes(x: unknown): Finishes {
  const d = DEFAULT_FINISHES;
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const c = (o.cabinet && typeof o.cabinet === "object" ? o.cabinet : {}) as Record<string, unknown>;
  return {
    cabinet: {
      name: typeof c.name === "string" && c.name.trim() ? c.name.slice(0, 60) : d.cabinet.name,
      color: typeof c.color === "string" && /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : d.cabinet.color,
    },
    top: TOPS.some((t) => t.id === o.top) ? (o.top as string) : d.top,
    pull: PULLS.some((p) => p.id === o.pull) ? (o.pull as string) : null,
  };
}

export function loadFinishes(): Finishes {
  try {
    return readFinishes(JSON.parse(localStorage.getItem(FINISHES_KEY) ?? "null"));
  } catch {
    return readFinishes(null);
  }
}

export function saveFinishes(f: Finishes): void {
  try {
    localStorage.setItem(FINISHES_KEY, JSON.stringify(f));
  } catch {
    /* storage blocked: kept until the page closes */
  }
}

type Rgba = [number, number, number, number];
const rgba = (hex: string): Rgba => [...hexRgb(hex), 255] as Rgba;

/** The countertop's marbled surface, one tile 5 ft across. */
export const TOP_TEXTURE = { path: "assets/sawhorse-marble.jpg", mime: "image/jpeg", size: [60 * IN, 60 * IN] as [number, number] };
const TOP_COLOR: Rgba = [244, 243, 240, 255];

/** What the cabinet plugin reads: the colour of its doors and drawer fronts. */
export const cabinetFinish = (f: Finishes) => ({ v: 1, fronts: rgba(f.cabinet.color) });
/** What the room plugin reads: the countertop's material, and its price for the estimate. */
export function roomFinish(f: Finishes) {
  const t = TOPS.find((x) => x.id === f.top)!;
  return { v: 1, top: { name: t.name, perSqFt: t.perSqFt, color: TOP_COLOR, texture: { ...TOP_TEXTURE, data: MARBLE_JPEG } } };
}

/** The cabinet panel's settings a pull sets for new cabinets: its holes, when its listing states them. */
export function pullDraft(id: string | null): Record<string, number> {
  const s = PULLS.find((p) => p.id === id)?.spacing ?? null;
  return s === null ? {} : { pullSpacing: s, doorPullSpacing: s };
}

/** The ops that give a model's fronts and countertops these finishes (none: nothing to change). */
export function finishOps(f: Finishes, materials: MaterialInfo[], textures: string[]): KernelOp[] {
  const ops: KernelOp[] = [];
  for (const m of materials) {
    if (/^(Door|Drawer front) plywood( · |$)/.test(m.name) && rgbHex(m.color) !== f.cabinet.color.toLowerCase()) ops.push({ op: "define_material", ...defOf(m, { color: rgba(f.cabinet.color) }) });
    if (m.name === "Countertop" && m.texture !== TOP_TEXTURE.path) {
      if (!textures.includes(TOP_TEXTURE.path)) ops.push({ op: "add_texture", path: TOP_TEXTURE.path, mime: TOP_TEXTURE.mime, data: MARBLE_JPEG } as KernelOp);
      ops.push({ op: "define_material", ...defOf(m, { color: TOP_COLOR, texture: TOP_TEXTURE.path, size: TOP_TEXTURE.size }) });
    }
  }
  return ops;
}

/** What `need` pulls cost, in whole packs. */
export function pullCost(p: Pull, need: number): { packs: number; cost: number } {
  const packs = Math.ceil(need / p.pack);
  return { packs, cost: Math.round(packs * p.price * 100) / 100 };
}

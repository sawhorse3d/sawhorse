// What a planned cabinet comes to, for the review file: its parts (no meshes, no hole lists), its
// doors and drawer fronts, the hardware, and what the planner says to check. From `planCabinet`
// (the plugin's own planner), so the numbers are the ones the cabinet is cut to.
import { blindLayout, blindOn } from "../../plugins/cabinet-generator/blind.js";
import type { Part, Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { planCabinet } from "../../plugins/cabinet-generator/trim.js";

export interface PlanSummary {
  error: string | null;
  parts: { name: string; material: string; blank: number[]; copies: number }[];
  doors: { name: string; width: number; height: number; thickness: number; hinge: "left" | "right"; hinges: number }[];
  drawerFronts: { name: string; width: number; height: number; thickness: number }[];
  hardware: { item: string; sku?: string; qty: number; unit: string }[];
  warnings: { about: string; kind: string; text: string }[];
  runner: string | null;
  holes: number;
}

const DOORS = new Set(["Door", "Left door", "Right door"]);
/** A hinge among a door's bought items (cabinet.js HARDWARE.hinge: "Blum CLIP top ... hinge, ... screw-on"), not its plate or cup screws. */
const isHinge = (item: string) => /^Blum CLIP top/i.test(item) && /hinge/i.test(item);

/** A door's hinge side: a pair's leaves are named for theirs; a blind corner base's one door hinges
 * on the end away from the corner whatever the settings say (blind.js); any other single door
 * hinges where the settings say. */
const hingeOf = (name: string, s: Sizes, metric: boolean): "left" | "right" =>
  name === "Left door" ? "left" : name === "Right door" ? "right" : blindOn(s) ? blindLayout(s, metric).hinge : s.hingeSide;

function hardware(parts: Part[]): PlanSummary["hardware"] {
  const by = new Map<string, PlanSummary["hardware"][number]>();
  for (const p of parts)
    for (const b of p.bom ?? []) {
      const key = `${b.sku ?? ""}|${b.item}|${b.unit}`;
      const hit = by.get(key) ?? { item: b.item, ...(b.sku ? { sku: b.sku } : {}), qty: 0, unit: b.unit };
      // A once-only item (a drilling template) is bought once for the shop, not for each copy.
      hit.qty = b.once ? b.qty : hit.qty + b.qty * p.copies.length;
      by.set(key, hit);
    }
  return [...by.values()];
}

export function planSummary(s: Sizes, metric: boolean): PlanSummary {
  const p = planCabinet(s, metric);
  const doors: PlanSummary["doors"] = [];
  const fronts: PlanSummary["drawerFronts"] = [];
  for (const part of p.parts) {
    const [w, t, h] = part.blank;
    if (DOORS.has(part.name)) {
      const hinges = (part.bom ?? []).filter((b) => isHinge(b.item)).reduce((n, b) => n + b.qty, 0);
      for (const c of part.copies) doors.push({ name: c.name ?? part.name, width: w, height: h, thickness: t, hinge: hingeOf(part.name, s, metric), hinges });
    } else if (part.name === "Drawer front") for (const c of part.copies) fronts.push({ name: c.name ?? part.name, width: w, height: h, thickness: t });
  }
  return {
    error: p.error,
    parts: p.parts.map((x) => ({ name: x.name, material: x.material, blank: [...x.blank], copies: x.copies.length })),
    doors,
    drawerFronts: fronts,
    hardware: hardware(p.parts),
    warnings: p.rows.filter((r) => r[4] === "Check" || r[4] === "Change bit").map((r) => ({ about: r[0], kind: r[4], text: r[1] })),
    runner: p.runner ? p.runner.part : null,
    holes: p.holes,
  };
}

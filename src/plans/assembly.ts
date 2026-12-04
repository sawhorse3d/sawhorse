// One cabinet's assembly sheet, as data in metres (the cabinet's own axes: x across from its left
// side, z up from its bottom, y back from the carcass front): each part of the planner's plan with
// a letter and its place in the front view, the doors with the side they hinge on (the planner
// summary's), the hardware, the planner's own Hand and Check rows, and the carcass's diagonal.
import type { Part } from "../../plugins/cabinet-generator/cabinet.js";
import { planSummary, type PlanSummary } from "../review/plansummary";
import type { Fact } from "./facts";

export type PartKind = "carcass" | "back" | "drawer" | "end" | "front";
export interface Placed {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** The copy's own name ("Drawer 2 left"). */
  name: string;
}
export interface PartItem {
  letter: string;
  name: string;
  material: string;
  kind: PartKind;
  /** The planner's cut size, as it stands in the cabinet: x, y, z. */
  blank: [number, number, number];
  copies: Placed[];
}
export interface DoorItem extends Placed {
  hinge: "left" | "right";
  hinges: number;
  letter: string;
}
export interface Assembly {
  fact: Fact;
  /** The planner's refusal, or why there is no plan; null when it is planned. */
  error: string | null;
  width: number;
  height: number;
  depth: number;
  parts: PartItem[];
  doors: DoorItem[];
  hardware: PlanSummary["hardware"];
  hand: { kind: "Hand" | "Check"; about: string; text: string }[];
  /** Each of the carcass's two diagonals, outside corner to outside corner across its back. */
  diagonal: number;
  /** The planner's own sentence about the diagonals, when a Hand or Check row has one. */
  diagonalSentence: string | null;
}

/** A, B, C ... then AA, AB ...; no I and no O, which read as 1 and 0. */
export function letterOf(i: number): string {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  return i < a.length ? a[i] : `${letterOf(Math.floor(i / a.length) - 1)}${a[i % a.length]}`;
}

const DOOR = /^(Left |Right )?door$/i;
export const kindOf = (name: string): PartKind => {
  if (/(end panel|filler)$/i.test(name)) return "end";
  if (DOOR.test(name) || name === "Drawer front" || name === "Blind panel") return "front";
  if (/^(Drawer|Tray) /.test(name)) return "drawer";
  return name === "Back" ? "back" : "carcass";
};

const place = (p: Part, c: Part["copies"][number]): Placed => ({ name: c.name ?? p.name, x0: c.at[0], x1: c.at[0] + p.blank[0], z0: c.at[2], z1: c.at[2] + p.blank[2] });

/** The sentence of a Hand or Check row that speaks of the diagonals, as the planner wrote it. */
export function sentenceAbout(rows: { text: string }[]): string | null {
  for (const r of rows) for (const s of r.text.split(/(?<=\.)\s+(?=[A-Z])/)) if (/diagonals/i.test(s)) return s.trim().replace(/\.$/, "") + ".";
  return null;
}

/** The sheet's data for a cabinet. A cabinet the planner refuses (or without settings) has an error and nothing else. */
export function assembly(fact: Fact): Assembly {
  const s = fact.sizes;
  const empty = { parts: [], doors: [], hardware: [], hand: [], diagonal: 0, diagonalSentence: null };
  if (!s || !fact.plan) return { fact, error: fact.entry.note ?? "No settings were kept for this cabinet, so it cannot be planned.", width: 0, height: 0, depth: 0, ...empty };
  if (fact.plan.error) return { fact, error: fact.plan.error, width: s.width, height: s.height, depth: s.depth, ...empty };
  const sum = planSummary(s, fact.metric);
  const parts: PartItem[] = fact.plan.parts.map((p, i) => ({ letter: letterOf(i), name: p.name, material: p.material, kind: kindOf(p.name), blank: [...p.blank] as PartItem["blank"], copies: p.copies.map((c) => place(p, c)) }));
  const doors: DoorItem[] = [];
  for (const part of parts)
    if (DOOR.test(part.name))
      for (const c of part.copies) {
        const d = sum.doors.find((x) => x.name === c.name);
        if (d) doors.push({ ...c, hinge: d.hinge, hinges: d.hinges, letter: part.letter });
      }
  const hand = fact.plan.rows.filter((r) => r[4] === "Hand" || r[4] === "Check").map((r) => ({ kind: r[4] as "Hand" | "Check", about: r[0], text: r[1] }));
  return { fact, error: null, width: s.width, height: s.height, depth: s.depth, parts, doors, hardware: sum.hardware, hand, diagonal: Math.hypot(s.width, s.height), diagonalSentence: sentenceAbout(hand) };
}

/** Label order (run letter, then place along it), then name; cabinets on no run last. */
export function byLabel(a: Fact, b: Fact): number {
  const key = (f: Fact) => {
    const m = /^([A-Z]+)(\d+)$/.exec(f.label ?? "");
    return m ? { l: m[1], n: Number(m[2]) } : null;
  };
  const x = key(a);
  const y = key(b);
  if (x && y) return x.l.length - y.l.length || x.l.localeCompare(y.l) || x.n - y.n || a.name.localeCompare(b.name);
  if (x || y) return x ? -1 : 1;
  return a.name.localeCompare(b.name);
}

import type { Sizes } from "./cabinet.js";

export function blindStile(metric: boolean): number;
export function blindOn(s: { blind: string }): boolean;
export function blindLayout(
  s: { blind: string; width: number; gap: number; blindWidth: number; blindPanel: number },
  metric: boolean,
): { side: "left" | "right"; hinge: "left" | "right"; door: number; panel: [number, number]; stile: [number, number] };
export function blindIssue(s: Sizes, metric: boolean, say: (m: number) => string): string | null;
export function blindRows(
  s: Sizes,
  metric: boolean,
  f: { say: (m: number) => string; exact: (m: number) => string; panelHeight: number; stileHeight: number },
): string[][];

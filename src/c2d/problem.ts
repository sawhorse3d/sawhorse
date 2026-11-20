// What the checker says: a layer (null: the whole file), what is wrong in plain words, and the fix.
export interface C2dProblem {
  layer: string | null;
  text: string;
  fix: string;
}

/** One line of "what this file cuts": a layer and the enabled toolpath that cuts it. */
export interface C2dCutRow {
  /** The short layer name, e.g. POCKET_7.94MM. */
  layer: string;
  /** The layer in plain words (`plainLayer`). */
  what: string;
  /** Shapes this row covers. */
  shapes: number;
  /** "Pocket" | "Contour" | "Cutout" | "Drilling" | the raw type; null: no enabled toolpath. */
  toolpath: string | null;
  /** The toolpath's bit and depth, in mm. */
  bit: number | null;
  depth: number | null;
  /** "problem" if a problem names the layer, else "warning" if a warning does. */
  state: "ok" | "warning" | "problem";
}

export interface C2dResult {
  /** True only when the file was read and has no problem; warnings do not stop it. */
  ready: boolean;
  problems: C2dProblem[];
  warnings: C2dProblem[];
  /** What the file cuts, in the file's layer order. Empty when the file could not be read. */
  cuts: C2dCutRow[];
}

/** One line: "<layer>: <problem>. <fix>." */
export function problemLine(p: C2dProblem): string {
  return `${p.layer ? `${p.layer}: ` : ""}${p.text}. ${p.fix}.`;
}

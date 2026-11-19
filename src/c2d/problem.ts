// What the checker says: a layer (null: the whole file), what is wrong in plain words, and the fix.
export interface C2dProblem {
  layer: string | null;
  text: string;
  fix: string;
}

export interface C2dResult {
  /** True only when the file was read and has no problem; warnings do not stop it. */
  ready: boolean;
  problems: C2dProblem[];
  warnings: C2dProblem[];
}

/** One line: "<layer>: <problem>. <fix>." */
export function problemLine(p: C2dProblem): string {
  return `${p.layer ? `${p.layer}: ` : ""}${p.text}. ${p.fix}.`;
}

// The plans, made from the same input as the review file: Plans/Install plan.pdf (one page per
// wall, an elevation to scale with its dimensions and table) and Plans/Assembly sheets.pdf (one
// page per cabinet: its front view, parts, hardware, the planner's own rows to do by hand, and the
// square check). Pure and read only: nothing here changes a cabinet or touches the model.
import type { ReviewInput } from "../review/packet";
import { assembly, byLabel } from "./assembly";
import { assemblyPages } from "./assemblyPages";
import { factsOf } from "./facts";
import { installPages } from "./installPages";
import { footers, framed, TOP } from "./pageframe";
import { pagesToPdf } from "./pdf";
import { MARGIN, text, type Page } from "./shapes";
import { lengths } from "./units";
import { installPlan } from "./walls";

export const INSTALL_NAME = "Install plan.pdf";
export const ASSEMBLY_NAME = "Assembly sheets.pdf";

export interface PlanPages {
  install: Page[];
  assembly: Page[];
}

/** The pages of both documents, before they are written (the numbers can be read from these). */
export function planPages(input: ReviewInput): PlanPages {
  const f = factsOf(input);
  const L = lengths(input);
  const plan = installPlan(input, f);
  const where = new Map<number, string>();
  for (const w of plan.walls) for (const c of w.cabinets) where.set(c.fact.id, `run ${c.run}, ${w.title}`);
  const install = installPages(plan, input.title, input.now, L);
  const assemblies = [...f.facts].sort(byLabel).flatMap((fact) => assemblyPages(assembly(fact), where.get(fact.id) ?? "on no run", input.title, input.now, L));
  // A document with no cabinet still gets a page that says so (a PDF has at least one page).
  if (!assemblies.length) {
    const p = framed(input.title, "No cabinets", "Assembly sheets.", input.now);
    p.shapes.push(text(MARGIN, TOP + 14, "There are no cabinets of the Cabinet generator in this document, so there is no sheet to make.", { size: 10 }));
    assemblies.push(p);
  }
  footers(install, L);
  footers(assemblies, L);
  return { install, assembly: assemblies };
}

/** The two PDFs, named and kinded for `saveJob` (src/io/jobFolder.ts): they go in "Plans". */
export function planFiles(input: ReviewInput): { kind: "plan"; name: string; bytes: Uint8Array }[] {
  const p = planPages(input);
  return [
    { kind: "plan", name: INSTALL_NAME, bytes: pagesToPdf(`${input.title} install plan`, p.install) },
    { kind: "plan", name: ASSEMBLY_NAME, bytes: pagesToPdf(`${input.title} assembly sheets`, p.assembly) },
  ];
}

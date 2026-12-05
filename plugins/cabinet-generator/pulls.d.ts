import type { Sizes } from "./cabinet.js";
import type { ProjectPulls } from "./project.js";
export function pullPatch(s: Sizes, pulls: ProjectPulls | null): Record<string, string | number>;
export function pullsDiffer(s: Sizes, pulls: ProjectPulls | null): string | null;

import type { Sizes } from "./cabinet.js";
import type { Project } from "./project.js";
export interface Difference {
  text: string;
  fix: "kick" | "facing" | "height" | "pulls" | "shop" | null;
  label?: string;
}
export function differences(s: Sizes, project: Project | null, say: (m: number) => string, len?: (m: number) => string): Difference[];

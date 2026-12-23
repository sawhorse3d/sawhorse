// A guide point on an edge (#212). The kernel's pick there is the edge, since the point is
// never nearer the cursor than the edge it is on, and names the point beside it
// (`Picked.guide_point`, crates/inference/src/pick.rs). A tool that means the small thing
// under the cursor reads the pick through here: Select on a hover, a click and a
// right-click, the Eraser on a hover and a click with no modifier. The Eraser's drag with no
// modifier reads the point through `guidePointOf` and takes it beside the edge. Every other
// tool, and Select's double-click, reads the pick as it is and gets the edge.
import type { Entity, Picked } from "../kernel/types";

/** The guide point named beside a picked edge, as an entity, or null. */
export function guidePointOf(picked: Picked | null | undefined): Entity | null {
  const g = picked?.guide_point;
  return g ? { kind: "guide", guide: g.guide } : null;
}

/** The pick with a guide point on the picked edge taken before the edge. */
export function guidePointFirst(picked: Picked | null): Picked | null {
  const entity = guidePointOf(picked);
  return picked?.guide_point && entity ? { entity, point: picked.guide_point.point, surface: picked.surface } : picked;
}

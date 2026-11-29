// Outlines left for the saw: no toolpath on PROFILE_THRU is not a problem when, and only when,
// every outline has its score line cut. Each case through checkModel on cleanJob().
import { describe, expect, it } from "vitest";
import { checkModel } from "./check";
import type { C2dModel } from "./model";
import { problemLine } from "./problem";
import { cleanJob, PROFILE, rect, toolpath } from "./synthetic";

const SCORE = "SCORE_1.59MM";
const LEFT = "PROFILE_THRU: no toolpath cuts the outlines: they are left for the saw, and every part is scored. Cut each part on the part side of its score line.";
const UNCUT = "PROFILE_THRU: cut won't be made, no enabled toolpath. Link an enabled toolpath to this layer.";

/** cleanJob() with both parts scored (a contour, Outside / Right, 1.59 mm deep) and the outline's cutout off. */
function scored(change: (m: C2dModel) => void = () => {}) {
  const m = cleanJob();
  m.layers.push({ key: `{${SCORE}}`, name: SCORE });
  m.shapes.push(rect(SCORE, 12.7, 12.7, 600, 900, "s1"), rect(SCORE, 620, 12.7, 1200, 900, "s2"));
  m.toolpaths.splice(2, 0, toolpath(4, [SCORE], { type: "contour", depth: 1.59, offsetDir: 1 }));
  m.toolpaths.find((t) => t.id === 3)!.enabled = false;
  change(m);
  const r = checkModel(m);
  return { problems: r.problems.map(problemLine), warnings: r.warnings.map(problemLine), ready: r.ready };
}

describe("outlines left for the saw", () => {
  it("every part scored and no outline toolpath: ready, with a warning that says so", () => {
    expect(scored()).toEqual({ problems: [], warnings: [LEFT], ready: true });
  });

  it("the same with the outline toolpath deleted, or its group off", () => {
    expect(scored((m) => (m.toolpaths = m.toolpaths.filter((t) => t.id !== 3)))).toEqual({ problems: [], warnings: [LEFT], ready: true });
    expect(scored((m) => Object.assign(m.toolpaths.find((t) => t.id === 3)!, { enabled: true, groupOff: true }))).toEqual({ problems: [], warnings: [LEFT], ready: true });
  });

  it("a notched part is scored on its outer rectangle: still left for the saw", () => {
    const notch = (m: C2dModel) => {
      const p = m.shapes.find((s) => s.id === "p1")!;
      Object.assign(p, { ...rect(PROFILE, 0, 0, 1, 1, "p1"), points: [[12.7, 12.7], [600, 12.7], [600, 900], [60, 900], [60, 880], [12.7, 880], [12.7, 12.7]], pointType: [0, 1, 1, 1, 1, 1, 4] });
    };
    expect(scored(notch)).toEqual({ problems: [], warnings: [LEFT], ready: true });
  });

  it("one part with no score line: the outlines are a cut that won't be made", () => {
    expect(scored((m) => (m.shapes = m.shapes.filter((s) => s.id !== "s2"))).problems).toEqual([UNCUT]);
  });

  it("a score line that is not on the part's own rectangle does not count", () => {
    expect(scored((m) => Object.assign(m.shapes.find((s) => s.id === "s2")!, rect(SCORE, 620.2, 12.7, 1200, 900, "s2"))).problems).toEqual([UNCUT]);
    expect(scored((m) => Object.assign(m.shapes.find((s) => s.id === "s2")!, rect(SCORE, 620.04, 12.7, 1200, 900, "s2"))).problems).toEqual([]);
  });

  it("a score with no enabled toolpath, or a toolpath that is not a contour, does not count", () => {
    const off = scored((m) => (m.toolpaths.find((t) => t.id === 4)!.enabled = false));
    expect(off.problems).toContain(UNCUT);
    expect(off.ready).toBe(false);
    expect(scored((m) => (m.toolpaths.find((t) => t.id === 4)!.type = "pocket_toolpath")).problems).toContain(UNCUT);
  });

  it("with no score layer at all, nothing changes: no toolpath on the outline is a problem", () => {
    const m = cleanJob();
    m.toolpaths.find((t) => t.id === 3)!.enabled = false;
    expect(checkModel(m).problems.map(problemLine)).toEqual([UNCUT]);
  });

  it("an outline toolpath that covers only some parts is not 'left for the saw'", () => {
    const some = scored((m) => Object.assign(m.toolpaths.find((t) => t.id === 3)!, { enabled: true, layers: [], shapes: ["p1"] }));
    expect(some.problems).toContain("PROFILE_THRU: cut won't be made for 1 of 2 shapes, no enabled toolpath. Link an enabled toolpath to this layer.");
    expect(some.warnings).not.toContain(LEFT);
  });
});

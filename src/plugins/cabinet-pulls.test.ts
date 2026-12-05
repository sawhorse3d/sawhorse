// The project's pulls on a cabinet (plugins/cabinet-generator/pulls.js): what a new cabinet takes
// from them, what differs from them, and a drawer's two pulls. A cabinet with no project pulls is
// not changed at all (the pinned plans in cabinet-joinery.test.ts and the stored settings here).
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, normalize, plan, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { differences } from "../../plugins/cabinet-generator/differ.js";
import { pack } from "../../plugins/cabinet-generator/keep.js";
import { pullPatch, pullsDiffer } from "../../plugins/cabinet-generator/pulls.js";
import { readProject } from "../../plugins/cabinet-generator/project.js";

const IN = 0.0254;
const MM = 0.001;
const imperial = (over: Partial<Sizes> = {}) => normalize({ ...defaults(false), ...over } as Partial<Sizes>, false);
const ok = (s: Sizes) => {
  const p = plan(s, false);
  expect(p.error).toBeNull();
  return p;
};
const named = (parts: ReturnType<typeof plan>["parts"], name: string) => parts.filter((p) => p.name === name);
/** Centres of the round holes in a part's face at y = 0 (the show face): the rings' points. */
const rings = (part: ReturnType<typeof plan>["parts"][number], axis: number, v: number) => {
  const others = [0, 1, 2].filter((k) => k !== axis);
  const out: [number, number][] = [];
  for (const f of part.mesh.faces)
    for (const ring of f.slice(1)) {
      const pts = ring.map((i) => part.mesh.positions[i]);
      if (!pts.every((p) => Math.abs(p[axis] - v) < 1e-6)) continue;
      out.push(others.map((k) => pts.reduce((sum, p) => sum + p[k], 0) / pts.length) as [number, number]);
    }
  return out;
};

/** A project's pulls, starting values in inches. */
const project = {
  hole: (3 / 16) * IN,
  base: { type: "vertical" as const, spacing: 3 * IN, end: 2.5 * IN, edge: 1.5 * IN },
  wall: { type: "horizontal" as const, spacing: 3 * IN, end: 2 * IN, edge: 1.5 * IN },
  tall: { type: "vertical" as const, spacing: 3 * IN, end: 2.5 * IN, edge: 1.5 * IN },
  drawer: { type: "center" as const, spacing: 3 * IN, fromTop: 1.5 * IN, twoAt: 0 },
  saved: [],
};

describe("pullPatch: what a new cabinet takes from the project", () => {
  it("nothing when the project sets no pulls, and nothing for a cabinet with no doors or drawers", () => {
    expect(pullPatch(imperial({ layout: "doors" }), null)).toEqual({});
    expect(pullPatch(imperial({ layout: "shelves", shelves: 2 }), project)).toEqual({});
  });

  it("a base door is pulled at its top, a wall or tall door at its bottom, each by its own rule", () => {
    const base = pullPatch(imperial({ layout: "doors", height: 34.5 * IN, top: "full", nailers: "none" }), project);
    expect(base).toMatchObject({ pullHole: project.hole, doorPull: "vertical", doorPullFrom: "top", doorPullEnd: 2.5 * IN, doorPullEdge: 1.5 * IN, doorPullSpacing: 3 * IN });
    const wall = pullPatch(imperial({ layout: "doors", height: 30 * IN, top: "full", nailers: "both" }), project);
    expect(wall).toMatchObject({ doorPull: "horizontal", doorPullFrom: "bottom", doorPullEnd: 2 * IN });
    const tall = pullPatch(imperial({ layout: "doors", height: 84 * IN, top: "full", nailers: "top" }), project);
    expect(tall).toMatchObject({ doorPull: "vertical", doorPullFrom: "bottom", doorPullEnd: 2.5 * IN });
  });

  it("a drawer takes the drawer rule and no door keys; a bought trash pull-out's front takes none", () => {
    const drawers = pullPatch(imperial({ layout: "drawers", drawers: 2 }), project);
    expect(drawers).toEqual({ pullHole: project.hole, drawerPull: "center", drawerPullFromTop: 1.5 * IN, pullSpacing: 3 * IN, drawerTwoAt: 0 });
    const kit = pullPatch(imperial({ layout: "trash", trashUnit: "rv-4vlwcsc", drawers: 1 }), project);
    expect(kit).not.toHaveProperty("drawerPull");
  });
});

describe("pullsDiffer and the project check", () => {
  it("a cabinet built on the project's pulls differs from none, and a changed spacing is named", () => {
    const base = imperial({ layout: "mixed", drawers: 1, shelves: 0 });
    const s = { ...base, ...pullPatch(base, project) } as Sizes;
    expect(pullsDiffer(s, project)).toBeNull();
    expect(pullsDiffer({ ...s, doorPullSpacing: 4 * IN }, project)).toBe("door pulls not the project's");
    expect(pullsDiffer({ ...s, drawerPull: "notch" }, project)).toBe("drawer pulls not the project's");
    expect(pullsDiffer({ ...s, doorPullSpacing: 4 * IN, pullHole: 0.01 }, project)).toBe("door pulls and the pull hole not the project's");
  });

  it("differences() lists it with the one fix, and nothing without a project pull set", () => {
    const s = imperial({ layout: "doors", doorPullSpacing: 4 * IN });
    const pulled = { v: 1 as const, stocks: [], base: "toekick" as const, facing: null, box: null, back: null, pulls: project };
    expect(differences(s, pulled, String).map((d) => d.fix)).toContain("pulls");
    expect(differences(s, { ...pulled, pulls: undefined }, String).some((d) => d.fix === "pulls")).toBe(false);
    expect(readProject({ ...pulled, pulls: { ...project, hole: 0.02 } })).not.toHaveProperty("pulls");
  });

  it("a preset built with the project's pulls matches them: nothing listed", () => {
    const p = applyPreset(defaults(false), "base", false);
    const plain = normalize(p as Partial<Sizes> & Record<string, unknown>, false);
    const s = normalize({ ...plain, ...pullPatch(plain, project) } as Partial<Sizes> & Record<string, unknown>, false);
    expect(pullsDiffer(s, project)).toBeNull();
  });
});

describe("a drawer with two pulls", () => {
  const drawer = (over: Partial<Sizes> = {}) => imperial({ layout: "drawers", drawers: 1, width: 30 * IN, pullSpacing: 3 * IN, drawerPull: "center", ...over });

  it("from its width, two pairs of holes, one centred over each half, and two pulls on the parts list", () => {
    const one = ok(drawer());
    const two = ok(drawer({ drawerTwoAt: 24 * IN }));
    const fOne = named(one.parts, "Drawer front")[0];
    const fTwo = named(two.parts, "Drawer front")[0];
    expect(rings(fOne, 1, 0)).toHaveLength(2);
    const holes = rings(fTwo, 1, 0);
    expect(holes).toHaveLength(4);
    const fw = fTwo.blank[0];
    const xs = holes.map(([x]) => x).sort((a, b) => a - b);
    expect(xs[0]).toBeCloseTo(fw / 4 - 1.5 * IN, 6);
    expect(xs[1]).toBeCloseTo(fw / 4 + 1.5 * IN, 6);
    expect(xs[2]).toBeCloseTo((3 * fw) / 4 - 1.5 * IN, 6);
    expect(xs[3]).toBeCloseTo((3 * fw) / 4 + 1.5 * IN, 6);
    expect(fTwo.bom).toEqual(expect.arrayContaining([expect.objectContaining({ item: expect.stringMatching(/^Pull, /), qty: 2 }), expect.objectContaining({ item: expect.stringMatching(/^Pull screw/), qty: 4 })]));
    expect(fOne.bom).toEqual(expect.arrayContaining([expect.objectContaining({ qty: 1 })]));
  });

  it("is never two pulls under its width, and a drawer too narrow for a pair per half is refused in one line", () => {
    expect(rings(named(ok(drawer({ drawerTwoAt: 40 * IN })).parts, "Drawer front")[0], 1, 0)).toHaveLength(2);
    // 16 in apart fits one pair across 30 in, but not one pair in a half of it (about 7 in).
    expect(plan(drawer({ pullSpacing: 16 * IN }), false).error).toBeNull();
    expect(plan(drawer({ pullSpacing: 16 * IN, drawerTwoAt: 24 * IN }), false).error).toMatch(/^Drawer 1's front is too narrow for pull holes .*16\.000 in\) apart\.$/);
  });
});

describe("a cabinet that does not use the project's pulls is stored as before", () => {
  it("the two-pull setting is kept only when it is set", () => {
    const d = normalize(defaults(false) as Partial<Sizes> & Record<string, unknown>, false);
    expect(pack(d, false).d).not.toHaveProperty("drawerTwoAt");
    expect(pack({ ...d, drawerTwoAt: 24 * IN }, false).d).toMatchObject({ drawerTwoAt: 24 * IN });
    expect(defaults(true).drawerTwoAt).toBe(0);
    expect(defaults(false).drawerTwoAt).toBe(0);
    expect(MM).toBeGreaterThan(0);
  });
});

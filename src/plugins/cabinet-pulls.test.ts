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

describe("refusals for pulls from the project, in one line", () => {
  const base = { layout: "doors" as const, hardware: true };
  const pulled = (sizes: Partial<Sizes>, pulls: NonNullable<Parameters<typeof pullPatch>[1]>) => ({ ...sizes, ...pullPatch({ ...imperial(sizes) }, pulls) }) as Partial<Sizes>;

  it("a wide drawer's two pulls on top: four holes, two pulls on the parts list, and the note says two", () => {
    const s = imperial({ layout: "drawers", drawers: 1, width: 30 * IN, pullSpacing: 3 * IN, drawerPull: "top", drawerPullFromTop: 1.5 * IN, drawerTwoAt: 24 * IN });
    const p = ok(imperial(s));
    const front = named(p.parts, "Drawer front")[0];
    expect(rings(front, 1, 0)).toHaveLength(4);
    expect(front.bom).toEqual(expect.arrayContaining([expect.objectContaining({ qty: 2 }), expect.objectContaining({ qty: 4 })]));
    expect(p.rows.some((r) => /^Two pulls, 2 holes .* each, .*down from the top/.test(r[1]))).toBe(true);
    expect(p.rows.some((r) => /^Pull, 2 holes/.test(r[1]))).toBe(false);
  });

  it("a drawer pull that would land on a drawer box side is a Check row naming the drawer and the distance, not a refusal; its holes are cut as before", () => {
    const sizes = imperial({ layout: "drawers", drawers: 1, width: 30 * IN, pullSpacing: 27 * IN, drawerPull: "center" });
    const p = plan(sizes, false);
    expect(p.error).toBeNull();
    const row = p.rows.find((r) => /would land on the drawer box's (left|right) side/.test(r[1]));
    expect(row).toBeDefined();
    expect(row![1]).toMatch(/^Drawer 1: a pull hole's screw head would land on the drawer box's (left|right) side behind the front: keep the pull holes at least .* from the front's (left|right) edge, or change the pull's spacing$/);
    expect(row![1]).not.toContain("\n");
    expect(row![row!.length - 1]).toBe("Check");
    // The two holes are cut where the setting puts them: the planner only warns.
    expect(rings(named(p.parts, "Drawer front")[0], 1, 0)).toHaveLength(2);
    // The same cabinet from the project's rule plans the same way, and the Check row is the same.
    const fromProject = plan(imperial(pulled({ layout: "drawers", drawers: 1, width: 30 * IN, drawerPull: "center" }, { ...project, drawer: { type: "center", spacing: 27 * IN, fromTop: 1.5 * IN, twoAt: 0 } })), false);
    expect(fromProject.error).toBeNull();
    expect(JSON.stringify(fromProject.parts)).toBe(JSON.stringify(p.parts));
    expect(fromProject.rows).toEqual(p.rows);
  });

  it("a door pull on a hinge cup is refused in one line, from the project's rule as well", () => {
    const fromProject = plan(imperial(pulled({ ...base, hingeInset: 2.5 * IN }, { ...project, base: { type: "horizontal" as const, spacing: 3 * IN, end: 2.5 * IN, edge: 20 * IN } })), false).error;
    expect(fromProject).toMatch(/lands on a hinge cup/);
    expect(fromProject).not.toContain("\n");
  });

  it("a door pull on its edge (too near the opening edge to hold) is refused in one line, from the project's rule as well", () => {
    const fromProject = plan(imperial(pulled({ ...base }, { ...project, base: { type: "vertical", spacing: 3 * IN, end: 2.5 * IN, edge: 0.05 * IN } })), false).error;
    expect(fromProject).toMatch(/lands on a dado, a joint or an edge/);
    expect(fromProject).not.toContain("\n");
  });
});

describe("a project with no pulls builds the same cabinets", () => {
  it("every preset plans the same with the project's pulls unset: no patch, and the plan is the one made without it", () => {
    for (const metric of [false, true])
      for (const id of ["base", "wall", "tall", "mixed", "trash-kit"]) {
        const s = normalize(applyPreset(defaults(metric), id, metric) as Partial<Sizes> & Record<string, unknown>, metric);
        expect(pullPatch(s, null)).toEqual({});
        expect(JSON.stringify(plan({ ...s, ...pullPatch(s, null) }, metric))).toBe(JSON.stringify(plan(s, metric)));
      }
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

it("project pulls leave a push-open door alone and still set drawer pulls", () => {
  const s = imperial({ layout: "doors", hingeClose: "push" });
  expect(pullPatch(s, project)).toEqual({});
  expect(pullsDiffer(s, project)).toBeNull();
  const mixed = pullPatch({ ...s, layout: "mixed" }, project);
  expect(mixed).toHaveProperty("drawerPull");
  expect(mixed).not.toHaveProperty("doorPull");
});

// The project's heights (docs/PROJECT-DEFAULTS.md): what a starting cabinet's height is, which
// cabinets are not the project's, and where a new base frame starts. main.js cannot run here, so
// the preset test follows its handler step by step with the same pure helpers it calls.
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, normalize, plan, PRESETS, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { differences } from "../../plugins/cabinet-generator/differ.js";
import { heightKind, heightsOf, ladderFor, ladderStart, projectHeight, readProject, withoutKick } from "../../plugins/cabinet-generator/project.js";
import { lumberDefaults, normalizeBase } from "../../plugins/cabinet-generator/row.js";

const IN = 0.0254;
const MM = 0.001;
const heights = { ceiling: 96 * IN, ceilingGap: 3 * IN, counter: 36 * IN, counterThickness: 30 * MM, ladder: 3.5 * IN, ladderStock: "plywood", upperBottom: 54 * IN };
const make = (base: "toekick" | "frame", h: unknown = heights) => readProject({ v: 1, stocks: [], base, facing: null, box: null, back: null, heights: h })!;
const say = (m: number) => `${Math.round((m / IN) * 100) / 100} in`;

/** What picking a preset does in main.js, with the project. */
function started(id: string, project: ReturnType<typeof make> | null): Sizes {
  const s = applyPreset(defaults(false), id, false);
  const out = project?.base === "frame" ? withoutKick(s) : s;
  const h = projectHeight(project, heightKind(s));
  return h === null ? out : { ...out, height: h };
}

describe("readProject heights", () => {
  it("reads good heights, and none when the project has none", () => {
    expect(make("frame").heights).toEqual(heights);
    expect(readProject({ v: 1, base: "frame" })!.heights).toBeUndefined();
    expect(readProject({ v: 1, base: "frame", heights: null })!.heights).toBeUndefined();
  });

  it("ignores bad heights whole", () => {
    const bad: unknown[] = [
      3, "x", [], {}, { ...heights, ceiling: 0 }, { ...heights, counter: -1 }, { ...heights, ladder: Number.NaN }, { ...heights, upperBottom: Infinity },
      { ...heights, ceilingGap: 96 * IN }, { ...heights, upperBottom: 36 * IN }, { ...heights, upperBottom: 93 * IN }, { ...heights, upperBottom: 95 * IN },
      { ...heights, ladderStock: "steel" }, { ...heights, ladderStock: undefined }, { ...heights, ceiling: "96" },
      { ...heights, counter: 14 * IN, upperBottom: 54 * IN }, // base box 14 - 1.2 - 3.5 in is under 12 in
    ];
    for (const h of bad) expect(make("frame", h).heights, JSON.stringify(h)).toBeNull();
    // A box of 12 in or more is kept (a toe-kick cabinet's box has no ladder taken off).
    expect(make("toekick", { ...heights, counter: 14 * IN }).heights).not.toBeNull();
  });
});

describe("heightsOf", () => {
  it("gives the worked numbers on a ladder base", () => {
    const r = heightsOf(heights as never, "frame");
    expect(r.cabinetTop / IN).toBeCloseTo(34.8189, 4);
    expect(r.baseBox / IN).toBeCloseTo(31.3189, 4);
    expect(r.upperTop / IN).toBeCloseTo(93, 9);
    expect(r.upperHeight / IN).toBeCloseTo(39, 9);
    expect(r.tallBox / IN).toBeCloseTo(89.5, 9);
  });
  it("keeps the kick in the box on toe kicks", () => {
    const r = heightsOf(heights as never, "toekick");
    expect(r.baseBox / IN).toBeCloseTo(34.8189, 4);
    expect(r.tallBox / IN).toBeCloseTo(93, 9);
  });
});

describe("a preset's starting height", () => {
  const frame = make("frame");
  const kinds: Record<string, "base" | "wall" | "tall"> = { base: "base", blind: "base", drawers: "base", sink: "base", farmhouse: "base", pantry: "tall", mixed: "base", trash: "base", "trash-kit": "base", wall: "wall", tall: "tall", open: "base" };
  const want = { base: 31.3189, wall: 39, tall: 89.5 };

  it("tells each preset's kind from its own fields", () => {
    for (const p of PRESETS) expect(heightKind(applyPreset(defaults(false), p.id, false)), p.id).toBe(kinds[p.id]);
  });

  it("starts each preset at the project's height under a ladder base, planned or refused by the planner", () => {
    const refused: string[] = [];
    for (const p of PRESETS) {
      const s = started(p.id, frame);
      expect(s.height / IN, p.id).toBeCloseTo(want[kinds[p.id]], 4);
      if (kinds[p.id] === "base") expect(s.base, p.id).toBe("none");
      const r = plan(normalizeSizes(s), false);
      if (r.error) refused.push(`${p.id}: ${r.error}`);
    }
    // Every preset plans (a tall box over the 4 x 4 sheet is the nesting's business, not the planner's).
    expect(refused).toEqual([]);
  });

  it("starts a toe-kick project's base at the cabinet top, kick in", () => {
    const s = started("base", make("toekick"));
    expect(s.base).toBe("toekick");
    expect(s.height / IN).toBeCloseTo(34.8189, 4);
    expect(started("tall", make("toekick")).height / IN).toBeCloseTo(93, 9);
  });

  it("is exactly as today with no heights or no project", () => {
    for (const p of PRESETS) {
      const today = applyPreset(defaults(false), p.id, false);
      expect(started(p.id, null), p.id).toEqual(today);
      expect(started(p.id, readProject({ v: 1, base: "toekick" })), p.id).toEqual(today);
      expect(started(p.id, make("toekick", { ceiling: 0 })), p.id).toEqual(today);
      expect(started(p.id, readProject({ v: 1, base: "frame" })), p.id).toEqual(withoutKick(today));
    }
  });
});

// The planner takes sizes as the panel reads them: normalized.
function normalizeSizes(s: Sizes): Sizes {
  return normalize({ ...s }, false);
}

describe("not the project's heights", () => {
  const frame = make("frame");
  const base = (h: number) => ({ ...started("base", frame), height: h });

  it("lists a cabinet of the wrong height for its kind, with the fix", () => {
    const d = differences(base(30.5 * IN), frame, say, say);
    expect(d).toEqual([{ text: "30.5 in tall, the project's base boxes are 31.32 in", fix: "height", label: "Make it 31.32 in tall" }]);
    expect(differences(started("wall", frame), frame, say)).toEqual([]);
    expect(differences({ ...started("wall", frame), height: 30 * IN }, frame, say)[0].text).toContain("wall cabinets are 39 in");
    expect(differences({ ...started("tall", frame), height: 84 * IN }, frame, say)[0].text).toContain("tall boxes are 89.5 in");
  });

  it("lists nothing at the project's height, within 0.5 mm, or without heights", () => {
    expect(differences(base(31.3189 * IN), frame, say)).toEqual([]);
    expect(differences(base(31.3189 * IN + 0.0004), frame, say)).toEqual([]);
    expect(differences(base(30.5 * IN), make("frame", null), say)).toEqual([]);
    expect(differences(base(30.5 * IN), readProject({ v: 1, base: "frame" }), say)).toEqual([]);
    expect(differences(base(30.5 * IN), null, say)).toEqual([]);
  });

  it("leaves a toe kick under a ladder base to its own line", () => {
    const d = differences(applyPreset(defaults(false), "base", false), frame, say);
    expect(d.map((x) => x.fix)).toEqual(["kick"]);
  });

  it("the fix's settings are the project's height, and they plan", () => {
    const s = base(30.5 * IN);
    const want = projectHeight(frame, heightKind(s))!;
    const fixed = { ...s, height: want };
    expect(differences(fixed, frame, say)).toEqual([]);
    expect(plan(normalizeSizes(fixed), false).error).toBeNull();
  });
});

describe("the base frame's start", () => {
  const lumber = lumberDefaults(false);
  it("is the ladder's height, and lumber with its own thickness, joints and length", () => {
    expect(ladderStart(make("frame"), null, lumber)).toEqual({ height: 3.5 * IN });
    const l = make("frame", { ...heights, ladderStock: "lumber" });
    const start = ladderStart(l, null, lumber);
    expect(start).toEqual({ height: 3.5 * IN, stock: "lumber", ...lumber });
    const n = normalizeBase({ ...normalizeBase(null, false), ...start }, false);
    expect(n).toMatchObject({ height: 3.5 * IN, stock: "lumber", thickness: 1.5 * IN, maxLength: 96 * IN, joints: "butt" });
  });
  it("a ladder made for the project is the project's height whatever the draft kept, and the draft's own without heights or a ladder base", () => {
    const draft = normalizeBase({ height: 4 * IN }, false);
    expect(ladderFor(draft, make("frame"))).toEqual({ ...draft, height: 3.5 * IN });
    const same = normalizeBase({ height: 3.5 * IN }, false);
    expect(ladderFor(same, make("frame"))).toBe(same);
    expect(ladderFor(draft, make("toekick"))).toBe(draft);
    expect(ladderFor(draft, make("frame", null))).toBe(draft);
    expect(ladderFor(draft, null)).toBe(draft);
  });
  it("leaves a field the draft already held, and everything without heights or a ladder base", () => {
    expect(ladderStart(make("frame"), { height: 0.1 }, lumber)).toEqual({});
    expect(ladderStart(make("frame", { ...heights, ladderStock: "lumber" }), { stock: "plywood" }, lumber)).toEqual({ height: 3.5 * IN, thickness: lumber.thickness, maxLength: lumber.maxLength, joints: "butt" });
    expect(ladderStart(make("toekick"), null, lumber)).toEqual({});
    expect(ladderStart(make("frame", null), null, lumber)).toEqual({});
    expect(ladderStart(null, null, lumber)).toEqual({});
  });
});

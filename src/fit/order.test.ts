// Tests for the order of straight moves (src/fit/order.ts): the three rounds of `mixed` taken apart,
// every preset locked in nowhere, a drawer as one unit, a locked case built from slabs, and the
// one-piece-at-a-time order of the box and the tall box. Then every box, drawer and tray of every preset.
import { describe, expect, it } from "vitest";
import { partMesh } from "../../plugins/cabinet-generator/mesh.js";
import { applyPreset, defaults, PRESETS, type Part } from "../../plugins/cabinet-generator/cabinet.js";
import { planCabinet } from "../../plugins/cabinet-generator/trim.js";
import { type Mesh, type V3 } from "../plugins/solid";
import { groupsOf, piecesOf, type Piece } from "./pieces";
import { buildOrder, takeApart, type Unit, type Way } from "./order";

const FRONT: Way = { axis: 1, sign: -1 };
const UP: Way = { axis: 2, sign: 1 };
const LEFT: Way = { axis: 0, sign: -1 };
const RIGHT: Way = { axis: 0, sign: 1 };
const BACK: Way = { axis: 1, sign: 1 };

const planParts = (id: string, metric: boolean, band: boolean): Part[] => {
  const planned = planCabinet({ ...applyPreset(defaults(metric), id, metric), band }, metric);
  expect(planned.error, `${id} ${metric ? "metric" : "inch"} band=${band} is built`).toBeFalsy();
  return planned.parts as Part[];
};

const piecesFor = (id: string, metric: boolean, band: boolean): Piece[] => piecesOf(planParts(id, metric, band));

const mixedPieces = (): Piece[] => piecesOf(planCabinet(applyPreset(defaults(false), "mixed", false), false).parts as Part[]);

const pieceNamed = (pieces: Piece[], name: string): Piece => {
  const found = pieces.find((p) => p.name === name);
  expect(found, `a piece named ${name}`).toBeDefined();
  return found!;
};

/** Each piece its own unit, named as the piece is. */
const alone = (pieces: Piece[]): Unit[] => pieces.map((p) => ({ name: p.name, pieces: [p] }));

/** A piece from a name, a size and a low corner: one solid, a box built by partMesh. */
const slab = (name: string, size: V3, at: V3): Piece => ({
  name,
  part: name,
  material: "test",
  blank: size,
  finished: size,
  letter: "A",
  group: "test",
  solids: [{ name, mesh: partMesh(name, size) as unknown as Mesh, at }],
});

const firstWay = (order: ReturnType<typeof takeApart>, unit: string): Way | undefined => {
  for (const round of order.rounds) {
    const m = round.find((x) => x.unit === unit);
    if (m) return m.ways[0];
  }
  return undefined;
};

describe("takeApart on mixed, inch, each piece its own unit", () => {
  const order = takeApart(alone(mixedPieces()));

  it("takes three rounds, with nothing locked", () => {
    expect(order.rounds.length).toBe(3);
    expect(order.locked).toEqual([]);
  });

  it("round 1 is the doors, the front, the sides, the stretchers and the toe kick, each with its first way", () => {
    const want: [string, Way][] = [
      ["Left door", FRONT],
      ["Right door", FRONT],
      ["Drawer 1 front", FRONT],
      ["Left side", LEFT],
      ["Right side", RIGHT],
      ["Front stretcher", UP],
      ["Rear stretcher", UP],
      ["Toe kick", FRONT],
    ];
    const names = order.rounds[0].map((m) => m.unit).sort();
    expect(names).toEqual(want.map((w) => w[0]).sort());
    for (const [name, way] of want) expect(firstWay(order, name), `${name} first way`).toEqual(way);
  });

  it("round 2 is the drawer's sides, back and sub-front, the bottom, shelf 1 and the back", () => {
    const want: [string, Way][] = [
      ["Drawer 1 left", FRONT],
      ["Drawer 1 right", FRONT],
      ["Drawer 1 sub-front", FRONT],
      ["Drawer 1 back", UP],
      ["Bottom", LEFT],
      ["Shelf 1", FRONT],
      ["Back", UP],
    ];
    const names = order.rounds[1].map((m) => m.unit).sort();
    expect(names).toEqual(want.map((w) => w[0]).sort());
    for (const [name, way] of want) expect(firstWay(order, name), `${name} first way`).toEqual(way);
  });

  it("round 3 is the drawer's bottom, with no ways", () => {
    expect(order.rounds[2]).toEqual([{ unit: "Drawer 1 bottom", ways: [] }]);
  });
});

describe("takeApart on every preset, inch and metric, band off and on", () => {
  for (const preset of PRESETS) {
    for (const metric of [false, true]) {
      for (const band of [false, true]) {
        it(`${preset.id} ${metric ? "metric" : "inch"} band=${band}: nothing locked, and some rounds`, () => {
          const order = takeApart(alone(piecesFor(preset.id, metric, band)));
          expect(order.locked).toEqual([]);
          expect(order.rounds.length).toBeGreaterThan(0);
        });
      }
    }
  }
});

describe("takeApart with the drawer as one unit", () => {
  it("drawer 1 leaves in round 1, its first way out the front", () => {
    const pieces = mixedPieces();
    const groups = groupsOf(pieces);
    const drawer = groups.find((g) => g.id === "drawer-1");
    expect(drawer).toBeDefined();
    const units: Unit[] = [{ name: "Drawer 1", pieces: drawer!.pieces }];
    for (const p of pieces) if (p.group !== "drawer-1") units.push({ name: p.name, pieces: [p] });
    const order = takeApart(units);
    expect(order.locked).toEqual([]);
    const m = order.rounds[0].find((x) => x.unit === "Drawer 1");
    expect(m, "Drawer 1 in round 1").toBeDefined();
    expect(m!.ways[0]).toEqual(FRONT);
  });
});

describe("takeApart on a cube in a shell of six slabs", () => {
  // The cube is 0.1 m, at [0.1, 0.1, 0.1]. Six slabs 0.01 m thick cover its six faces, each slab a
  // 0.1 m square on its face, and no two of the seven share volume. Each slab is blocked from the
  // cube's side by the cube, and the cube is blocked on every face by a slab. A convex box with
  // nothing else in its way always has a way out, so the shell is one unit: its six slabs move together.
  const cube = slab("Cube", [0.1, 0.1, 0.1], [0.1, 0.1, 0.1]);
  const shell: Piece[] = [
    slab("Slab -x", [0.01, 0.1, 0.1], [0.09, 0.1, 0.1]),
    slab("Slab +x", [0.01, 0.1, 0.1], [0.2, 0.1, 0.1]),
    slab("Slab -y", [0.1, 0.01, 0.1], [0.1, 0.09, 0.1]),
    slab("Slab +y", [0.1, 0.01, 0.1], [0.1, 0.2, 0.1]),
    slab("Slab -z", [0.1, 0.1, 0.01], [0.1, 0.1, 0.09]),
    slab("Slab +z", [0.1, 0.1, 0.01], [0.1, 0.1, 0.2]),
  ];

  it("the cube is locked in, and so is the shell around it", () => {
    const order = takeApart([
      { name: "Cube", pieces: [cube] },
      { name: "Shell", pieces: shell },
    ]);
    expect(order.rounds).toEqual([]);
    expect(order.locked).toContain("Cube");
    expect(order.locked).toContain("Shell");
  });
});

describe("buildOrder on the box of mixed, inch, base Left side", () => {
  const pieces = mixedPieces();
  const box = groupsOf(pieces).find((g) => g.id === "box")!.pieces;
  const base = pieceNamed(box, "Left side");

  it("takes the box apart down to the left side, in the plan's steps", () => {
    const order = buildOrder(box, base);
    expect(order.locked).toEqual([]);
    expect(order.steps).toEqual([
      { piece: "Front stretcher", from: BACK },
      { piece: "Rear stretcher", from: BACK },
      { piece: "Bottom", from: BACK },
      { piece: "Back", from: RIGHT },
      { piece: "Right side", from: RIGHT },
      { piece: "Shelf 1", from: FRONT },
      { piece: "Toe kick", from: FRONT },
    ]);
  });
});

describe("buildOrder on the box of tall, inch, base Left side", () => {
  const pieces = piecesFor("tall", false, false);
  const box = groupsOf(pieces).find((g) => g.id === "box")!.pieces;
  const base = pieceNamed(box, "Left side");

  it("gives the steps of the tall box, in order", () => {
    const order = buildOrder(box, base);
    expect(order.locked).toEqual([]);
    expect(order.steps).toEqual([
      { piece: "Top", from: BACK },
      { piece: "Bottom", from: BACK },
      { piece: "Back", from: RIGHT },
      { piece: "Right side", from: RIGHT },
      { piece: "Top nailer", from: BACK },
      { piece: "Shelf 1", from: FRONT },
      { piece: "Shelf 2", from: FRONT },
      { piece: "Shelf 3", from: FRONT },
      { piece: "Shelf 4", from: FRONT },
      { piece: "Toe kick", from: FRONT },
    ]);
  });
});

/** The groups whose parts go together one at a time: every box, drawer and tray. */
const built = (pieces: Piece[]) => groupsOf(pieces).filter((g) => g.kind === "box" || g.kind === "drawer" || g.kind === "tray");

/** The piece the others are added to: the left side of a box, the left side of a drawer or a tray. */
const baseOf = (g: ReturnType<typeof built>[number]): Piece => {
  if (g.kind === "box") return pieceNamed(g.pieces, "Left side");
  return g.pieces.find((p) => / left$/.test(p.name)) ?? g.pieces[0];
};

describe("buildOrder on every box, drawer and tray of every preset, band off", () => {
  for (const preset of PRESETS) {
    for (const metric of [false, true]) {
      it(`${preset.id} ${metric ? "metric" : "inch"}: no piece locked in`, () => {
        const groups = built(piecesFor(preset.id, metric, false));
        expect(groups.length).toBeGreaterThan(0);
        for (const g of groups) {
          expect(buildOrder(g.pieces, baseOf(g)).locked, `${preset.id} ${metric ? "metric" : "inch"} ${g.id}`).toEqual([]);
        }
      });
    }
  }
  it("is 44 groups in all", () => {
    let count = 0;
    for (const preset of PRESETS) {
      for (const metric of [false, true]) count += built(piecesFor(preset.id, metric, false)).length;
    }
    expect(count).toBe(44);
  });
});

describe("buildOrder on every box, drawer and tray of every preset, band on", () => {
  for (const preset of PRESETS) {
    for (const metric of [false, true]) {
      it(`${preset.id} ${metric ? "metric" : "inch"}: no piece locked in`, () => {
        const groups = built(piecesFor(preset.id, metric, true));
        expect(groups.length).toBeGreaterThan(0);
        for (const g of groups) {
          expect(buildOrder(g.pieces, baseOf(g)).locked, `${preset.id} ${metric ? "metric" : "inch"} ${g.id}`).toEqual([]);
        }
      });
    }
  }
});

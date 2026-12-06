# Assembly guide and fit report: the build plan

For the agent that builds it, step by step, and for the owner, who answers the questions in the pull request. Written 2026-12-06 on `feature/assembly-guide`.

## What the owner gets

1. **A fit report.** For every cabinet: each joint measured from the parts' own shapes (how wide and deep the dado is, how far the tongue goes in, the gap on each side and at the bottom), each drilled hole against its mate, and whether the parts can be put together at all. A list, readable without looking at a picture.
2. **An assembly guide.** Pick a cabinet, pick one of its groups (Box, Drawer 1, Doors, …), and see only those parts pulled apart. A **Measurements** switch, an **Assemble** button, and a card for each joint drawn to scale with its numbers.
3. **Steps.** A carousel, one step per part: the part by its letter, which face goes where, where it goes in, and the numbers of that joint.

Nothing here changes a part, a cut or a file. It only reads.

## What the owner decided (2026-12-06)

1. **Order**: the report first (stages 1 to 3), then the screen.
2. **Clearances**: start from what the trade uses, let the shop dial each in, keep it as a preference. The research is `docs/research/dado-clearance-sources.md`: no maker's number was found; shops report 0.010 to 0.020 in, which is what a new cabinet already starts with (0.015 in). Stage 4.
3. **Names**: one clear name for every part, saying its run, its cabinet, its group, the part and its side. Stage 5.
4. **A cabinet edited by hand**: not done yet; design for it. Stage 8, and until then the report says it cannot see such an edit.
5. **Steps**: the carcass one part at a time (sides, bottom, top or stretchers, nailers, back), then each drawer box (sides, sub-front, back, bottom, front), then the runners and the drawers in, so the owner sees before cutting that what is cut goes together. The research for the order is `docs/research/assembly-order-sources.md`.
6. **Where**: an Assembly tab beside Model and Sheets.
7. **Runners and hinges** are bought, so the model has no shape for them. The steps draw each as a plain block, only from sizes Blum prints, marked "bought".
8. **On the machine the face with the dados is up**, always.

## The rules of this work

These add to `AGENTS.md`, which still holds without exception.

1. **One source for every shape: `planCabinet(sizes, metric)`** in `plugins/cabinet-generator/trim.js`. It is the call that makes the model's parts (`plugins/cabinet-generator/main.js`, `addParts(batch, [...planned.parts, ...sinkShown(made)], …)`) and the PDF assembly sheets (`src/plans/facts.ts`). The guide and the report read `planned.parts[].mesh` and each copy's `at`. They draw nothing of their own and move nothing.
2. **Measure, then compare.** A measured number comes from the meshes alone (`src/fit/runs.ts`, `facing.ts`). An expected number comes from the cabinet's settings by the tables in this plan, written again in `src/fit/expected.ts` without importing anything but types from `cabinet.js`. The two are compared to 0.01 mm.
3. **Never change an expected number, a tolerance or a test to make a check pass.** A mismatch is a finding. Stop, write the measured and the expected number under "Findings" in `PR.md`, and report back.
4. **No number without a source.** Each expected number below names the setting or the document it comes from. A number used only to draw (how far parts are pulled apart, how near two faces must be to be listed) is named a display value in the code and in this plan. If a check needs a number this plan does not give, the row is `measured only`; it is never made up.
5. **Three verdicts only.** `error`: two parts are in each other, a part cannot be put in, or a measured number differs from its setting. `ok`: measured and as set. `note`: measured, with nothing to compare it with, or outside the range the shop has typed for that kind of joint (stage 4). No document gives a limit for "too loose" (`docs/research/dado-clearance-sources.md`), so the app never makes one up: a shop with no range typed gets no such note.
6. **Nothing loads at start.** No file under `src/fit/` or `src/assembly/` is imported by start-up code except through `import()` or `React.lazy` behind `Deferred`. `npm run check:budget` before and after, both numbers in `PR.md`.
7. **No new dependency.** three.js (`three` 0.186) is already here.
8. **Short screens.** A label of a few words, the control and the answer first, reasons under "Why?".
9. **A source is named in words wherever a person reads it.** A report row's `source`, a step's heading, a "Why?" and `docs/FIT-REPORT.md` say who says so by its full name and what it is ("Blum's installation instructions for TANDEM runners, page 2"; "shop owners on the Thermwood and WOODWEB boards, so a working practice, not a standard"). The short keys (`BL-USE`, `WW-PLY`) stay inside `docs/research/`.
10. **Lengths in metres** inside the code, as the planner has them. Axes: x across from the cabinet's left side, y back from the carcass front (door fronts stand at negative y), z up.

## What is already known (measured on 2026-12-06, do not work it out again)

Three prototypes were run on the planner's meshes before this plan was written. The reference code under "Reference code" is those prototypes, cleaned.

- **Presets** (`PRESETS` in `cabinet.js`): base, blind, drawers, sink, farmhouse, mixed, trash, trash-kit, wall, tall, pantry, open. All twelve, inch defaults: no part in another, no part locked in.
- **Speed**: all facing faces of the `mixed` cabinet (16 parts, 54 pairs) in 30 ms; a take-apart order in 20 to 220 ms a cabinet (pantry, 40 parts: 86 ms). No worker thread is needed.
- **`mixed`, inch defaults** (`applyPreset(defaults(false), "mixed", false)`), in mm. These are the numbers the tests of steps 4 to 7 use:

| Pair | Axis | Low face → high face | Gap | The setting it should equal |
|---|---|---|---|---|
| Left side, Bottom | x | 11.906 → 12.406 | 0.500 | tongue relief, 0.5 mm |
| Left side, Bottom | z | 101.409 → 101.600 and 119.856 → 120.047 | 0.1905 each | half of Fit (0.015 in) |
| Left side, Bottom | y | 12.700 → 19.844 | 7.144 | bit (1/4 in) + 1/32 in |
| Left side, Back | x | 10.319 → 11.112 | 0.794 | 1/32 in |
| Left side, Back | y | 572.103 → 572.294 and 577.850 → 578.040 | 0.1905 each | half of Fit |
| Drawer 1 left, Drawer 1 bottom | x | 33.303 → 34.097 | 0.794 | 1/32 in |
| Drawer 1 left, Drawer 1 bottom | z | 747.725 → 747.916 and 753.472 → 753.662 | 0.1905 each | half of Fit |
| Left side, Shelf 1 | x | 18.256 → 19.050 | 0.794 | 1/32 in |
| Left door, Right door | x | 303.212 → 306.387 | 3.175 | Gap (1/8 in) |
| Left door, Drawer 1 front | z | 719.137 → 722.312 | 3.175 | Gap |
| Left side, Drawer 1 left | x | 18.256 → 27.350 | 9.094 | 21 mm less the drawer side (11.906) |

  The dado in the left side is 6.350 deep (11.906 to the inner face at 18.256); the bottom's tongue is 5.850 in.
- **A take-apart order for `mixed`** (three rounds; a part's ways out are listed in the order front, up, left, right, back, down):
  1. Left door, Right door, Drawer 1 front, Left side (left), Right side (right), Front stretcher (up), Rear stretcher (up), Toe kick.
  2. Drawer 1 left, Drawer 1 right, Drawer 1 sub-front, Drawer 1 back (up), Bottom, Shelf 1, Back.
  3. Drawer 1 bottom.
- **Banded parts are drawn as their blanks.** With `band: true` the doors of `mixed` stand 5.175 apart in the meshes: 3.175 plus two 1 mm bands. So the report adds each band as a slab on its edge (step 3); without that it would report every banded cabinet wrong.
- **The older check allows 1000 mm³.** `src/plugins/cabinet-assembly-verify.test.ts` check 1 passes two parts that share less than 1e-9 m³. A rail 0.19 mm too thick along a whole dado shares about 630 mm³ and would pass it (check 4 catches a rail; nothing catches a drawer bottom). The new measure sees an overlap of 0.001 mm.
- **Drawer boxes and trays had no joint check** before this: only "no shared volume" and "closed mesh".
- **The rules of steps 3, 5 and 6 were run** before this was written: the band boxes (48 cases: every preset, inch and metric, banded and not: none throws, no negative gap), the tongue, socket and entry axis (the joints of `mixed`, `trash`, `tall`, `blind`), and the order.
- **Not known**: whether any of the owner's own cabinets fail. No review file of the real kitchen was at hand, and a `.shz` cannot be opened without the app. Stage 2 gives that in one export.

## Stages

Each stage is its own feature branch and pull request into `dev`, in this order. A stage starts when the one before it is merged.

| Stage | Branch | What a person gets | Starts when |
|---|---|---|---|
| 1 | `feature/assembly-guide` (this one) | The measuring code and its tests. A report for any preset, printed from a test. No screen. | Now |
| 2 | `feature/fit-report-export` | **Build plans** saves `Fit report.txt` and `.csv` for the whole kitchen; the review file holds it too. | Stage 1 merged |
| 3 | `feature/fit-holes` | Every drilled hole against its mate, and left sides against right sides. | Stage 2 merged |
| 4 | `feature/fit-by-joint` | A clearance of its own for dados, back grooves and drawer bottoms, set from the joint ladders, kept for the shop, with the shop's own range in the report. | Stage 2 merged, question B answered |
| 5 | `feature/part-names` | One short name for every part, the same on the cut list, the sheets, the files and the steps. | Question A answered |
| 6 | `feature/assembly-view` | The Assembly tab: groups pulled apart, Measurements, Assemble, joint cards. | Stage 1 merged |
| 7 | `feature/assembly-steps` | The steps, one part at a time, with names, marked faces, runners and hinges. | Stages 5 and 6 merged |
| 8 | `feature/model-matches` | A cabinet whose parts were changed by hand is found and said. | Any time after stage 2 |

Who builds what: the steps marked **haiku** are mechanical and fully given here. The steps marked **sonnet** need a reading of code this plan could not quote in full. The session that orchestrates reviews every diff before it is pushed.

---

## Stage 1: the measuring code (`src/fit/`)

All files are plain TypeScript: no React, no three.js, no DOM. Types `V3`, `Mesh`, `Placed` come from `src/plugins/solid.ts`. Each step is one commit; its message is given. Each commit that touches `src/` (tests aside) adds or extends one entry at the top of `CHANGELOG.md` under `## [Unreleased]`, headed `### Added (fit: a report of every joint, measured from the parts, 2026-12-06)`.

Before each commit:

```bash
npx vitest run src/fit
npm run typecheck
npx vitest run            # before the last commit of the stage, and before pushing
npm run plugin:check      # before pushing
```

### Step 1 (done): this plan

`docs(assembly): the build plan for the assembly guide and the fit report`

### Step 2 (haiku): exact material runs along a line

`feat(fit): where a part has wood along a line, to the face`

- New `src/fit/runs.ts`: copy `prepare`, `lineRuns`, `gridBetween` from "Reference code" below. Export `lineRuns(s: Placed, axis: 0 | 1 | 2, pu: number, pv: number): Run[]` where `pu`, `pv` are the model coordinates on axes `(axis + 1) % 3` and `(axis + 2) % 3`, and each run is `[start, end]` in model coordinates along `axis`.
- New `src/fit/runs.test.ts`:
  1. A box `partMesh("b", [0.1, 0.2, 0.3])` (from `plugins/cabinet-generator/mesh.js`) at `at = [1, 2, 3]`: `lineRuns(s, 0, 2.1, 3.1)` is `[[1, 1.1]]`; along axis 1 through `(pu, pv) = (3.1, 1.05)` is `[[2, 2.2]]`; a line outside the box gives `[]`.
  2. The same box with one prism `{ min: [0.04, 0, 0.1], max: [0.06, 0.2, 0.3] }` (a groove open at the top): along x through `y = 2.1, z = 3.2` gives two runs, `[1, 1.04]` and `[1.06, 1.1]`.
  3. Agreement with the older sampler. For `mixed` (inch), for the copies Left side, Bottom, Back, Drawer 1 left, Drawer 1 bottom, along each axis through the centre of the copy's box moved by `[0.0031, 0.0047, 0.0053]`, each no more than a fifth of the copy's extent on that axis (so the line lies on no face and stays inside a thin part; every line must have wood on it): `lineRuns` equals `materialIntervals({ origin, dir }, [copy], lo - 0.01, hi + 0.01, 0.00005)` from `src/plugins/solid.ts`, each end within 1e-6 m. This is the second way of measuring: two different methods must agree.

### Step 3 (sonnet): the cabinet's parts as pieces, bands included, in groups

`feat(fit): a cabinet's parts as pieces in groups, each with its edge bands`

- New `src/fit/pieces.ts`:

```ts
import type { Part } from "../../plugins/cabinet-generator/cabinet.js";
import type { Placed, V3 } from "../plugins/solid";

export type GroupKind = "box" | "drawer" | "tray" | "doors" | "ends";
export interface Piece {
  /** The copy's name: "Drawer 1 left". */
  name: string;
  /** The part's name: "Drawer side". */
  part: string;
  material: string;
  /** The cut size, x, y, z as it stands in the cabinet. */
  blank: V3;
  /** The finished size (the blank plus its bands); the blank's when nothing is banded. */
  finished: V3;
  /** A, B, C … by the part's place in the plan: `letterOf` of src/plans/assembly.ts. */
  letter: string;
  group: string;
  /** solids[0] is the cut blank. Each further one is an edge band, a box. They move together. */
  solids: Placed[];
}
export interface Group { id: string; title: string; kind: GroupKind; pieces: Piece[] }
export function piecesOf(parts: Part[]): Piece[];
export function groupsOf(pieces: Piece[]): Group[];
/** The piece's wood along a line: its solids' runs, joined where they touch or overlap (1e-9 m). */
export function pieceRuns(p: Piece, axis: 0 | 1 | 2, pu: number, pv: number): Run[];
export function pieceBounds(p: Piece): { lo: V3; hi: V3 };
```

- Parts with `bought: true` are left out (a sink is shown, not cut).
- **Groups, by the copy's name**, first match wins:

| Name matches | Group id | Title | Kind |
|---|---|---|---|
| `/^Drawer (\d+) /` | `drawer-N` | Drawer N | drawer |
| `/^Tray (\d+) /` | `tray-N` | Tray N | tray |
| `/^(Left \|Right )?door$/i` or `/^Door \d+$/` | `doors` | Doors | doors |
| `/(end panel\|filler)$/i` | `ends` | Ends and fillers | ends |
| anything else | `box` | Box | box |

  Groups come in the order Box, Drawer 1 …, Tray 1 …, Doors, Ends and fillers. Empty groups are left out.
- **A band as a box.** For a part with `finished`, `offset` and `bands`: the finished box of a copy is `min = at - offset`, `max = min + finished`. Each band is one box:
  - its normal axis and side by `edge`: `front` is y, low side; `left` x low; `right` x high; `bottom` z low; `top` z high;
  - its thickness along that axis is `band.thickness`, from the finished box's face inward;
  - its length axis is, of the other two axes, the one on which `finished` is longer. `band.run` must equal `finished` on that axis within 1e-6 m; if it does not, `piecesOf` throws `"<part>: a band's run is not its edge's length"` (fail closed);
  - along the length axis it runs from `min + band.span[0]` to `min + band.span[1]`;
  - on the remaining axis it covers the finished box.

  Measured on `mixed` with `band: true`: Bottom has `at = [12.406, 1.000, 101.600]`, `offset = [0, 1, 0]`, one `front` band 1.000 thick with `span = [5.850, 578.938]`; its box is x 18.256 to 591.344, y 0 to 1, z 101.600 to 119.856. Left door has four bands, each over its whole edge.
  Build the box with `partMesh(name, size)` from `plugins/cabinet-generator/mesh.js`, placed at its low corner.
- New `src/fit/pieces.test.ts`:
  1. For every preset, inch and metric, with `band` false and true: `piecesOf` does not throw; every copy of every part that is not `bought` is exactly one piece; every piece is in exactly one group; the letters are those of `letterOf(i)` for the part's index.
  2. `mixed`, inch: the groups are `box` (Left side, Right side, Front stretcher, Rear stretcher, Bottom, Shelf 1, Back, Toe kick), `drawer-1` (front, left, right, sub-front, back, bottom), `doors` (Left door, Right door).
  3. `mixed`, inch, `band: true`: `pieceRuns(Left door, 0, y = -0.009, z = 0.4)` is one run from 0.001587 to 0.303212 (the finished door, 301.625 wide); the Bottom's band box has the corners given above, within 1e-6.
- Read `src/plugins/cabinet-banding.test.ts` and `bandsFor` in `cabinet.js` before writing the band boxes. If the rule above disagrees with them, stop and report: do not pick one.

### Step 4 (haiku): every pair of faces that face each other

`feat(fit): every pair of facing faces between two pieces, with the gap between them`

- New `src/fit/facing.ts`: `facingsOf` from "Reference code", on pieces (use `pieceRuns`, `pieceBounds`; the grid's coordinates come from every solid of both pieces).

```ts
export interface Facing {
  axis: 0 | 1 | 2;
  /** The piece whose face is lower on the axis, and the one above it. */
  low: string;
  high: string;
  lowFace: number;
  highFace: number;
  /** highFace - lowFace. Negative: the two are in each other by that much. */
  gap: number;
  /** The patch where they face each other: its area, and its extent on the two other axes. */
  area: number;
  u: [number, number];
  v: [number, number];
}
/** Display value, not a cut number: faces further apart than this are not listed. */
export const NEAR = 0.025;
export function facingsOf(a: Piece, b: Piece, near?: number): Facing[];
```

- A negative gap is kept (the reference code sorts runs by their start; two runs that overlap give `gap < 0`).
- New `src/fit/facing.test.ts`: every row of the table under "What is already known", each face within 1e-6 m and each gap within 1e-5 m (0.01 mm). Also: `mixed` has 54 pairs of pieces with at least one facing; with `band: true` the two doors are again 3.175 apart; for every preset, inch and metric, `band` false and true, no facing has `gap < -1e-6`.

### Step 5 (sonnet): joints, named and compared with the settings

`feat(fit): each joint's socket, tongue, depth and gaps, against the cabinet's settings`

- New `src/fit/joints.ts`. A **joint** is a pair of pieces whose boxes share volume (every extent of the shared box more than 1e-6 m). For each:
  1. **Tongue and socket.** The tongue is the piece that fills more of the shared box: over the cells of the shared box's grid (`gridBetween` on each axis), count the volume of the cells whose centre is in each piece (`pieceRuns` along x through the cell's centre). The other piece is the socket.
  2. **Entry axis.** An axis is a candidate when exactly one end of the tongue's box lies strictly inside the socket's box (by more than 1e-6 m). A panel goes in edge first: the tongue's thinnest axis is left out when another candidate is there (found in step 8: a back in a rabbet has one end inside the side both across and front to back; it went in across, like a back in a groove). Of the candidates left, the entry axis is the one on which the shared box is thinnest. No candidate: the joint's `kind` is `unrecognised` and only its facings are listed.
  3. **Floor**: on the entry axis, the facing between the two with the largest area. `floorGap` is its gap. `depth` is from the socket's floor face to the socket's box face on the tongue's side. `engaged` is from the tongue's end face to that same box face.
  4. **Cheeks**: on each other axis, the largest-area facing with the socket below the tongue and the one with the socket above it. The axis that has at least one is the cheek axis (if both have, the one with the larger total area); the other is the length axis. A missing cheek is `null` (a rabbet is open on one side).
  5. **Ends**: on the length axis, each facing with the socket (a stopped dado's stop).
- New `src/fit/expected.ts`: `expectedFor(joint, pieces, sizes): Expected` by this table. It imports types only. Each constant is written again with a comment naming where the planner has it.

| Kind | Which pairs | Each cheek | Floor gap | Socket depth | Source |
|---|---|---|---|---|---|
| `rail-dado` | socket Left side or Right side; tongue Bottom, Top, Front stretcher, Rear stretcher, a Divider N, or a Shelf N with `shelfType` fixed or slots; only when `sizes.dados` | `fit / 2` | 0.5 mm | `dadoDepth` | The cabinet's Fit and Dado depth; the 0.5 mm is the planner's `RELIEF`, a starting value (`cabinet.js`, "no maker's or standard's figure was found") |
| `back-groove` | tongue Back | half of the groove's clearance: `fit`, or with `wideGroove` what `backClearance` in `cabinet.js` gives | 1/32 in | `backGrooveDepth` | The cabinet's settings; 1/32 in is the planner's `PANEL_GAP` |
| `bottom-groove` | tongue `Drawer N bottom` or `Tray N bottom` | `fit / 2` | 1/32 in | the lesser of half the drawer side and 1/4 in | The planner's `gd`, a starting value (`cabinet.js`, same note) |
| `nailer-dado` | socket Left side or Right side; tongue Top nailer or Bottom nailer | in front of its face: see below; behind it: open | 0.5 mm | `dadoDepth` | As `rail-dado` |
| `other` | every other joint | none | none | none | Measured only |

  With `dadoEnd` stopped, a `rail-dado` whose rail reaches the carcass front has one end: the stop to the rail's notch, `bit + 1/32 in`.
  A rail whose face is level with the side's end (the stretchers, a top flush with the sides' tops) sits in a dado open on that side: no cheek is expected there. On any other rail both cheeks are expected, and one that is not found is a mismatch.
  A nailer stands on edge, so its dado is not a rail's: measured on `tall`, the largest facing beside the Top nailer is 6.128 mm on y, which is not half of Fit. Read and settled in step 5: the nailer's dado runs forward into the back's groove, so the wood in front of the nailer's face is the groove's front wall, at the back's inset plus the back plus half the groove's clearance, less the stock (0.7337 + 7/32 + 0.0075 - 0.7187 in = 6.128 mm). With no back in a groove it is half of Fit. Its two ends (above and below, on z) are half of Fit each. When the groove is shallower than the nailer's tongue the face in front is in two steps and is `measured only`.
  Found in step 8, both in the comparison and not in the cabinet as drawn: with the back's inset at 0 the groove is a rabbet, so the back has no cheek behind it (the same level-with-the-end test as a rail's); and a Bottom nailer stands on the Bottom, so below it its dado runs into the Bottom's dado, and the wood there is the stock's thickness and half of Fit away, not half of Fit.
  The wide groove (settled in step 5): the back sits in the middle of it, so each cheek is half of `max(fit, bit + 1/64 in - backThickness)`; 0.595 mm on `base`.
- Three kinds of **gap** between pieces that are not a joint (largest-area facing of the pair on that axis):

| Kind | Which pairs | Expected | Source |
|---|---|---|---|
| `reveal` | two of: doors, drawer fronts; overlay fronts only | `gap` | The cabinet's Gap |
| `shelf-side` | a Shelf N with `shelfType` adjustable, and a side | 1/32 in | `PANEL_GAP` |
| `runner-space` | `Drawer N left` and Left side; `Drawer N right` and Right side | 21 mm less `drawerThickness` | Blum: "Inside drawer width must equal opening width minus 42" (BL-563H-SPEC p. 15, quoted at `BLUM.insideDeduct` in `cabinet.js`). The page quoted says "for TANDEM" and no MOVENTO page is quoted, so MOVENTO is `measured only` until one is read |

- Tests (`joints.test.ts`, `expected.test.ts`): `mixed` inch has 13 joints. Left side with Bottom: socket Left side, entry x, depth 6.350, engaged 5.850, floor gap 0.500, cheeks 0.1905 and 0.1905 on z, one end 7.144 on y, kind `rail-dado`, every number equal to its expected. Left side with Back: `back-groove`, entry x, floor gap 0.794, cheeks 0.1905 on y. Drawer 1 left with Drawer 1 bottom: `bottom-groove`, entry x, depth 5.953, floor gap 0.794. Left side with Rear stretcher: one cheek only, 0.1905, the other open. Back with Bottom: entry z, depth 7.938, engaged 7.144. The three gap kinds give 3.175, 0.794 and 9.094. `tall` inch: 10 joints; Top with Left side has one cheek; Top nailer with Left side is `nailer-dado`. `trash` inch: 15 joints; Drawer 1 bin frame with Drawer 1 back is `unrecognised` (a tongue through a slot), Drawer 1 bin frame with Drawer 1 sub-front has entry y and floor gap 0.794.

### Step 6 (haiku): an order of straight moves

`feat(fit): an order of straight moves that takes a cabinet apart, or the parts that are locked in`

- New `src/fit/order.ts`: `blocks` and `takeApart` from "Reference code", on **units** (a unit is a list of pieces that move as one).

```ts
export type Way = { axis: 0 | 1 | 2; sign: 1 | -1 };
/** The six ways, in the order tried: out the front, up, left, right, out the back, down. */
export const WAYS: Way[];
export interface Move { unit: string; ways: Way[] }
export interface Order { rounds: Move[][]; locked: string[] }
export function takeApart(units: { name: string; pieces: Piece[] }[]): Order;
```

- A unit can leave a way when no other unit still there has wood ahead of it on any line (more than 2e-6 m). Each round takes every unit that can leave; the last unit is a round of its own with no ways. If a round finds none, `locked` names the units left and the rounds stop.
- Putting together is the rounds in reverse, each unit moved against its first way.
- **One part at a time**, for the steps: `buildOrder(pieces, base): { steps: { piece: string; from: Way }[]; locked: string[] }`. Adding parts one by one to what is there can run into a dead end (measured: with both sides, the stretchers and the bottom of `mixed` in place, the Back has no way in). So the order is found backwards: with the base kept, take one piece off at a time, then read the list in reverse. Taking off cannot dead-end: a piece that could leave still can once another has left. At each turn try the ways out in the order front, back, right, up, down, left; for the first way by which any piece can leave, take the piece latest in the plan's order. A piece that never can is `locked`. The base is the Left side for the box and the `… left` piece for a drawer or a tray. Reference code: `buildOrder`.
- Tests: `mixed` inch, each piece its own unit, gives the three rounds under "What is already known", with those first ways. Every preset, inch and metric, `band` false and true: `locked` is empty. A drawer as one unit (`drawer-1`'s pieces) with the box's pieces each their own: the drawer leaves in round 1 with first way out the front. A cube in a shell of six slabs (built with `partMesh`), the shell one unit: both are `locked`. (Seven plain boxes each on their own are never locked: the one that stands furthest out on an axis always has that way free. A part is only locked by a part with a hollow, or by parts that move as one.) `buildOrder` on the box of `mixed`, base Left side: Front stretcher, Rear stretcher and Bottom from the back, Back from the right, Right side from the right, Shelf 1 from the front, Toe kick from the front. On the box of `tall`: Top, Bottom (from the back), Back, Right side (from the right), Top nailer (from the back), Shelves 1 to 4, Toe kick (from the front). Every box, drawer and tray of every preset, inch and metric (44 groups): `locked` is empty.

### Step 7 (haiku): the report

`feat(fit): one report per cabinet: every joint and gap as a row, and as text`

- New `src/fit/report.ts`:

```ts
export type Level = "error" | "ok" | "note";
export interface Row {
  group: string;
  /** in-each-other | cheek | floor | depth | end | reveal | shelf-side | runner-space | gap | locked | leaves-by-front | unrecognised */
  id: string;
  level: Level;
  a: string;
  b: string;
  measured: number | null;
  expected: number | null;
  source: string | null;
  /** One line a person reads: what, the two numbers, what to change. */
  text: string;
}
export interface Report { cabinet: string; error: string | null; pieces: number; joints: number; rows: Row[]; order: Order; ms: number }
export function fitReport(name: string, planned: { error?: string | null; parts: Part[] }, sizes: Sizes, pieces?: Piece[]): Report;
export function reportText(r: Report, say: (metres: number) => string): string;
export function reportCsv(reports: Report[]): string;
```

- `pieces` may be given in place of the pieces made from the parts: the tests of step 8 move a piece and ask for the row.
- A cabinet the planner refuses: `error` is the planner's line, no rows.
- Rows, in this order: every facing with `gap < -1e-6` as `in-each-other` (error: "Bottom is in Left side by" and the depth); each joint's cheeks, floor, depth and ends (`ok` when within 1e-5 m of expected, `error` when not, `note` when there is no expected); the three gap kinds the same way (a shelf or a drawer with no face toward its side is an error; two fronts with none are not neighbours, and give no row); every other largest facing of a pair as `gap` (note); `locked` (error) for each locked unit; `leaves-by-front` (error) for a drawer or tray group that, as one unit, cannot leave out the front.
- A row's group is the group both pieces are in, else `whole`.
- `reportText`: the cabinet's name, a count line ("13 joints, 0 to look at"), then the errors first, then by group. Numbers through `say`.
- `reportCsv`: one line per row, the lengths in mm to three places.
- Tests: `mixed` inch has no `error` row, 13 joints, and its text starts with the name and the count line. The csv has one line per row plus a header.
- New `src/fit/report.print.test.ts`, skipped unless `FIT_REPORT` is set: `FIT_REPORT=mixed npx vitest run src/fit/report.print.test.ts` prints `reportText` for that preset (inch; `FIT_REPORT=mixed:metric` for metric).

### Step 8 (sonnet): the report over every option, and proof that it catches a wrong part

`test(fit): the report over the verifier's whole matrix, and it catches a part moved or resized`

- New `src/fit/matrix.test.ts`: the same cases as `cases` in `src/plugins/cabinet-assembly-verify.test.ts` (export that array from a new `src/plugins/verify-cases.testkit.ts` and import it in both; no case is changed), each also with `band: true`. For each: no `error` row; every `rail-dado`, `back-groove` and `bottom-groove` joint has every expected number. Then a snapshot of, per case, which pairs are `other` or `unrecognised`, so the owner sees what is measured only.
- New `src/fit/catches.test.ts`, on `mixed` inch. Each change is made to the pieces after `piecesOf`, and each must give the row named:
  1. Bottom moved up 0.3 mm: `in-each-other` (Left side, Bottom) and a `cheek` error.
  2. Back moved 1 mm to the right: `in-each-other` (Right side, Back).
  3. The same pieces with `sizes.fit` set to 0.2 mm for the comparison: every `cheek` of a `rail-dado` is an error.
  4. Drawer 1 bottom moved 10 mm toward the front: `in-each-other` (Drawer 1 sub-front, Drawer 1 bottom).
  5. Left door moved 4 mm to the right: `in-each-other` (Left door, Right door).
  6. Drawer 1 left moved 3 mm to the left: a `runner-space` error (Left side, Drawer 1 left). Moved 10 mm to the left: `in-each-other` (Left side, Drawer 1 left), and `leaves-by-front` for Drawer 1.
  Each test asks only for the rows named; a moved part may give others too.
- If a case of the matrix gives an `error` row, that is a finding about the planner, not about the test: rule 3.

### Step 9 (haiku): the docs

`docs(fit): what the fit report measures, what it compares with, and what it cannot see`

- New `docs/FIT-REPORT.md`: the three verdicts; the expected tables above with their sources; the display values; what it cannot see (below). `docs/ROADMAP.md`: the stage's row to Built.
- What the report cannot see, to be written there in these words: the real sheet's thickness (the dados are cut for the thickness typed: measure the sheet); the bit's real width and run-out; a part edited by hand in the model after the cabinet was built; runners, hinges and screws, which are not drawn; glue.

### Stage 1's pull request

Fill `PR.md`. Under **Checked**: the commands and what they said, and "worked out a second way: `lineRuns` against `materialIntervals` (step 2), measured against settings (step 5), six deliberate errors caught (step 8)". Under **Not verified**: the owner's own kitchen. Start download: unchanged (nothing imports `src/fit`), with the two `npm run check:budget` numbers.

---

## Stage 2: the report where the owner can read it (`feature/fit-report-export`)

1. (haiku) `feat(fit): a fit report for every cabinet of the kitchen` — `src/fit/all.ts`: `fitReports(facts: Fact[]): Report[]` over `factsOf(input).facts` (`src/plans/facts.ts`); a cabinet with no settings gets `error` with the note the fact carries.
2. (sonnet) `feat(plans): Build plans saves the fit report beside the assembly sheets` — in `src/plans/planFiles.ts`, add `Plans/Fit report.txt` and `Plans/Fit report.csv`. The message after saving ends "N joints measured, M to look at." Check how `planFiles` reaches `App.tsx`: if it is a static import, `src/fit` must come in through `import()` inside the export, so the start download does not grow. Both `check:budget` numbers in `PR.md`.
3. (haiku) `feat(review): the review file holds the fit report` — `fit.json` in the zip (`src/review/exportReview.ts`), a section in `docs/REVIEW.md` saying what it holds and that a reviewer need not repeat it.
4. (haiku) `test(e2e)`: the kitchen spec saves Build plans and reads the count line.

## Stage 3: every hole against its mate (`feature/fit-holes`)

`src/fit/holes.ts` reads the holes off the meshes: a face with inner rings, as `holeCentres` in `src/plugins/bandingProof.ts` does. Each hole: the piece, the face it is in, its centre, its diameter, its depth or through.

Each check below is a row. Its expected number is quoted from the comment in `cabinet.js` that names the maker's document and page; the row carries that quote as its `source`. Where no quoted source is found the row is `measured only` and is listed in `PR.md` for the owner. All sonnet.

| Check | What is compared |
|---|---|
| `hinge` | Each 35 mm cup in a door has a pair of 5 mm holes in the side it hinges on: the pair's middle at the cup's height, 32 apart, 37 from the carcass front (`CUP` in `cabinet.js`). The cup's centre from the finished door's hinge edge is 17.5 mm plus `cupDistance`. |
| `runner-screws` | The 5 mm runner holes in each side against the drawer they carry: their distances from the front and their height against the drawer box's bottom, by `RUNNERS` and the runner chosen. |
| `rear-hook` | The two 6 mm holes in each drawer back: 7 from each side's inside face, 24 above the bottom of the box, 10 deep (`BLUM.hookIn`, `hookUp`, `hookDepth`). |
| `shelf-pins` | Under each adjustable shelf, two pin holes in each side, all four at one height, their tops (centre plus 2.5 mm) at the shelf's underside. |
| `dowel`, `confirmat` | Each such hole in a side lies on the middle of a rail's thickness and within the rail's depth, 37 from the joint's front and back ends (HF-US11 FC 11.124, `docs/research/joinery-sources.md`). |
| `mirror` | Every hole and every pocket of the left side has its mirror in the right side, at the same y and z, except the hinge plates of a single door. Every pocket and hole of the left side is in its inner face (x high), of the right side in its inner face (x low): two left sides is the mistake this catches. |
| `in-the-wood` | No hole breaks into a dado, a groove or an edge: at least the planner's 3 mm (`WEB`, the planner's own rule, not a sourced figure) of wood round it. |

Tests: every preset passes; and for each check, one hole moved by 1 mm is caught.

## Stage 4: a clearance for each kind of joint, kept for the shop (`feature/fit-by-joint`)

This stage changes numbers that are cut. All of it is sonnet, each diff read line by line before it is pushed, and it starts only on the owner's yes to question B.

What is there today: one **Fit** for the rail dados, the back's groove (unless Wide back groove is on) and the drawer and tray bottoms' grooves; and the joint ladders of **9 · Test cuts** (`plugins/cabinet-generator/testcuts.js`: `LadderKind` is dado, back or bottom; five clearances a step apart, 0.1 mm or 0.004 in; `fitFromPicks` turns the picks into the one Fit).

1. `feat(cabinet): the back's groove and the drawer bottom's groove can each have a fit of their own` — `Sizes.fitBack?` and `Sizes.fitBottom?`, read as `fit` when absent. A cabinet without them is byte for byte what it was: a test plans every case of the verifier's matrix before and after and compares every mesh and row. With Wide back groove on, `backGrooveFit` keeps deciding the back.
2. `feat(cabinet): each joint ladder sets its own fit` — the dado ladder sets Fit, the back ladder `fitBack`, the bottom ladder `fitBottom`. The panel shows the three under one "Why?".
3. `feat(project): the shop's three fits are kept, and a new cabinet starts from them` — in Project setup's kept defaults, beside the thicknesses. A document with none kept starts where it does today (0.015 in, 0.4 mm).
4. `feat(fit): the report notes a joint outside the shop's own range` — Project setup: least and most for each of the three, empty at first. A joint outside it is a `note`: "looser than your range" or "tighter than your range", with both numbers.
5. Docs: `docs/CNC-CABINETS.md` (Joint clearance, the ladders), `docs/FIT-REPORT.md`, `docs/PROJECT-DEFAULTS.md`.

Starting values, all from `docs/research/dado-clearance-sources.md` and all labelled starting values on screen: Fit 0.015 in (0.4 mm) for all three, as today. The research's one number for a back, 1/32 in over (a forum, Low), is offered in the panel's "Why?" and is not made the default.

## Stage 5: one name for every part (`feature/part-names`)

Starts after question A (the owner picks the form). Step 1 is a reading, not a change.

1. (sonnet) **Find every place a part or a file is named**, and write the list into `PR.md`: the cut list, the nesting and the run sheet, the layer and text of each CNC file (DXF, C2D), the job's folder and file names (`src/io/jobFolder.ts`, `sheetname.js`), the PDF plans (`src/plans`), the review file. Say for each what it writes today.
2. (haiku) `feat(names): a part's name from its cabinet, its group and its place` — `src/names/partId.ts`, pure: `partId(cabinetLabel, piece) → { code, words }`.
3. One commit per place found in step 1, each adding the code beside what is written today. Nothing a file is named today changes until the owner says which form is the file's name.

The form proposed (question A):

| Piece of the name | From | Example |
|---|---|---|
| Cabinet | The room's label, as the plans already write it: the run's letter and the cabinet's place along it, left to right as you face it. On no run: `X` and a number. | `A2` |
| Group | `BOX`, `D1` (drawer 1), `T1` (tray 1), `DR` (doors), `END` | `D1` |
| Part | A fixed short word for each part the planner makes: `SIDE-L`, `SIDE-R`, `BOTTOM`, `TOP`, `STR-F`, `STR-R`, `BACK`, `KICK`, `NAIL-T`, `NAIL-B`, `SHELF1`; in a drawer `L`, `R`, `SUB`, `BACK`, `BOTTOM`, `FRONT`; doors `L`, `R` or a number | `L` |

  So `A2-D1-L` is run A, second cabinet, drawer 1, left side; `A2-BOX-SIDE-R` its right side; `A2-DR-L` its left door. In words, for the run sheet and the steps: "A2 · Drawer 1 · left side".
  Left and right, front and top are in the mark, not only in the name: the name is written at the **top front corner of the face that is up on the machine** (the face with the dados; for a door, its back), reading upright as the part stands in the cabinet. A left and a right side then carry their names in opposite corners.
  How the name gets onto the wood (the run sheet to copy from by pencil, a sticker, or cut by the machine) is question A's second half; the roadmap's "Part labels" row waits on a label size.

## Stage 6: the Assembly tab (`feature/assembly-view`)

- **Where**: a third entry, **Assembly**, in `ModeSwitch` (`src/sheets/SheetTabs.tsx`) and in the View menu beside Sheets (`App.tsx`, "Sheets", checked). It opens on the selected cabinet, else the first by label. `src/assembly/AssemblyWorkspace.tsx`, `React.lazy` behind `Deferred` with a fallback shaped like the Sheets one ("Loading the assembly guide…").
- **Screen**, left to right: the cabinets by label ("A1 · Base 1") and under the picked one its groups plus **Whole cabinet**; the view; the group's report rows, errors first.
- **Over the view**: **Pulled apart** (a slider, 0 to 100%), **Assemble** (plays the order, a round at a time; again to pull apart), **Measurements** (each piece's letter and cut size, as the cut list writes it).
- **The view** (`src/assembly/scene.ts`): one three.js mesh per solid from the planner's `positions` and `faces` (rings with holes through `THREE.ShapeUtils.triangulateShape`), edges from `THREE.EdgesGeometry`. Drawn on demand; a frame loop only while Assemble plays. A piece pulled apart stands along its first way by `(round + 1) × (0.6 × its extent on that axis + 40 mm) × the slider`: a display value.
- **A joint's card** (`src/fit/section.ts`, pure, and `src/assembly/JointCard.tsx`): pick a joint row and see its section to scale: the grid cells of the two pieces in the plane across the joint's length axis, through the middle of the floor facing, as rectangles; the socket's width and depth, the tongue's thickness and length, each gap, written on it. This is where "how far does the dado go" is read.
- Tests: `section.test.ts` (the Left side and Bottom section of `mixed`: the dado 18.637 wide and 6.350 deep, the tongue 18.256 by 5.850); a component test of the workspace with a stubbed scene; one Playwright spec (open the kitchen, Assembly, pick a cabinet, Drawer 1, Measurements on, Assemble, a joint's card shows 0.794).
- Performance in `PR.md`: start download before and after; time to open the tab on the demo kitchen.

## Stage 7: the steps (`feature/assembly-steps`)

- **Stages, from the sources** (`docs/research/assembly-order-sources.md`), each a heading in the carousel:
  1. The box, dry (Popular Woodworking: "Dry fit the cabinet to check for any problem areas."), then glued, with the planner's own Hand rows.
  2. Each drawer box and tray, then its locking devices and rear holes (Blum, "Using TANDEM plus BLUMOTION", step 3).
  3. Runners onto the sides (Blum, step 4). A switch, **Hardware on the flat sides first**, moves this stage and the hinge plates before stage 1: a forum's practice (WOODWEB, 2008), offered, off at first.
  4. Drawers in (Blum, step 5: "Place the drawer on the runners and close.").
  5. Doors on. No hinge instruction was read, so the step shows the cups and the plates and says only "clip the hinges to their plates".
- **Inside a stage, one part a step**, by `buildOrder` (stage 1, step 6): the box from the Left side laid down; a drawer from its left side. The applied front of a drawer is always its last step. What is promised of the order is that every step has a straight way in past the parts already there; how it reads is tuned with the owner looking at it.
- **Runners and hinges**: bought, so the planner has no shape for them. Each is drawn as a plain block from the sizes Blum's documents print (the runner's length, its 37 mm setback, the 14 mm under the drawer, `RUNNERS` and `CUP` in `cabinet.js`), in another colour, marked "bought". A size Blum does not print is not drawn.
- **Each step shows**: the pieces already there in grey, the new piece in colour with an arrow along the way it goes in, its letter and name, and one line built only from the joint's numbers: "C · Bottom into A · Left side: tongue 5.85 mm into a 6.35 mm dado, 0.19 mm clear each side."
- **Names and faces**: each piece carries its name from stage 5, drawn where it is written on the wood: the top front corner of the face that is up on the machine. The owner's rule is that the face with the dados is up, always. Read how the nesting turns a part in the kernel and say in `PR.md` whether it holds for every part (a door's cups, a part with pockets on both faces); a part for which it does not hold is listed, and its step says which face its name is on.
- **Look-alikes**: two pieces with the same cut size and the same cuts are said to be the same part ("either goes either place"). Two with the same cut size and different cuts (a left and a right drawer side) get a line saying what tells them apart ("groove toward the inside, front end has no hook hole").
- **Words**: the stages are quoted with their source; the order of parts inside a stage is "worked out from the parts' shapes". Glue, clamps and screws are the planner's own Hand rows, shown beside the step they speak of; none are added.
- Later, its own change: the steps as pages of the assembly sheet PDF.

## Stage 8: a cabinet changed by hand (`feature/model-matches`)

The report and the guide read the cabinet as its kept settings make it. A part pushed, pulled, moved or deleted in the model afterwards is cut as it now is, and they would not see it. Nothing here breaks a saved file.

1. (sonnet) `feat(fit): a cabinet whose parts no longer match its settings is said` — for each cabinet, the kernel's cut list for its parts (`kernel.cutList`, already gathered for the review file) against the plan's parts: the same parts, each the same three sizes within 0.01 mm; and `strangers` of `plugins/cabinet-generator/keep.js` for parts added or removed. A cabinet that differs gets one `error` row at the top of its report, naming the parts: "Changed by hand since it was built: the report below is the cabinet as its settings make it."
2. Later, its own change: reading the model's own shapes for such a cabinet.

Until this stage is built, `docs/FIT-REPORT.md` and the report's first line say that a hand edit is not seen.

---

## Reference code

Proven on 2026-12-06 against the planner's meshes. Copy it; change names and types to fit the files above, not the arithmetic.

```ts
type V3 = [number, number, number];
type Run = [number, number];
type Mesh = { positions: V3[]; faces: number[][][] };
type Placed = { name: string; mesh: Mesh; at: V3 };
type PF = { n: V3; d: number; loops: number[][] };

const prepared = new WeakMap<Mesh, { faces: PF[]; lo: V3; hi: V3 }>();
/** Each face's plane (Newell's normal of its outer ring) and the mesh's box, once per mesh. */
function prepare(m: Mesh) {
  let p = prepared.get(m);
  if (p) return p;
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const v of m.positions) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); }
  const faces: PF[] = [];
  for (const f of m.faces) {
    const o = f[0];
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < o.length; i++) {
      const a = m.positions[o[i]], b = m.positions[o[(i + 1) % o.length]];
      nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const l = Math.hypot(nx, ny, nz);
    if (!(l > 0)) continue;
    const n: V3 = [nx / l, ny / l, nz / l];
    const q = m.positions[o[0]];
    faces.push({ n, d: n[0] * q[0] + n[1] * q[1] + n[2] * q[2], loops: f });
  }
  p = { faces, lo, hi };
  prepared.set(m, p);
  return p;
}

/** Where a placed mesh has wood along the axis-k line through (pu, pv) on the two other axes:
 * every face the line crosses (even-odd inside the face's rings), sorted, taken in pairs. */
function lineRuns(s: Placed, k: number, pu: number, pv: number): Run[] {
  const u = (k + 1) % 3, v = (k + 2) % 3;
  const P = s.mesh.positions, pr = prepare(s.mesh);
  const x = pu - s.at[u], y = pv - s.at[v];
  if (x < pr.lo[u] || x > pr.hi[u] || y < pr.lo[v] || y > pr.hi[v]) return [];
  const ts: number[] = [];
  for (const f of pr.faces) {
    if (Math.abs(f.n[k]) < 1e-9) continue;
    let inside = false;
    for (const loop of f.loops)
      for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
        const xi = P[loop[i]][u], yi = P[loop[i]][v], xj = P[loop[j]][u], yj = P[loop[j]][v];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
    if (inside) ts.push((f.d - f.n[u] * x - f.n[v] * y) / f.n[k] + s.at[k]);
  }
  ts.sort((a, b) => a - b);
  const out: Run[] = [];
  for (let i = 0; i + 1 < ts.length; i += 2) if (ts[i + 1] - ts[i] > 1e-9) out.push([ts[i], ts[i + 1]]);
  return out;
}

/** lo, hi and every vertex coordinate of both between them, on one axis, merged within 1e-6 m.
 * Lines are cast through the middle of each cell, so none lies on a face or an edge. */
function gridBetween(a: Placed, b: Placed, axis: number, lo: number, hi: number): number[] {
  const xs = [lo, hi];
  for (const s of [a, b]) for (const p of s.mesh.positions) { const x = p[axis] + s.at[axis]; if (x > lo && x < hi) xs.push(x); }
  xs.sort((p, q) => p - q);
  const out = [xs[0]];
  for (const x of xs) if (x - out[out.length - 1] > 1e-6) out.push(x);
  return out;
}

/** Every pair of faces of a and b that face each other along an axis, within `near`. */
function facingsOf(a: Placed, b: Placed, near = 0.025): Facing[] {
  const A = boundsOf(a), B = boundsOf(b);
  const out = new Map<string, Facing>();
  for (let k = 0; k < 3; k++) {
    const u = (k + 1) % 3, v = (k + 2) % 3;
    const ulo = Math.max(A.lo[u], B.lo[u]), uhi = Math.min(A.hi[u], B.hi[u]);
    const vlo = Math.max(A.lo[v], B.lo[v]), vhi = Math.min(A.hi[v], B.hi[v]);
    if (uhi - ulo <= 1e-6 || vhi - vlo <= 1e-6) continue;
    if (Math.max(A.lo[k], B.lo[k]) - Math.min(A.hi[k], B.hi[k]) > near) continue;
    const us = gridBetween(a, b, u, ulo, uhi), vs = gridBetween(a, b, v, vlo, vhi);
    for (let i = 0; i + 1 < us.length; i++)
      for (let j = 0; j + 1 < vs.length; j++) {
        const pu = (us[i] + us[i + 1]) / 2, pv = (vs[j] + vs[j + 1]) / 2;
        const ra = lineRuns(a, k, pu, pv);
        if (!ra.length) continue;
        const rb = lineRuns(b, k, pu, pv);
        if (!rb.length) continue;
        const all = [...ra.map((r) => ({ r, o: a })), ...rb.map((r) => ({ r, o: b }))].sort((p, q) => p.r[0] - q.r[0]);
        for (let m = 0; m + 1 < all.length; m++) {
          const p = all[m], q = all[m + 1];
          if (p.o === q.o) continue;
          const gap = q.r[0] - p.r[1];
          if (gap > near) continue;
          const key = `${k}|${p.o.name}|${Math.round(p.r[1] * 1e6)}|${Math.round(q.r[0] * 1e6)}`;
          const area = (us[i + 1] - us[i]) * (vs[j + 1] - vs[j]);
          const f = out.get(key);
          if (f) { f.area += area; f.u = [Math.min(f.u[0], us[i]), Math.max(f.u[1], us[i + 1])]; f.v = [Math.min(f.v[0], vs[j]), Math.max(f.v[1], vs[j + 1])]; }
          else out.set(key, { axis: k as 0 | 1 | 2, low: p.o.name, high: q.o.name, lowFace: p.r[1], highFace: q.r[0], gap, area, u: [us[i], us[i + 1]], v: [vs[j], vs[j + 1]] });
        }
      }
  }
  return [...out.values()];
}

/** How far b's wood stands ahead of a's on the worst line along axis k, direction sign.
 * More than 2e-6: a cannot leave that way while b is there. */
function blocks(a: Placed, b: Placed, k: number, sign: 1 | -1): number {
  const A = boundsOf(a), B = boundsOf(b);
  const u = (k + 1) % 3, v = (k + 2) % 3;
  const ulo = Math.max(A.lo[u], B.lo[u]), uhi = Math.min(A.hi[u], B.hi[u]);
  const vlo = Math.max(A.lo[v], B.lo[v]), vhi = Math.min(A.hi[v], B.hi[v]);
  if (uhi - ulo <= 1e-6 || vhi - vlo <= 1e-6) return 0;
  if (sign > 0 ? B.hi[k] <= A.lo[k] + 1e-6 : B.lo[k] >= A.hi[k] - 1e-6) return 0;
  const us = gridBetween(a, b, u, ulo, uhi), vs = gridBetween(a, b, v, vlo, vhi);
  let worst = 0;
  for (let i = 0; i + 1 < us.length; i++)
    for (let j = 0; j + 1 < vs.length; j++) {
      const pu = (us[i] + us[i + 1]) / 2, pv = (vs[j] + vs[j + 1]) / 2;
      const ra = lineRuns(a, k, pu, pv);
      if (!ra.length) continue;
      const rb = lineRuns(b, k, pu, pv);
      if (!rb.length) continue;
      const over = sign > 0 ? rb[rb.length - 1][1] - ra[0][0] : ra[ra.length - 1][1] - rb[0][0];
      if (over > worst) worst = over;
    }
  return worst;
}

/** Rounds of parts that can each leave by a straight move while all the others of the round are still there. */
function takeApart(parts: Placed[]) {
  const WAYS: [number, 1 | -1][] = [[1, -1], [2, 1], [0, -1], [0, 1], [1, 1], [2, -1]]; // front, up, left, right, back, down
  let left = [...parts];
  const rounds: { part: Placed; ways: [number, 1 | -1][] }[][] = [];
  while (left.length > 1) {
    const out = left
      .map((p) => ({ part: p, ways: WAYS.filter(([k, sign]) => left.every((q) => q === p || blocks(p, q, k, sign) <= 2e-6)) }))
      .filter((m) => m.ways.length);
    if (!out.length) return { rounds, locked: left.map((p) => p.name) };
    rounds.push(out);
    left = left.filter((p) => !out.some((m) => m.part === p));
  }
  if (left.length) rounds.push([{ part: left[0], ways: [] }]);
  return { rounds, locked: [] as string[] };
}
```

```ts
/** One part at a time: take the group apart down to its base, a piece a turn, and read it backwards. */
function buildOrder(parts: Placed[], base: Placed) {
  // Ways out, in the order tried: front, back, right, up, down, left. A piece comes in against its way out.
  const OUT: [number, 1 | -1][] = [[1, -1], [1, 1], [0, 1], [2, 1], [2, -1], [0, -1]];
  let left = parts.filter((p) => p !== base);
  const taken: { part: Placed; out: [number, 1 | -1] }[] = [];
  while (left.length) {
    let hit: { part: Placed; out: [number, 1 | -1] } | null = null;
    for (const out of OUT) {
      for (const p of [...left].reverse()) {
        if ([base, ...left].every((q) => q === p || blocks(p, q, out[0], out[1]) <= 2e-6)) {
          hit = { part: p, out };
          break;
        }
      }
      if (hit) break;
    }
    if (!hit) return { steps: taken.reverse(), locked: left.map((p) => p.name) };
    taken.push(hit);
    left = left.filter((p) => p !== hit!.part);
  }
  return { steps: taken.reverse(), locked: [] as string[] };
}
```

`boundsOf` is the one in `src/plugins/solid.ts`.

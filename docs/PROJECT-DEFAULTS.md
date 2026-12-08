# Project defaults

What Project setup (`src/cam/project.ts`, the dialog in `src/components/ProjectSetupDialog.tsx`)
holds for the cabinet plugin, where it is stored, and who reads it. Nothing is assumed: a
thickness nobody typed stays empty and nothing is cut from it.

## What the project holds

- **Carcass sheets**: the main one (`carcassName`, thickness `thickness.carcass`) and up to 3 more
  (`moreCarcass`: a required, unique name and a caliper thickness each). Laminated and plain
  3/4 in do not measure the same, so each is its own sheet in the stock library, named
  `<footprint> sheet, <nominal> (<name>)`, for example `4 x 4 sheet, 3/4 (Baltic birch)`. A main
  sheet with no name keeps its old name, `4 x 4 sheet, 3/4`.
- **No grain** (`carcassNoGrain` for the main sheet, `noGrain` on each extra one; off to start,
  absent in answers from before, which read as off). A laminate both sides has no grain: its parts
  may turn 90 degrees when nested. Ticked, `stockPlan` sets the sheet's stock to grain `"none"` on
  each footprint (the CNC's, and 4 x 8 with the track saw). Not ticked, the sheet keeps the grain it
  has. `cabinetProject` does not carry it: the cabinet plugin does not read grain.
- **Base**: `"toekick"` (each cabinet says) or `"frame"` (no toe kicks, every row on a ladder base).
  `defaultSetup()` starts on `"toekick"` and a setup kept on the device is read as it was saved.
  This fork's `shopSetup()`, what the dialog opens with when nothing is kept, starts on `"frame"`
  (the shop builds no toe kicks) with the track saw on; the heights stay unset.
- **Facing**: laminate on the plywood edges instead of edge banding: its measured thickness
  (0.1 mm to 6.35 mm, the plugin's limits for a measured band) and a name (default "Laminate").
  `null` when each cabinet says how its edges are done. A facing not yet measured is `null` here.
- **Pulls** (`pulls`, `null`: not used; Project setup › Cabinets). One hole size for every pull
  (at most 1/2 in), one rule each for base, wall and tall doors (type, hole spacing, the nearer
  hole's distance from the door's end, from its edge) and for drawers (type, spacing, the holes'
  distance from the top, and the front width from which a drawer takes two pulls, 0 for never),
  and saved pulls (a name and a spacing, so the next rule takes it without retyping). Under "Use a saved pull", after the saved ones, "Known pulls" lists the pulls the app knows (`src/cam/pulls.ts`, sources in [research/pulls-sources.md](research/pulls-sources.md)): the Goldenwarm edge pull, 128 mm centres, champagne bronze (LS7030). Picking it sets that rule's hole spacing (128 mm) and the project's pull hole (4.5 mm, the ISO 273 medium clearance hole for its M4 screws), and shows one line about mounting while the rule keeps that spacing. A known pull is never stored in the project; only the numbers it set are. Starting
  values only: the cabinet panel's own starting numbers (3 in, 96 mm, 2 1/2 in, 1 1/2 in, 38 mm,
  3/16 in, 5 mm), and a tall door's nearer hole 30 in (760 mm) up from its bottom, as the tall
  pantry preset has it (2 1/2 in would sit at the floor). No maker's figure. Read by `readPulls` on both sides; a bad set is ignored whole.
- **Drawer box and back** thicknesses (`null`: the project has none).
- **Sizes to 1/32 in** (`shopSizes`, on to start; a setup saved before reads as on). New cabinets
  take the cabinet's Shop sizes (`shopStep`: 1/32 in, 1 mm in a metric document): every part a
  person measures on a whole step, rounded down by letting the planner's gaps grow, never shrink.
  `cabinetProject` writes `shop: true`; the plugin's `readProject(raw, metric)` turns it into
  `shopStep`, `nextDraft` gives it to new cabinets, and **Rows and base frames** lists the cabinets
  without it as one line with one button ("Sizes to 1/32 in: all 7"). Off: nothing is written, and
  cabinets keep the exact sizes. Why 1/32 in: [research/shop-tolerance-sources.md](research/shop-tolerance-sources.md).
- **Heights** (`heights`, `null`: not used; Cabinets step, "Set the heights"). Metres, from the
  floor: `ceiling`, `ceilingGap` (uppers and tall cabinets stop this far below the ceiling),
  `counter` (the finished top), `counterThickness` (the slab), `ladder` (the ladder base's height,
  the default for every row), `ladderStock` (`"lumber"` or `"plywood"`), `upperBottom` (the
  uppers' bottoms). Starting values: 96 in, 3 in, 36 in, 30 mm, 3 1/2 in (a 2x4 on edge), lumber,
  54 in; metric 2440, 75, 915, 30, 89, 1370 mm. The 3 cm slab and the 18 in above the counter are
  starting values, to be confirmed against the slab bought.

### The arithmetic

`heightsOf(h, base, grid)` (src/cam/project.ts) is the one place on the app side; the cabinet
panel (`project.js`) and the room (`room.js`) round the same way. Each box is rounded **down** to
`grid` (`heightGrid`: 1/16 in, 1 mm in a metric document; 0 rounds nothing), so the counter or the
ceiling line is at most a step above the boxes and a shim takes it up. Worked numbers (ceiling
96 in, gap 3 in, counter 36 in, slab 30 mm, ladder 3.5 in, uppers from 54 in, ladder base):

| | Rule | Exact | On the 1/16 in grid |
|---|---|---|---|
| `baseBox` | `counter - counterThickness - ladder` on a ladder base, else without the ladder (a toe-kick cabinet's height includes its kick), rounded down | 31.3189 in | 31 5/16 in |
| `cabinetTop` | the ladder (on a ladder base) plus `baseBox` | 34.8189 in | 34 13/16 in |
| `upperTop` | `ceiling - ceilingGap` (not rounded: the line nothing goes over) | 93 in | 93 in |
| `upperHeight` | `upperTop - upperBottom`, rounded down | 39 in | 39 in |
| `tallBox` | `upperTop - ladder` on a ladder base, else `upperTop`, rounded down | 89.5 in | 89 1/2 in |

Apply is refused when: a value is not more than 0; `ceilingGap` is not less than `ceiling`;
`upperBottom` is not above `counter`; `upperHeight` is not more than 0; `baseBox` is under 12 in
(305 mm); `counterThickness` is over 4 in. `readSetup` makes anything else `null`.

## Where it is stored

`cabinetProject(setup)` (src/cam/project.ts) is plain JSON, in metres:

```ts
interface CabinetProject {
  v: 1;
  stocks: { name: string; thickness: number }[]; // main sheet first; name "" = unnamed main sheet
  base: "toekick" | "frame";
  facing: { thickness: number; name: string } | null;
  box: number | null;
  back: number | null;
  heights: ProjectHeights | null; // as above; null when not used
}
```

`stocks` is `[]` when the main carcass thickness is not typed. Every entry has a thickness and
every extra sheet a name. Project setup's **Apply** writes the same object, key `project`, in two
places for the cabinet plugin (`com.sawhorse3d.cabinet-generator`) and the same two for the room
plugin (`com.sawhorse3d.room-layout`, so `heights` reaches both; each is reloaded if enabled):

| Store | How the plugin reads it | Used for |
|---|---|---|
| App store (localStorage) | `storage.app.get("project")` | A new document starts from it. |
| Document store (in the .shz, `plugin-data.json`) | `storage.document.get("project")` | The project this document was built under. Saved and opened with the file; New clears it. |

Absent (`null`) when Apply has never run: the plugin behaves as before. The document store is
written from the app, not by the plugin, so a plugin must read it and never assume it is
current: Apply in one document does not update other open documents, and a plugin may write its
own copy back.

**Marked changed?** Nothing marks a plugin's document store as changed (`DocStore.set` has no
hook, and the unsaved-changes mark follows the kernel's log length). Apply always sends a stock
batch to the kernel (it ends with `set_nest_settings`), so the document is unsaved after Apply;
the store is written in the same step, before any save can read it.

## What each consumer does

- **Stock library and nesting** (`stockPlan`): one sheet per carcass sheet at the CNC's footprint
  (and 4 x 8 with the track saw), set to its caliper thickness. An existing sheet within 1.5 mm is
  renamed and retuned, not duplicated; two carcass sheets never claim the same one. A sheet ticked
  No grain is grain `"none"`; the summary line says so.
- **Cabinet panel, new cabinets** (`cabinetDraft`, app store key `sizes`): as before
  (`thickness`, `frontThickness`, `drawerThickness`, `backThickness`, `bit`), and `stock`, the main
  carcass sheet's name, when it has one. The cabinet panel starts each later new cabinet from the
  project again, not from the last cabinet (`nextdraft.js`): its sheet and name, thicknesses, ladder
  base, height for its kind, pulls and facing come from the project; only the last cabinet's size,
  layout, shelves, drawers, doors and hinge side carry over. With a facing it also
  sets edge banding to a measured band: `band: true`, `bandCount: 1`, `band1Size: "custom"`,
  `band1Thick: <facing thickness>`, `band1Name: <facing name>`, and `bandFronts`, `bandCarcass`,
  `bandShelves` all `"1"` (the edges the plugin bands by default). Without a facing it sets no
  banding key. `band1Width` is left as the plugin has it.
- **The plugin (to build)**: reads `project` to choose among `stocks` for a cabinet, to put new
  rows on a ladder base when `base` is `"frame"`, and to tell which cabinets do not match the
  project (a thickness not among `stocks`, a toe kick under a frame base, banding that is not the
  facing).
- **Review file** (`src/review`): reads the saved setup, not this object.

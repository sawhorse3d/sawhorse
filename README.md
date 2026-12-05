# Sawpeoko

**Draw a kitchen, cut it on a Shapeoko.** Sawpeoko plans frameless cabinets and writes the Carbide Create files that cut them, using the bits, sheets and hardware one real shop owns.

It is a fork of [Sawhorse](https://github.com/sawhorse3d/sawhorse), a free push/pull 3D modeler for woodworkers. It is built around a **Shapeoko 5 Pro** with a 4 x 4 bed, and a **track saw** for what does not fit on it.

> **Check before you cut.** This is one shop's tool. Your machine, bits and sheets are different: run the test cuts first.

## The shop it is built for

- **Machine:** Carbide 3D Shapeoko 5 Pro, 4 x 4 bed. It has run a Carbide Compact Router, and the 65 mm VFD spindle arrives the week of 2026-12-07 ([first-day sheet](docs/SPINDLE.md)).
- **Software at the machine:** Carbide Create 876 opens the files Sawpeoko writes, and Carbide Motion runs them.
- **Bits:** Sharpro 1/4 in compression and 1/8 in down-cut, the Carbide 3D #201, and for the spindle the Carbide 3D #213 and #214 (8 mm).
- **Sheets:** 4 x 4 sheets, laminated on both sides or plain Baltic birch, each measured with calipers (a "3/4 in" sheet is whatever it measures). Bigger sheets are split on the track saw first.
- **Hardware:** Blum CLIP top hinges, TANDEM runners, a Rev-A-Shelf waste pull-out ([what to buy](docs/HARDWARE.md)).

## Why it exists

Sawhorse draws furniture and lays its parts out on sheets. Going from there to a kitchen on a hobby CNC still meant typing a lot of numbers by hand, and each one was a chance to waste a sheet. The bad cuts in this shop came from toolpath settings, plywood that was not its nominal thickness, and hardware that did not match the holes. Sawpeoko takes those numbers off your hands:

- **Nothing is cut from a guess.** A number comes from a maker's sheet or your calipers, or it is labelled a starting value. What cannot be built is refused, with what to change, and usually a button that changes it.
- **The math is checked twice:** by the tests, and by a second calculation.
- **Set it once.** Sheets, base, heights, finishes, pulls and hardware are kept, and every new cabinet follows them.
- **A cabinet is measured finished.** The typed width includes the sides and any laminate on them.

## A job, start to finish

1. **Project setup:** your sheets and their thicknesses, the base, the heights, your bits and machine, your hardware on hand. Done once.
2. **The room:** sketch the walls, raise them, and lay out runs along them, including peninsulas, appliances and windows.
3. **Cabinets:** bases, uppers, pantries, sinks, drawers and corners, placed on the runs. Each cabinet is checked against the room, the hardware and the doors and drawers around it.
4. **Nesting:** the parts on your 4 x 4 sheets, grain kept, with the edge margin your bed needs. What does not fit goes to the track saw.
5. **Files for the machine:** one Carbide Create file per sheet, with every toolpath already set; a job sheet with the bit, speed and order; and a run sheet for the day.
6. **Paper:** an install plan for each wall, an assembly sheet for each cabinet, and a shopping list that knows what you already have.
7. **A second opinion:** a review file a chat agent can check, with a checker that recomputes the basics on its own.

How to use each step: [docs/CNC-CABINETS.md](docs/CNC-CABINETS.md).

## What this fork adds

- **Cabinets:** bases, uppers, tall pantries and pull-out pantries, sink and farmhouse sink bases, drawer stacks and mixed sections, blind and dead corners, a waste pull-out, open shelves. Drilled for Blum hinges, runners and pulls, with joinery cut to your measured sheets.
- **The room:** walls, half walls and invisible walls for peninsulas; runs along them; appliances in a run (a range, a dishwasher, a wine fridge, a refrigerator with a cabinet over it, a microwave over the range); countertops and their area.
- **Checks:** doors and drawers that cannot open, cabinets that differ from the project, gaps left on a run. Each one comes with a fix you can click where there is only one right answer.
- **Project setup:** caliper thicknesses, ladder bases, laminate facing, ceiling and counter heights, and pulls set once.
- **Cutting:** nesting for 4 x 4 sheets with a skin left under the outlines; finishing on the track saw; Carbide Create files with toolpaths set; feeds from bit makers' charts, pushed only as far as a maker's figure allows; test cuts for joint clearance and feeds.
- **Paper:** build plans, assembly sheets, a shopping list against the hardware you ordered, and finishes with prices.

What to buy, with links: [docs/HARDWARE.md](docs/HARDWARE.md). **What is next: [docs/ROADMAP.md](docs/ROADMAP.md).**

## Where this came from

Sawpeoko is a fork of [Sawhorse](https://github.com/sawhorse3d/sawhorse), a free, local-first push/pull modeler for woodworkers. Sawhorse supplies the modeler, the Rust geometry kernel, the cut list and the nesting. Sawpeoko adds what one shop needs to go from a drawing to cut parts on a Shapeoko.

| Date | What happened | Upstream commit |
|---|---|---|
| 2026-11-13 | **Forked.** Cabinet work started on top of Sawhorse between its 0.1.0-alpha.5 and alpha.6 releases. | [`a44323f`](https://github.com/sawhorse3d/sawhorse/commit/a44323f) |
| 2026-11-18 | **First merge from upstream:** 34 commits, including the 0.1.0-alpha.6 release. | [`7eded60`](https://github.com/sawhorse3d/sawhorse/commit/7eded60) |
| 2026-12-03 | **Named Sawpeoko.** It is now one shop's own tool: a Shapeoko 5 Pro, a track saw, frameless cabinets. The repository was renamed on 2026-12-04. | none |
| 2026-12-05 | **Second merge from upstream:** 40 commits, the 0.1.0-alpha.7 release and its fixes through 2026-12-02. | [`c7753e5`](https://github.com/sawhorse3d/sawhorse/commit/c7753e5) |

Since the fork, Sawpeoko has added about 300 commits of its own: cabinets, the room, project setup, Carbide Create files, plans and the review file.

### Why fork instead of contributing upstream

- **Different goals.** Sawhorse is a general modeler for everyone. Sawpeoko is built around one machine, one shop's bits and sheets, and one kind of cabinet. Its defaults (a 4 x 4 bed, Blum hardware, caliper-measured sheets) would be wrong for most Sawhorse users.
- **Different rules.** Every number Sawpeoko cuts from is quoted from a maker's or a standard's document, or labelled a starting value. Anything that cannot be built is refused, never guessed. Those rules suit a shop tool, and they would slow a general modeler down.
- **Nothing is sent upstream.** Pull requests go to this repository only.

### Why we still merge from upstream

Upstream keeps fixing the kernel underneath everything here, and those fixes matter at the saw. The 2026-12-05 merge brought:

- **Booleans of parts touching face to face**: a shelf in a dado, boards stacked on each other. They had been refused.
- **Closed meshes** where holes or notches line up on a face. Push/Pull had refused those boards, and their STL files were not watertight.
- **A typed value changes only its own tool's step**, and **a rectangle from a corner stays on its face**.
- **Faster after every edit:** the first hover or click after an edit went from 82 ms to 10 ms on a 534-part kitchen.
- A right-click menu with Edit Group, Outliner drag into groups, and a Save button in the unsaved-changes question.

### How a merge is kept safe

- **A real merge, not a squash.** Upstream's commits keep their history, so the next merge only has to deal with what is new. The PR rules check reads only this fork's own commits; upstream's keep upstream's rules ([`checkedCommits`](scripts/gate.mjs)).
- **Cut files proven unchanged.** Before and after the merge, every starting cabinet (inch and metric, plain and finished on the saw) was fingerprinted: model, cut list, nesting, every sheet's DXF, job sheet and Carbide Create file (216 files). No value changed. The cabinets saved before the merge open to the same files. A test now pins all of it ([`cabinetFiles.wasm.test.ts`](src/nesting/cabinetFiles.wasm.test.ts)).
- **Conflicts resolved toward the shop.** The app still says Sawpeoko on screen, the cabinet guide stays this fork's, and upstream's new unsaved-changes question replaced the old yes/no one.
- **Trade-offs taken knowingly.** Meshing a whole scene is 13% slower (about 4 ms on that kitchen), paid when the model changes. It buys closed meshes and the much faster first hover. The kernel download grew 76 KB, and the budget was raised to match.

## How it is made

Mostly by AI agents, under [strict rules](AGENTS.md):
- one branch per feature, small commits, and a pull request that has to pass every check;
- every number traced to a source in [`docs/research/`](docs/research/);
- a test that the cut files of every starting cabinet stay the same unless a change says why.

# The modeler underneath

Everything below is Sawhorse's own, and still here. Its site, downloads and guide are upstream's: [sawhorse3d.com](https://sawhorse3d.com).

## What it does today

**Modeling**
- Line, Rectangle (and rotated), Circle, Polygon, Arc and 3-point Arc (a circle, arc or polygon is one curve: selected, moved and erased whole); Push/Pull on any face (through, into and flush with other parts); Move, Rotate, Scale with copies and arrays, for sketch shapes too before they are pulled; Offset; Follow Me; Erase.
- Inference snapping (endpoints, midpoints, edges, faces, axes, parallel and perpendicular, guides) with arrow-key locks; exact typed values in fractions, decimals, feet and inches or metric (`1-1/2"`, `1 1/2`, `1.5"`, `38mm`, `2'6"`).
- Tape measure with guides, linear dimensions.
- Groups and components (edit one copy, all follow; Make Unique), tags, scenes, an Outliner.
- Materials with textures you can position, styles (hidden line, X-ray, shop drawing ...), shadows from a sun by date and time.
- Soft and smooth edges (the Eraser's Ctrl, Shift and Ctrl+Shift; Soften by angle), so round parts read round.
- Section planes with exact filled cuts; drawing sheets with scaled viewports, dimensions, labels, a cut-list table and a title block, out as PDF, SVG, DXF and PNG.
- A geometry kernel in Rust (compiled to WebAssembly) that validates the model after every operation: solids stay closed.

**For the shop**
- **Cut list**: parts from components, solids and groups, with quantities through nesting, finished T x W x L, grain, stock, board feet on the rough (nominal) lumber you buy, sheet goods by area; parts that are not watertight (most hand-made SketchUp furniture) are sized from their bounds and flagged. CSV, a printable report, PDF, and labels.
- **Nesting**: parts laid out on real sheets and boards from a stock library that knows nominal and actual thickness (3/4 ply is 23/32, 4/4 S4S is 3/4), with kerf, trim and grain; parts kept together as one block (grain-matched drawer fronts, in order, a kerf apart, never split); cutting diagrams and the cut order as SVG, DXF (for CNC and laser) and a PDF booklet.

**Files**
- Opens `.skp` (SketchUp 2013 and later, read on your machine by the MIT-licensed openskp library, its circles and arcs arriving as curves; [what comes across](docs/skp-compat.md)), STL, 3MF, glTF/GLB, OBJ, DXF and SVG.
- Saves `.shz` (an open, documented format: [docs/format.md](docs/format.md)); exports STL and 3MF (watertight only: an open mesh is refused by name), GLB, OBJ, DXF and SVG.

**Plugins**: tools, panels and commands in sandboxed JavaScript with declared permissions; three samples come with the app. Writing one: [`docs/PLUGINS.md`](docs/PLUGINS.md).

**Headless**: From a checkout, in its `crates/` folder (the Rust workspace), `cargo run -p sawhorse-cli -- cutlist Bookshelf.shz` prints the cut list of a saved file as JSON, and `cargo run -p sawhorse-cli -- nest Bookshelf.shz` its nesting, exactly what the app's panes read (`--visible-only`, `--rounding`, `--algorithm guillotine|maxrects`, `--pretty`; what the reader had to do to open the file goes to stderr as `note:` lines; `crates/cli`). For scripts and agents that want the numbers without the app. The installers do not include it yet.

**For AI agents**: `sawhorse-mcp <folder>` is a Model Context Protocol server on the same kernel (`crates/mcp`): an agent builds a model from named boards or the kernel's own ops, reads back its parts, cut list and nesting, undoes, and saves a `.shz` the app opens as it is, all within that one folder. Built from a checkout like `sawhorse-cli` (`cargo build --release -p sawhorse-mcp`, in `crates/`); not in the installers. The tools and a worked example: [`docs/MCP.md`](docs/MCP.md).

## Not yet

So nobody finds out the hard way:

- **`.skp` export** (you can open SketchUp files, not save them).
- **Fillet and chamfer** tools (Follow Me can route a chamfer).
- **Copy and paste in place**.
- **Text, and radius or diameter dimensions in the model** (linear dimensions only; drawing sheets have radius and diameter).
- **Weld Edges**: erasing the line that split a circle leaves two arcs.
- **A right-click menu in the 3D view**: a right-drag pans the view, and the commands are in the menus. The Outliner, the Cut list and the scene tabs have right-click menus.
- **A metric shop** ([#26](https://github.com/sawhorse3d/sawhorse/issues/26)): with the units on mm the drawing, the dimensions, the cut list's sizes and the view's volume are metric, but the starting stock is a US yard's (4 x 8 and 5 x 5 sheets, 4/4 to 12/4 boards 8 ft long), the cut list's totals are board feet and 4 x 8 sheets, and a sheet part placed on a sheet up to 1/16 in thinner gets no note. Your own stock can be added with the Stock… button.
- **A question before the browser tab closes**: the desktop app asks before its window closes over unsaved changes, the browser build does not (it keeps your work as you go and offers it back the next time). On a Mac, Quit Sawpeoko in the app menu (Cmd+Q) quits without asking; the red button and File > Quit Sawpeoko ask.
- **Double-clicking a `.shz` on a Mac or in a Linux file manager**: on Windows a double-click opens the model in Sawhorse (the installers associate `.shz` files with it). On a Mac and on Linux, open it with File > Open, by dragging it onto the window, or with its path after the program's name on a command line.
- **Signed installers**: Windows and macOS warn before the first launch. The Mac app is signed ad hoc since alpha.5, so on Apple Silicon macOS gives its usual warning that it could not verify the app, with Open Anyway, where alpha.4 said it was "damaged"; it is not notarised by Apple ([how to get past both](docs/releases/v0.1.0-alpha.6.md#unsigned-installers)).
- **Render credits**: an AI render service exists in the code but is not launched; the app shows nothing about it unless you point it at a service of your own (Edit > Settings).

Known limits (model size, `.skp` versions that do not open): [docs/LIMITS.md](docs/LIMITS.md).

**Security and signing**: the installers are unsigned today; how they will be signed and who approves a release, what the app sends (nothing, unless you set up a render service or grant a plugin the network) and how to uninstall: [docs/SIGNING.md](docs/SIGNING.md).

## Run the browser build

Needs Node 24.15 or later and, for the kernel, Rust with the `wasm32-unknown-unknown` target and `wasm-pack` (see `docs/DEVELOPMENT.md`; on a Windows machine without Visual Studio Build Tools the Rust step runs in WSL automatically).

```bash
npm ci
npm run wasm      # build the kernel to WebAssembly
npm run dev       # open http://localhost:5173
```

Try it: press `R` (Rectangle), type `36, 12` and press Enter; press `P` (Push/Pull), type `3/4` and press Enter: a board. Click the unit label in the bottom bar to switch between fractional inches, decimal inches, ft-in, mm, cm and m; a typed suffix (`19mm`, `2'6"`) always wins. Middle-drag orbits, right-drag pans, the wheel zooms; on a trackpad, Option+drag (Alt+drag) or the O key orbits. The ten-minute tour, every key and the inference colours: [`docs/USER-GUIDE.md`](docs/USER-GUIDE.md).

A production build: `npm run build:all` (kernel + app into `dist/`, servable from any static host).

## What is inside

| Path | What |
|---|---|
| `src/` | React 18 + TypeScript + three.js front end (the same build runs in the browser and in Tauri) |
| `crates/kernel` | Half-edge B-rep with hole loops, sketches and their curves, sketch moves, push/pull, booleans, groups and components, cut list, nesting, sections and sheets, soft edges; a validator, transactions and a fuzzer |
| `crates/tessellate` | Triangulation with holes (earcut) and 2D polygon booleans (i_overlay) |
| `crates/inference` | Picking and inference snapping: own BVH, pixel tolerance at depth, occlusion, ranked inference kinds, locks |
| `crates/import`, `crates/export`, `crates/shz` | File readers and writers, the `.shz` format |
| `crates/wasm-api` | The wasm-bindgen surface the front end's kernel worker loads |
| `crates/cli` | `sawhorse-cli`: the cut list or the nesting of a saved `.shz` as JSON, with no app (`cargo run -p sawhorse-cli -- cutlist Bookshelf.shz`, in `crates/`) |
| `crates/mcp` | `sawhorse-mcp`: a Model Context Protocol server over stdin and stdout, so an agent can build, read and save `.shz` models in one folder ([`docs/MCP.md`](docs/MCP.md)) |
| `packages/plugin-api` | The plugin API's types, runtime and checks |
| `src-tauri/` | Tauri 2 desktop shell |
| `site/` | The public site's landing page; `scripts/build-site.mjs` adds the demo, the guide and the changelog |
| `docs/` | The user guide, decisions (`DECISIONS.md` and `adr/`), development, file format, `.skp` compatibility, limits, plugins, clean-room log |

## Tests

```bash
npx vitest run                                   # front end
bash scripts/cargo.sh test --workspace           # kernel: unit, property, fuzzer, repro, golden
PW_CHANNEL=msedge REQUIRE_KERNEL=1 npx playwright test
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md).

## Credits

- [Sawhorse](https://github.com/sawhorse3d/sawhorse), by its contributors: the modeler, the kernel and the nesting this is built on.
- SketchUp files are read by [openskp](https://www.npmjs.com/package/openskp) (MIT). Third-party code and licences: [`docs/THIRD-PARTY.md`](docs/THIRD-PARTY.md).
- The public CI fixtures in `tests/fixtures/skp-ccby/` are furniture models by **Corynth**, from [Corynth's free assets](https://corynth.itch.io/free-assets-sketchup-3d-assets), under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), unmodified ([attribution](tests/fixtures/skp-ccby/ATTRIBUTION.md)).

## License

[MIT](LICENSE). Sawhorse is offered under MIT or Apache-2.0; this fork takes the MIT option and keeps its copyright line. Some dependencies are under Apache-2.0 ([its text](docs/licenses/Apache-2.0.txt)).

Sawpeoko is not affiliated with Carbide 3D, Blum, Trimble or Sawhorse. Shapeoko and Carbide Create are trademarks of Carbide 3D; SketchUp is a trademark of Trimble Inc. It does not contain or call the Trimble SketchUp SDK ([clean-room rule](docs/CLEANROOM.md)).

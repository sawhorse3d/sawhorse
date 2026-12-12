# Roadmap

Where Sawpeoko is going: **the SketchUp-style design tool and CNC planner a Shapeoko 5 Pro cabinet shop actually wants**. You draw the kitchen, and you get sheets you can cut, files Carbide Create opens with every toolpath set, and paper for the saw and the install.

Part one is the plan ahead, ranked by what it saves at the machine. Part two (from "Built so far") is the record of what was built after 2026-12-03, kept as it was. Sources for the plan are in [`docs/research/shapeoko5-roadmap-sources.md`](research/shapeoko5-roadmap-sources.md) and [`docs/research/vfd-spindle-sources.md`](research/vfd-spindle-sources.md). Forum opinions are marked as opinions there.

## The rules every step keeps

- **Nothing changes for a cabinet that does not use the new feature.** Its parts, cuts and files are the same as before, and a test says so (`src/nesting/cabinetFiles.wasm.test.ts` pins every starting cabinet's files).
- **Fail closed.** What cannot be built is refused with one line saying what to change. Nothing is cut from a guess.
- **Every number has a source or is labelled a starting value.** Sources are quoted in `docs/research/`.
- **Math is checked twice.** The builder's tests, then an independent check of the same numbers.
- **Short screens.** A label of a few words, the answer first, reasons folded away.

## Now: the VFD spindle (arrives the week of 2026-12-07)

The Carbide 3D 65 mm VFD spindle replaces the Compact Router. RPM then comes from the file, not a dial. Carbide Create needs the right machine and spindle choice, and every tool needs an RPM inside the spindle's range. Done in this order:

| Step | What you get | Waiting on |
|---|---|---|
| First-day checklist | A one-page sheet for mounting, wiring, Carbide Motion's setup wizard ("VFD Spindle"), warm-up, collets, and an RPM check at four speeds. `docs/SPINDLE.md` | Nothing: from Carbide's guide |
| Spindle as the head | Project setup's head set to **VFD spindle**: every toolpath gets an RPM inside 8,000 to 24,000 (Carbide's guide), and a file asking for less or more is refused with the fix. Router files stay exactly as they are. | The owner's yes to switch |
| The 8 mm bits | Carbide 3D #213 (rougher) and #214 (compression) are already project bits, but **today no file can be written for either**: no feed is carried for an 8 mm bit, so the layer is refused. Carbide Create's own preset feeds (its built-in library) become their starting values. | Calipers: the #214's up-cut length (its first pass must go below it), flute count and flute length. Neither is published on Carbide's page. |
| Carbide Create files for the spindle | The tool records in each .c2d carry the spindle RPM. Checked the usual way: a probe file the owner opens, edits and saves in Carbide Create 876. | How Carbide Create stores the spindle choice: not public, so it has to be read from a saved file |
| Tool library for the spindle | A Carbide Create tool library CSV for the spindle bits, beside the Compact Router one. | The bits measured |
| RPM as measured | The speed the VFD shows against the speed asked for. Forum users report 5 to 10% under at high speed (opinion). If it differs, Project setup keeps the shop's own correction. | The owner's readings at 8k, 16k, 18k and 24k |
| Feed ladder on scrap | A test file that cuts the same slot at rising feeds per bit and sheet, so the shop's own numbers replace the presets. | The spindle running |

## Next: what saves the most at the machine

Ranked by value to a 4 x 4 cabinet shop.

| # | Feature | Why it matters | What it needs |
|---|---|---|---|
| 0 | **The kitchen in one flow** | Click a wall for a run with its cabinets, ladders and top; click a cabinet's side to add a cabinet, a fridge or a filler; snap on/off with a distance; one list of checks. Today one job is spread over three panels, 35 buttons and 9 tools. The plan: [ONE-FLOW.md](ONE-FLOW.md). | Mate keeping Z and frames following loosely (2026-12-05), then F1 to F5 in order |
| 1 | **Holding plan per sheet** | Holding sheets down is the most-asked question from Shapeoko cabinet makers (opinion). Each sheet would get its tabs or skin, screw zones clear of every part and toolpath, and the order to cut them. | The skin is built. Tabs need Carbide Create's tab fields read from a saved file. |
| 2 | **Fewer tool changes** | Every change is a BitSetter trip. Group each sheet's toolpaths by bit and report the changes per sheet and per job. | Nothing new |
| 3 | **Machine time per sheet and per job** | Plan the day, and know when the track saw work fits in. Computed from the shop's own feeds, labelled an estimate. | Carbide's rapid speed for the 5 Pro is not published in a readable spec (a forum post quotes 5,000 mm/min), so it starts as a typed value. |
| 4 | **4 x 8 sheets on the 4 x 4 bed, tiled** | Today a 4 x 8 sheet is split on the track saw and each half nested. Tiling cuts one sheet in two registered setups. Carbide Create has it only in Pro. | The registration method (pins or a fence) chosen by the owner |
| 5 | **Toolpath order you can trust** | Holes, then dados and pockets, then outlines; small parts before big ones; a part never cut free before its last pocket. Forum consensus (opinion), and what the skin already assumes. | Nothing new |
| 6 | **Part labels** | A label per part with cabinet, part and edge marks, on the job sheet and as printable stickers, so assembly and banding go quickly. | A label printer size from the owner |
| 7 | **Sheet out of square** | A sheet can sit up to 1/2 in out of square on the bed. The planner keeps that margin, and the job sheet says where to measure. | Built in part (edge margin); the measuring steps are next |
| 8 | **Dogbones and T-bones** | Inside corners for joinery that the bit cannot make square, drawn for you where a part needs them. | Only for joints that need it: frameless boxes rarely do |
| 9 | **Remnants** | Offcuts large enough to keep go into the stock list and are used first in the next job. | A minimum keepable size from the owner |
| 10 | **Edge-banding and laminate report** | Every banded edge by part, its length, and the laminate area, for the order and the bench. | Built in part in the shopping list |

## Later: a SketchUp you don't miss

What woodworkers say keeps them in SketchUp. Some of it is already here from Sawhorse (Follow Me, components, scenes, a cut list with diagrams, .skp files opened).

| Feature | Today |
|---|---|
| Save as .skp | Opens .skp, does not write it |
| Fillet and chamfer | Follow Me can route a chamfer |
| Copy and paste in place | Not yet |
| Text and radius dimensions in the model | Linear dimensions only (sheets have radius and diameter) |
| Weld edges | Not yet |
| Cut-list import from SketchUp (OpenCutList layout) | Not yet: lets a SketchUp model come here for nesting and files |
| A library of shop parts (drawer boxes, pulls, appliances) | Appliances are built; a browsable library is not |

## Waiting on makers' sheets

Carried over from the work so far. Nothing here is built until its numbers are quoted from the maker. Details are under "2c. The corner suite and the feature pieces" below.

- Blind corner door hinged from the blind panel (Blum 79T9590B installation sheet)
- Lazy susan corner, diagonal corner, corner drawers
- Wine cubbies, liquor cabinet, stemware rack, floating shelves, coffee station, air fryer shelf, peninsula seating, hood shroud, glass fronts and LED channels

## Open questions for the owner

1. **Spindle:** is it the ER-16 kit (collets 1/8, 1/4 and 3/8 in, no 8 mm)? Which 8 mm ER-16 collet did you get?
2. **Tiling:** registration pins in the spoilboard, or a fence and a stop?
3. **Labels:** what label printer or sticker size?
4. **Remnants:** the smallest offcut worth keeping?
5. The five open questions from the stock work, at the end of this page.

---

# Built so far

What was built after 2026-12-03, in order. It covers the shop's own goals; upstream's plans are not here.

## 1. Corners

| Step | What you get | Status |
|---|---|---|
| Blind corner base | A wide base that runs into the corner: one door hinged away from the corner, a fixed panel beside it, a stile behind the panel. A preset, three fields, and a warning when a cabinet stands in front of another's door. | Built |
| Corner filler strip | Placing a cabinet around the corner can add the strip that covers the gap, as a part in the cut list. | Built |
| Dead corner | Both rows stop at the corner; two filler strips joined at a right angle close the empty square. Where it goes has **Closing a dead corner, right** and **left**. | Built |
| Sources | Maker and trade documents for the sizes above, in `docs/research/blind-corner-sources.md`. The 3 in filler and the 8 in panel have a maker's figure; the blind width rule, the 4 in stile and the box width are starting values. No frameless maker's guide could be read. | Done |
| Door hinged from the blind panel | What the makers do (KraftMaid, Decor), on a blind corner hinge. Not built: Blum's conditions for that hinge were not found. Today the door hinges on the cabinet's side and opens away from the corner. | Needs Blum's sheet |

## 2. Stock and project defaults

The shop now buys 3/4 in sheets laminated on both sides and plain 3/4 in Baltic birch, faces edges with laminate (about 0.9 mm, to be measured), and builds every row on a ladder base with no toe kicks.

| Step | What you get | Status |
|---|---|---|
| Project stock list | Name each carcass sheet you buy, with its caliper thickness, in Project setup. | Built |
| Stock per cabinet | **4 · Materials > Sheet** picks the cabinet's sheet: its thickness, and its plywood named for it in the cut list. | Built |
| Laminate facing | Project setup's **Edges > Laminate facing**, at your measured thickness: new cabinets band their edges with it, and the base frame's front can be faced. | Built |
| No toe kicks, project-wide | Project setup's **Base > Ladder base, no toe kicks**: every starting cabinet comes without a kick. | Built |
| The project check | Rows and base frames lists the cabinets that differ from the project, with a one-click fix where there is only one right answer. | Built |
| A wide shelf | A Check row past 36 in. Trade opinion only; the standard's table could not be read. | Built |
| Shelf slots | **Shelf type > Slots**: dados open at the front, stopped at the back, a row up each side; loose shelves slide into any one. The spacing is a starting value. | Built |
| Doors from another sheet than the box | **4 · Materials > Doors** and **Fronts sheet**: laminated doors on a plain birch box. The door's thickness, its hinge cup, how far it stands out; the box is untouched. | Built |
| No grain on a sheet | Project setup's **No grain** box beside a carcass sheet: a laminate's parts may turn 90 degrees on it, so fewer sheets. Plain birch keeps its grain. | Built |
| Laminate on an outside face | **Laminated by hand** on a side: the typed width is the finished width, so the box is narrower by the laminate. Not in the shopping list yet. | Built |
| Stock per part | One face of a cabinet (a side, a shelf) from a sheet of another thickness. Changes every joint that part touches. | Last |

## 2a. Heights, set once

| Step | What you get | Status |
|---|---|---|
| Project heights | The ceiling, the gap below it, the counter, the countertop, the ladder and where the uppers start, in Project setup; base boxes, uppers and pantries start at what follows. | Built |
| The room at those heights | New runs start at them; **Set runs to the project's heights**; cabinets above the upper top are listed. | Built |
| Sources for the starting values | The 3 cm slab, the 2x4's 3 1/2 in, 18 in over the counter, the gap to the ceiling: `docs/research/kitchen-heights-sources.md`. | Done; still starting values |
| A real folder in the desktop app | The owner agreed to the `fs:allow-mkdir` permission; it needs a desktop build to confirm. | Next |

## 2c. The corner suite and the feature pieces

Nothing here is built until its numbers are quoted from a maker's own sheet. What was read and what the owner needs to look up is in `docs/research/corner-suite-sources.md`, `blum-blind-corner-hinge.md`, `lazy-susan-sources.md`, `floating-shelf-sources.md`, `bottle-and-stemware-sources.md` and `feature-pieces-sources.md`.

| Piece | Waiting on |
|---|---|
| Blind corner door hinged from the blind panel | Blum's blind corner hinge: the panel's least width, the overlay, the plate (catalogue pages 96 and 144) |
| Corner base with a lazy susan | Rev-A-Shelf's own minimum cabinet for each shelf size; Blum's bi-fold hinge sheet |
| Diagonal corner, corner drawers, blind corner pull-outs | Each maker's planning sheet |
| Wine cubbies, a tall liquor cabinet, a stemware rack | Bottle and glass sizes from makers; a rack maker's cell and rail spacing |
| Floating shelves | A bracket maker's rod, hole, least shelf thickness and load |
| A coffee station; a hidden air fryer shelf | The appliances' model numbers. An air fryer must be pulled clear of the cabinet to run: makers ask for 5 to 6 in on all sides and above (`appliance-clearance-sources.md`). Blum prints 100 lb for TANDEM; the 563H's own shelf rating was not found (`appliance-pullout-runner-sources.md`). Lift-up doors are the best sourced; their boring diagrams were not readable (`station-door-hardware-sources.md`). |
| Seating at the peninsula | The slab maker's answer for a 12 in deep bar cabinet: MSI's overhang table covers 24 in cabinets only. A 36 in counter wants 15 in of knee space, 24 in a seat (`peninsula-seating-hood-bench-sources.md`). |
| A range hood shroud | The hood. Makers differ: 20 to 36 in over the cooktop. The liner's cut-out and clearance to wood were not found (same file). |
| Glass fronts, light channels, finger pulls, fluting, drawer pegs | The glass rabbet, the groove for an LED profile, the bit's stock thickness, the peg spacing (`inserts-glass-led-fluting-sources.md`). |
| A bench base | Seat 18 in high and 18 in deep, from one trade article; the table height was not found (`peninsula-seating-hood-bench-sources.md`). |
| Drawer inserts, tray dividers, curved end shelves, a finished back for the peninsula, an appliance garage, a spice pull-out | Not started. |

## 2b. The hardware on hand

Ordered in December 2026: 70 Blum 71B3550 hinges and 70 173L8100 plates, 18 pairs of TANDEM 563H5330B 21 in runners, 18 T51.1901 locking devices each hand, and one Rev-A-Shelf 4VLWCSC-1550DM-1 waste pull-out.

| Step | What you get | Status |
|---|---|---|
| The planner's hardware is the order's | In an inch document every door takes 71B3550 hinges on 173L8100 plates, bored for them, and every drawer on a 23 1/4 in deep base takes the 21 in 563H5330B with T51.1901 devices. Checked by running the planner on the starting cabinets. | Already so |
| The ordered runner, not the longest that fits | Project setup's **Apply** starts new inch cabinets on the 21 in runner; a drawer cabinet too shallow for it is refused. A cabinet already made keeps its own. | Built |
| What the kitchen needs against what was ordered | The shopping list has the order on hand and says what is short. | Built |
| The bought waste pull-out | **Trash pull-out · slim, Rev-A-Shelf 4WCSC**: a plain 13 3/4 x 24 in box with one front on the unit's own brackets, refused under 12 x 22 1/8 x 23 5/8 in inside. The ordered 4VLWCSC stays under Pull-out (11 3/4 in inside). Retailers' figures (`docs/research/hardware-sources.md`): measure the unit before cutting. | Built |

## 2d. Sinks and mixed cabinets

| Step | What you get | Status |
|---|---|---|
| Farmhouse sink base | **Farmhouse sink base · apron shows**: three Kohler Whitehaven sinks, or another's five sizes typed; rails on posts carry it, doors clear the apron, and the sink is drawn in place. Sources in `docs/research/sink-base-sources.md`. No maker's frameless instructions were found. | Built |
| Sections | One cabinet split bottom to top: pull-out trays with no faces, shelves or drawers, each with its own door, a shared one or none. | Built |
| Stacked boxes | A cabinet in sections built as one box a section, stacked: shorter sides and backs for a cabinet taller than the sheet or the bed. A shared door covers a seam. No fastener between boxes is named: no maker's instructions were found. | Built |
| Pull-out pantry | A tall cabinet to start from: trays below, shelves over them. Sources in `docs/research/pullout-pantry-sources.md`; Blum has no rule for a TANDEM box with no front, so cut one tray first. | Built |
| The countertop's cut-out at a farmhouse sink | The top is drawn open over the bowl; its area for an estimate stays whole. For the eye: the stone is cut to the sink itself. | Built |
| Fridge side panels and fillers (for other shops) | The side panels and the fillers beside a refrigerator in a run, so a fridge can be finished at its sides. The owner is not sure he will build fridge fillers; it is for other shops. | Not started |

## 3. Layout helpers

| Step | What you get | Status |
|---|---|---|
| Fill leftover space | In **Rows and base frames**, a row that stops short of its run's end offers what fits: a filler or scribe filler cut to the gap, a wider cabinet, an end panel, or a new cabinet. Nothing the planner refuses is offered. | Built |
| Corners in the room check | **Pack run** starts past another run's corner cabinet and never moves a corner cabinet out of its corner; leftover space says where it is. | Built |
| A cabinet generated beside a placed one | The room reads which way a cabinet faces from its parts, so one made "Right of" a placed cabinet is on its run, and Place keeps its doors to the room. | Built |
| A peninsula, back to back | **Invisible** in the painter: a run on each face, each its own depth, one top. A cabinet deeper than its run stands with its fronts in line and its box past the line, to fill the corner from the bar side. | Built |
| Sketch the room | The painter draws the walls as flat marks (a wall solid, a half wall dotted, an invisible wall dashed) with a plan in the panel; it says whether the walls close and flags opposite walls that disagree; **Change wall** types a length. **Raise the walls** makes them solid. Rooms saved before are raised. | Built |
| One wall painter, straight | **1 · Room** has one row: Wall, Half wall, Invisible, Walkway, Door, Window. The kind changes as you go without lifting the pen; a door in line with a wall is a hole in that wall. Walls keep to the axes, 45 degrees or square to the last; rings mark the ends and catch the cursor within 4 in. Alt draws at any angle. | Built |
| Pick a wall to change its length | **Pick**, at the end of the painter row: hover a wall, half wall or invisible wall to see its length, click it, type the new length and press Enter (one undo step, as the panel's Length field). Esc clears. | Built |
| Runs along a wall | **Fill wall 2 with a run** (under **Wall to fill**) puts a run along a whole wall, half wall or invisible wall, stopping at doors, windows (uppers) and other runs at corners. | Built |
| Countertops on the cabinets, and their area | A top follows the cabinets placed under it (a run with none keeps its drawn size); **5 · Countertops** gives a rough area in sq ft or m² (a corner counted once, cut-outs not deducted). | Built |
| Add a cabinet to a run | A cabinet built anywhere gets **Add … to run A**: the first free space that fits, back on the wall, labelled. | Built |
| Uppers over a row, base under one | Select a row of base cabinets: **Uppers over it** makes one upper per cabinet, the same widths, at the project's upper bottom and height (a pantry is left out, a narrow base shares one); **Base under it** is the mirror. The room then offers **Make run B for them** for the cabinets on no run. The cabinet side cannot see windows: the room check flags an upper in one after. | Built |
| Design tips | A **Tips** switch in the Room panel (off to start) adds up to six one-line notes after the findings: a gap at a wall, an empty corner, an aisle or walkway, the countertop beside a sink, range or refrigerator, a dishwasher's place. Each says who says so, with its quote, under **Why?**. See [DESIGN-TIPS.md](DESIGN-TIPS.md). | Built |

## 4. What a job saves

| Step | What you get | Status |
|---|---|---|
| Short names, one folder | `Kitchen 2026-12-03/CNC/05 Cabinet plywood - 4 x 4 sheet, 3-4 - 1 of 2.c2d`, the run sheet at the top. One pick of where to put it in Chrome and Edge; one .zip elsewhere. The desktop app needs one more permission for a real folder. | Built |
| Install plan per wall | **File > Export > Build plans (PDF)…**: a page per wall, an elevation as you face it, each cabinet by its label, running dimensions from the wall's left end, heights from the floor, and a table. | Built |
| Assembly sheet per cabinet | A page per cabinet: a lettered front view, the parts with cut sizes, the hardware, the planner's own hand steps, the diagonal to check across the back. No assembly order: no source was read for one. | Built |

## 5. Review by a chat agent

| Step | What you get | Status |
|---|---|---|
| Review file | **Export for review** saves one file with everything a reviewer needs: the room, every cabinet's settings and place, its doors and hinge sides, the hardware, the stock, the nesting, and what the fit check already found. It starts with a note telling the agent what to look for. **File > Export > Review file (.zip)…** | Built |
| Independent checker | `scripts/review-check.mjs` reads that file and recomputes the basics on its own (widths against runs, overlaps, hinge sides against walls and corners, heights along a run, thicknesses against the stock list, cabinets against the project's settings). It is in the .zip. | Built |
| Guide | `docs/REVIEW.md`: the file's layout, what the fit check covers, and what a reviewer should question beyond it. | Built |

## 5a. Fit report and assembly guide

The plan, step by step, is [ASSEMBLY-GUIDE-PLAN.md](ASSEMBLY-GUIDE-PLAN.md). Nothing here changes a part or a file: it reads the planner's own shapes.

| Step | What you get | Status |
|---|---|---|
| Joints measured | Every joint of a cabinet measured from its parts: the dado's width and depth, how far the tongue goes in, the gap each side and at the bottom, against the cabinet's settings. Two parts in each other, or a part that cannot be put in, is an error. See [FIT-REPORT.md](FIT-REPORT.md). | Built |
| The report in the job | **Build plans** saves the fit report for the whole kitchen as text and as a table; the review file holds it. | Next |
| Holes against their mates | Hinge cups against plates, runner screws against drawers, pins under shelves, and the left side against the right. | Next |
| A clearance for each kind of joint | Dados, back grooves and drawer bottoms each get their own, set from the joint ladders and kept for the shop; the report notes a joint outside the shop's own range. Starting values and their sources: `docs/research/dado-clearance-sources.md`. | Next |
| One name for every part | Run, cabinet, group and part in one short name (`A2-D1-L`), the same on the cut list, the sheets, the files and the steps, written at the top front corner of the face that is up on the machine. | Next |
| Assembly tab | A cabinet's groups (Box, Drawer 1, Doors) pulled apart, with Measurements, Assemble, and each joint drawn to scale with its numbers. | Next |
| Steps | One part a step: the box from a side laid down, each drawer box, runners, drawers in, doors on. The stages are Blum's and the trade's (`docs/research/assembly-order-sources.md`); the order of the parts is worked out from their shapes. | Next |
| A cabinet changed by hand | A cabinet whose parts no longer match its settings is found and said. | Next |

## 6. Screens

From a read of every panel against the owner's rule (the control and the answer first, a few words, reasons folded, one button for a fix).

| Step | What you get | Status |
|---|---|---|
| Reasons under Why? | A panel note can fold its reasons. The cabinet panel's help is one short sentence each; Edge banding went from 1,986 characters on screen to 242. | Built |
| Short summaries | A closed group shows at most three items. | Built |
| A button on the blind corner warning | **Make Base 1 blind right**, in place of a paragraph saying what to set. | Built |
| Buttons on the room's findings | **Place it**, **Change run A**, **Close gaps in run A** (was Pack run A), and "at the walkway" when it is one. | Built |
| Lengths as the document writes them | The corner warnings and the space left on a run. The row checks from the planner (a countertop height) and a few notes still write decimal inches. | Partly built |
| One next step | The Cabinet panel's status names the next step; a start card on an empty model lists the five. | Built |
| One word for one thing | "Run" (the room's strip) and "row" (cabinets that touch); "Place" is a select in one panel and a tool in the other. | Next |
| The room panel and CNC setup, folded the same way | Their notes still show in full. | Next |

## 7. Tidy-up

Last, because it touches the files everything above edits: split the largest files (`cabinet.js`, the two plugins' `main.js`, `App.tsx`) along the seams they already have, move the shop's docs under one heading in `docs/`, and remove what is no longer used. No behaviour changes; the tests are the proof.

## Open questions from the stock work

1. **Facing.** Does the 0.9 mm laminate go on plywood edges only (what edge banding models), or over whole faces of the assembled cabinet as well?
2. **A side you laminate yourself.** Before cutting (the sheet is laminated, then routed) or after assembly?
3. **Mixing in one box.** Will one cabinet ever have laminated sides with plain birch shelves and rails? That is the "stock per part" step, and it decides how soon it is needed.
4. **Thicknesses.** The caliper thickness of the laminated sheet and of the laminate, when measured.
5. **Blind corner door.** Hinged on the cabinet's side with ordinary hinges (built), or from the blind panel on Blum's blind corner hinge as the makers do (needs Blum's installation sheet for 79T9590B)?

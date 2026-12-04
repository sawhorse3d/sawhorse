# Roadmap: corners, stock, plans and review

What is being built on this fork after 2026-12-03, in order, and how each step is kept safe. It covers the shop's own goals; upstream's plans are not here.

## The rules every step keeps

- **Nothing changes for a cabinet that does not use the new feature.** Its parts, cuts and files are the same as before, and a test says so.
- **Fail closed.** What cannot be built is refused with one line saying what to change. Nothing is cut from a guess.
- **Every number has a source or is labelled a starting value.** Sources are quoted in `docs/research/`.
- **Math is checked twice.** The builder's tests, then an independent check of the same numbers.
- **Short screens.** A label of a few words, the answer first, reasons folded away.

## 1. Corners

| Step | What you get | Status |
|---|---|---|
| Blind corner base | A wide base that runs into the corner: one door hinged away from the corner, a fixed panel beside it, a stile behind the panel. A preset, three fields, and a warning when a cabinet stands in front of another's door. | Built |
| Corner filler strip | Placing a cabinet around the corner can add the strip that covers the gap, as a part in the cut list. | Built |
| Dead corner | Both rows stop at the corner; two filler strips joined at a right angle close the empty square. Place has **Dead corner, right** and **left**. | Built |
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
| Doors from another sheet than the box | **4 · Materials > Doors** and **Fronts sheet**: laminated doors on a plain birch box. The door's thickness, its hinge cup, how far it stands out; the box is untouched. | Built |
| Laminate on an outside face | **Laminated by hand** on a side: the typed width is the finished width, so the box is narrower by the laminate. Not in the shopping list yet. | Built |
| Stock per part | One face of a cabinet (a side, a shelf) from a sheet of another thickness. Changes every joint that part touches. | Last |

## 2a. Heights, set once

| Step | What you get | Status |
|---|---|---|
| Project heights | The ceiling, the gap below it, the counter, the countertop, the ladder and where the uppers start, in Project setup; base boxes, uppers and pantries start at what follows. | Built |
| The room at those heights | New runs start at them; **Set runs to the project's heights**; cabinets above the upper bound are listed. | Built |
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
| The bought waste pull-out | **Trash pull-out · Rev-A-Shelf 50 qt kit**: a plain box with one front on the unit's own brackets. Refused under 11 3/4 in inside, a retailer's frameless figure (`docs/research/hardware-sources.md`); another lists 11 1/2. Measure the unit before cutting. | Built |

## 2d. Sinks and mixed cabinets

| Step | What you get | Status |
|---|---|---|
| Farmhouse sink base | **Farmhouse sink base · apron shows**: three Kohler Whitehaven sinks, or another's five sizes typed; rails on posts carry it, doors clear the apron, and the sink is drawn in place. Sources in `docs/research/sink-base-sources.md`. No maker's frameless instructions were found. | Built |
| Sections | One cabinet split bottom to top: pull-out trays with no faces, shelves or drawers, each with its own door, a shared one or none. | Built |
| Pull-out pantry | A tall cabinet to start from: trays below, shelves over them. Sources in `docs/research/pullout-pantry-sources.md`; Blum has no rule for a TANDEM box with no front, so cut one tray first. | Built |
| The countertop's cut-out at a farmhouse sink | The top is drawn open over the bowl; its area for an estimate stays whole. For the eye: the stone is cut to the sink itself. | Built |

## 3. Layout helpers

| Step | What you get | Status |
|---|---|---|
| Fill leftover space | In **Rows and base frames**, a row that stops short of its run's end offers what fits: a filler or scribe filler cut to the gap, a wider cabinet, an end panel, or a new cabinet. Nothing the planner refuses is offered. | Built |
| Corners in the room check | **Pack run** starts past another run's corner cabinet and never moves a corner cabinet out of its corner; leftover space says where it is. | Built |
| A cabinet generated beside a placed one | The room reads which way a cabinet faces from its parts, so one made "Right of" a placed cabinet is on its run, and Place keeps its doors to the room. | Built |
| A peninsula, back to back | **Draw an invisible wall**: a run on each face, each its own depth, one top. A cabinet deeper than its run stands with its fronts in line and its box past the line, to fill the corner from the bar side. | Built |
| Sketch the room | **Sketch the room** draws the walls as flat marks (a wall solid, a half wall dotted, an invisible wall dashed) with a plan in the panel; it says whether the walls close and flags opposite walls that disagree; **Change wall** types a length. **Raise the walls** makes them solid. Rooms saved before are raised. | Built |
| Runs along a wall | **Run along it** puts a run along a whole wall, half wall or invisible wall, stopping at doors, windows (uppers) and other runs at corners. | Built |
| Countertops on the cabinets, and their area | A top follows the cabinets placed under it (a run with none keeps its drawn size); **5 · Countertops** gives a rough area in sq ft or m² (a corner counted once, cut-outs not deducted). | Built |
| Add a cabinet to a run | A cabinet built anywhere gets **Add … to run A**: the first free space that fits, back on the wall, labelled. | Built |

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

## Open questions for the owner

1. **Facing.** Does the 0.9 mm laminate go on plywood edges only (what edge banding models), or over whole faces of the assembled cabinet as well?
2. **A side you laminate yourself.** Before cutting (the sheet is laminated, then routed) or after assembly?
3. **Mixing in one box.** Will one cabinet ever have laminated sides with plain birch shelves and rails? That is the "stock per part" step, and it decides how soon it is needed.
4. **Thicknesses.** The caliper thickness of the laminated sheet and of the laminate, when measured.
5. **Blind corner door.** Hinged on the cabinet's side with ordinary hinges (built), or from the blind panel on Blum's blind corner hinge as the makers do (needs Blum's installation sheet for 79T9590B)?

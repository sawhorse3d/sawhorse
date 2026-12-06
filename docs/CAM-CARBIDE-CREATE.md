# Carbide Create: cutting Sawhorse's CNC files

This guide takes the DXF files that **CNC files** saves ([CNC cabinets](CNC-CABINETS.md#save-the-cnc-files)) through Carbide Create and Carbide Motion to a Shapeoko. It is written for Carbide Create V7 and later (Core or Pro), on a Mac or on Windows. Read [Set up the CAM job](CNC-CABINETS.md#set-up-the-cam-job) first: it says what each layer is, where Z is zeroed, which face is up and why some dados run past their part's edge. This guide says where those things are done in Carbide Create.

**Where every statement comes from.** Every program behaviour, menu name, build number and limit below comes from [the research report](research/cam-programs-sources.md) (2026-11-14), at the confidence it gives. The report's section is given in brackets, as (§ 1b).
- A statement with no mark comes from Carbide's own guides, product pages or blog.
- **Check on your screen** marks a statement that comes only from a Carbide staff member's post or personal docs, a line in Carbide's changelog, or a user forum. It says what to look for before you trust it.
- **Not known** marks something the report looked for and did not find. It does not mean Carbide Create cannot do it.
- Statements about Sawhorse's files come from its code (`src/nesting/dxf.ts`, `src/nesting/machine.ts`) and its tests.

This guide gives no feeds, speeds or depths per pass. Those are in **CNC setup** > **Feeds** ([Feeds, speeds and your bits](CNC-CABINETS.md#feeds-speeds-and-your-bits)).

A wrong click in a CAM program can ruin a sheet. Before the first full sheet, toolpath and cut one small part from an offcut ([Cut one small part first](CNC-CABINETS.md#7-cut-one-small-part-first)).

**Contents**
1. [The builds you need](#the-builds-you-need)
2. [Core or Pro](#core-or-pro)
3. [Templates and layer names: the safety rule](#templates-and-layer-names-the-safety-rule)
4. [Make the template once](#make-the-template-once)
5. [Each sheet](#each-sheet)
6. [Check the file before you cut](#check-the-file-before-you-cut)
7. [Hold the parts down](#hold-the-parts-down)
8. [Holes and pockets](#holes-and-pockets)
9. [FLIP_ layers: cuts in the other face](#flip_-layers-cuts-in-the-other-face)
10. [Save the G-code](#save-the-g-code)
11. [The LABELS layer](#the-labels-layer)
12. [Comparison fixtures: Carbide's G-code for a test DXF](#comparison-fixtures-carbides-g-code-for-a-test-dxf)

## The builds you need

On 2026-11-14 the current builds were Carbide Create 876 (stable, 2026-10-12) and 881 (beta), and Carbide Motion 667 (stable, 2026-08-01) and 704 (beta) (Versions in scope). The download page is titled "Download Carbide Create V8".

| What this guide uses | Needs | Source |
|---|---|---|
| Toolpaths linked to a layer, recalculated when the layer's contents change, with depths that can be expressions in the stock thickness `t` | Carbide Create V7 or later, Core or Pro | Carbide's V7 blog (§ 0.2, § 3) |
| DXF layers kept as layers of the same name: the import option **Insert layers from File** | Carbide Create build 839 or later | Carbide staff posts, Feb and Jun 2026 (§ 0.2, § 1b). **Check on your screen.** Before build 839, Carbide Create put the whole DXF on one layer, and no template can work. |
| The **Cutout** toolpath with a **Breakthrough** value | Build 843 or later; build 855 fixed its start-depth and breakthrough fields | Changelog (§ 4). **Check on your screen.** Build 855's note says "Existing files may need the values reset": a template made before 855 needs those two values typed again. |
| Saving the G-code to a file from Carbide Motion | Carbide Motion 565 or later | Carbide Motion product page and the V7 blog (§ 8b) |
| **Send to Carbide Motion** | Carbide Create beta build 878 or later and Carbide Motion 702 or later | Changelog (§ 3). On 2026-11-14 both were beta builds only: stable Carbide Motion 667 is older than 702. This guide does not need it. |

So the stable builds of 2026-11-14, Carbide Create 876 and Carbide Motion 667, have everything this guide uses.

## Core or Pro

Sawhorse's files work in Core: "SVG and DXF import" is in both (§ 1b). These differences matter for cutting them:

| Feature | Core | Pro | Source |
|---|---|---|---|
| DXF import | yes | yes | Carbide's Core vs Pro page |
| Toolpaths linked to layers | yes | yes | V7 blog |
| Ramped entry for contours and pockets | no | yes | Core vs Pro page |
| Climb or conventional for contours | no | yes | A Carbide staff member's own docs. **Check on your screen.** |
| Climb or conventional for pockets | no | yes, from build 859 | Changelog. **Check on your screen.** |
| Stock to Leave | no | yes | A Carbide staff member's own docs. **Check on your screen.** |
| Offset or raster pocket type | no | yes | The same docs. **Check on your screen.** |
| Save standard G-code from Carbide Create | no: Core keeps the G-code in the `.c2d` file for Carbide Motion | yes | Core vs Pro page, Pro page (§ 8b) |
| Nesting | no | yes, "a work in progress" (build 840) | Changelog (§ 10). Sawhorse nests the parts already: you do not need it. |

A forum thread adds that Core has no climb or conventional setting at all (§ 4; the report saw it in search results only). **Check on your screen.**

## Skip the setup: Carbide Create files

**Nesting > Carbide Create files** saves each router sheet as a `.c2d` with every toolpath already set up, and a **run sheet** to follow at the machine. You open the file, watch the simulation, save it there (that makes its G-code) and cut. The template, the import and the per-layer setup below are for a DXF; with these files there is nothing to build.

What is in each file:

- **The sheet.** Job Setup has the sheet's size and the stock's thickness, zero at the lower-left corner and the top. Measure the sheet first: every depth is a number worked out from that thickness, so if yours differs, set the stock's thickness in Sawhorse and save the files again.
- **The shapes.** Exactly the sheet's DXF, read back from the text that passed the [last check](CNC-CABINETS.md#save-the-cnc-files): the two cannot differ. The part labels are not in the file (Carbide Create keeps text as outlines Sawhorse cannot draw); the run sheet has a map of the sheet with each part's tag.
- **A toolpath for every cut layer**, in the job sheet's cut order, named for what it does: `1. Holes 5 mm - pocket 13 mm deep`, `4. Dados and grooves - pocket 6.35 mm deep`, `6. Score the outlines - outside, 1.59 mm deep`. The layer names are the DXF's; the toolpath's name is what to read.

| Layer | Toolpath | Depth |
| --- | --- | --- |
| `DRILL_…` | Pocket, with an end mill smaller than the hole. Drilling only when the bit is the hole's own size | The depth in the name, or through |
| `POCKET_…` | Pocket, no Stock to Leave, stepover half the bit | The depth in the name |
| `NOTCH_THRU` | Pocket | Through |
| `SCORE_…` | Contour, Outside / Right | The depth in the name |
| `CUTOUT_THRU` | Contour, Inside / Left: the opening comes out the size drawn | Through |
| `PROFILE_THRU` | Cutout, last | Through |

- **Through** is the thickness plus **Cut through by** in the [check settings](#check-the-file-before-you-cut) (0.5 mm to start).
- **The bits** are CNC setup's, by name, each with a tool number: its place in CNC setup's tool list, the same on every sheet. They are not Carbide 3D catalogue bits, so Carbide Create shows them as generic end mills of that diameter. Feed, RPM and depth per pass are the job sheet's starting points; the plunge rate is the lesser of the ramp feed and a fifth of the feed (Carbide Create's own ratio for its 1/4 in end mill). They are not tested on your machine: watch the first cuts.
- **The groups** in the toolpath list are one per bit, in order: `1 - 1/8 in end mill`, `2 - CHANGE BIT - 1/4 in down-cut`.
- **The outline.** With [Finish on the saw](CNC-CABINETS.md#finish-on-the-saw) the `PROFILE_THRU` toolpath is in the file switched off, in a last group `SWITCHED OFF - finish on the saw instead`: stop after the score. Without it the outline is on and last, for parts held by tape, screws or vacuum. Parts held by tabs or a skin are refused: Sawhorse does not draw tabs, and does not know how thick your skin is.

**Nothing is saved unless every sheet is complete.** A sheet is refused, with the layer and the reason, when a layer has no bit, the bit does not fit, the feeds could not be worked out or carry a "stop" (an up-cut bit on a laminate face, flutes shorter than the hole), or the part has cuts in its other face (`FLIP_`: use the DXF). Each file is then read by the same check as [Check the file before you cut](#check-the-file-before-you-cut), and one problem stops the save.

**The run sheet** (`<model> run sheet <date>.txt`) has a page per sheet: what to check before cutting, the toolpaths in the file's order under each bit with its dial, RPM and feeds, where to stop, a map of the sheet from above with each part's tag, and the parts to label as they come off, front row first. Its last page lists every part by cabinet with the sheet it comes from.

**What was checked in Carbide Create.** On 2026-11-25 a file with these contents (every item written from scratch, by a script using real SQLite) was opened in build 876 by the shop it was written for: it opened, the named groups, the plain-word names, a switched-off toolpath and bits from outside Carbide 3D's catalogue all showed, and they were still there after a save. Offset Direction (1 for Outside / Right, -1 for Inside / Left) was read from that save. Not checked there yet: a file from the app's own file writer (real SQLite reads its files and finds no fault, in the tests), a sheet that is not 48 x 48 in, and a Drilling toolpath written by Sawhorse.

## Templates and layer names: the safety rule

**CNC tool labels:** CNC files now append the assigned cutter's name and diameter to each cutting layer. For example, `DRILL_D4.76MM_THRU__POCKET_WITH_MY_1_8_INCH_END_MILL_D3P175MM` still requests a 4.76 mm through-hole, pocketed with the named 3.175 mm end mill. The tables below show the operation prefixes; select the complete imported names when making toolpaths or templates. `TOOL_UNSET` and `OWNERSHIP_UNCONFIRMED` need attention in **CNC setup** before CAM. A change of cutter name, diameter or ownership confirmation changes the complete layer name. For existing exact-name templates, turn off **CNC setup > Files and labels > Tool details in CNC layer names**. Combined DXF and R12 exports retain their original names.

Sawhorse puts the depth of every pocket and hole in its layer's name: `POCKET_6.35MM` is a pocket 6.35 mm deep, `DRILL_D5MM_10MM` a 5 mm hole 10 mm deep. A template's toolpath is linked to one layer name, so a template knows only the layers it was built with.

A new layer name appears whenever a depth or a hole size changes:
- **A metric document.** Its dados and grooves are 6 and 8 mm deep (`POCKET_6MM`, `POCKET_8MM`), not 1/4 and 5/16 in (`POCKET_6.35MM`, `POCKET_7.94MM`), and its pull holes are 5 mm (`DRILL_D5MM_THRU`), not 3/16 in (`DRILL_D4.76MM_THRU`).
- **A new joint depth:** **5 · Construction** > **Dado depth** or **Groove depth**, or a base frame's **Dado depth**.
- **A new drawer-box stock.** A drawer bottom's groove is half the box's thickness deep, and at most 1/4 in. Boxes of 15/32 in plywood give `POCKET_5.95MM`; boxes of 1/2 in give `POCKET_6.35MM`.
- **A new pull hole:** **3 · Fronts and pulls** > **Pull hole**.
- **A cut in a part's other face:** `FLIP_` in front of the name ([below](#flip_-layers-cuts-in-the-other-face)).

No template toolpath picks up a new name. That is on purpose: a depth meant for another layer is never applied to it without you seeing it. The price is one check after every import:

**After every import, every layer except `STOCK` and `LABELS` must have a toolpath.** A layer with shapes and no toolpath is a cut that will not be made. Make its toolpath, at the depth in its name, before you save the G-code.

Two more things the names do not tell you:
- **The sheet's thickness is in no name.** The through cuts (`PROFILE_THRU`, `CUTOUT_THRU`, the `_THRU` holes) take their depth from the job's stock thickness. Type each sheet's measured thickness in its job.
- **One name can need two bits.** A name gives the depth, not the width. In a metric document the dados (18.2 mm wide) and the drawer bottoms' grooves (6.2 mm wide) are both on `POCKET_6MM`, in different files. A bit wider than a groove cannot cut it: check that every shape on the layer gets a path.

**The layers the starting cabinets produce.** Each **Start from** cabinet, with a new cabinet's settings, through **Use 4 × 4 plywood**, **CNC spacing**, **Track saw what won't fit** and **CNC files**:

| Layer | What is on it | Inch document | Metric document | Starting cabinets that have it |
|---|---|---|---|---|
| `PROFILE_THRU` | Part outlines | yes | yes | all |
| `CUTOUT_THRU` | Openings through a part | yes | yes | Trash pull-out |
| `NOTCH_THRU` | Outline notches, only with **Finish on the saw** | yes | yes | those with notched parts |
| `SCORE_1.59MM` (`SCORE_1.5MM` in a metric document) | Each part's outer rectangle, only with **Finish on the saw** | yes | yes | all |
| `POCKET_6.35MM` | Dados | yes | | all but the Tall pantry |
| `POCKET_7.94MM` | The back's groove | yes | | all |
| `POCKET_5.95MM` | Drawer bottoms' grooves | yes | | Drawer base, Base · drawer over 2 doors, Trash pull-out |
| `POCKET_6MM` | Dados and drawer bottoms' grooves | | yes | all but the Tall pantry |
| `POCKET_8MM` | The back's groove | | yes | all |
| `DRILL_D35MM_13MM` | Hinge cups | yes | yes | Base · door and shelf, Sink base, Base · drawer over 2 doors, Wall cabinet |
| `DRILL_D5MM_11.5MM` | Hinge-plate holes | yes | yes | the same four |
| `DRILL_D5MM_13MM` | Runner screw holes | yes | yes | Drawer base, Base · drawer over 2 doors, Trash pull-out |
| `DRILL_D6MM_10MM` | Drawer backs' rear hook holes | yes | yes | the same three |
| `DRILL_D5MM_10MM` | Shelf-pin holes | yes | yes | Base · door and shelf, Base · drawer over 2 doors, Wall cabinet, Open shelves |
| `DRILL_D4.76MM_THRU` | Pull holes, 3/16 in | yes | | every cabinet with doors or drawers, not the Tall pantry |
| `DRILL_D5MM_THRU` | Pull holes, 5 mm | | yes | the same |
| `STOCK`, `LABELS` | The sheet and its trim line; the tags | yes | yes | all: no toolpath |

So an inch template needs 11 toolpaths, a metric template 10. No starting cabinet has a `FLIP_` layer. The Tall pantry's router sheets have only outlines and the back's groove: its sides, door and back go to the track saw. Sawhorse's test `src/nesting/cam-layers.wasm.test.ts` makes these files and fails when a name changes, so this table is updated with the code. A base frame, a cabinet with other settings, or a mix of cabinets can add names. The table is a starting point, not a promise: the check above is the rule.

**Use the files CNC files saves.** The Nesting section's **DXF** and **DXF R12** buttons write every sheet into one file, with the outlines on a layer per sheet (`SHEET-01`), and **DXF R12** writes the point in a name as a P (`POCKET_6P35MM`). A template built from **CNC files** does not match those names.

## Make the template once

The template is a `.c2d` file with the stock set to your sheet and one toolpath linked to each layer. You open it for every sheet, so its toolpaths are made once. Carbide's V7 blog describes this use: "make template files that contain known-good machining processes where you only have to add vectors to the correct layer" (§ 3).

Do not write a `.c2d` any other way than saving it in Carbide Create: its format is not published and has changed in V7 and V8 (§ 7). Sawhorse only reads one, to [check it before you cut](#check-the-file-before-you-cut).

1. **Start a new design** in Carbide Create.
2. **Set up the stock.** Type the sheet's width and height (1219.2 x 1219.2 mm for a 48 x 48 in sheet, 1220 x 1220 mm for a metric document's), and its measured thickness. Work in millimetres, as the files are. **Not known:** Carbide's job setup lesson is a video and its text lists no fields (§ 2). Check on your screen for the units, the size, the thickness, where the origin is (Sawhorse's files put the sheet's lower-left corner at 0,0) and where Z zero is. A forum thread mentions a top or bottom "zero height" setting, and users disagree on whether it changes the depths (§ 2). Sawhorse's depths are measured down from the top of the sheet, so choose the top.
3. **Import one of your CNC files** with the import option **Insert layers from File** (build 839 or later). Pick a file with as many of the layers you cut as you can: each layer of the file becomes a layer of that name (§ 1b). **Check on your screen:** the option is described in a staff post, not in Carbide's guides. Read every layer name in the list against the file's: the dot in `POCKET_6.35MM` must still be there. The report found nothing on whether names with a dot survive import (§ 1a).
4. **Add the layers the file did not have** (a Drawer base's file has no hinge cups): import another file the same way, or type the name exactly as in the [layer table](#templates-and-layer-names-the-safety-rule), capitals, underscores and dot included.
5. **Make one toolpath per layer, linked to the layer, not to the shapes you selected.** **Not known:** where the link is set in the toolpath's form; the V7 blog says toolpaths "can now link to a layer instead of individual vectors" and does not show the control. Check on your screen. Use this table:

   | Layer | Toolpath | Depth | Bit |
   |---|---|---|---|
   | `PROFILE_THRU` | **Cutout**, cutting outside the outlines ([Hold the parts down](#hold-the-parts-down)); optional with **Finish on the saw**, which stops after the score | through: the stock thickness and a **Breakthrough** | your profile bit |
   | `CUTOUT_THRU` | Contour, **Inside/Left** | through: `t` plus a little | your profile bit, if it fits the opening |
   | `NOTCH_THRU` (**Finish on the saw** only) | Pocket | through: `t` plus a little | your pocket bit |
   | `SCORE_…MM` (**Finish on the saw** only) | Contour, **Outside/Right**, cutting outside the rectangles | the number in the name, in mm | the down-cut pocket bit (the profile bit when none is set). A compression bit's up-cut tip is deeper than the score and lifts the laminate. **Check on your screen:** the contour's side names. |
   | each `POCKET_…` | Pocket | the number in the name, in mm | narrower than the groove: **8 · Cuts and holes** lists those that need a smaller bit under **Change bit** |
   | `DRILL_D35MM_13MM` | Pocket | 13 mm | an end mill smaller than 35 mm |
   | `DRILL_D5MM_…`, `DRILL_D6MM_10MM` | Pocket | the number after the diameter | an end mill smaller than the hole: 1/8 in or 3 mm |
   | `DRILL_D4.76MM_THRU`, `DRILL_D5MM_THRU` | Pocket | through: `t` plus a little | the same |
   | `STOCK`, `LABELS` | none | | |

   - **Pocket depths are fixed numbers.** Type the depth in the layer's name. Do not write a pocket's depth as an expression in `t` (the blog's example is `t/2`): Sawhorse's pocket depths do not change with the sheet.
   - **Through depths follow the sheet.** [Set the depths from the top of the sheet](CNC-CABINETS.md#4-set-the-depths-from-the-top-of-the-sheet) says to cut the measured thickness plus about 0.5 mm (0.02 in). The blog's example of a depth is `t+.01in`. **Check on your screen** that the field takes `t+0.5mm` in a millimetre design; if it does not, type the number and change it in each sheet's job.
   - **The Contour offset names** (Inside/Left, No Offset, Outside/Right) come from a staff member's own docs (§ 4). **Check on your screen.** **Not known:** the Cutout toolpath's offset choices. The report found only its Breakthrough value. If it cannot cut outside the outlines, use a Contour with **Outside/Right** on `PROFILE_THRU` instead.
   - **Hold-down and the compression bit:** see [Hold the parts down](#hold-the-parts-down).
6. **Put the toolpaths in cutting order.** Carbide Create runs them in list order, and you drag them to change it (§ 6; build 876 made the drop target clearer). Drills and pockets first, `CUTOUT_THRU` next, `PROFILE_THRU` last ([Give each layer its toolpath](CNC-CABINETS.md#2-give-each-layer-its-toolpath)).
7. **Delete the shapes, keep the layers and the toolpaths.** Select all the imported shapes and delete them. **Not known:** whether Carbide Create keeps an empty layer, and whether a toolpath keeps its link to one. Check on your screen that every layer and every toolpath is still there and still linked. If a layer is gone, type its name again and link its toolpath to it.
8. **Save** the file under a name you will not overwrite, such as `Sawhorse 4x4 inch template.c2d`. Make one template per document unit: an inch document's names and a metric document's names are not the same.

## Each sheet

Do this for every DXF, every time. Print the sheet's **job sheet** first: **CNC files** saves every sheet's job sheet in one text file after the DXFs, each named by its DXF, and the PDF has it too ([Job sheet and part labels](CNC-CABINETS.md#job-sheet-and-part-labels)). It gives the thickness to measure, a box to tick for each of the file's layers with its bit, depth and starting feeds, and the cut order.

1. **Open the template**, then save it at once under the sheet's name (the DXF's name with `.c2d`), so the template stays empty.
2. **Set the stock thickness** to this sheet's measured thickness. A carcass sheet, a drawer-box sheet and a back sheet are not the same thickness.
3. **Import the DXF with Insert layers from File.** **Check on your screen** that the shapes landed in the template's layers of the same name, and not in new layers beside them. The report found one user whose imported shapes went into his existing layer of the same name, which points to matching by name; it did not find this stated (§ 1b).
4. **Check the scale.** Measure the outer rectangle on `STOCK`: 1219.2 x 1219.2 mm for a 48 x 48 in sheet, 1220 x 1220 mm for a 1220 x 1220 sheet. If it is 25.4 times too big or too small, stop and fix the import. A user reported in 2022 that Carbide Create read every DXF as inches whatever the design's units, and build 810 says "Tweak DXF import scaling" (§ 1b). Sawhorse writes millimetres in the file's header (`$INSUNITS` 4), but the report found nothing on whether Carbide Create reads it. **Not known:** how today's build reads a DXF's units, so measure every time. **Check on your screen** where Carbide Create shows a selected shape's size.
5. **Check the position.** The `STOCK` rectangle's lower-left corner must be on the design's origin, the stock's lower-left corner.
6. **Check for open shapes.** Since build 760 the Info panel counts open vectors and offers to select, join and close them (§ 1b; Carbide's blog). Sawhorse writes every outline and pocket as a closed polyline and every hole as a circle, so the count should be 0. If it is not, do not join or close them by guesswork: find out which shape it is.
7. **Check every layer has a toolpath** ([the safety rule](#templates-and-layer-names-the-safety-rule)). Go down the layer list, and tick each layer on the job sheet as it gets one. Every layer except `STOCK` and `LABELS` must have a toolpath linked to it. A layer the template did not know has none: make one, at the depth in its name. A template toolpath whose layer is empty on this sheet cuts nothing.
8. **Recalculate.** The V7 blog says a linked toolpath "will recalculate any time the contents of that layer change". **Check on your screen** that each toolpath now shows paths over its layer's shapes, and over every one of them: a shape narrower than the bit gets no path.
9. **Check the dados that run past the outline.** Some pockets cross `PROFILE_THRU` on purpose ([Leave the dados that cross the outline as they are](CNC-CABINETS.md#3-leave-the-dados-that-cross-the-outline-as-they-are)). Their paths must run past the part's edge into the gap. Do not trim those shapes. **Not known:** how Carbide Create pockets a shape that crosses another layer's outline (§ 5). It is a closed shape on its own layer.
10. **Add the hold-down** the template cannot hold: tabs, if you use them ([Hold the parts down](#hold-the-parts-down)).
11. **Check the order**: drills and pockets, then `CUTOUT_THRU`, then `PROFILE_THRU`. The job sheet's cut order groups the layers that share a bit within that, and counts the bit changes.
12. **Save.** The G-code is kept in the `.c2d` (§ 8b). Then [save the G-code](#save-the-g-code).

## Check the file before you cut

Save the `.c2d`, then in the Nesting section press **Check Carbide Create file** and pick it, or drop the file on the box. It says **Ready to cut** or **Do not cut yet**, then lists what would waste the sheet under each layer's plain name (`Dados and grooves, 7.94 mm deep`), each problem with its **Fix** on its own line. **What this file cuts** underneath is one row per layer and toolpath: the toolpath's kind, its bit and its depth, with a mark for good, check or problem. It only reads the file: nothing is changed or sent. A file it cannot read, or a part of one it does not understand, is a problem, never a pass.

It stops you for:
- a layer with shapes and no enabled toolpath (a toolpath that is switched off counts as none);
- a Drilling toolpath on a hole wider than its bit (it plunges once, so the hole comes out the bit's size) or on a pocket or notch (one plunge, the joint is not cut): use a Pocket toolpath;
- Stock to Leave above 0 on a joint or hole pocket (the joint comes out undersized by twice that);
- a shape the bit plus its Stock to Leave cannot fit into (Carbide Create makes no path for it), or one the check cannot decide;
- a shape the bit fits into but cannot reach all of: an arm or neck narrower than the bit, which Carbide Create leaves uncut without saying so. The line says how much is left and how wide the narrow part is. Ordinary rounded inside corners are not counted;
- a depth that is not the one in the layer's name, a shallow cut as deep as the sheet, or a through cut under the thickness plus 0.25 mm (cut the thickness plus 0.5 mm). Two toolpaths that share a cut, one from the top and one from where it stops, count together;
- a Start Depth below the top with no toolpath cutting the stock above it (the bit plunges into solid stock);
- the wrong side of the line: a `PROFILE_THRU` or `SCORE_` Contour that is not **Outside / Right**, a `CUTOUT_THRU` Contour that is, or a Cutout toolpath on `PROFILE_THRU` with Inside/Outside flipped;
- a depth per pass, stepover, feed, plunge rate or spindle speed of 0, and a pocket stepover as wide as the bit (strips are left on the floor);
- an outline, drilled hole or `CUTOUT_THRU` toolpath whose bit is not the bit in the layer name's suffix;
- a through cut more than 2 mm deeper than it needs to be (it goes into the table);
- an outline, opening or score shape that is not closed, a shape drawn twice on one layer (Carbide Create cuts neither copy of a doubled pocket or hole), and a shape inside another on a pocket or hole layer (it is left as an island);
- Stock to Leave above 0 on an outline, opening or score (the cut is that far off the line all round);
- a Drilling toolpath whose bit is wider than the hole;
- a bit that is not a flat end mill (a V or ball bit);
- a toolpath in a toolpath group that is switched off (it counts as none), and a toolpath linked to shapes on `STOCK`, `LABELS` or the default layer;
- a toolpath setting that is there but cannot be read as a number;
- a cut shape off the sheet (an outline counts with the bit's width added), a sheet with no thickness, and a toolpath on `STOCK` or `LABELS`.

It warns, without stopping you, when:
- `PROFILE_THRU` is not the last enabled toolpath;
- a pocket or hole is cut with a different bit from the one in its name (one that fits every shape: a larger bit rounds the corners);
- the `STOCK` outline is not on the sheet (more than 0.5 mm out: the layout was moved, so check the parts are on your real sheet);
- parts have no tabs, or their toolpath ignores them, so nothing in the file holds them at the last pass ([Hold the parts down](#hold-the-parts-down));
- a Cutout toolpath's negative Breakthrough leaves a skin of 3 mm or less (it says how thick; more than that is a cut that stops short, and stops you);
- a pass is deeper than the bit is wide;
- a Cutout toolpath alone on `CUTOUT_THRU` picks its side by itself: look at the simulation.

A depth typed as a sum in the thickness (`t`, `t+0.5`) is worked out from the job's thickness.

**Check settings**, under the button, are kept on this device:
- **Parts held by.** *Not said*: parts with no tabs are a warning. *Tabs*: they stop you. *Onion skin*: an outline that cuts through stops you, and one that leaves a skin is fine. *Tape, screws or vacuum*: tabs are not asked for.
- **Cut through by** (0.3 to 3 mm, 0.5 at first): how far past the bottom a through cut should go. The fix lines and the fixed copy use it.
- **Sheet chips easily (melamine, laminate):** every cut with one of Carbide's up-cut end mills (#102, #112, #122, #201, #274Z, #278Z, #282Z) is a warning. Other bits are not judged.

Whatever the settings, a layer that Sawhorse planned for a down-cut or compression bit (its name says so) and that Carbide Create cuts with one of those up-cut bits is a warning: pick the bit you planned, and check which one is in the router.

**Save a fixed copy.** When Sawhorse can put a problem right by itself, a box under the problems lists each change (`Stock to Leave 0.5 mm → 0`) and has one button, **Save a fixed copy**. It saves a new file, `<name>-fixed.c2d`; the file you picked is never changed. It fixes only what has one right answer:
- Stock to Leave on a joint or hole pocket, or on an outline or score Contour, to 0;
- a through cut that stops short, or goes into the table, to the thickness plus your **Cut through by** (a Cutout toolpath gets that as its Breakthrough);
- a depth that is not the one in the layer's name, to that depth;
- a Drilling toolpath on a joint or on a hole wider than its bit, to a Pocket toolpath with the same bit, when that bit fits and reaches every shape;
- a Start Depth with nothing cut above it, to 0;
- an outline or score contour on the wrong side, to Outside / Right, and a flipped Cutout on the outline, to unflipped;
- a pocket stepover of 0 or the bit's width, to half the bit.

It leaves the rest to you and says how many are left: a layer with no enabled toolpath (it does not switch one on), a bit that does not fit or reach, a different bit, shapes off the sheet, speeds of 0, and tabs. The copy is checked again before it is offered: if it would have a problem the first file did not, nothing is saved. The copy holds no G-code (the first file's was made from the old settings): **open the copy in Carbide Create, look at the simulation, and save it there before you cut.** Carbide Create build 876 opened such a copy with every change in place and the cuts in its simulation (the shop's test, 2026-11-19).

**What it does not check.** It reads the toolpaths' settings, not the paths Carbide Create works out from them: the G-code kept in the file is not readable. So it does not see the order of cuts inside a toolpath, ramps, or where the tabs sit. It does not read Z zero, tiling, the bit's cutting length, or whether the shapes are this sheet's. It cannot tell which side an opening's contour cuts unless it is set to Outside / Right (which it stops), so look at the openings in the simulation. It takes **Outside / Right** to be the value every one of the shop's nine files holds (`ofset_dir` 1); those contours were set to Outside / Right, by their owner's account. It reads files saved by build 876; it was written from nine of the shop's files, not from Carbide's documentation (§ 7). **Ready to cut** means it found none of the above, not that the job is right: still [cut one small part first](CNC-CABINETS.md#7-cut-one-small-part-first).

**Outlines left for the saw.** A file with no enabled toolpath on `PROFILE_THRU` is ready, with a warning that says so, when every outline has its score line cut: a shape on a `SCORE_…` layer with the outline's own bounds, cut by an enabled Contour. One part with no score, or a score that no toolpath cuts, and the outline is "cut won't be made" as before.

## Hold the parts down

**DXF parts arrive without tabs.** Since V7, "Tabs are now a part of the vectors, not contour toolpaths... If you copy the vector, you copy the tabs too" (§ 4). A DXF's shapes have none, so nothing holds a part once the profile's last pass frees it. Pick one of these for every sheet. [Hold the parts down](CNC-CABINETS.md#6-hold-the-parts-down) says which parts need it most and where screws can go.

**1. A skin under the parts: the Cutout toolpath's negative Breakthrough.**
- The **Cutout** toolpath (build 843 or later; build 855 or later for its fields) has a **Breakthrough** value. A staff member's own docs say negative values "will be subtracted from the Stock Thickness and leave that dimension as an uncut 'onion skin'" (§ 4). Forum threads the report saw only in search results say the same, with staff saying the reference is the bottom of the material. **Check on your screen.** Before a sheet, cut a test from an offcut and look: the skin must be there, and as thick as you typed.
- The changelog does not mark the Cutout toolpath as Pro, so it appears to be in Core. **Check on your screen.**
- The skin is measured from the stock thickness you typed. A sheet thicker than typed leaves a thicker skin, and a thinner one is cut through. Type the measured thickness.
- This guide gives no skin thickness. Find one on an offcut of the same plywood.
- **Removing the skin.** **Not known:** a Carbide way to remove it. The report's suggestion, a second contour from the skin's depth to the bottom, is its own inference and is not documented (§ 4). The other way is to take the sheet off the machine and cut the parts free by hand.
- [Set the depths from the top of the sheet](CNC-CABINETS.md#4-set-the-depths-from-the-top-of-the-sheet) says to cut through into the spoilboard so no skin is left. A skin is the exception: whichever pass frees the parts in the end goes through by the same 0.5 mm.

**2. Tabs.** Add them to every part outline after each import. The Cutout toolpath has tab fields of its own (the changelog fixes their width in builds 844, 851 and 855; § 4). **Not known:** whether the Cutout toolpath puts tabs on imported outlines by itself, and what count or spacing options it has. After recalculating, check on your screen that every part's path shows its tabs. A part without them is free at the last pass.

**3. A vacuum table, or screws and clamps in the waste,** as [Hold the parts down](CNC-CABINETS.md#6-hold-the-parts-down) says.

**What only Pro does here:** ramped entry ("Ramped entry for contours and pockets", Core vs Pro page), climb or conventional cutting for contours (a staff member's docs; **check on your screen**), and Stock to Leave, which a roughing pass that leaves a little for a finishing pass needs (the same docs; **check on your screen**).

**A compression bit.** A bit reseller's guide, quoted in Sawhorse's feeds research, says: "Compression bits fail when the first pass is too shallow … take the first pass deeper than the upcut tip (usually about one bit diameter)". So a compression bit's first pass must be deeper than its up-cut section. Everything else about passes and feeds is in **CNC setup** > **Feeds**.

## Holes and pockets

**Pocket the 35 mm and 5 mm circles.** Sawhorse draws each hole as a circle at its true diameter, on a layer for its size and depth. Pocket each circle with an end mill smaller than it, to the depth in the layer's name, as [Give each layer its toolpath](CNC-CABINETS.md#2-give-each-layer-its-toolpath) says. A 1/4 in end mill cannot make a 5 or 6 mm hole.

**A Drill toolpath is not the answer for these holes on a trim router.** Carbide Create's Drill toolpaths "plunge the tool at the center of the selected geometry", with Full Depth, Peck and Peck with Full Retract, and square, ball or V end mills can be used (a staff member's docs, § 5; **check on your screen**). A plunge makes a hole the size of the bit, whatever the circle's size: a 1/8 in end mill plunged into a 5 mm circle makes a 1/8 in hole. Use a Drill toolpath only with a bit of the hole's own diameter, and only as [Give each layer its toolpath](CNC-CABINETS.md#2-give-each-layer-its-toolpath) allows.

**Islands.** In a Carbide Create pocket, "If there is nested geometry, then the pocketing algorithm will alternate between cutting and not cutting, leaving islands" (a staff member's docs, § 5; **check on your screen**). So a shape inside another on one pocket layer is left standing. Sawhorse's layers do not hold nested shapes:
- Each pocket is one closed outline, the outer edge of the floor of one cut. A pocket's own inner edges are not written (`src/nesting/machine.ts`).
- A hole in the floor of a pocket is on its own `DRILL_` layer, not on the pocket's.
- Parts never overlap, and a dado drawn past its part's edge stops short of the middle of the gap, so it never meets the next part's (`src/nesting/dxf.ts`).
- The test `src/nesting/cam-layers.wasm.test.ts` checks every starting cabinet's files, in inches and in millimetres: no shape on a cut layer lies inside, or overlaps, another shape on the same layer.

Link each pocket toolpath to one layer. **Not known:** whether a Carbide Create toolpath can link to two layers. Do not try: the outlines on `PROFILE_THRU` surround the shapes on every other layer.

**Overlapping shapes.** **Not known:** how either program pockets shapes on one layer that overlap (§ 5, "What I could not verify" 9). The starting cabinets' files have none, as above. Build 808 says "Better handling of imported DXF/SVG files with duplicated/overlapping segments" (§ 1b).

## FLIP_ layers: cuts in the other face

A `FLIP_` layer (`FLIP_POCKET_6.35MM`, `FLIP_DRILL_D5MM_10MM`) holds cuts in the face that is down while the rest of the part is cut. No starting cabinet has one ([the layer table](#templates-and-layer-names-the-safety-rule)); the status line names the parts that do.

Sawhorse draws a `FLIP_` shape where its cut is when you look down through the part from the face that is up (`src/nesting/machine.ts`). After you turn the part over, those cuts are at the mirror image of that place.

**No two-sided job was found in Carbide Create.** The report found no built-in two-sided feature in Carbide's own pages (**not known**, § 9). Carbide staff on the forum (Jan and Feb 2025) give this workaround. **Check on your screen** before you rely on it:
1. Duplicate the geometry and mirror it with **Mirror Vertical** (staff first wrote Horizontal and corrected it to Vertical). Check on your screen which way **Mirror Vertical** turns the shapes: it must match the way you turn the part over.
2. "Use the same corner for both operations": zero on the same corner of the stock for the second side as for the first.
3. Cut centred dowel holes on side 1 to register side 2. Staff add that a centred setup "doubles any alignment error".
4. Another Carbide staff member suggests cutting a flip frame, so that side 1 defines the dimensions.

Build 879 (beta) adds a **Flip Model** command that "turns the 3D model over so the back of the part can be machined... Optionally flips the selected vectors too" (§ 9). It is about the 3D model. **Not known:** whether it helps with DXF shapes.

Try a flip on scrap before a real part. A flip mirrored the wrong way puts the cut on the wrong edge.

## Save the G-code

**Carbide Create Core with Carbide Motion.** In V7 and later, "the G-code is saved into the Carbide Create design file", and Carbide Motion "loads files directly from Carbide Create" (§ 8b). Core needs no post-processor choice.
1. Save the sheet's `.c2d` in Carbide Create.
2. Open that `.c2d` in Carbide Motion.
3. To keep the G-code as a file of its own as well: Carbide Motion 565 and later "adds a button to save the G-code to an external file" (§ 8b). **Not known:** the button's label. Check on your screen.

**Send to Carbide Motion** (Carbide Create beta 878, Carbide Motion 702 or later) is a beta feature on 2026-11-14 ([The builds you need](#the-builds-you-need)).

**Carbide Create Pro.** Pro saves standard G-code itself, for any machine ("Save Standard G-code"; Carbide's Pro page, § 8b, § 8e). It uses a post-processor file that is "loaded and evaluated each time you save G-code" (§ 8e). Carbide publishes a base post, `custom-shapeoko.post`, which writes millimetres with three decimals and the `.nc` extension, and moves in straight lines only, no arcs (§ 8d). **Not known:** whether Core's built-in G-code is the same as that post's output.

**There is no command-line or batch export.** The report found none (§ 8e). Each sheet is opened and saved by hand.

## The LABELS layer

- **It may be dropped.** In Feb 2026 Carbide staff said imported text is something "we still do not support" (§ 1b). Sawhorse's `LABELS` layer is text: each part's tag and name, and the sheet's title. Expect it to be missing. **Check on your screen.**
- Nothing is cut from it. Give it no toolpath, and hide or delete it. Name the parts from the PDF's page for the sheet, or from the Nesting section's diagram.
- The sheet's title is drawn above the sheet, starting at its left edge (`src/nesting/dxf.ts`). If Carbide Create keeps it, it lies outside the stock, above it; nothing in the file lies left of or below 0,0.
- Keep `STOCK` for measuring ([Each sheet](#each-sheet), step 4), with no toolpath.

## Comparison fixtures: Carbide's G-code for a test DXF

Sawhorse's own G-code is to be compared with Carbide's on small test pieces. These steps save Carbide's G-code for one DXF, with what made it. The report suggests this route; it has not been tried end to end (§ 8d).

**These files stay on your computer and are never committed.** They are Carbide's output made on your machine with your settings, not Sawhorse's. The repository ignores a `cam-fixtures/` folder at its top for them; or keep them in a folder outside the repository. Never `git add -f` them.

1. **Make the test piece's DXF.** In Sawhorse, model or generate the small piece, nest it and click **CNC files**.
2. **Name it.** Make the folder `cam-fixtures/` at the top of the repository. Copy the DXF into it under a short name with no spaces, such as `stretcher-groove.dxf`. That name, without `.dxf`, is the fixture's name. Every file below starts with it.
3. **Make the job.** Open your template in Carbide Create and save it at once as `cam-fixtures/stretcher-groove.c2d`. Do every step of [Each sheet](#each-sheet) with that DXF, then save.
4. **Save Carbide's G-code.** Open `stretcher-groove.c2d` in Carbide Motion. Use its button to save the G-code to a file (Carbide Motion 565 or later; **check on your screen** for the label). Save it in `cam-fixtures/` as `stretcher-groove.cc<Create build>-cm<Motion build>`, with the extension Carbide Motion offers: for example `stretcher-groove.cc876-cm667.nc`. **Not known:** the extension Carbide Motion gives; keep the one it offers.
5. **Write down what made it,** in `cam-fixtures/stretcher-groove.txt`:
   - the Carbide Create and Carbide Motion builds, and Core or Pro (**check on your screen** where each program shows its build);
   - the stock size and the thickness you typed, the units, and where Z zero is;
   - each toolpath in order: its layer, its type, the bit, the depth, the Breakthrough or tabs, and any other value you changed from the template.
6. **With Pro**, you can save standard G-code from Carbide Create instead. Name it the same way with `pro` in place of the Carbide Motion build (`stretcher-groove.cc876-pro.nc`) and say so in the `.txt`. It is not known to be the same as Core's (§ 8d), so compare like with like.

Carbide also runs a web page that extracts the G-code from a `.c2d` ("drop your C2D file (From Carbide Create V7 or higher)"), for original machine owners. The page said it would be removed in Aug. 2026 and was still up on 2026-11-14 (§ 8d). It sends your file to Carbide. The steps above do not need it.

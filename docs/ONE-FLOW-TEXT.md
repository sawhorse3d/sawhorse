# Words on the screen: what to change

The lines the owner reads in the Room layout and Cabinet panels that fail the "Short screens" rule: a term not defined on screen, no next step, a control named differently from its button, a number without its unit, a refusal or an instruction hidden under "Why?". Each with a rewrite in the repo's voice: the answer first, a few plain words, reasons folded. Gathered on 2026-12-05 by reading the code; the quotes are exact, so `grep` finds them. Part of [ONE-FLOW.md](ONE-FLOW.md).

The rewrites are proposals. A builder changing a line checks the browser spec that reads it (`e2e/room-*.spec.ts`, `e2e/cabinet*.spec.ts`, `e2e/kitchen.ts`) and changes both in one commit.

## Rules the rewrites follow

1. Say what to click next, not only what went wrong. "Click on a wall, not on open floor." beats "Doors and windows go on the room's walls."
2. Name a control as its button reads. If the button is "Place it", the line says "Place it", not "Place".
3. Every length carries the document's unit. `said()` in the cabinet plugin and `fmt()` plus the unit in the room plugin; no hard-coded "mm" or "in".
4. No repo paths, plugin names, research keys or code citations on screen. "docs/research/...", "this plugin", "NEC 725.121(B)" go to the long guide. A source is named in full with what it is ("the Journal of Light Construction, a builders' trade magazine"), never by a bare name like "JLC" or "Decor's guide"; [DESIGN-TIPS.md](DESIGN-TIPS.md) explains each one.
5. "Why?" holds reasons. An instruction or a refusal under it moves up to the line.
6. No undefined words: component, group, tag, Outliner, carcass, overlay, scribe, sleeper, "upper top", "top out", "one undo step". Say the thing, or define it in the same line.

## Room layout

| Text today | Where | Why it fails | Rewrite |
|---|---|---|---|
| "Start in 1 · Room: pick Wall, then click the room's inside corners on the floor." | main.js, status | "pick Wall" reads like the Pick button, which does something else | "Click Wall, then click the room's inside corners." |
| "Fits. 3 cabinets on 2 runs." | main.js, status | Says "Fits" with no cabinets and while warnings show | "No problems. 3 cabinets on 2 runs." and, with none, "No cabinets placed yet." With a warning under it (2026-12-06): "1 thing to check. 3 cabinets on 2 runs." |
| "Hide walls" / "Show walls" (a button in 1 · Room) | main.js | One button for two states, no low view, and not where Snap and Tips are | "Walls: Full, Low, Hidden", one select beside Snap (done) |
| "Pick" | main.js, painter row | A different tool from Wall, one word, no object | "Change a wall's length" |
| "Raise the walls" / "Back to the sketch" | main.js | Nothing says what a sketch is | After closing the walls: "Flat lines for now. Raise the walls to make them solid." |
| "Walls on the other side" and "Room on the other side of wall 2" | main.js | Two labels for one action; it also removes the runs and doors on those walls, unsaid | "Turn the room over (the runs and doors on these walls go)" with a confirm |
| "The walls, half walls, runs, doors and windows go (one undo step). The cabinets stay." | main.js, Remove the room | "one undo step" is jargon; appliances go too | "Walls, half walls, runs, doors, windows and appliances go. Undo brings them back. Cabinets stay." |
| "Remove wall 2" | main.js | No confirm; its runs and doors go | Confirm: "Remove wall 2 and the run and door on it?" |
| "Uppers (wall cabinets)" / "wall run" / "Click on a wall where the wall run starts." | main.js, run kind and tool status | Two words for one kind | "Uppers" everywhere: "Click on a wall where the uppers start." |
| "Depth" (new run) and "Depth" (the picked run) | main.js | Same label, two different stores | "Depth of new runs" / "Depth of run B" |
| "Along" and "Run along it" | main.js | "Along" is not a thing to read; "it" is unclear | "Wall to fill" and "Fill wall 2 with a run" |
| "Add uppers over the base runs (36 in, 42 in)" | main.js | The numbers are the base runs' lengths; it makes empty runs and says nothing | Done in part (2026-12-06): the message, "Uppers D 12 in: 12 in deep, 30 in high, bottoms 54 in above the floor. Fill it from the top of the Room panel, or leave it empty."; the label is as it was (F6 replaces it) |
| "Every base run already has uppers over it (or a window there)." | main.js | Also shown when the space is under 9 in or a tall run is there; no next step | "No uppers fit: each base run's free span is under 9 in, or a window or tall run is there." |
| "Remove run B" | main.js | Its cabinets become loose without a word | "Remove run B (its cabinets stay, off any run)" |
| "Mark a" (select) in 3 · Doors and windows | main.js | Reads as half a sentence; the painter already does this | Section 3 goes; the painter stays |
| "Sill above floor" and "Top above floor" twice | main.js, sections 1 and 3 | Two fields writing one setting | One field |
| "Place a cabinet" with no cabinet in the model | main.js | The tool then says to make one | Show it only when a cabinet is off a run; else "Make a cabinet first (Cabinet panel)." |
| "No run has 36 in free for Base 3." | main.js | No next step | "No run has 36 in free for Base 3: make it narrower, or a run that long." |
| "Label cabinets by run" / "Label cabinets" / "Labels out of date" | main.js, room.js | Three names | "Label cabinets" |
| "The room is left out of the cut list: Nesting cuts every cabinet here at once." | main.js | "cut list" and "Nesting" are not on this screen | "The walls are not cut. Every cabinet is." |
| "Watts a metre", "Cut every (mm)", "Width (mm)" | main.js, lights | Hard-coded mm | The document's unit |
| "Driver in a cabinet you can open, on a lighting circuit (not a counter outlet). CL2-rated cable in the wall, out just under each cabinet at its feed end." | main.js, lights | Four terms in one line, not a step | "Put the power supply in a cabinet you can open, on a lighting circuit. The rest under Why?" |
| "(NEC 725.121(B))" | main.js, lights | A code citation on screen | Under Why?, or the long guide |
| "Close the group or component that is open first (click empty space with Select, or Esc): the room goes at the top of the model." | main.js, build() | "group or component", "top of the model" | "Leave the cabinet you are inside first: click empty space with Select." |
| "Sketch a wall first (Room layout › Sketch the room)." | main.js, tools | No "Sketch the room" on screen | "Click Wall in the Room panel first." |
| "Click where the base run ends, or type its length. Esc starts over." | main.js, run tool | Typing needs Tab first; unsaid | "Click where it ends, or Tab, type its length, Enter. Esc starts over." |
| "A base or tall run cannot start in a door or walkway." | main.js | What not to do, not what to do | "Start the run past the door: base and tall runs stop at doors." |
| "Doors and windows go on the room's walls." | main.js | No next step | "Click on a wall, not on open floor." |
| "That overlaps another opening on this wall." | main.js | No next step | "That overlaps the door on wall 1: start past it, or make it narrower." |
| "The top must be above the sill." | main.js | No next step | "Raise the top, or lower the sill." |
| "Only 30 in of wall 1 is left that way." (then a 30 in run is made) | main.js | Warns, then acts | "Only 30 in of wall 1 is left: the run stops at the wall's end." |
| "Run B: 36 in on wall 1, stopped at the door. Click Place a cabinet to put cabinets on it." | main.js | "Place" is a tool's name; the button is "Place a cabinet" (it is in a group that starts shut) | "... Press Place at the top of this panel to put a cabinet on it." (or "It is empty: make a cabinet in the Cabinet panel, then press Place at the top of this panel." with none, or "Every cabinet is on another run: make one in the Cabinet panel, then press Place at the top of this panel." when all are placed) Built 2026-12-06: the status after a run is drawn says "... Fill it from the top of the Room panel, or leave it empty." (or, for several runs at once, "Pick one in Runs to fill it from the top of this panel."), and the Room panel's top block says "Run B is empty · 57 in. Fill with:" with "1 × 57 in", "2 × 28 1/2 in", "3 × 19 in" and "Leave it empty"; with no Cabinet generator running it says "Run B is empty · 57 in. Make a cabinet in the Cabinet panel, then Place it."; when no count fits, "Run B is 6 in: no cabinet fits it." (the planner's line under Why?); after a fill, "Run B: 2 cabinets, 28 1/2 in each, on Base frame 1." |
| "Place a cabinet" (in 4 · Cabinets, folded shut when the panel opens) | main.js | A new user never sees it | A button at the top of the panel for each cabinet on no run: "Place Pantry 30" (the first primary), and "3 more in Cabinets, below." past three |
| "Draw a wall first" is not said when a cabinet is on no run and there is no wall | main.js | Nothing says why Place is off | "Draw a wall first: a cabinet is placed against one." (a note at the top of the panel) |
| "Move Base 1 over a run or against a wall. Esc lets go." | main.js, Place | "lets go" | "Esc leaves it where it is." |
| "That is not a cabinet: click one of the cabinets (a component at the top of the model)." | main.js, Place | "component" | "Click a cabinet, not the room or a wall." |
| "Base 3 would be past run A's end." | main.js, Place | No next step | "Base 3 would stick past run A's end: move it along the run." |
| "Run A is 3 in short for its cabinets (sum of cabinets on 78 in, ...)" | room.js, check | "sum of cabinets on" | "Run A is 3 in short: its cabinets are 81 in on 78 in." |
| "(fill it from the Cabinet panel: Rows and base frames)" | room.js, check | Points at a panel the owner may not know | "(select a cabinet of that row: its checks offer what fills the gap)" |
| "Run A runs past the end of wall 1: change it (Change run)." | room.js, check | "Change run" is a select; the button is "Change run A" | "Run A is longer than wall 1: shorten it." (the button) |
| "C1 and C2 are in each other: move one (Place)." | room.js, check | "in each other"; the button is "Place it" | "C1 and C2 overlap: move one (Place it)." |
| "Runs A, B are not at the project's heights." with the button "Set runs to the project's heights" | room.js | The button also changes the countertop thickness | "Set runs and top to the project's heights" |
| "above the project's upper bound", "top out at", "the upper top" | room.js, appliances.js, overfridge.js | Three names | "the project's upper top" (and define it once: "where the uppers stop") |
| "The walls are in 2 pieces. Start a wall on an open end to join them." | closure.js | "pieces" | "The walls are 2 separate stretches. Start a wall on an open end to join them." |
| "Walls 1 and 3 should match but are 42 in and 44 in." | closure.js | No fix | "Walls 1 and 3 are meant to be the same length: 42 in and 44 in. Change one with Pick." |
| "Starting values, not a maker's: type the owner's model's." | appliances.js | Ungrammatical | "Starting values. Type your model's sizes." |
| "docs/research/refrigerator-enclosure-sources.md gives none of these." | appliances.js | A repo path on screen | Remove |
| "Run A has a 30 in gap; a refrigerator with its sides needs 37 in: type a narrower width, or move a cabinet." | appliances.js | No appliance exists yet, so there is no Width to type | "Run A has a 30 in gap; a refrigerator with its sides needs 37 in: move a cabinet, or add it on another run." |
| "Countertop: Stops at it / Passes over it" | appliances.js | Unclear subject | "Countertop: stops at it / continues over it" |
| "Door opens: To the room / To the left / To the right" | appliances.js | Left of what | "Door swings: into the room / to the left / to the right" |
| "Add uppers over fridge" | appliances.js | Makes an empty run; the Cabinet panel's "Cabinet over the fridge" makes a cabinet | Gone with F3 and F6; until then "Reserve an upper run over the fridge" |
| "pack the run round it" with the button "Close gaps in run A" | appliances.js | Text and button disagree | "Close gaps in run A to clear it" |
| "The door is more than a quarter of the depth (7 1/4 in) or none: type a thickness between 0 and that." | fridge.js | "or none" and "between 0 and that" contradict | "Door thickness: type between 0 and 7 1/4 in." |
| "Add refrigerator right of Pantry 29", "Appliance" (a select), "Refrigerator added right of Pantry 29, on run C.", "Pantry 30 stands 12 in right of Pantry 29; a refrigerator with its sides needs 37 in." | beside.js, besidepanel.js | New, 2026-12-06: written to the rules above (the answer first, the length with its unit, what to change). One gap: the gap beside a cabinet is only a gap to the room, so a refusal cannot say "the opening beside Pantry 29 is 36 in"; the cabinet's own settings hold that | Done, as written; the opening's own words wait for a way for the room to read it |
| "Add a 35 in refrigerator right of Pantry 29" (button), "Refrigerator added right of Pantry 29, 35 in wide: set its real width in Appliances." | besidepanel.js | New, 2026-12-06: the fix button for a gap of 36 in where 37 is needed; the width is the gap less the kind's two side clearances, the unit is written | Done, as written |
| (new, built) The right-click line on a face: "Put the cabinet against this face", and its four refusals | plugin.json, against.js | None: they follow the rules (the answer first, the next step, no jargon). | "Select one cabinet first, then right-click the face it goes against." / "That is not a face a cabinet's back goes on." / "Right-click a wall, or the side of a cabinet." / "Place Pantry 29 first: Pantry 30 goes beside it on its run." A refusal of the room's own rules is Place's line for the same spot. |

## Cabinet

| Text today | Where | Why it fails | Rewrite |
|---|---|---|---|
| "24 × 34 1/2 × 23 1/4 · no toe kick" | main.js, Size summary | No unit | "24 × 34 1/2 × 23 1/4 in · no toe kick" |
| "Full overlay · 1/8 gaps · hinged left" | main.js, Fronts summary | No unit; "hinged left" ambiguous | "Full overlay · 1/8 in gaps · hinge on the left" |
| "23/32 carcass · 23/32 doors · 23/32 faces · 23/32 boxes · 1/4 back" | main.js, Materials summary | No unit; metric reads "18 carcass" | "Sheets 23/32 in: carcass, doors, faces, boxes · 1/4 in back" |
| "fronts 1 mm" | main.js, banding summary | Hard-coded mm | The document's unit |
| "Project: counter 36, uppers to 93." | main.js | No unit; "uppers to" is not Project setup's word | "Project setup: counter 36 in, uppers' top 93 in" |
| "Finished: 24 wide, 34 1/2 tall, 23 1/4 deep with the doors" | trim.js | No unit | "Finished: 24 in wide (laminate included), 34 1/2 in tall, 23 3/4 in deep with the doors" |
| "Row of 3: ... · 60 long, 23 1/4 deep", "Tops at 36, 34 3/4 above the floor.", "2 ladders, 4 sleepers, 3 1/2 tall." | main.js, Rows | No unit | With the unit, every one |
| "the width 15", "Make Drawer base 1 wider" | main.js, filloffers.js | No unit; the button does not say how much | "Make Drawer base 1 2 3/8 in wider" |
| "96 tall, the project's base boxes are 93" and "Make it 93 tall" | differ.js | No unit on a warning and its button | "96 in tall; the project's base boxes are 93 in" / "Make it 93 in tall" |
| "Toe kick: Notched into the sides / None (on a separate base)" | main.js | The label names a part, the options name styles | "Toe kick: notched into the sides / none (the ladder base is the kick)" |
| "full top", "through dados", "full-height pins" | main.js, Construction summary | Jargon | "Top: full panel · dados run out the front · pin holes full height" |
| "Pull holes are drilled when Hardware > Drill holes is on." | main.js | No setting by that name; the box is "Drill hinge, runner and pull holes" | "Pull holes are drilled when Drill hinge, runner and pull holes (Hardware) is on." |
| "Dados run out of the front, so the rails are plain rectangles (no notches)." with Why? "Not with inset fronts and fixed shelves, nor with edge banding on the carcass." | main.js | A refusal hidden under Why? | Line: "Refused with inset fronts, fixed shelves or carcass edge banding." |
| "...made at least 117 mm (4-5/8 in) wide, for Häfele's three." | main.js | Mixed units; "Häfele's three" undefined | "At least 117 mm wide, for the three dowels in each end." |
| "Catalogue: Blum Inc. (US, inch lengths) / Blum Europe (mm lengths)" | main.js, Hardware | A second units setting, per cabinet | Move to Project setup › Hardware |
| "The one below goes on up" | main.js, sections | Unclear | "Shared with the section below" |
| "Sources: docs/research/pullout-pantry-sources.md." | main.js | A repo path on screen | Remove |
| "An end panel is a part of its own on the side's outer face." with a Why? of three instructions | main.js, Ends | Instructions under Why? | Line: "End panel: screwed on from inside, not drilled." The rest in the long guide |
| "Left of it" / "Right of it" (appliance openings) | main.js | "it" | "Opening on the left" / "Opening on the right" |
| "Right end in the corner" and the button "Make Base 1 blind right" | main.js, Ends and Rows | One setting, two names | "Make Base 1 blind: right end in the corner" |
| "An over-the-range microwave hangs under it" | main.js | Jargon | "A microwave over the range hangs under this cabinet" |
| "Place" / "Place a copy" | main.js | One select, two labels | "Where it goes" |
| "Right of Pantry 1, at its row's end" | main.js | "row" undefined | "Right of Pantry 1 (the end of its row)" |
| "Apart, beside the model" | main.js | Jargon | "Not on a row: beside the model" |
| "Dead corner, right of Base 2's row" | main.js | "Dead corner" undefined | "Closing a dead corner, right of Base 2" |
| "Replace it with these settings" / "Rebuild it anyway" | main.js | Two words for one action | "Rebuild it" |
| "Editing Pantry 1: changes apply as you make them (Ctrl+Z undoes each). Click empty space for a new cabinet." | main.js | The way to a new cabinet is a click on nothing | "Pantry 1 is selected: this panel edits it. New cabinet starts the next one." (F7) |
| "...holds 2 things this plugin did not make..." | main.js | "this plugin" | "...holds 2 things the Cabinet panel did not make..." |
| "Rows build themselves: Cabinet › Place puts each new cabinet against the last one, its back in line." | main.js, Rows | False as a sentence | "Build a row with Where it goes: each new cabinet goes against the last, backs in line." |
| "Put the row on a base frame", "Base frame", "Sleeper centres from its left end" | main.js, Rows | Base frame, ladder, frame, sleeper | "Put the row on a ladder base"; sleeper and rail stay as part names |
| "Show it in the model" | main.js, Rows | A click in the model then builds it | "Preview the ladder base (a click in the model makes it)" |
| (new line) Rows panel for an upper, where the ladder block was | main.js, Rows | An upper hangs on the wall; the ladder fields and "Put the row on a ladder base" would only mislead | Done: "Uppers hang on the wall: no ladder base." |
| (new lines) Rows panel for a row on a ladder base that does not reach every cabinet | main.js, Rows | The only fix was in another selection (the frame, then Fit to the row again), and nothing said it was needed | Done: "Pantry 30 is not on Base frame 1." or "The row has changed since Base frame 1 was made." with **Fit the ladder to the row**; "This row stands on Base frame 1 and Base frame 2." with **Make it one ladder** (or, when their settings differ, **One ladder, like Base frame 1** and **One ladder, like Base frame 2**) |
| (new line) After Generate beside a row on one ladder base | main.js, hint line | The ladder was left under the old cabinets only, and the new one hung in the air at its height | Done: "Base frame 1 now runs under Pantry 30." |
| "Not the project's" | main.js, Rows | A noun phrase; unclear what it lists | "Differs from Project setup" |
| "And 3 more cabinets." | main.js, Rows | No way to fix | "3 more differ: Project setup › Check." |
| "edges are not the laminate facing" | differ.js | No number | "edges are not the 0.9 mm laminate facing" |
| "Nothing fits: the planner takes no change here." | filloffers.js | No number, no fix | "Nothing fits the 2 3/8 in gap: widen a cabinet, or change where it goes." |
| "New cabinet" (fill offer) | filloffers.js | Its width is not shown | "New cabinet, 15 in wide" |
| "That no longer fits: the space has changed." | main.js | No fix | "The space has changed: Fill the run again." |
| "Next: Cut list > Nesting." (after a cabinet, with a room drawn) | nextstep.js | Sends the owner to cut before placing | "Next: Room layout, to place it on a run." |
| "Typed below" (Sheet) and "Typed above" (Fronts sheet) | main.js | Two directions for one idea | "Typed by hand" |
| "Choose a cabinet..." after a preset is picked | main.js, Start from | The select forgets what it applied | Show the preset's name |
| "...hinge side is 0 from X: add a filler" with the button "Hinges on the right" | clearance.js | The text names one fix, the button another | Name the button's fix in the line |
| "JLC", "Decor", "Sutherland", "AWS" in Why? text | clearance.js, main.js | Sources by first word | Fixed: the full name and what it is, e.g. "The Journal of Light Construction, a builders' trade magazine, gives 2 1/2 in" |

## Main app screens

The same rule as the two plugins, for the screens of the app itself: one name for one thing, and no repo paths, source tags or developer words. Done on branch `feature/app-words`. Screen text only: saved files, cut files, job sheets, CSV and DXF layer names are unchanged (`PROFILE_THRU` stays).

| Text before | Text now | Why |
|---|---|---|
| "Wall doors" (Project setup) | "Upper doors" | Uppers are "uppers" everywhere ("Uppers start at") |
| "pantries" in the height read-out | "tall" | Tall cabinets are "tall"; a pantry is one use of one |
| "base frame" (cut list grouping tooltip) | "ladder base" | Project setup says "Ladder base" |
| "Cabinet panel › 4 · Materials", "the Cabinet generator" (cut list and shopping notes) | "Cabinets panel" | One name for the cabinet tool; saved cut-list documents keep their old words |
| "Have it", "I own: …", "(not owned)" | "In hand", "In hand: …", "(not in hand)" | A bit in the drawer, not a claim of ownership |
| "Which bit for what" (Project setup) | "Which bit cuts what" | The CNC setup heading already said this |
| "CNC setup > Tools" (seeded bit tooltip) | "CNC setup › Bits" | The tab is called Bits |
| "No profile bit chosen", "Profile bit", "profile bit" in the spacing check | "outline bit" | The pickers say "Outlines"; "profile" is the layer name only |
| "Grain along the length", "Along its length", "Grain across (along the width)", "Across its width", "None (MDF)", "Free to turn", "No grain (MDF, painted)" | "Along the length", "Across the width", "No grain (free to turn)" | One set of grain words in the cut list menu, Nesting and Stock; stored values unchanged |
| CNC setup tab "Job sheet" | "Files and labels" | The tab holds material, hold-down, saw finish, labels and files; "Job sheet" is the per-sheet button |
| "run sheet" (Carbide Create files tooltip) | "job sheet" | One name for the page to follow at the machine |
| "Push" (feed stepper), "Push less", "Push more" | "Feed boost", "Feed boost less", "Feed boost more" | The Push tool keeps its name |
| "Open CNC setup..." and "CNC setup…"; "Edit stock…" and "Open Stock..." | "CNC setup…", "Stock…" | One button, one label, as its menu names it |
| "Sawhorse plugin (.zip)", "Sawhorse" in the Carbide Create check | "Plugin (.zip)", "Sawpeoko" | The app says its own name |
| "The whole path: docs/SHOP-WORKFLOW.md", "Writing one: docs/PLUGINS.md", "(research §1b A2)" | removed | No repo paths or source tags on screen |
| "a chat agent" (Review file) | "a reviewer" | Who reads it is not the app's business |
| "arrives in a later lane" | "is not built yet" | "Lane" is a developer word |
| "The kernel stopped", "The kernel failed 4 times" | "The modeller stopped", "The modeller failed 4 times" | "Kernel" is a developer word |
| "Click an entity." (Select hint) | "Click a part." | Entity is a developer word |
| "Plugins sandboxed, with permissions" (tab heading) | "Plugins" | The pane says what plugins can do |

Left as it was, on purpose: "Group", "Component" and "Make Unique" (modelling words the modelling side needs); "the checker". Saved job sheets and Carbide Create warnings now name the CNC setup tabs as they read on screen (Bits, Bits > Which bit cuts what, Files and labels).

Found by an inventory of the main screens on 2026-12-06: controls for one job split across dialogs, and a tab nobody could find. Done in the `feature/app-regroup` branch; each row is its own commit.

| Text today | Where | Why it fails | Rewrite |
|---|---|---|---|
| The side panel's last tab: a puzzle-piece icon, named "Plugins" | `SidePanel.tsx` TABS | It holds the Room layout and Cabinets panels, and nothing in the icon says so | Done: the tab reads "Kitchen" (id and Plugins menu unchanged; the pane keeps its own title) |
| Stock… only under Cut list > Nesting | `App.tsx`, Shop menu | The sheets are a setup, like Project setup and CNC setup, which are in Shop | Done: Shop > Stock… after Project setup…; the Nesting button stays |
| "CNC does dados and holes, the saw cuts the outlines" (Project setup), "Finish on the saw" (Nesting), "Finish on the saw" over "Score with the outline bit" (CNC setup) | `ProjectSetupDialog.tsx`, `NestingSection.tsx`, `CncSetupDialog.tsx` | Three names for one setting | Done: "Finish on the saw" with "The CNC cuts the dados and holes and scores each outline; the saw cuts the parts out along the scores." under Project setup's box and as the Nesting toggle's hint (`FINISH_SAW_HELP`, `src/nesting/sawFinish.ts`) |
| A 65 to 75 word note under the cut list table | `CutListPane.tsx`, `scopeNote` in `src/cutlist/format.ts` | The first thing shown is a paragraph of reasons | Done: its first sentence and the unit show, the rest under Why? (`FoldedNote.tsx`; the string itself is unchanged) |

## Guide pages that quote the wrong words

- `docs/SHOP-WORKFLOW.md` step 1 quotes "pick Base: toe kicks, or Ladder base, no toe kicks" and "Under Edges"; Project setup shows "Toe kick in each cabinet" and "Ladder base, no toe kicks", and Edges is a subheading, not a tab.
- `docs/SHOP-WORKFLOW.md` step 3 leaves out the click on empty space before the next cabinet, and that **Generate** selects the new cabinet so the panel then edits it.
- `docs/SHOP-WORKFLOW.md` step 5 says "Read Not the project's at its top" as if it were the row's; it lists every cabinet in the model.
- `docs/CNC-CABINETS.md` says a base frame "takes the kick off for you, so you can leave it on"; the Rows check says "has a toe kick" and offers to remove it. One of them is wrong.
- The "Cabinet over the fridge" button is in no guide.

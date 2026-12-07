# The kitchen in one flow

What the room and cabinet tools become, so that laying out a kitchen is a few clicks on the things you see, not a hunt through sections. The plan the owner agreed to on 2026-12-05, with what comes after it. Status is kept in [ROADMAP.md](ROADMAP.md).

## Why

Going from bare walls to a run of cabinets on ladders under a top takes three panels and two tools today: **Room › 1 · Room** (paint walls), **Room › 2 · Runs** (kind, depth, height, "Run along it" or "Draw a run"), the **Cabinet** panel's eleven sections to make a cabinet, the **Place** tool to drop it, the **Rows and base frames** panel for the ladder and "Fill the run", and **Room › 2b · Appliances** for a refrigerator. That is 7 room sections, 11 cabinet sections, a third panel, 35 buttons and 9 tools across two plugins. Each piece works. One job is spread over all of them, and nothing you click offers the next step.

The owner's words: "nested menu after nested menu", "buttons aren't near each other, split across modules", "it only shows its face when I'm three hours in". The last one was a Mate that carried a click's height into every cabinet built after it. A flow with fewer steps has fewer places for that to happen.

## The rules of the flow

1. **The thing you click offers what you can do to it.** A wall offers a run with cabinets. A cabinet's side offers a cabinet, an appliance or a filler. A ladder offers its cabinets. The panel sections stay as the place you go to change a default, not to do the job.
2. **One pop-over, pre-filled from the project, then done.** Depths, heights, the base, the sheet and the pulls come from Project setup. You change a value only when this run differs.
3. **Everything that belongs together is made together, in one undo step.** A run, its cabinets, their ladders and the top. Nothing is left for a later button.
4. **Snap everywhere, say what you caught, let it be turned off.** One switch and one catch distance, in the Room panel's head, for every room tool. The status line names the catch: "Flush on wall 2, against Pantry 17, on the ladder."
5. **A cabinet's floor is the ladder's top, or 0.** Never a click's height, never below the floor. Every tool that moves or makes a cabinet sets the floor; nothing copies it. (the Mate fix of 2026-12-05.)
6. **Refuse on the spot, with the number and the fix.** Too narrow for the fronts, too deep for an upper, across a door: the pop-over says so before anything is made, and offers the one change that works.
7. **Nothing changes for a kitchen that does not use the new flow.** Saved rooms open as they were; every old button keeps working until its job is fully covered by the new one, then it goes in its own commit.

## The flows

| # | You click | What appears | What is made | Replaces | Size |
|---|---|---|---|---|---|
| F1 | The snap switch, or the catch distance, in the Room panel's head | Snap on/off; catch distance (2 in or 50 mm to start); the status line names every catch while you drag or place | Nothing: it changes how Place, Mate, the painter and the pen catch | The hard-coded 2 in and 12 in in `main.js` | S |
| F2 (built in part, 2026-12-06; "Both" as a question after the base run is filled: **Add uppers over run A**; the standard widths offered first: "36 in + 21 in") | A wall (or half wall or invisible wall) with no run on it, with the **Run** tool or from **2 · Runs** | One pop-over: **Base**, **Uppers** or **Both**; depth and heights from the project; **Fill with** a list of cabinets that fit the free length between doors and windows, each with its width; a countertop tick for base runs | The run, its cabinets side by side from the wall's corner, each on its ladder when the project base is a ladder, the top, labelled A1, A2 ..., in one undo step | "Run along it", "Draw a run", "Add uppers over the base runs", Generate + Place + "Fill the run" for a plain run | M |
| F3 (built in part, 2026-12-06: space left on a run is filled from its own line with **Fill the 28 1/2 in**; the appliances beside a cabinet were built earlier) | A cabinet's left or right side on a run | **Add cabinet** (the kinds that fit the space left), **Add refrigerator**, **Add dishwasher**, **Add range**, **Add filler** | The cabinet or appliance against that side, the run grown or split to hold it, its clearances kept, its ladder with it | **2b · Appliances › On run / Add**, Cabinet › **Place › Right of / Left of**, Rows › **Filler / Scribe filler / New cabinet** | M |
| F4 (built in part, 2026-12-06: Generate makes the ladder) | A cabinet (the ladder is made with it) | The cabinet's checks show its ladder's line: length, depth, "on the floor"; **Put it on the floor** when it is not | A base frame is made with every base cabinet when the project base is a ladder; a row's frames are joined when cabinets meet | **Rows and base frames › Put the row on a base frame** for the common case; the panel stays for splits and lumber choices | M |
| F6 | A cabinet or a row of cabinets (one or several selected) | **Uppers over it** and **Base under it** on the selected cabinets' checks, with the project's depth and heights shown | An uppers run over exactly the row's span (stopped by windows and tall cabinets), filled with uppers one per base cabinet below, joints lined up, the project's depth; or the reverse, a base run under an uppers row | **2 · Runs › Add uppers over the base runs / over run X**, **2b › Add uppers over fridge** for a run with cabinets | M |
| F7 | **New cabinet** (a button at the top of the Cabinet panel) | A cabinet started from the project alone: its sheet, ladder base with no toe kick, height for its kind, pulls, and one of the shop's standard widths | Nothing until **Generate**; the panel no longer silently edits the cabinet it just made | The click on empty space that today starts a new cabinet; the draft copied from the last cabinet | S |
| F5 | Nothing: the strip at the top of the Room panel | One list of findings across both plugins (room check, rows, doors that cannot open, a frame off the floor, a cabinet not the project's), each with its button | Nothing new is made; fixes act as they do now | The checks spread over the Room panel, the Rows panel and the Cabinet panel's **Checks** | M |

Order: F1, F7, F2, F3, F6, F4, F5. F2 and F3 need the room plugin to ask the cabinet plugin to build (a plugin-to-plugin request through the platform, or one plugin). F4 needs the base-frame follow fixes of 2026-12-05.

### F2 in detail: a run from one pop-over

**Built 2026-12-06 (`feature/run-fill`), in a smaller form than planned below.** What is built: drawing a run (the Run tool, or one **Fill wall with a run**) shows, at the top of the Room panel under the Place buttons, "Run B is empty · 57 in. Fill with:" and a button for each of **1 ×**, **2 ×** and **3 ×** the run's length divided by it, each offered only when the Cabinet generator's planner accepts that width, then **Leave it empty**. The room asks the Cabinet generator "what fills this run" once for each run and length (`plugin.ask`, ADR-0015) and, on a press, asks it to make the cabinets: one batch, named "B1 · Base 1", "B2 · Base 2", started as the Cabinet panel starts a cabinet of that kind (the project's height for it, no toe kick under a ladder base, the project's pulls); on a project with a ladder base the base or tall row is then put on its ladder (a second undo step). The run stays as drawn and the room saves nothing for it. A run picked in **Runs** that is empty shows the block too. What is not built: the pop-over with **Both**, the standard widths packed from the corner, the countertop tick, uppers stopped by windows as a choice (a window in the way is refused with its line), and one undo step for the cabinets and their ladder. The plan as written:

- **Length and free spans.** The wall's length less doors and walkways (and windows for uppers), as `runsAlong` works it out today. Each free span of at least 9 in is one run.
- **Fill with.** For each span, widths that fit: the project's standard widths (the owner's 25 in pantry, 15 in drawer base, 24 in sink base, 36 in and 30 in bases) packed from the corner, the remainder as a filler when under 9 in or as a wider last cabinet. Three suggestions at most, the first chosen. "None" leaves an empty run as today.
- **Both.** Base and uppers in one step: the base run's cabinets, then uppers over them from the project's upper bottom to the ceiling less the gap, stopped by windows.
- **Refusals** (each one line, with the change): the span under 9 in; an upper over a window; a depth deeper than the wall's free depth at a corner; a cabinet width the planner refuses for its fronts or pulls (the planner's own line).
- **Tests.** Unit: the widths offered for a 112 in wall with a 36 in door; a window stopping uppers; a half wall refusing uppers. Browser: one click makes run A with three cabinets on ladders under a top; one undo takes all of it. Byte-for-byte: a cabinet made by F2 has the same parts and cut files as one made from the Cabinet panel with the same settings.

### F3 in detail: add at a side

- **Where.** Click a cabinet's side face with Select, or the **+** that shows at each free side of the selected cabinet. A side against a wall or another cabinet shows no **+**.
- **What fits.** The space from that side to the next thing on the run (a cabinet, an appliance's clearance, the wall, the run's end). Cabinets whose width fits; appliances whose width with clearances fits; a filler of the whole gap when under 9 in.
- **Refrigerator.** The owner's fridge wall is a pantry, the fridge, a pantry, a cabinet over ([ROADMAP](ROADMAP.md) 2d). After **Add refrigerator** the cabinet over it is offered in the same pop-over, as the Cabinet panel's "Cabinet over the fridge" does today.
- **Growing the run.** On a wall with length left, the run grows by what was added; across the run's end into free wall, the run extends; into a door, refused.

### F6 in detail: uppers over a row, a base under one

- **What exists.** `uppersOver` (room.js) already makes empty uppers runs over base runs, minus doors, windows and runs already there, from the hidden "New run: Uppers" sizes; `overAppliance` makes a run tied to an appliance (`over`); the Cabinet panel's "Cabinet over the fridge" is the one case that makes a cabinet over something. Nothing makes uppers over a row of cabinets, and nothing makes a base under uppers.
- **The flow.** Select a cabinet, or several in one row. The checks under it show one line: "Uppers over this row: 60 in, 12 in deep, 30 in high, from 54 in." with the button. The run spans the row (not the whole wall), so a pantry at the end is not covered; a window in the span stops it and the line says so. The uppers are one per base cabinet below, same widths, so the joints line up; a base cabinet under 9 in shares an upper with its neighbour. **Base under it** is the mirror for a row of uppers, the base cabinets the project's depth and height.
- **Refusals.** No project heights ("Set the heights in Project setup first"); the row is on a half wall ("Uppers hang on a full wall"); a tall cabinet in the row ("Pantry 1 reaches the uppers: it is left out"); a span under 9 in.
- **Needs.** The room plugin asking the cabinet plugin to build (as F2), the uppers depth from the project heights rather than `settings.wall`, and the preset "wall" with the fill widths.

## What the owner found on 2026-12-06, and the fixes

The owner laid out a fridge wall (`broken-runs.shz`: a tall run with a pantry, a 57 in base run and a 57 in uppers run with nothing in them, a second pantry past a fridge opening, one 24 in ladder) and found five things. Three are flows above that were planned and not built (F2, F3, F4). Each finding below has what the code does today, read from the code on 2026-12-06, and its fix. The fixes are small branches, in this order, so each one lands working.

| # | The owner's words | What the code does today | Fix | Branch |
|---|---|---|---|---|
| 1 | "'Put the row on a ladder base' works on one cabinet, but when I create a second cabinet on the row, not attached, it doesn't create the base." | A ladder is made once, for the row as it is then. Nothing lengthens it when a cabinet joins the row (`generate` never reads `bases`). The second pantry touches the first through its 36 in fridge opening, so it is in the row; because the first stands on a ladder, the row view shows only **Select Base frame 1** and offers nothing. The one way out is to select the ladder itself and press **Fit to the row again**. The new pantry stands at the ladder's height because it copies its neighbour's, with nothing under it. | The row view says "Pantry 30 is not on the ladder base" with one button, **Fit the ladder to the row**. After **Generate**, a cabinet that joined a row with a ladder gets the ladder fitted at once, and the status says so. | `feature/ladder-with-row` |
| 2 | "Upper wall cabinets NEVER get a base." | **Put the row on a ladder base** is offered for any row, uppers included: the ladder would be built at the uppers' bottom, 55 in up, and the uppers lifted by its height. A moved upper with no ladder can be given one by the follow code too. No test covers either. | Uppers never get a ladder: no button for a row of uppers ("Uppers hang on the wall: no ladder base"), a ladder never runs under an upper that stands in a row with floor cabinets, and the follow code never makes one for an upper. | `feature/ladder-with-row` |
| 3 | Both pantries are labelled "A1". | A new cabinet's name is the last one's with its number raised: "A1 · Pantry 29" gives "A1 · Pantry 30", label and all. | A new cabinet's name starts without the label; the room labels it when it stands on a run. | `feature/ladder-with-row` |
| 4 | "I feel like place the cabinet is hidden." | **Place a cabinet** is in the Room panel's **4 · Cabinets** group, which is folded shut when the panel opens. | A cabinet that is on no run shows at the top of the Room panel, above the groups, with its button: **Place Pantry 30**. The group keeps the table. | `feature/place-in-sight` |
| 5 | "Placing the cabinet on the walls requires them to be visible. I'd like to place it while the walls are low or hidden." | In the code, Place reads the room's wall lines and the floor point under the cursor, not the drawn walls, so hidden walls should not matter. The owner sees otherwise, and there is no low setting at all: only **Hide walls**, inside the folded **1 · Room** group. | First a browser test that hides the walls and places a cabinet on a wall: if it fails, the cause is fixed. Then **Walls: Full, Low, Hidden** beside Snap at the top of the Room panel. Low draws the walls short so the floor shows; the room keeps its real height for everything else. | `feature/place-in-sight` |
| 6 | "I added a run, and upper and lower cabinets were highlighted but nothing was added. I was not asked how I wanted to add them? One long run, split in the middle?" | A run is a strip on the floor or the wall and nothing else. The room plugin cannot make a cabinet, and no code anywhere splits a run's length into cabinets. The status after drawing says "Click Place a cabinet", which needs a cabinet that does not exist yet. | F2, built: drawing a run asks **Fill with**: one cabinet, two the same, three the same (each offered only when the planner accepts that width), or none. The cabinets are made on the run, on their ladder, labelled. Needs the room plugin to ask the cabinet plugin to build (below). **Built 2026-12-06** as above; the ladder is a second undo step. | `feature/run-fill` |
| 7 | "Why do I need to create a run to add an appliance? Why can't I create a pantry, and then snap an appliance to its right or left?" | An appliance is stored on a run, at a distance from the run's left end, and **Add** always takes the first free gap. There is no "beside this cabinet". A base run makes a countertop; a tall run does not, so a refrigerator's run has none. | F3, the appliance half: with a cabinet selected, the Room panel offers **Add refrigerator right of Pantry 29** (and left of). The run it needs is made or lengthened for it. Where the cabinet has an appliance opening on that side, the appliance goes in it. | `feature/appliance-beside` |
| 8 | "I should be able to right click a face and have the cabinet snap to that face." | The 3D view's right-click menu holds only the app's own commands: a plugin cannot add a line to it, and a plugin's command is not told what was clicked. A right-click on a face also selects what it landed on, so the cabinet that was selected is no longer the selection. | A plugin can add a line to the view's right-click menu, and its command is told the face under the cursor and what was selected before the click. Built: the room adds **Put the cabinet against this face** to that menu on a face. A wall's, half wall's or invisible wall's face (the full wall or its low stand-in): the selected cabinet's back goes on it at the clicked place, as Place puts it. A cabinet's side: the selected cabinet goes beside it on its run, side to side, backs in line, past its end panel or filler, on the same floor (the floor or a ladder's top, never the clicked height). Any other face says what to right-click; a cabinet on no run says to place it first. | `feature/face-menu` |
| 9 | "It's still forcing it [the refrigerator] to go on a run. I just want to be able to snap it to items just like any other cabinet." "I could not add a stove." "I can't snap the wall cabinets above the base cabinets on the walls." "The app should have built 3 runs in my file." (`still-fckd+trash_norange.shz`, 2026-12-06) | An appliance went only on a drawn run of its kind with room. Cabinets made "Right of" one another stood on no run, and one cabinet 2 in past the wall's end refused the run for the whole row. A wall cabinet made beside a base cabinet stood at ladder height, and Place carried it to the wall at that height, into the base cabinets. | Built 2026-12-06: **Appliances › Place a refrigerator** carries it with Place, and its run is made or lengthened where it is put; a cabinet made or moved against a wall is put on a run at once, and a row keeps what fits; Place hangs a low upper at the uppers' bottom, in line with the base cabinets under it. Not built: a wall cabinet is still generated at floor height beside a base cabinet (it is placed afterwards), and a run keeps the length a cabinet left when it is moved away. | `feature/place-anything` |

### What the last three need from the platform

- **One plugin asking another to do something** (6): a request by name with plain data, declared in both manifests, refused unless both declare it. The room asks the cabinet plugin "make these cabinets on this run". Today there is no such call: plugins can only listen to events and read the model. This is the "plugin-to-plugin request through the platform" that F2 and F3 were waiting on. Decided here: build it, as the smallest thing that works, with a permission of its own.
- **A line in the right-click menu** (8): a plugin declares a menu line for the 3D view; the app shows it when the click is on what the line is for (a face), and tells the plugin which face was clicked and what was selected before.
- Neither changes a saved file or a cut file.

### The order, and who builds what

1. `feature/ladder-with-row` and `feature/place-in-sight`, side by side: they touch different plugins.
2. `feature/appliance-beside`: the room plugin only.
3. The platform request, then `feature/run-fill`.
4. The right-click menu, then `feature/face-menu`.

Each is built by a small worker from a written brief, and every change is read before it is pushed. Each brief names the files, the words on screen, and the tests; the two that need a design first (the platform request and the right-click menu) get one before any code.

### Not fixing

- The file holds eleven saved copies of the room. They are kept on purpose so Undo finds the room it brings back, the newest twenty at most. About 17 KB. Left as it is.

## What a walk through the screens found

Two reviewers walked the room and cabinet flows on 2026-12-05, reading every status line, help note and refusal (from the code, not clicked through). What they counted:

| Job | Clicks and keys | Panel switches | Section headers opened |
|---|---|---|---|
| A room with a door and a window, two base runs, uppers, a fridge, a top, before any cabinet | about 45 | the Plugins pane once, then Room layout to Cabinet generator and back for each kind of cabinet | 7 or more; the sections are one accordion, so each opens by closing the last |
| A 25 in pantry, a 15 in drawer base, a sink base, the row on a ladder | about 22 | 2 | 1 |

Three steps in the cabinet flow are not in the shop workflow page at all: a click on empty space to start a new cabinet, that the new cabinet is selected after **Generate** so the panel then edits it, and clicking a cabinet to see its row. The owner's words for this: the instructions do not make sense.

### Silent changes to stop

Each of these moved or changed something without a word on the screen. They break the fail-closed rule and are fixed before, or with, the flow that touches them. Checked against the code on 2026-12-06: the last column says what is done and what is still open.

| What happens | Where | Fix |
|---|---|---|
| A base cabinet carried over an uppers run is dropped on it, at the uppers' height; the status says "Click to put Base 1 on run B" | `spotFor` sorts runs by kind but never filters; `whyNot` does not check kind; `addSpot` does (`runTakes`) | Done. Place uses `runTakes`: a run of the wrong kind is not a target, the status says "Run B is uppers" |
| "Add refrigerator" with "On run —" puts it on the first tall run | `applianceAction` falls back to the first run of the kind | Done. Refuse: "Pick the run first" (gone with F3) |
| A fridge is added at the first free gap, not where the owner looks | `addAppliance` with no `at` | Done, 2026-12-06: with two or more spaces that hold it, **Appliances › Add** is a button for each ("Add range at its right end (30 in)"). The appliance beside a selected cabinet goes where you say. |
| "Walls on the other side" with no wall picked flips wall 1, and drops the runs and doors on the flipped walls | `flipWalls`, `Number(editWall) \|\| 0` | Done. The button names the wall; a confirm lists what goes |
| "Remove wall 2" drops its runs and doors | `removeWall` | Done. Confirm: "Remove wall 2 and the run and door on it?" |
| "Remove the room" drops the appliances; the confirm does not say so | `clearRoom` | Done. Say it |
| "Set runs to the project's heights" also changes the countertop thickness | `snapRuns` | Done. Name both in the button |
| "Add uppers over the base runs" uses the hidden "New run: Uppers" depth, which can differ from the project's, and makes empty runs with no message | `uppersOver(room, runs, settings.wall)` | Done in part (2026-12-06): it says what it made and with which depth and heights, and one new run asks what to fill it with. The sizes are still the panel's **New run: Uppers** ones. |
| Esc, or picking any other tool, commits the walls drawn so far as an open chain | the painter's `onCancel` and `onDeactivate` | Done: the status says "3 walls drawn. Next: Run, along a wall." |
| A typed door or window top is clamped to the wall height without a word | `addSpan`, `paintRoom` | Done. Say "Top set to the wall's 96 in" |
| A click more than 12 in from a wall does nothing and says nothing | `reach()` | Done. Status: "Nothing near: click within 12 in of a wall" (and F1's snap distance) |
| The next new cabinet starts from the last one: its end pieces, appliance opening, blind corner, sink, hinge and pulls carry over | `draft = { ...typed, name }` after Generate | Done. F7: a new cabinet starts from the project |
| **Start from** right after **Generate** rebuilds the cabinet just made as the new preset, renamed, because the new cabinet is selected | the select after Generate | Done. F7: a **New cabinet** button; the panel says whose settings it shows |
| **Start from** throws away a width typed before it | `applyPreset` sets the preset's width | Done. Keep a typed width |
| Typing a thickness clears the sheet's name, so the cabinet is no longer "the project's sheet" | the Sheet select's "Typed below" | Done. Keep the sheet; say when the thickness differs |
| The Place choice, filler and base are kept per app, not per document, and change after a corner cabinet | app storage `place`, `filler`, `base` | Done. Keep them with the document; show the choice on the Generate button ("Generate right of Pantry 1") |
| "Cabinet over the fridge" applies the wall preset over the panel's settings and ignores the Depth field | `overFridgeNow` | Done in part: the Depth field is used. The wall preset is still applied over the panel's settings. |

### One name for one thing

The same action or value has several names on screen. Each gets one.

| Thing | Names today | One name |
|---|---|---|
| Uppers | "Uppers (wall cabinets)", "wall run", "Add uppers over the base runs", "Add uppers over fridge" (an empty run), "Cabinet over the fridge" (a cabinet) | **Uppers** for the run and the cabinets; "over" always makes cabinets |
| Change a wall's length | **Pick**, **Change wall** select, the wall table, "pick Wall" in the first status line | **Pick**, and a click on a table row is Pick; the status says "Click Wall" |
| Doors and windows | the painter's Door and Window, **3 · Doors and windows** with "Mark a", two Sill fields writing one setting | The painter; the section keeps the table only |
| Depth | "Depth" (new runs), "Depth" (the picked run), "Cabinet over it: depth", "Depth over the fridge" | "Depth of new runs", "Depth of run B", one fridge-cabinet depth |
| Label cabinets | "Label cabinets by run", "Label cabinets", "Labels out of date" | **Label cabinets** |
| Rebuild a cabinet | "Replace it with these settings", "Rebuild it anyway", "Add another like this" | **Rebuild** and **Add another** |
| Blind corner | "Right end in the corner", "Make Base 1 blind right", "Blind corner base" | "Blind: right end in the corner" |
| The ladder | "base frame", "ladder", "frame", "sleeper" (its parts) | **Ladder base**, as Project setup says; sleeper and rail stay as part names |
| Not the project's | "Not the project's", "Differs" | **Differs from Project setup** |
| The sink | **Start from** presets, Layout's "Farmhouse sink", Ends' "Farmhouse (apron-front) sink" and "Sink width" | One **Sink** group on a sink base only |

### Sections in the order you work

- **Room panel:** today 1 Room, 2 Runs, 2b Appliances, 3 Doors and windows, 4 Cabinets, 5 Countertops, 6 Lights. The order a person works is walls (with doors and windows painted in), runs, cabinets, appliances, tops, lights. Section 3 duplicates the painter and goes. Numbers go too: the Room panel's "4 · Cabinets", the Cabinet panel's "4 · Materials" and Project setup's "4 · Cabinets" are three different fours.
- **Cabinet panel:** about 104 fields in 11 groups. For this shop a cabinet differs from the project on about 15: start from, name, where it goes, width, height, depth, style, shelves, drawers, doors and hinge side, blind corner, end pieces, appliance openings, the sink, the fridge cabinet's depth. Those stay open. The other nine groups fold under **More**, each with one line that says what it is set to and "from Project setup" when it is. **Test cuts** is not a cabinet setting and moves beside Nesting; **Cuts and holes** is a check and moves to the checks.
- **Units on every number.** The panels print lengths with no unit ("24 × 34 1/2 × 23 1/4", "60 long", "the width 15"), some with a hard-coded unit the document may not use ("fronts 1 mm"). Every printed length carries the document's unit. The exact lines are in [ONE-FLOW-TEXT.md](ONE-FLOW-TEXT.md).

The words to change, line by line with rewrites, are in [ONE-FLOW-TEXT.md](ONE-FLOW-TEXT.md).

## What else to streamline

What came up while planning, beyond the room. Each a candidate, none decided; sizes are guesses.

| Candidate | Today | Proposal | Size |
|---|---|---|---|
| Plugins on by default | The guide's step 2 is "turn on Room layout in the Plugins pane once". | This shop's build starts with the room and cabinet plugins on. | S |
| The Cabinet panel's eleven sections | 110 fields over 11 sections; Project setup already decides most of them. | **Start from**, name, size and layout open; the other nine sections folded under **More**, and each shows a line only where this cabinet differs from the project (as **Not the project's** already does). | M |
| Generate, then Place | A cabinet is born "apart" or "Right of", then placed on a run from another panel. | With F2 and F3 a cabinet is born on its run. **Generate cabinet** stays for a cabinet made apart. | Comes with F2/F3 |
| One job folder, one button | CNC files, Carbide Create files, Build plans and the Review file are four buttons in two places (Nesting, Shop menu). | **Save the job** writes the job folder in one go: the files, the run sheet, the plans and the review zip, after the "Before you cut" check. The four stay for a single piece. | M |
| Before you cut | Findings live in five places: the room check, the Rows panel, the Cabinet panel's checks, the nesting refusals, and Project setup's "Not the project's". | One list, where the files are saved, every line with its button; cut files refused while an error stands (fail closed, as now). F5 is its first half. | M |
| Type a place while placing | Walls take a typed length (Tab, type, Enter). Place does not. | While a cabinet is carried, Tab, type a distance from the run's left end, Enter. | S |
| The owner's appliances | Appliance kinds start at labelled starting sizes. The owner's fridge, range and dishwasher are known ([refrigerator research](research/refrigerator-enclosure-sources.md)). | Project setup keeps the owner's appliances by model, as it keeps pulls and runners; **Add refrigerator** offers "Samsung (yours)" first. Numbers from the makers' sheets only. | S |
| Walls: three ways to change one | **Pick**, **Change wall** select, and the wall table. | Pick is the way; the table shows lengths and a click on a row is Pick. The select goes. | S |
| The floor, visible | Z is invisible until a cut is wrong. | The status line shows "on the floor" or "on ladder, 3 1/2 in" for the selected cabinet; F5 lists anything off. | S |
| Countertops and lights | Sections 5 and 6 of the Room panel. | The top is a tick in F2; its thickness and overhang stay in 5. Lights stay. | Comes with F2 |
| The three panels | Room layout, Cabinet, Rows and base frames, each with its own numbering. | Two: **Room** and **Cabinet**; the Rows panel's base-frame plan and lumber choices move under the cabinet's **Base** section (F4). | M, after F4 |

## What does not change

- A saved kitchen opens with the same cabinets in the same places; its cut files are byte-for-byte what they were, and a test says so for every flow.
- Every number a cabinet is cut from still comes from a maker's sheet, the owner's calipers or a labelled starting value.
- The planner's refusals are the same refusals, shown earlier.

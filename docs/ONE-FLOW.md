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
| F2 | A wall (or half wall or invisible wall) with no run on it, with the **Run** tool or from **2 · Runs** | One pop-over: **Base**, **Uppers** or **Both**; depth and heights from the project; **Fill with** a list of cabinets that fit the free length between doors and windows, each with its width; a countertop tick for base runs | The run, its cabinets side by side from the wall's corner, each on its ladder when the project base is a ladder, the top, labelled A1, A2 ..., in one undo step | "Run along it", "Draw a run", "Add uppers over the base runs", Generate + Place + "Fill the run" for a plain run | M |
| F3 | A cabinet's left or right side on a run | **Add cabinet** (the kinds that fit the space left), **Add refrigerator**, **Add dishwasher**, **Add range**, **Add filler** | The cabinet or appliance against that side, the run grown or split to hold it, its clearances kept, its ladder with it | **2b · Appliances › On run / Add**, Cabinet › **Place › Right of / Left of**, Rows › **Filler / Scribe filler / New cabinet** | M |
| F4 | A cabinet (the ladder is made with it) | The cabinet's checks show its ladder's line: length, depth, "on the floor"; **Put it on the floor** when it is not | A base frame is made with every base cabinet when the project base is a ladder; a row's frames are joined when cabinets meet | **Rows and base frames › Put the row on a base frame** for the common case; the panel stays for splits and lumber choices | M |
| F5 | Nothing: the strip at the top of the Room panel | One list of findings across both plugins (room check, rows, doors that cannot open, a frame off the floor, a cabinet not the project's), each with its button | Nothing new is made; fixes act as they do now | The checks spread over the Room panel, the Rows panel and the Cabinet panel's **Checks** | M |

Order: F1, F2, F3, F4, F5. F2 and F3 need the room plugin to ask the cabinet plugin to build (a plugin-to-plugin request through the platform, or one plugin). F4 needs the base-frame follow fixes of 2026-12-05.

### F2 in detail: a run from one pop-over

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

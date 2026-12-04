# Room layout

A sample Sawhorse plugin (plugin API 1). Draw a kitchen on the floor (its walls, its cabinet runs, its doors, windows and walkways), then put the cabinet generator's cabinets on the runs. Each cabinet snaps back to the wall, against its neighbour, and is named by its place: **A1 · Base 1**, **A2 · Drawer base 2**. The room is left out of the cut list, so Nesting cuts the whole kitchen at once, and every part's label says which cabinet it goes to.

## Use it

Enable **Room layout** in the Plugins pane (it asks to read and change the model, add a panel and tools, and keep settings). Its panel has five numbered groups, one open at a time, and above them the **check**.

**Sketch first.** **Sketch the room** (or the **Sketch** tool) draws the same room with its walls not raised: only flat marks on the floor, readable from the top view. A wall is a solid line (broken at a door or walkway), a half wall a dotted line, an invisible wall a dashed line. Half walls, invisible walls and runs can be drawn in a sketch before any wall, and runs, doors and the check work as in a raised room. **Raise the walls** makes them solid; **Back to the sketch** takes them down again (the runs and openings stay). A room saved before the sketch existed is a raised room and builds what it always did. Countertops are solid in a sketch too. A sketch says whether its walls close (and by how much when not, with **Close the room**) and flags opposite walls of a square four-wall room that differ in length. **Change wall** (Room) types a wall's length: the corners after it move with it.

1. **Room.** **Draw walls**, then click the room's *inside* corners on the floor: what your tape measures. Type a length and press Enter for an exact wall, toward where the cursor is. Click the first corner to close the room, or double-click to stop at an open end (an L or a galley wall). Wall height and thickness are in the panel: 8 ft by 4 1/2 in to start (a 2 x 4 stud and drywall both sides; metric 2440 x 115 mm). The thickness goes outward, so the inside stays as measured. An open chain has the room on its left as drawn. **Walls on the other side** flips it. **Hide walls** hides them (the tag *Room walls*) so the cabinets show from any side.
   **Half walls.** **Draw a half wall**, click where it starts (it snaps onto a wall's face within 2 in) and where it ends, or type its length. Its height and thickness are in the panel: 34 1/2 in by 4 1/2 in to start, as high as a base cabinet. For a thin spine, type 3/4 in. Runs go on either face. A peninsula is a half wall with a base run on each face: one countertop covers both runs and the wall between them. **Change half wall** sets its length, height and thickness. Removing it removes its runs too.
   **Invisible wall.** **Draw an invisible wall** is a half wall of no thickness: nothing solid is built, only a thin mark on the floor (on the walls' tag), and its two faces are one line, so base runs of different depths (24 in and 12 in) go back to back on it and share one top, front to front. **Change half wall** sets a thickness above 0 again. On a line only, a cabinet deeper than its run (a 34 1/2 in box on a 12 in run) is Placed with its front in line with the fronts of the run's cabinets (the run's depth when it has none) and its back past the line; it is on the run while its front stays within 1 1/2 in of that line, needs no warning, may not overlap the other face's cabinets, and stands in that run's way like a blind corner base, so the other run's cabinets pack past it. A run on a line with free space where the other face's run has no cabinet says how deep the space is: "up to 36 deep here, through to run A's fronts".
2. **Runs.** Choose **Base**, **Uppers (wall cabinets)** or **Tall**, its depth and its cabinets' height (and for wall cabinets how high their bottoms are: 54 in, 18 in over a 36 in counter, or 1400 mm). **Draw a run**, click on a wall where it starts, then where it ends, or type its length. Points snap to the wall's ends, doors and other runs' ends within 2 in (50 mm), else to a 1/2 in (10 mm) grid. Runs are lettered A, B, C. A base or tall run started beside a door stops at it. A base run is a strip on the floor, a wall run a strip on the wall where its cabinets hang. **Change run** moves or resizes one by number. On a half wall, runs on the two faces snap to each other's ends so back-to-back cabinets line up. Uppers go on the room's walls only.

   **Run along it.** **Along** picks a wall, or either face of a half or invisible wall; **Run along it** lays a run of the chosen kind along all of it, stopping at doors and walkways (and windows, for uppers), at a run already on that face, and at another run's strip in a corner. What is left in pieces of 9 in or more becomes runs. Uppers go on full walls only.

   **Project heights.** When Project setup has heights, a new room's wall is as high as the ceiling, a new base run as high as the base cabinets (counter less the slab), a new wall run starts at the uppers' bottom and is as high as they are (ceiling less the gap, less that bottom), a new tall run reaches the uppers' top, and the top is the slab's thickness, so **Add uppers over the base runs** makes uppers at those sizes. The check then says which runs are not at those heights, with **Set runs to the project's heights** (one undo step, runs only: no cabinet moves or changes size). Heights that do not add up (a gap past the ceiling, uppers below the counter) are ignored whole, and with none everything is as before.

   **Add uppers over the base runs** makes a wall-cabinet run over each base run on a room wall, at the panel's upper sizes. It leaves out windows and doors in their band, uppers or tall runs already there, and any gap narrower than a 9 in cabinet. **Change run** has the same button for one run.

   **Countertops** (group 5, on to start) follow the cabinets: a top over a base run goes from its first cabinet's side to its last's, as far out as their fronts plus the overhang (1 in, 25 mm), on the highest cabinet's top, 1 1/2 in thick (30 mm; the project's slab when it has heights). A run with no cabinet keeps the top of its drawn size, and cabinets within 2 mm of the run's ends, depth and height make exactly the run's top. On a half wall, one top covers both faces' runs from front to front, along all of them. Cabinets placed after the room was built do not move the tops in the model until **Fit the countertops to the cabinets** (a button the check shows when they differ). The group also gives a rough **area** for an estimate: a line per top and a total in square feet (square metres in a metric document), counting a corner where two tops overlap once. Sink and cooktop cut-outs are not taken off.
3. **Doors and windows.** Choose **Door**, **Window** or **Walkway**, its top (and a window's sill), then click its two edges on a wall or type its width. The wall is built around it: open full height to the top for a door or walkway, below and above for a window.
4. **Cabinets.** Make a cabinet with the Cabinet generator, then **Place a cabinet** (or the **Place** tool). The selected cabinet is picked up, or click one. Move over a run: an outline shows where it goes, green when it fits. It snaps against the cabinet beside it or the run's end within 2 in, else to the grid from the run's left end. Click to drop it. Its back goes on the wall, its width along the run, left to right as you face the wall, on the floor (or the base frame it stood on) or at a wall run's height. Every cabinet on that run is labelled again in the same undo step.
   For a cabinet that is on no run (made apart, say), select it: the panel offers **Add Base 3 to run A**, one button per run that takes its kind and has a free space at least its width (with none selected, for the first five such cabinets). It goes at the first free space from the run's left end, skipping what stands in the run's way, back on the wall and doors to the room, labelled with the run in one undo step; when no run has room, a line says so and nothing moves. A cabinet up to 16 in deep counts as a wall cabinet, except that one as high as a base run's cabinets (a 12 in bar-side base) is taken by that base run too; a cabinet in a group, tilted or scaled is not offered.

**Which run.** A cabinet is on a run when its back is on the run's wall or up to 1 1/2 in in front of it (never in the wall), it is square to it and faces the room, it overlaps the run, and it stands at the run's height (base and tall runs under 12 in from the floor, wall runs above). That is found from where it stands, so it survives moves, rebuilds and saves. **Labels** count left to right along each run.

## The check

It runs after every change. Errors (red) are things that would not fit or would be built wrong. Each one that has a one-click fix has its button under it.

| Finding | Tone | Fix |
|---|---|---|
| A run shorter than its cabinets, counting what another run's cabinet takes (says by how much) | error | make a cabinet narrower or take one off |
| A cabinet past its run's end | error | **Close gaps in run A**: side by side from its left end |
| Two cabinets in each other (in a corner, or two runs on one floor) | error | Place one again |
| A base or tall cabinet in a door or walkway | error | Place it elsewhere |
| A wall or tall cabinet over a window | error | Place it elsewhere |
| A base or tall run crossing a door | error | **Stop run A at the door** (or window or walkway; split in two when it is in the run's middle) |
| A cabinet standing in a half wall | error | **Place it** (starts the Place tool on that cabinet) |
| A cabinet in a wall, even a little (over 0.5 mm) | error | **Place it** |
| A cabinet by a run but turned to face the wall, or tilted | error | **Place it** |
| A cabinet higher than the walls | error | a shorter cabinet, or a lower run |
| Two runs overlapping on one wall (base and tall share the floor, wall and tall the wall), or a run past its wall's end | error | **Change run** (a run past its wall's end has a **Change run A** button that opens that run) |
| Two openings overlapping on one wall | error | change one |
| A half wall higher than the base cabinets under its shared top | warning | **Make H1 34 1/2" high** |
| A countertop over a base cabinet above a window's sill (the panel's top thickness) | warning | |
| A cabinet deeper than its run | warning | |
| Runs not at the project's heights (with project heights only) | info | **Set runs to the project's heights** |
| A wall or tall cabinet above the project's upper bound | warning | |
| A wall cabinet whose bottom is not where the project's uppers start | warning | |
| A base cabinet whose top is not at the project's base-cabinet top | warning | |
| Labels out of date (a cabinet moved, rebuilt or renamed) | warning | **Label cabinets** |
| What is left over on a run, with where: at its left or right end, or between two cabinets or a cabinet and the corner (space another run's cabinet takes is not left over) | info | **Close gaps in run A** when it would move a cabinet; else fill it from the Cabinet panel's Rows and base frames |
| Cabinets on no run | info | Place |

Where two runs meet in a corner, they overlap by the depth of the first, and a cabinet of the first run (a blind corner base, with its doors and fillers, as its box) stands in the second run's strip. That cabinet is an **obstacle** to the second run: any cabinet not on it that overlaps the band its cabinets occupy (the run's length, from the wall to their furthest front, doors included) and shares their heights (a wall cabinet does not block a base run; touching is not overlapping). Space an obstacle takes is not left over, **Pack** starts a cabinet at an obstacle's far edge instead of inside it, and a run whose cabinets no longer fit around it says by how much it is short. A cabinet that is an obstacle to another run is held: **Pack** never moves it, and packs the others toward it.

## What it makes

One group, **Room**, at the top of the model, locked. Each wall piece (a solid named *Wall 1*, ...) and half wall (*Half wall H1*) is on the tag **Room walls**, each run's strip (*Run A*, ...) on **Room runs**, and each countertop (*Top A*, *Top H1*) on **Room tops**. Its materials are *Room wall*, *Run, base*, *Run, wall*, *Run, tall* and *Countertop*. The group is **left out of the cut list** (`set_include` false): listed, greyed, never nested, so the Cut list and Nesting count only the cabinets. Cabinets are not changed but moved (`transform`) and renamed (`rename` on the instance). Their parts and their cabinet generator settings stay as they were.

Every change rebuilds the group, one undo step each ("Run A", "Mark a door", "Place Base 1 on run A", "Pack run A"). The room's sizes are kept in the document's plugin storage by the group's id, the last 20 of them, so an undo that brings back an earlier group brings back its runs and openings too.

## Limits

- Walls are straight, between the points clicked. A run or opening stays on one wall. Doors and windows go on the room's walls, not half walls.
- A countertop is a plain slab: no side overhang at a free end, no seating overhang on a side without cabinets, no sink cut-out. Where two runs meet in a corner, their tops overlap (the area counts the overlap once).
- Only cabinets at the top of the model count (components, shown, not on the tag *Test cuts*, not a base frame).
- A cabinet's size is its component's box: doors, end panels and fillers included, the back at the box's back. Which way it faces is read from its parts, not its transform alone: the generator builds a cabinet made Right of, Left of or round a corner from another already turned, under an unturned transform, so the room takes its across from its *Left side* to its *Right side* (front low, back high in those axes). A cabinet with no such sides (not the generator's, or an old one) is read from its transform and its component's box. A part turned by an angle other than a quarter turn counts by its bounding box, so the box is a little roomy there.
- The cabinet generator names a cabinet again when it rebuilds it from outside, and its label goes. The check says so, and **Label cabinets** puts it back.
- No appliance is modelled, and the ceiling is the walls' height. Windows are checked against the cabinets' boxes and the top's thickness.

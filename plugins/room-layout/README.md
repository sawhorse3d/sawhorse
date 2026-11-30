# Room layout

A sample Sawhorse plugin (plugin API 1). Draw a kitchen on the floor (its walls, its cabinet runs, its doors, windows and walkways), then put the cabinet generator's cabinets on the runs. Each cabinet snaps back to the wall, against its neighbour, and is named by its place: **A1 · Base 1**, **A2 · Drawer base 2**. The room is left out of the cut list, so Nesting cuts the whole kitchen at once, and every part's label says which cabinet it goes to.

## Use it

Enable **Room layout** in the Plugins pane (it asks to read and change the model, add a panel and tools, and keep settings). Its panel has five numbered groups, one open at a time, and above them the **check**.

1. **Room.** **Draw walls**, then click the room's *inside* corners on the floor: what your tape measures. Type a length and press Enter for an exact wall, toward where the cursor is. Click the first corner to close the room, or double-click to stop at an open end (an L or a galley wall). Wall height and thickness are in the panel: 8 ft by 4 1/2 in to start (a 2 x 4 stud and drywall both sides; metric 2440 x 115 mm). The thickness goes outward, so the inside stays as measured. An open chain has the room on its left as drawn. **Walls on the other side** flips it. **Hide walls** hides them (the tag *Room walls*) so the cabinets show from any side.
   **Half walls.** **Draw a half wall**, click where it starts (it snaps onto a wall's face within 2 in) and where it ends, or type its length. Its height and thickness are in the panel: 34 1/2 in by 4 1/2 in to start, as high as a base cabinet. For a thin spine, type 3/4 in. Runs go on either face. A peninsula is a half wall with a base run on each face: one countertop covers both runs and the wall between them. **Change half wall** sets its length, height and thickness. Removing it removes its runs too.
2. **Runs.** Choose **Base**, **Uppers (wall cabinets)** or **Tall**, its depth and its cabinets' height (and for wall cabinets how high their bottoms are: 54 in, 18 in over a 36 in counter, or 1400 mm). **Draw a run**, click on a wall where it starts, then where it ends, or type its length. Points snap to the wall's ends, doors and other runs' ends within 2 in (50 mm), else to a 1/2 in (10 mm) grid. Runs are lettered A, B, C. A base or tall run started beside a door stops at it. A base run is a strip on the floor, a wall run a strip on the wall where its cabinets hang. **Change run** moves or resizes one by number. On a half wall, runs on the two faces snap to each other's ends so back-to-back cabinets line up. Uppers go on the room's walls only.

   **Add uppers over the base runs** makes a wall-cabinet run over each base run on a room wall, at the panel's upper sizes. It leaves out windows and doors in their band, uppers or tall runs already there, and any gap narrower than a 9 in cabinet. **Change run** has the same button for one run.

   **Countertops on base runs** (on to start) draws a top over each base run, 1 1/2 in thick (30 mm) and 1 in (25 mm) past the fronts. On a half wall, one top covers both faces' base runs from front to front, along all of them. Tops are on the tag **Room tops** and, like the rest of the room, are not in the cut list.
3. **Doors and windows.** Choose **Door**, **Window** or **Walkway**, its top (and a window's sill), then click its two edges on a wall or type its width. The wall is built around it: open full height to the top for a door or walkway, below and above for a window.
4. **Cabinets.** Make a cabinet with the Cabinet generator, then **Place a cabinet** (or the **Place** tool). The selected cabinet is picked up, or click one. Move over a run: an outline shows where it goes, green when it fits. It snaps against the cabinet beside it or the run's end within 2 in, else to the grid from the run's left end. Click to drop it. Its back goes on the wall, its width along the run, left to right as you face the wall, on the floor (or the base frame it stood on) or at a wall run's height. Every cabinet on that run is labelled again in the same undo step.

**Which run.** A cabinet is on a run when its back is on the run's wall or up to 1 1/2 in in front of it (never in the wall), it is square to it and faces the room, it overlaps the run, and it stands at the run's height (base and tall runs under 12 in from the floor, wall runs above). That is found from where it stands, so it survives moves, rebuilds and saves. **Labels** count left to right along each run.

5. **Under-cabinet lights.** Plans an LED strip under the uppers, from the room as placed. Pick the strip (BTF's FCOB WS2814 RGBW 24 V to start, or type another's volts, watts a metre, cut interval, width and how far one feed runs), the cabinet the driver goes in (**Driver in**, by label), and any cabinets to leave unlit (**Leave out**, "B5, C2").
   - **Lit lengths:** uppers that touch along a wall run with their bottoms level (within 1/4 in of the neighbour's); a cabinet over another (stacked) is not lit. A gap (a hood, a window), a step, a corner or the run's end starts the next one, with a feed of its own.
   - **Each length:** its strip cut to whole segments, 1/2 in short of each end; its watts; its feeds. A length that draws more than 80% of one Class 2 driver (24 V: 96 W, 76.8 W) is cut into pieces wired apart, each on its own driver (and controller): Class 2 outputs may not be tied together (NEC 725.121(B)). A piece longer than the strip's feed run is fed again partway from its driver, the + cut there. **A 5 V or 12 V strip that would need more than one feed is refused: use 24 V.**
   - **Wire:** from the driver's cabinet the shortest way in the wall to each feed: along the walls and up or down, between the plates, over a door's or window's header (12 in over its head) or under a window's sill, round the room either way; x 1.1, plus 18 in at each end. Each piece is fed from whichever of its ends is nearer by that path; a feed over a window comes out of the wall inside the cabinet, above the header (said); the thinnest of 18, 16, 14 and 12 AWG (stranded, at 75 °C) that drops at most 3% over both conductors. None does: refused (move the driver nearer). An addressable strip's data wire over 2 m is said.
   - **Drivers and reels:** the pieces packed onto Class 2 drivers, 80% each; each piece cut whole from a reel (a piece over a reel is spliced, and said). Then the clearances (over the counter, under the ceiling) and what to buy.
   - Every figure and its source: [led-lighting-sources.md](../../docs/research/led-lighting-sources.md). Kept in the document (plugin storage `lights`).

## The check

It runs after every change. Errors (red) are things that would not fit or would be built wrong. Each one that has a one-click fix has its button under it.

| Finding | Tone | Fix |
|---|---|---|
| A run shorter than its cabinets (says by how much) | error | make a cabinet narrower or take one off |
| A cabinet past its run's end | error | **Pack run A**: side by side from its left end |
| Two cabinets in each other (in a corner, or two runs on one floor) | error | Place one again |
| A base or tall cabinet in a door or walkway | error | Place it elsewhere |
| A wall or tall cabinet over a window | error | Place it elsewhere |
| A base or tall run crossing a door | error | **Stop run A at the door** (split in two when the door is in its middle) |
| A cabinet standing in a half wall | error | Place it elsewhere |
| A cabinet in a wall, even a little (over 0.5 mm) | error | Place it again |
| A cabinet by a run but turned to face the wall, or tilted | error | Place it again |
| A cabinet higher than the walls | error | a shorter cabinet, or a lower run |
| Two runs overlapping on one wall (base and tall share the floor, wall and tall the wall), or a run past its wall's end | error | **Change run** |
| Two openings overlapping on one wall | error | change one |
| A half wall higher than the base cabinets under its shared top | warning | **Make H1 34 1/2" high** |
| A countertop over a base cabinet above a window's sill (the panel's top thickness) | warning | |
| A cabinet deeper than its run | warning | |
| Labels out of date (a cabinet moved, rebuilt or renamed) | warning | **Label cabinets** |
| What is left over on a run, at its end or between cabinets | info | **Pack run A** when between |
| Cabinets on no run | info | Place |

A corner is not special-cased: two runs meeting in a corner overlap by the depth of the first, and a cabinet put in that square of the second run is in the first's cabinet. The check says so, so the second run's first cabinet goes past it (a blind corner or a filler).

## What it makes

One group, **Room**, at the top of the model, locked. Each wall piece (a solid named *Wall 1*, ...) and half wall (*Half wall H1*) is on the tag **Room walls**, each run's strip (*Run A*, ...) on **Room runs**, and each countertop (*Top A*, *Top H1*) on **Room tops**. Its materials are *Room wall*, *Run, base*, *Run, wall*, *Run, tall* and *Countertop*. The group is **left out of the cut list** (`set_include` false): listed, greyed, never nested, so the Cut list and Nesting count only the cabinets. Cabinets are not changed but moved (`transform`) and renamed (`rename` on the instance). Their parts and their cabinet generator settings stay as they were.

Every change rebuilds the group, one undo step each ("Run A", "Mark a door", "Place Base 1 on run A", "Pack run A"). The room's sizes are kept in the document's plugin storage by the group's id, the last 20 of them, so an undo that brings back an earlier group brings back its runs and openings too.

## Limits

- Walls are straight, between the points clicked. A run or opening stays on one wall. Doors and windows go on the room's walls, not half walls.
- A countertop is a plain slab: no side overhang at a free end, no seating overhang on a side without cabinets, no sink cut-out. Where two runs meet in a corner, their tops overlap.
- Only cabinets at the top of the model count (components, shown, not on the tag *Test cuts*, not a base frame).
- A cabinet's size is its component's box: doors, end panels and fillers included, the back at the box's back.
- The cabinet generator names a cabinet again when it rebuilds it from outside, and its label goes. The check says so, and **Label cabinets** puts it back.
- No appliance is modelled, and the ceiling is the walls' height.
- Lights: under the uppers only (above-cabinet lighting is not planned yet). A driver in a half wall's cabinet is not routed. The strip's own copper is not modelled beyond its feed run; the strip at full output (all channels) is what is sized. Windows are checked against the cabinets' boxes and the top's thickness.

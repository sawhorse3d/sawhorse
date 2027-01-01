# Sawhorse user guide

Sawhorse is an alpha. This page covers what works today: looking around, drawing, push/pull, measuring, guides and dimensions, the transform tools (Move, Rotate, Scale, Offset, Follow Me), groups and components, tags and scenes, the cut list, materials, paint, styles and shadows, and plugins.

## The first ten minutes

You will make a board, cut a dado across it, and set a shelf in the dado. Everything is keyboard and mouse; nothing needs a dialog.

**Minute 0 to 1: look around.** The screen is the approved layout: menus and view buttons along the top, the tool rail on the left, the 3D view in the middle, a panel on the right, and the **Value Control Box** (VCB) at the bottom right. Middle-drag to orbit around the point under the cursor, right-drag (or Shift+middle-drag) to pan, and roll the wheel to zoom toward the cursor (see Navigating, below). The buttons Iso, Top, Front, Right and Persp jump to the standard views. Shift+Z fits everything in view. The red, green and blue lines are the X, Y and Z axes; their dashed halves are the negative sides. The grid follows your units: 1 in and 1 ft lines in inches, 10 mm and 100 mm lines in metric; View > Grid hides it.

**Units.** A new document is in fractional inches, and the status line at the bottom says so ("Units: fractional inches. Click to change."). To work in millimetres, click that sentence or the unit chip beside the Value Control Box (it reads `in`) and pick **Millimetres**; the same list is under **Edit > Units** (Millimetres, Centimetres, Metres, Decimal inches, Feet and inches, Fractional inches). The choice is kept for your next document, and a `.shz` remembers its own. A typed unit always wins over the document's (`457mm` in an inch document is 457 mm), so you never have to switch just for one value.

**Minute 1 to 3: a board.** Press `R` (Rectangle). Type `3/4, 11 1/4` and press Enter: a 3/4 in by 11 1/4 in rectangle appears on the ground at the origin. You don't need to click in the box first; typing goes straight into it. Press `P` (Push/Pull), type `30` and press Enter: the rectangle you just drew rises 30 in into a solid board. The badge at the top left of the view shows the solid count, face count, volume and whether the solid is watertight. The volume follows the units: cubic inches to one decimal (`in³`) in the inch systems, where a part under half a tenth of a cubic inch reads `< 0.1 in³`, and cubic metres to six decimals, the nearest cubic centimetre (`m³`), in mm, cm and m, where a part under half a cubic centimetre reads `< 0.000001 m³`.

**Minute 3 to 5: a guide and a dado.** Press `Right` (the view button) so you face the board's inner side, then Shift+Z.
1. Press `T` (Tape). Click on the bottom edge of that face. The point turns amber (On Edge).
2. Move the cursor up, type `12` and press Enter. A dashed guide line now runs across the face 12 in up.
3. Press `R`. Hover where the guide crosses the board's front edge: the point turns magenta (Intersection). Click there.
4. Move the cursor up and into the face, type `11 1/4, 3/4` and press Enter. The rectangle crosses the face from edge to edge, so it cuts the face into a strip.
5. Press `P`, type `-3/8` and press Enter. The strip sinks 3/8 in. That's a dado.

**Minute 5 to 8: a shelf.** Press `Iso`.
1. Press `R`. Hover the dado's front bottom corner, at the back of the groove: it turns lime (Endpoint). Click.
2. Move the cursor away from the board, level with the corner. Type `24, 11 1/4` and press Enter. The rectangle starts on a corner rather than inside a face, so its plane follows the cursor. Here that is the level plane through the corner.
3. Press `P`, type `3/4` and press Enter. The shelf sits in the dado.

**Minute 8 to 10: measure, annotate, undo.**
- Press `T`, click two corners, and the status line reads the distance and its x, y and z parts.
- Press `D` (Dimension), click two corners (or one edge), then click where the dimension line goes.
- Press Ctrl+Z to step back and Ctrl+Y to step forward; every step is one undo.
- Press `E` (Erase) and click the guide to remove it. You can also use Edit > Delete Guides to clear them all.
- Press Space (Select) and drag a box across the shelf, then press Delete. A box dragged left to right selects only what is wholly inside it. A box dragged right to left also selects anything it touches.

If an operation can't be done (for example, erasing an edge would open a solid, or a click finds nothing under the cursor to draw on, as in the Front view of an empty model, or a draw tool is dragged where it takes a click, a move and a click), nothing changes and the status line says why.

While Sawhorse takes longer than about a second over something (a large edit, such as an array of a large group, a save, or the cut list or nesting of a large model), the status line says "Working…" and how many seconds, and the cursor over the model shows busy. Both go when it is done, and the status line says what the step did. If you pick another tool meanwhile with its button, it is picked at once and the step's words show under its name when it is done; with its key, the tool is picked only when the step is done, and the status line then shows that tool's hint. A message with a button, such as an import's Cancel, stays as it is, with the busy cursor beside it. You can keep working meanwhile: what you do next waits for it. On a large model, the first move over it after a large edit can take a few seconds of its own, and the status line says "Working…" for that too.

To plan a whole piece and draw it for the shop, see [From idea to shop drawings](#from-idea-to-shop-drawings), below.

## Navigating

The left button belongs to the tool you are using; the middle button, the right button (Control+click on a Mac) and the wheel move the view, whatever the tool. Without a middle button (a laptop's trackpad), the Orbit tool and Option+drag (Alt+drag on Windows and Linux) orbit with the left button.

- **Orbit: middle-drag.** When you press the middle button, the point under the cursor becomes the **pivot**: a corner or a point on an edge if one is within a few pixels, else the face under the cursor, else the ground under it, else the middle of the view. A small crosshair marks it while you hold the button. The model turns around the pivot and the pivot stays exactly under the cursor for the whole drag, so you can zoom in on a joint and look at it from every side without it sliding away. Dragging across turns the model around the vertical (blue) axis; dragging up and down tips it toward or away from you, about a level axis. The tilt stops half a degree short of looking straight down or straight up, so the view never flips over, and dragging across still turns it there. Orbiting leaves the standard view (the view buttons let go).
- **Pan: right-drag, or Shift+middle-drag.** The point you grab stays under the cursor, at its own depth: in perspective, grab the near corner of a long board and the near corner follows the cursor exactly. Pressing or releasing Shift during a middle-drag switches between orbit and pan. A right press becomes a pan once the pointer has moved more than 4 pixels (the distance that tells a click from a selection box), and the view then catches up so the point you grabbed is under the cursor; let go before that and it is a right-click, and the view has not moved.
- **Right-click** (Control+click on a Mac) opens a menu of the menu bar's own commands for what is under the pointer, with the same names, keys and greyed-out rules. Something not selected is selected first, on its own, as a plain click with Select would select it: Shift or Ctrl held with the right button does not add to the selection or toggle it. A right-click inside the selection keeps it.
  - On a solid, group or component: Edit Group / Component, Delete, Hide, Lock, Make Group, Make Component…, Make Unique, Explode, Explode Curve, Clear Paint.
  - On a section plane: Activate or Deactivate Cut, Reverse Section Plane, Create Group from Slice, Delete.
  - On a dimension, a guide, a sketch edge or a region: Delete. On a sketch curve (a circle, an arc, a polygon, or an imported curve): Delete and Explode Curve. The rest of a solid's list acts on solids, groups and components only, so it is not offered here. A selection that holds anything of a solid, group or component as well (a face, an edge, a point, a rim) keeps the solid's list, and so do a sketch point (a point goes with its edges, so Delete refuses it alone) and a section plane with something else. A dimension takes the right-click on its line, its number and its short end lines, as with Select.
  - On empty space: Select All, Select None, Zoom Extents, Undo, Redo. The selection stays as it is.
  - Inside an open group or component, every menu ends with Close Group / Component.

  A choice that changes the model is one undo step, as from the menu bar. Esc, a press or the wheel in the view, or switching to another window closes the menu with nothing changed; a right-click elsewhere in the view opens it there instead. It also closes when the model, the selection or the tool changes under it (a key such as Delete or Ctrl+Z still reaches the app while it is open) and when the window is resized. While a tool is part way through a step (a Line with its first point down, a Move picked up) a right-click does nothing, so it cannot cancel the step; a right-drag still pans. Between steps the menu opens in any tool.
- **The Orbit tool (O, or View > Orbit).** A plain left-drag orbits exactly as a middle-drag does: the same pivot under the cursor, the same crosshair, the same stop short of straight down or up. Shift+drag pans. It stays the tool until you press Esc, which goes back to the tool you had before, or pick another tool.
- **The Pan tool (H, or View > Pan).** A plain left-drag pans, the point you grab staying under the cursor. Esc goes back to the tool you had before.
- **Option+drag orbits in any tool** (Alt+drag on Windows and Linux): hold Option, then drag with the left button, and the view turns as with the middle button, without leaving the tool you are in, even halfway through a line or a move. Option+Shift+drag pans. Two tools keep Option for themselves: in **Paint** Option+click picks a material up, and in **Section Plane** Option reverses the cut, so in those two press O to orbit. A tap of Option alone (press and let go, nothing else between) still does what it did: Move's autofold, Section Plane's reverse. On some Linux desktops Alt+drag moves the window instead; there the O key is the way.
- **On a Mac, Control+click is the right click,** as in every Mac app: Control+drag pans in any tool, the Orbit tool too, and letting go of Control partway keeps panning. Where this guide says Ctrl with a click, a Mac uses Cmd: Cmd+click toggles a selection or paints a whole solid, Cmd held on Move's or Rotate's last click copies, Cmd held as you let go of Push/Pull pulls out a new face, and the Eraser softens with Cmd and unsoftens with Cmd+Shift.
- **Zoom: the wheel.** It zooms toward the cursor: the point under the cursor stays put. On a trackpad, pinching zooms the same way.
- **Touch:** one finger orbits around the point under it; two fingers pan, and pinch to zoom around their midpoint.
- **Zoom Extents (Shift+Z)** frames the whole model; the **standard views** frame the model and the working area around the origin: Iso, Top, Front, Right and Persp on the top bar, and Back, Left and Bottom on the View menu (Bottom looks up from below with the front edge at the top, so red runs right as in Front and Top, the same as a sheet's Bottom view). **View > Perspective** switches between parallel and perspective projection without moving the view.

**On a trackpad** (a MacBook, or any laptop without a mouse): a two-finger click and drag pans (the trackpad's right button; on a Mac, Control+drag too), pinching or a two-finger scroll zooms toward the cursor, and Option+drag or the O key orbits. A trackpad is a mouse to the browser, not a touch screen, so the one-finger orbit of a touch screen does not apply to it.

The view keeps a look-at point on the line of sight at the depth of whatever you last orbited, panned or zoomed toward. It is what the projection switch keeps the same size, what a scene saves with the camera, and what a sheet's viewport uses when it shows the 3D view's camera.

**The grid:** **View > Grid** (or **Ground grid** in the Styles pane) shows or hides the ground grid. It is part of the model's style, so it is one undo step, it is saved with the model, and each scene remembers it: going to a scene shows or hides the grid as it was when the scene was saved or last updated. Hiding the grid hides its lines only: points on the ground still snap to whole grid steps.

## Keys

| Key | Tool | Gesture | VCB takes |
|---|---|---|---|
| Space | Select | Click; a circle, arc or polygon selects whole (see [Curves](#circles-arcs-and-polygons-are-curves)); double-click selects the whole solid, or opens a group or component; drag left to right for a window, right to left for a crossing box; Shift adds, Ctrl toggles, Esc clears | with one board or flat shape selected, its length, width and thickness (see [Typing a board's size](#typing-a-boards-size)) |
| E | Erase | Click an edge, a line drawn on a face, an imprinted face, a sketch region, a guide or a dimension (its line, its number or either short line at its ends); a circle, arc or polygon erases whole; drag across several, guides and dimensions too (one undo step). Ctrl softens and smooths the edges instead, Shift hides them, Ctrl+Shift unsoftens them | - |
| L | Line | Click, click, click; stops when it closes, when a face forms, or on Esc | a length along the direction shown |
| R | Rectangle | Click two corners, or click one and type `w, d`; with nothing clicked, it starts at the origin | `w, d` (a negative value goes the other way) |
| R again | Rotated Rectangle | Click both ends of one edge, then the width | the edge's length, then the width |
| C | Circle | Click the centre, then the radius. Draws one curve | a radius; `48s` sets segments (24 by default) |
| C again | Polygon | As Circle | a radius; `6s` sets sides (6 by default) |
| A | Arc | Click both ends, then pull out the bulge. Draws one curve | a bulge length, `12r` radius, `12s` segments |
| A again | 3-Point Arc | Click the start, a point it passes through, then the end | - |
| P | Push/Pull | Press on a face and drag, then release; or click, move, click. Double-click repeats the last distance. Hold Ctrl when you let go to pull out a new face. | a distance (negative flips it) |
| M | Move | Click a solid or a sketch shape (or select first), move, click; or drag. Ctrl copies. With faces, edges or points selected, moves that part (Alt: autofold). | a distance; after a copy `x3`, `3x`, `*3` or `/4` |
| Q | Rotate | Click the centre on the protractor's plane, the start of the angle, then the end. Ctrl copies. A sketch shape turns on its own plane. | an angle in degrees (`90`, `-22.5`, `30deg`); after a copy `x3` or `/4` |
| S | Scale | Drag a grip on the selection's box (or click it, move, click). Hold Shift: uniform. Tap Ctrl: switch between the opposite grip and the centre. Works on sketch shapes too. | a factor (`2`, `0.5`, `-1`), three factors (`2,1,0.5`), or a size with a unit (`30in`) |
| F | Offset | Click a face or region (or near selected edges), move inward or outward, click | a distance (negative goes the other way) |
| W | Follow Me | Select the path first (edges, or a face for its edge), then click the profile | - |
| T | Tape | Click two points to measure. Click an edge, then move away from it, to place a parallel guide. | the offset, or a length that drops a guide point |
| D | Dimension | Click two points (or one edge), then click where the dimension line goes | - |
| B | Paint | Click a face to paint it with the active material; a closed group or component takes it as its default; Ctrl+click paints the whole solid; click something selected to paint the whole selection. Alt+click picks a material up. Double-click a textured face to move, turn or scale its texture with the handles. | - |
| O | Orbit | Drag to orbit around the point under the cursor; Shift+drag pans; Esc goes back to the tool before | - |
| H | Pan | Drag to pan; Esc goes back to the tool before | - |
| Option+drag (Alt+drag) | | Orbits in any tool but Paint and Section Plane; Option+Shift+drag pans | |
| Shift+Z | | Zoom extents | |
| Ctrl+Z / Ctrl+Y | | Undo / redo (Ctrl+Shift+Z also redoes) | |
| Ctrl+A | | Select all (in the open group or component) | |
| Ctrl+G | | Make Group from the selection | |
| Ctrl+Shift+G | | Explode the selected groups and components | |
| Delete | | Erase the selection | |
| Esc | | Cancels the gesture, then clears the selection, then closes the open group or component | |

**Axis locks** (any tool drawing from a start point):
- Right arrow locks the red axis, Left arrow the green, Up arrow the blue.
- Down arrow locks the parallel or perpendicular direction currently shown.
- Pressing the same arrow again unlocks.
- Holding Shift locks whatever direction is showing, until you release it.
- With Rectangle, arrow keys pressed before the first click choose the plane: level, upright facing red, or upright facing green.

**Ctrl and Alt taps.** In Move and Rotate a tap of Ctrl switches copying on and off (holding it on the last click works too). In Scale, Ctrl switches between scaling about the opposite grip and about the centre. In Move, a tap of Alt switches autofold: Alt pressed and let go with no other key or click between. Alt held for an Alt+drag orbit is not a tap and changes nothing. On a Mac a tap of Control counts the same way: pressed and let go with no other key or click between, so Control held for a Control+drag pan changes nothing.

**Value Control Box.** Type a value at any point in a gesture. The units are your display units unless you type one: `3/4`, `1 1/2`, `1-1/2`, `18"`, `1'6"`, `457mm`, `45.7cm`, `0.457m`. Click the unit chip beside the box (or Edit > Units) to pick millimetres, centimetres, metres, decimal inches, feet and inches or fractional inches; the chip and the status line say which is in force. Esc clears what you typed, and Ctrl+Z still works while you type. Angles (`30°`, or a bare number in Rotate) and the array forms (`x3`, `3x`, `*3`, `/4`) belong to Rotate and Move; other tools say so. A value typed right after a move, turn, scale or offset changes it (one undo step). Only right after: once anything else changes the model in between (another tool's step, Delete, an import, a plugin's command, an edit in a pane, opening or closing a group, Undo or Redo), the value is taken as a first value would be, and never undoes that other step. In Scale a factor then scales the selection about its centre; Move, Rotate, Offset and a size in Scale say what to do first. With a tool that takes no value the box is grey inside a dashed line; a click in it does nothing, and the shortcuts go on working.

### Typing a board's size

With Select, double-click a solid. The Value Control Box shows its length, width and thickness, longest first, in your units. They are the board's own, measured along its faces as the cut list measures them, also when it stands turned in the model. Type other ones in the same order and press Enter:

- `72, 3 1/2, 3/4` sets all three, `72` the length alone, and `,,18mm` the thickness alone. An x does for the comma: `72 x 3 1/2 x 3/4`. One undo step.
- The order stays while the board stays selected: a length typed shorter than the width is still the length.
- **Joints keep their size.** The board is cut across at its longest plain stretch and everything past the cut moves as one, so tenons, dados, holes and mitres stay as they are. The end nearer the origin stays where it is, counted along the board's own length.
- Where something sloped or curved runs all along the board, as on a taper, or the board would be too short for its joints, nothing changes and the status line says why. Scale (S) stretches all of a board, joints too.
- A click selects a group or component, and one that holds a single solid takes a size the same way. It stays closed and selected, after Undo and Redo too. Every copy of a component changes, and the status line says how many; Make Unique first to size one alone. With several solids in it, open it with a double-click and select one. A locked one has to be unlocked first.
- A flat shape, selected with a click, has a length and a width. Shapes that share an edge with it follow, as in Scale. A circle has a radius instead: see Scale.
- A click in the box lets you edit the sizes that are there, and Esc leaves them as they were.

## Inference colours

When the cursor lands on something the tool can use, a coloured point and a tip show it. These colours are Sawhorse's own:

| Colour | Means |
|---|---|
| Lime | Endpoint |
| Teal | Midpoint |
| Amber | On Edge |
| Violet | On Face |
| Magenta | Intersection (two edges, or a guide crossing an edge) |
| Blue | Centre of a circle, arc or polygon (hover one of its segments and its centre shows as a small blue dot labelled Centre; move there to snap to it) |
| Indigo | Parallel or Perpendicular to an edge (a dotted line runs from your start point) |
| Grey | From Point: lined up with a point you hovered earlier (a dotted line runs to it) |
| Tan | On Guide or Guide Point |
| Sage | Grid point (on the ground, when nothing nearer wins) |
| Red / Green / Blue | On the red, green or blue axis direction from the start point |

The legend under the view lists the four most common colours.

How the snapping chooses:
- Points beat lines, and lines beat faces.
- Hidden geometry doesn't snap.
- The snap distance stays the same number of pixels at any zoom.
- Along an axis or a locked direction, a length drawn with the mouse snaps to whole grid steps (1 in or 1 ft; 10 mm or 100 mm) once those steps are at least 8 pixels apart on screen. Type a value for anything finer.
- To line up with a corner that isn't connected to your shape, hover it for a moment and then move away. A grey From Point line stays available from it.

## Circles, arcs and polygons are curves

A circle, an arc or a polygon you draw is **one curve**, not a run of loose segments, as in SketchUp.

- **Select (Space).** Hovering any segment highlights the whole curve; a click selects it, and the status line says what it is in your units: "Selected a circle (24 segments, radius 300 mm)", "an arc (12 segments, radius 1 1/2 in, 90 degrees)", "a polygon (6 sides, radius 2 in)". Shift and Ctrl add and toggle the whole curve. A window takes a curve only when all of it is inside; a crossing box takes it when it touches any segment. A curve's points are still points: a click exactly on one selects that point. Double-click still selects the solid (or does nothing on a loose sketch shape, as before).
- **Move, Rotate and Scale** move a selected curve as one, with whatever else is selected (edges, regions, solids: one undo step). A circle moved, turned, mirrored or scaled evenly is still a circle, with its new centre and radius; scaled more one way than the other it is still one curve, no longer a circle. **Ctrl** copies: each copy is a new curve. Moving, turning or scaling **one point** of a curve on its own is refused before anything moves, saying why: it would bend the curve (SketchUp bends it; Sawhorse asks you to explode it first). Moving an edge or a shape that shares a point with a curve still drags that point, and the curve, bent, stays one curve. The status line counts shapes: a circle and the face inside it are one ("Moved 2 circles 100 mm along +red"), and Scale says what a circle, arc or polygon is now ("Scaled a circle ×2: radius 600 mm."). The box beside the Scale factor shows no unit: 2 is two times.
- **Drawing across a curve splits it.** A line across a circle splits it into two arcs, each still on the circle (each selects whole); a line ending on one point of a circle leaves the circle whole (two make two arcs). A line ending on an arc's middle point splits the arc in two. A polygon split this way gives two curves of straight segments.
- **Eraser (E).** Clicking any segment erases the whole curve; dragging across segments of several curves erases each whole; dragging across a circle or a polygon and the face inside it erases both; one undo step. With Ctrl or Shift held, the soft, smooth or hidden flag goes on every segment of a solid's rim.
- **Edit > Explode Curve** turns the selected curves back into plain edges, one undo step: afterwards a click takes one segment, the Eraser one segment, Move one segment or point, as before curves. It is on the view's right-click menu too.
- **Offset (F)** of a curve (select it, then offset) or of a region bounded by one makes a curve of the same kind: a circle offsets to a circle about the same centre. A lone circle, arc or polygon offsets its **radius**, as SketchUp does: a 200 mm circle offset 50 mm out is a 250 mm circle with the same number of segments (for a polygon, its corners move 50 mm). A shape made of more than one curve, or of curves and lines, offsets its edges by the distance.
- **Push/Pull** a circle, an arc or a polygon's region into a solid and the curve becomes the **rim** of both ends: clicking any rim segment selects the whole rim ("a polygon (6 sides, radius 200 mm), a rim of solid 1"), and the rims follow the solid through moves, copies and components. The walls between a circle's (or an arc's) segments come out **soft and smooth**, so a pulled circle is a smooth cylinder; a polygon's walls stay hard (a hexagonal prism has six faces). Push the solid back down flat and the circle is a curve again in the sketch.
- **Centre.** Hovering a segment of a circle, an arc or a polygon (in a sketch or on a solid's rim) with a drawing or moving tool shows its centre as a small blue dot labelled **Centre**; move to it and the cursor snaps there ("Centre"), as SketchUp does.
- **Files.** `.shz` keeps curves, rims and their ids. A DXF's `CIRCLE` and `ARC` come in as curves, and the import report counts them ("3 curves came in as curves (2 circles, 1 arc)"). **A SketchUp file's circles, arcs and welded curves come in as curves** too: a circle lying loose, or around a flat face, at the top of the model arrives in a sketch with its face, ready to pull into a cylinder whose ends are rims; a cylinder or a rounded part that is a solid arrives with its circles and arcs as rims, in every copy of a component. The report counts them ("30 curves came in as curves (6 circles, 24 arcs)"). Curves on faces that are not a solid (the amber meshes most hand-made furniture arrives as), a circle drawn on a solid's face, and loose curves inside groups come in as plain edges, and the report counts those too ("481 curves on faces that are not a solid (or on no face) came in as plain edges: a mesh keeps no curves"); a plain SketchUp circle's segments move, erase and offset as edges, and its centre still snaps. A welded curve or a polygon is a curve of straight segments (nothing in the file says it is round), and so is an arc SketchUp cut short or scaled unevenly. If a file's own record of a circle does not match its edges, Sawhorse trusts the edges and says so ("Leg: 1 curve's record did not match its edges; it came in as edges"). What comes across: [skp-compat.md](skp-compat.md#curves).
- A circle drawn **on a solid's face** imprints (or cuts) plain edges, as before: a curve on a face is not kept yet ([LIMITS.md](LIMITS.md)).

## Drawing on solids

A shape drawn on a solid's face becomes part of that face:
- A closed loop inside the face imprints a new face that you can push or pull.
- A line, an arc or a rectangle that crosses the face from edge to edge splits the face in two.
- A line that stops inside the face waits as a preview until it reaches an edge.

A shape that reaches past the solid (for example, a top board drawn from one side's corner to the other's) becomes a new sketch on that plane.

A rectangle started on a corner or an edge of a solid goes on the face the cursor is over, when that face holds the first corner. A guide line that leaves the face (an axis line through the corner, or the line of a point the cursor rested on earlier) does not take the second corner off it: the marker shows On Face, and the status line names the face. To follow that line anyway, press the Down arrow (or hold Shift) to lock to it, or an axis arrow. A corner, an edge or a midpoint of the face, or of other geometry, still takes the second corner. Over nothing, or over a face that does not hold the corner, the plane follows the cursor as before. Two corners on one line (a second click on an edge through the first corner) draw nothing; the status line says so, and the first corner stays.

To cut a rabbet along an edge: press `R`, hover the corner of the face until it shows Endpoint and click, move the cursor onto the face, type the length and width (`24, 3/8`) and press Enter. Then press `P`, type `-3/8` and press Enter. With the cursor still on the corner the sizes have no face and no direction yet, so the way they run is a guess; if the guess does not fit, the status line gives the reason and says the cursor did not show the way, and the first corner stays.

Push/Pull on a face moves it along its normal and keeps the solid closed. Pushing past the far side cuts through.

## Moving, turning and scaling

**Move (M).** With nothing selected, Move picks up what you click: a solid, or a sketch shape (a circle, rectangle, polygon, arc or line you have not pushed into a solid yet). Select first to move several things at once, or to move part of one solid or one shape: a face, an edge or a point.
- Click where to pick it up (a corner snaps exactly), move, and click where it goes.
- Or type the distance: it goes the way the cursor went.
- The arrow keys lock the red, green or blue axis. Shift holds the direction that is showing.

Copies:
1. Tap Ctrl (the preview turns green), then move and click.
2. Straight after, type `x3`: you get three copies, each the same distance further on.
3. Or type `/4`: you get four copies dividing the distance.

Another count or distance replaces the last one. Ctrl+Z takes the whole array back to before the copy.

**Moving part of a solid.** Select a face (or an edge, or a corner), press M and move it. Faces that stay flat follow along: lifting a top face makes the box taller, and sliding a top edge slopes the sides. If a face would have to bend, Sawhorse refuses and says which face. It also refuses a move that would fold the solid through itself, such as a corner pulled through the solid and out in front of its other side. A model saved by an earlier version with such a fold in it still opens as it was saved. That solid can still be moved, turned, scaled, mirrored, copied and arrayed whole, and made into a group or a component. An edit that reshapes it, such as a push or pull or moving one of its corners, edges or faces, is refused while the fold stays. To take the fold out, move the corner back behind the face it went through, or delete the solid. Unsaved work that an earlier version set aside and that holds such a move cannot be restored by this version, none of its steps, the ones before the move included; it stays set aside and is offered again until you choose Discard. Tap Alt for autofold: the bent face then folds along new edges. An edge or corner you moved, turned or scaled stays selected where it went, and Undo and Redo select it where it was and where it went.

**Moving sketch shapes.** Shapes you have drawn but not pushed into a solid move like solids do, with the same inference, arrow-key locks, typed distances, Ctrl copies and arrays, and one undo step per move:
- **A whole shape** (click inside it to select its face, or window-select it) moves anywhere. Moved off its plane (up the blue axis, say), it goes into the sketch on the plane it lands on (a new one if there is none), ready to push/pull. Lifted across a shape already there, it stays selected as the pieces it became there (not the rest of the shape it cut), and P waits for you to click the piece to push. A shape it shared an edge with keeps that edge.
- **Part of a shape** (a corner, or an edge) moves within the shape's plane, and the edges beside it follow: drag one corner of a rectangle and its two edges stretch to it, the rest stays put. A move that points out of the plane is flattened into it; one that points straight out of it moves nothing, and the status line says to select the whole shape to lift it.
- **An edge two shapes share** moves both of them.
- **What it lands on** joins it the way drawing there would: dropped against another shape, the touching edges become one edge; dropped across one, both are split where they cross into separate faces. A move that would twist a face into a bow-tie splits it into two faces instead.
- Moved or copied shapes push/pull like any other: the solid has exactly the shape's area times the distance.
- What you moved stays selected where it went, so you can move it again, or press P and type a distance. When a shape lands across another and splits (a circle dropped over a rectangle's edge), what stays selected is the pieces it became, and P waits for you to click the piece to push. A shape dropped exactly onto an identical one becomes one shape with it, and that shape is what stays selected. Undo of a move, turn or scale selects what was selected before it, and Redo selects what it left.
- The status line names what moved ("Moved region 1 24 in along +red"). Shapes from more than one sketch each name their sketch, numbered in the order the sketches were made: "Moved region 1 of sketch 1 and region 1 of sketch 2 24 in along +red." Rotate and Scale say it the same way.
- A circle, arc or polygon is one curve: click its rim (or inside it, for its face) and it moves whole. Moving one of its points on its own is refused; Edit > Explode Curve makes its edges plain first ([Curves](#circles-arcs-and-polygons-are-curves)). A rim moved across another edge splits into arcs where it crosses, and every arc it became stays selected. A rim moved exactly onto an identical circle shares its edges with it, and the circle drawn first keeps them: if that is the other circle, nothing stays selected.

**Rotate (Q).** The protractor appears on the face under the cursor, or level on the ground.
- Right, Left and Up lock it upright facing red, upright facing green, or level. Hold Shift to keep the plane it is on.
- Click the centre, click where the angle starts, then click where it ends.
- Or type the angle. The cursor snaps to the protractor's 15 degree ticks; a typed angle is exact, and a quarter turn (typed, or snapped to 90, 180 or 270) leaves faces square to the axes to the last digit.
- A typed `0`, `360` or any other whole number of turns turns nothing: the status line says "An angle of 0 turns nothing; type another angle or press Esc.", nothing changes, and Rotate waits for another angle (solids and sketch shapes alike).
- With nothing selected, the solid (or the sketch shape) under the centre click turns.
- Ctrl copies; `x3` and `/4` work as in Move. A ring of four chair legs is one copy at 90 degrees, then `x3`.
- **Sketch shapes** turn on their own plane: the protractor lies on the shape's sketch whatever the cursor is over, so a shape drawn on the ground turns about the blue axis and stays flat on the ground. An arrow key (or Shift) puts the protractor on another plane: a whole shape then turns off its plane onto a new one (stand a rectangle up with Right and `90`); part of a shape turns and is flattened back into its plane.

**Scale (S).** Grips appear on the box around the selection, or with nothing selected around the solid or shape under the cursor, and stay while the cursor is on one of them:
- a face-centre grip stretches one way, an edge grip two ways, and a corner grip three;
- Shift, while it is held, makes the scale uniform; a tap of Ctrl switches to scaling about the centre instead of the opposite grip, and another tap switches back;
- type `2` for twice the size, `-1` to mirror, or `30in` for an absolute length along the grip.

Sawhorse refuses a scale that would flatten the solid, turn it inside out or fold it into itself. A sketch shape scales too; its box is flat, so its grips lie in its plane.

**A tapered leg.**
1. Draw a 2 x 2 rectangle and pull it up 28.
2. Select the top face and press S.
3. Tap Ctrl (about the centre), click a corner grip and type `0.6`. The leg tapers to the top.
4. To put the taper at the foot, turn the leg end for end: Q, press Right, click the middle of a side edge, and type `180`.

## Offset and Follow Me

**Offset (F).** Click a face, then move toward its middle and type `1/2`. A loop 1/2 in inside the edge is imprinted, and Push/Pull (P) raises it straight away as a tenon.
- Moving outward instead draws the bigger loop on a new sketch on that plane, because it reaches off the solid.
- A sketch region offsets inside its own sketch.
- With edges selected, Offset offsets that chain of edges to the side the cursor is on.
- Corners stay sharp. A face with a hole offsets as one shape.
- A circle, an arc or a polygon on its own (or the face it alone bounds) offsets its radius: a 200 mm circle offset 50 mm out is a 250 mm circle ([Curves](#circles-arcs-and-polygons-are-curves)).

**Follow Me (W).**
1. Select the path: edges joined end to end (Shift-click to add them), or one face to go round its edge.
2. Press W. The path shows in blue.
3. Click the profile: a face, or a region of a sketch.

The profile travels along the path and turns on a miter at every corner. A region becomes a new solid. A face adds to its solid, or cuts into it when the path runs into it.

Follow Me reads the path when you press W, and shows it in blue. Some steps you take while Follow Me is the tool clear the path: the blue goes, and the next click on a profile asks you to select a path. To go on, select the path again and press W. These steps clear it: Undo and Redo; New, Close, Open and Restore Unsaved Work; importing an empty SketchUp file, which opens in place of the model; Delete, from the keyboard, the Edit menu or the Outliner; Explode Curve, Make Group, Make Component and Explode. Hiding something clears it too: Edit > Hide, the eye in the Outliner, hiding a tag, putting the selection on a hidden tag, or a scene that hides something. So does Close Group / Component when something inside the group was selected. Showing something keeps the path, and so does a scene that only moves the camera. After an edit, Undo or Redo the selection holds only what the model still has, so W reads no edge or face the step took away.

**A moulding round the top of a box.**
1. Look at one end of the box (Right).
2. With Line, draw from the top edge, 2 in in, down to the front edge, 2 in down. That cuts off a chamfer triangle.
3. Select the top face, press W and click the triangle. The chamfer is routed all the way round.

Paths with arcs come later.

## Groups and components

**Groups.** Select solids (or other groups) and press Ctrl+G (Edit > Make Group). A group selects as one: a click on any of its solids selects the whole group, and Move, Rotate and Scale move it as a unit. Double-click it to open it for editing (or Edit > Edit Group / Component, also on the view's right-click menu and the Outliner's; it is greyed out on a locked group, which cannot be opened): the rest of the model fades, a dashed box marks the group, and the status bar shows where you are ("Edit: Model › Carcass"). Inside, you edit its solids as usual; strokes you draw only stick to strokes drawn in the same group, never to the ones outside. Esc closes it again (after clearing the selection). Clicking something outside the open group closes it too and selects what you clicked. Ctrl+Shift+G (Edit > Explode) takes a group apart; its solids stay exactly where they are.

**Components.** Edit > Make Component asks for a name and turns the selection into a component: a definition (the shared parts) and one copy of it, called an instance. Copies you make of an instance with Move and Ctrl, or with a Move array (`x3`, `/4`), are more instances of the same component. Open any instance and change it (push a face, draw on it, add a part) and every instance changes with it. To change only one, right-click it in the Outliner and choose **Make Unique**: it gets its own copy of the definition ("Shelf (2)"). A cut that splits a solid in two inside a component does that by itself, so the other instances keep their solid pieces. Copies of plain solids stay plain solids. A line you draw or a section plane you place inside one instance belongs to that instance alone. If the component later loses the group or the component inside it that the line or plane was in (it is deleted or exploded in another instance, say), the line or plane stays in its instance, at the same place, in the nearest group or component around it that is still there. A group or an instance left holding only such a line or plane stays, so the Outliner can show a group or component row with nothing in it but the line or plane. A group in a component is the same group in every instance, so when it holds a section plane in one instance it stays in all of them: the other instances show it as a group row with nothing in it. Delete the plane, or Make Unique the instance that holds it, and the empty rows go.

**A bookshelf in components.**
1. `R`, type `3/4, 11 1/4`, Enter; `P`, type `72`, Enter. Ctrl+A, then Edit > Make Component, name it `Side`.
2. `M`, tap Ctrl, click the side's front bottom corner, press the Right arrow (red), type `35 1/4`, Enter. Two sides, one component.
3. `R`, type `34 1/2, 11 1/4`; `P`, `3/4`. Double-click the new board to select it, `M`, click it, Right arrow, `3/4`: it sits between the sides. Make Component `Shelf`.
4. `M`, tap Ctrl, click a shelf corner, Up arrow (blue), type `23 3/4`, Enter, then type `x3`: four shelves.
5. Double-click one shelf, click its top face, `P`, type `1/4`: all four shelves are 1 in thick now. Esc, Esc.
6. Right-click the top shelf in the Outliner, Make Unique, double-click it and push its top back `-1/4`: only that one changes.

**The Outliner** (right panel) is the model's tree: groups, component instances ("component · 2 of 4") and solids, folded except around the group you have open (marked "editing"). Click a row to select it (Shift adds, Ctrl toggles); selecting something inside a closed group opens what holds it. The eye hides and shows, the padlock locks (a locked group cannot be opened, moved, exploded or deleted). Double-click a name to rename it; renaming a component renames it everywhere. Right-click for Edit Group / Component, Make Group, Make Component, Make Unique, Explode, Hide, Lock, Rename and Delete.

**Moving things between groups.** Drag a row (or the selected rows) onto a group's row in the Outliner to put it in that group; drop it on any other row to put it in whatever holds that row; drop it on the strip that shows below the rows ("Drop here to move out to the model") to take it out of every group. Only the group it is in changes: nothing moves in the model, and Ctrl+Z puts it back. The order of the rows is not something you can set: the Outliner lists groups and components first, then solids in the order they were made, so a row you drop shows in that order, not where you let go. A row you drop where it already is (on a row beside it, on its own group's row or on itself) moves nothing. Esc during the drag cancels it. Locked rows cannot be dragged or take a drop, selected rows that include a locked one do not move (the status line says it is locked), another mouse button pressed during the drag cancels it, imported meshes and section planes stay where they are, and things inside a component cannot be moved between groups (open the model or a group outside it). A group that holds only solids is one part in the cut list, so a solid you drop into it becomes part of that part, and a group you drop into it makes it a group of parts. A solid dropped into a group is cut by that group's section planes. A group left with nothing in it goes, and the status line names it (Ctrl+Z brings it back). A section plane counts as something in it: a group that still holds one stays, with its plane. A group that is open stays until you close it. Moving things between groups is done with the mouse; there is no keyboard way to do it.

## Tags

Tags control what you see, nothing else: geometry stays where it is and in its group. The Tags pane lists **Untagged** first (everything starts there), then your tags with their colour and how many things are on each. **New tag** adds one and lets you type its name. Select solids, groups or components and click a tag's label button to put them on it (Untagged's takes them off). The eye shows or hides everything on the tag, including what is inside a tagged group. Click the swatch to change the colour, double-click the name to rename (scenes follow), the bin deletes the tag (what was on it becomes untagged).

## Scenes

A scene remembers the camera, which tags are hidden, which group or component is open, and the style and shadows (Styles pane), whether the ground grid shows, and which section planes are active and hidden. The tabs above the view are your scenes: **+** saves the current view as a new one, a click goes to it (on the active tab too: it brings the scene back after you changed the view, the tags or the grid by hand), double-click renames it, and right-click updates it to the current view, renames or deletes it. View > Add Scene does the same as +. Going to a scene is an undo step for the tags, the style and the grid it switches (the camera is not); the status line says when it hid or showed the grid ("Scene 'Front': grid hidden."). A scene from a SketchUp file, or one saved before Sawhorse remembered the grid, leaves the grid as it is.

## Materials and paint

The Materials pane (right panel, **Materials**) shows the active material at the top, the materials in your model (with how many faces show each), and the library below: twelve woods (White oak, Red oak, Walnut, Cherry, Hard maple, Ash, Birch, Poplar, Pine, Douglas fir, Mahogany, Western red cedar), eight sheet goods (Baltic birch ply, Maple ply, Red oak ply, MDF, Hardboard, White melamine, OSB, Particle board), sixteen colours, and glass and metal. Type in the search box ("oak", "ply") or pick a category. Click a swatch and Paint (B) starts with it; a library material goes into your model with the first coat.

**Painting.**
- Click a face of a plain solid, or of a solid inside the group or component you are editing: that face is painted.
- Click a closed group or component: it is painted as a whole. Its faces that have a material of their own keep it; the rest show the new one. Each copy of a component can be painted differently this way. Paint faces inside a component (double-click it first) to paint them in every copy.
- Ctrl+click a face: its whole solid. Select several faces, or several solids, groups and components, and click one of them: all of them, one undo step.
- Hover shows what a click would paint, in the material's colour.
- Alt+click a face to make the material it shows the active one (sampling).
- Painting what already shows the material does nothing (no undo step), and says so.
- Painting a group (or a solid) whose parts have paint of their own: those parts keep it, and the status line counts them. **Edit > Clear Paint** with the group selected takes the paint off everything inside it (faces, solids, nested groups), so the group's shows everywhere: one undo step. A component's parts belong to its definition: open it (double-click) and clear them there.
- A face shows its own material, else its solid's, else the nearest group or component around it that has one. Back faces of open imported meshes show the default back-face colour. Faces that a push or a cut makes start unpainted; a face you split, or draw a shape on, keeps its paint on every piece.

**Editing a material.** Click a material of your model to see its editor: rename it, change its colour, its texture's real size (type a width or a height in your units: the other follows, keeping the image's shape) and rotation, and what it is as stock. **Delete** takes it off everything (what was painted with it shows what is around it). **Import image...** makes a new material from a PNG or JPEG, one foot across until you give it its real size.

**Stock.** A material can say what it is: **Solid lumber** or **Sheet goods**, and the species ("White oak", "3/4 Baltic birch ply"). The library's woods and sheet goods say so already. The cut list then lists a part painted with it by that species, as lumber or sheet goods, unless you named the part's stock yourself.

**Positioning a texture.** Double-click a textured face with Paint (or select one face and click **Position texture** in the pane). Three handles appear on the face: drag the square in the middle to slide the texture, the round one to turn it about the middle, the small square to scale it. The texture follows as you drag; letting go is one undo step. Enter or Esc finishes. By default a texture's grain runs along the longer side of each face, so boards read right without positioning.

## Styles and shadows

The Styles pane (right panel, **Styles**) changes how the model is drawn, never the model.

- **Presets**: Sawhorse (textures, plain edges), Shop drawing (hidden line on paper, heavy outlines, edges running a little past their ends), Shaded (colours without textures), X-ray, Clay (one colour, heavy outlines and endpoints) and Outdoors (textures under a sky, on the ground).
- **Faces**: shaded with textures, shaded, monochrome, hidden line (faces in the background colour: only the edges you could see), wireframe (every edge, no faces), X-ray (see-through faces, every edge).
- **Edges**: on or off; **Profiles** draws outlines heavier; **Extensions** runs edges a little past their ends, like pencil lines; **Endpoints** draws the ends of edges heavier. SVG view drawings (File > Export) follow the edge style.
- **Grid**: **Ground grid** shows or hides the ground grid, as View > Grid does. It is a view switch rather than part of a look: choosing a preset leaves it as it is.
- **Background**, **Sky** and **Ground** colours. The horizon follows the camera as you tilt it.
- **Sections**: section cuts, section planes and section fill on or off, and the cut's colours and line width (see Section planes below).
- **Shadows**: tick **Show shadows**, then pick the date, the time (local sun time) and the latitude; **Light** and **Dark** set how bright the sun and the shade are; **On the ground** and **On faces** choose where shadows fall. North is along green.

Sliders show their effect as you drag and are one undo step when you let go. Styles and shadows are saved with the model, and a scene saved after changing them brings them back when you go to it.

### Soft and smooth edges

A round part is drawn as flat faces: a dowel of 24 sides, a rounded slab, a turned leg. Make it read as one round surface by softening the edges between those faces: a **soft** edge is not drawn as a line (where the surface turns away from you it is still drawn, as its outline), and a **smooth** edge lets the shading run across it. A **hidden** edge is not drawn at all.

- **Soften edges** in the Styles pane: select the solids, set **Faces turning by at most** (20° rounds a 24-sided cylinder, whose sides turn 15° each; its rims turn 90° and stay sharp), tick **Soften** and / or **Smooth** and click **Soften selected**. Every edge of those solids within the angle is softened and smoothed and every other edge goes hard: one undo step. To soften the parts of a group or component, open it first (double-click); every copy of a component follows.
- **With the Eraser** (E), edge by edge or dragged across several: **Ctrl** softens and smooths, **Shift** hides, **Ctrl+Shift** unsoftens (soft, smooth and hidden all cleared). Nothing is erased. Hovering an edge tells you if it is soft, smooth or hidden. Soft and hidden edges cannot be clicked by accident; holding Ctrl+Shift reaches them.
- **Soft and hidden edges** in the Edges list draws them dashed, so you can see where they are.
- SketchUp files keep their soft, smooth and hidden edges when imported. Saved `.shz` files keep them. GLB exports carry the smooth shading, OBJ exports carry it as smoothing groups, SVG drawings and the viewports on drawing sheets draw a soft edge only where the surface turns away (a pulled circle seen from the front is its two sides, not its seams) and leave hidden edges out; STL and 3MF have no edges to mark.

## Section planes

A section plane cuts the model open so you can see inside it: the shelves and dados of a cabinet, the joint in a frame. It never changes the model; it only hides what is on one side of it, and fills the cut where it passes through solid wood.

**Placing one.** Pick **Section** in the tool rail (or Tools > Section Plane; it has no key). Hover a face: the plane's outline lies on it, with arrows pointing into the model, at what stays. Click (or press Enter) to place it. A plane laid on a face cuts nothing until you move it in, so the usual move is: place it on the end of the cabinet, then Move (M) it along the cabinet to where you want the cut, typing the distance. Before you click:

- The arrow keys lock the plane square to an axis: Right for red, Left for green, Up for blue; Down unlocks. Away from any face the plane stands square to the view's main axis.
- A tap of Alt reverses it (the arrows point the other way); Alt+click places it reversed.

The new plane is **active** (it cuts) and selected. It is placed in the group or component you have open, and then it cuts only what that group holds (a plane in one copy of a component belongs to that copy). The group or component it is in stays while it holds the plane, even with nothing else left in it; delete the plane, or the group, to remove it (see Components above for the empty rows a plane keeps in the other copies). Each context has at most one active plane; activating another switches the first off.

The cut follows the corners exactly: a corner closer than a millionth of a millimetre to the plane counts as on it, and everything else is where it is. So a face whose corners no longer lie quite in one plane (one corner moved on its own by a few thousandths of a millimetre, say) can show a thin patch of fill where part of it sits beyond a plane laid on it: that sliver really is on the other side.

**A face lying exactly on the plane counts as kept**, so the two ways a plane through a face can point give different caps, by design. Lay a plane along the outside of a frame's wall: pointing into the wall it keeps the whole wall and cuts nothing, so there is no cap; reversed, it keeps only the face it lies on, and that face is the cap.

**Working with planes.** Planes are listed in the Outliner ("Section 1 · section · active"). Right-click a plane in the Outliner for **Activate Cut** / **Deactivate Cut**, **Reverse** (keep the other side), **Create Group from Slice** (the cut's outline as faces in a new group on the plane, ready to push into a template or a profile), **Export Slice (SVG / DXF)**, Hide, Rename and Delete; with a plane selected, the Edit menu has the first three too. Move, Rotate, Scale and copies move planes like anything else; select a plane and solids together and they move as one undo step. File > Export > Section slice saves the selected (or active) plane's cut: SVG filled, DXF as one closed polyline (LWPOLYLINE) per outline and per hole, never loose LINE pieces, so a CAM program sees each part as a closed shape with its holes; both 1:1 in millimetres. A plane that cuts nothing (laid on a face and keeping the side the whole solid is on, or past every solid) has nothing to export, and the status line says so: move it into the solid, or Reverse it.

**How the cut looks** is part of the style (Styles pane, **Sections**, or View > Section Planes / Section Cuts / Section Fill):

- **Section cuts**: active planes cut. Off, the whole model shows and the planes stay.
- **Section planes**: the planes are drawn (a light frame with arrows). Off, they are hidden but still cut.
- **Section fill**: the cut faces are filled, exactly, holes and all. **Fill colour**, **Cut line colour** and **Cut line width** set how the cut is drawn; untick a colour to use the theme's.

**Scenes** remember which planes are active and which are hidden. Save a scene with the cut on (say the Right view, Shop drawing style, the plane through the middle) and going to it brings the cut back; a scene saved with no plane active shows the model whole. That is how a sheet shows a section next to whole elevations.

## Cut list

The Cut list pane (right panel, **Cut list**) turns the model into the list of boards you cut: one row per part, with how many, its finished size in lumber terms and its material, two tiles for board feet and sheets, and the files a shop needs.

**What is a part.**
- A component is a part, and its quantity is the number of its copies. Copies inside other components multiply: a Drawer used three times, holding two Drawer side copies, gives Drawer side x 6.
- A plain solid is a part of its own, named as the Outliner names it ("Solid 3", or the name you gave it).
- A group of solids (a glue-up) is one part.
- A component that holds other components or groups is an assembly: its pieces are listed, not the assembly. So is a group that holds them.
- A solid you have not named, directly in an assembly, reads by the assembly's name: "Carcass · solid". In a group with no name it keeps the Outliner's name ("Solid 3"), and in a group inside a component it reads by the component's name.

So make the boards you repeat components (select, Edit > Make Component): six identical sides become one row, "Side, 2".

**The row's number** is before the part's name. The labels in the [cutting diagrams](#nesting-cutting-diagrams) start with it: "4c" is a piece of row 4. Every row has a number, those left out of the totals and those not counted too. It is the row's place in the list, so it can change when the list does: when a part is added, removed, renamed or resized, or with **Visible only**.

**Parts that are not solids.** Most furniture drawn in SketchUp is not watertight: a bench or a desk arrives as groups of open faces (Sawhorse tints them amber and calls them meshes). A group or component holding such faces is still a part. Sawhorse first tries to close it (it welds gaps under 0.1 mm, turns faces that point the wrong way and drops stray slivers); if the faces still do not close, the part is sized from the smallest box around them, exactly like a solid, and flagged **not solid (sizes from bounds)** in the row, the CSV, the report, the PDF, the labels and the nesting booklet. Its board feet, its sheet or lumber reading and its place on the sheets all use that size. Check a flagged part's size against what you meant to build: a box around open faces is right for a board, generous for anything with a slanted or rounded edge. Two kinds of part are listed but **not counted** (no board feet, no area, no sheet, not nested; the row is greyed and says why): a **flat face** with no thickness (a label or a decal drawn on the model), and open faces whose box is **thicker than any board** (4 in, or the thickest board in your stock library), which is almost always a whole piece of furniture drawn as one group: a bench 14 in thick is not a board. Group each board's faces on its own (select them, Make Group) and they count. The same goes for **closed solids and lumber that no board can be** (lane 20): a part thicker than any board and over 12 in both ways (a coffee table drawn as one 16 x 24 x 48 in block), a solid thicker than any board with more than 30% of its box empty (a lamp, a stool: legs under a top), and lumber **wider than 4 ft** (no board is; mark it sheet goods if it is a sheet). The header above the list says how many pieces are not counted and why, and each one's reason is written in full on a line under its row. Parts up to 4 in thick are always counted on the blank they come from, however much of it is cut away (a cabriole leg, a gusset, a curved rail).

Faces drawn loose, outside any group or component, are never parts. The line above the table counts them ("312 faces outside parts"); **Make parts from loose faces** puts each connected piece of them into a group of its own (named after the file: "benches 1", "benches 2"...), one undo step, nothing moved, and each becomes a part. It acts on the faces where you are: at the top level, or inside the open group or component. When the loose faces sit inside an assembly instead (a cupboard whose doors are groups but whose carcass is loose faces), the line says where ("171 faces outside parts (in Cupboard)") and offers **Open Cupboard**; once it is open, Make parts from loose faces takes them. When every face in the file is loose, the empty list says so instead of only "No parts yet".

**Leaving a part out.** Every row has a box before its name. Untick it (or right-click, **Leave out of the totals**) to keep a part listed but out of the board feet, the sheet count, the labels and the nesting: a cushion, a lamp, the hardware. Tick it again to count it. It is one undo step and is saved with the model.

**Sizes** are finished sizes: thickness, width and length (T is the smallest, L the largest). **Round to** starts at **Follow units**: the nearest 1/16 in when your units are fractional inches, decimal inches or ft-in, the nearest 0.5 mm (sizes in mm) when they are metric; the menu says which ("Follow units (1/16 in)"). It also offers 1/16 in, 1/32 in and 0.5 mm outright. With decimal-inch or ft-in units the sizes are written as decimal inches (11.25 rather than 11 1/4), in the pane and in every file. A rounding you pick lasts for this session (a reload keeps it); click **Pin** beside it to keep it for next time too, and click Pin again (or go back to Follow units) to stop. Rounding only changes how sizes are written: whether a part is sheet goods, its board feet, its area and the sheet count all come from its exact size, so no rounding or unit changes a total. A part made of rectangles (a board, a dadoed side, a tenon) is measured exactly. A part that is not (a tapered leg, a moulding) is noted **shaped** and shows the box it comes out of. A mirrored copy counts in the same row, noted **handed** ("1 of 2 handed" when only some are).

**Board feet are counted on the rough lumber you buy, not the finished part.** Hardwood is sold rough by the quarter inch (4/4 is 1 in, 5/4 is 1 1/4 in, 8/4 is 2 in) and planed down: 4/4 surfaced four sides (S4S) is 3/4 in. So a 3/4 in shelf 11 x 34 1/2 in is 2.64 board feet (1 x 11 x 34 1/2 / 144), not 1.98. The sizes in the table stay the finished sizes; each lumber part's board feet use the thinnest board in the stock library at least as thick as the part (4/4 for 3/4 in, 5/4 for 1 in, 8/4 for 1 1/2 in), or the board its stock or its material names when that is thick enough; a part thicker than every board counts its own thickness. Hover a part's T to see which ("board feet on 4/4 (1 in rough)"); the CSV has it in the **Board feet on** column, and the pane, the report and the PDF carry the footnote. Sheet goods are counted by area, never in board feet.

**Grain** runs along the length; a small arrow beside L shows it. While the pane is open the view draws a grain arrow on every part. To change it, right-click a row: **Grain along the length**, **Grain across (along the width)** (the arrow moves to W, and the view's arrow turns), or **No grain** (MDF, a painted part). Files write the grain as "along L", "across W" or "none", and a grain you set is listed in the row's notes ("grain across W", "no grain").

**Material and stock.** The Material column shows the part's material (the one covering most of its first solid's faces, as painted), or a dash; a material that says what stock it is shows its species and decides lumber or sheet goods. Right-click a row and choose **Stock / material...** to name what it is cut from ("White oak", "1/4 birch ply") and whether it counts as solid lumber, sheet goods, or (the default) whichever its name and thickness say. Names with ply, MDF, HDF, OSB, particle board, melamine or hardboard in them are sheet goods, and so is anything 1/4 in thick or thinner (its exact thickness: a 0.26 in panel is lumber even though it shows as 1/4). **Mark as sheet goods** / **Mark as solid lumber** switches the row; **Use the material's name** undoes the naming. Stock belongs to the component, so it is the same in every copy.

**Many rows at once.** Click a row, then Shift+click another to pick every row between them, or Ctrl+click to add or drop one row (Ctrl+Shift+click adds a range). Right-click any picked row and the menu (titled "3 parts: Side, Shelf, Top") acts on all of them: grain, **Stock / material...** (one dialog, "Stock for 3 parts"), sheet goods or lumber. It is one step: one Ctrl+Z puts them all back. Right-clicking a row that is not picked acts on that row only. Ctrl+Z and Ctrl+Y work while the pane's controls (Round to, Visible only, the buttons) have focus; only a text field you are typing in keeps them for itself.

**Narrow pane, and a wider one.** The table never scrolls sideways and never cuts a word or a number short: nothing in it ends in "...". A long part name wraps onto more lines between its words ("Rodeo#2 drawer front left" reads in full); inside a word it breaks only before a "#", after a "_" or "-", or where a lower-case letter meets a capital ("Agrupar" | "#8", "drawer" | "Front"), and only a single run of 30 or more characters with none of those may break anywhere. A material wraps the same way. A size breaks, if it must, only between its whole number and its fraction ("22" over "13/16"), never inside either. The notes under a name wrap between notes, and the reason a part is not counted is written in full on a line of its own under the row. The panel is 360 px wide to begin with. In a panel narrower than 440 px each part takes two lines: its name (with its notes) across the table, then Qty, T, W, L and Material under it. From 440 px each part takes one line, with at least 120 px for the Part column; where the sizes leave less than that, or anything would not fit, the pane uses two lines again. For more room, press **Wide** (top right of the pane; again for the usual width) or drag the panel's left edge, anywhere from 300 px to 1000 px as the window allows (the arrow keys move it once it has focus, Shift for bigger steps, Home for the narrowest; double-click it for the usual 360 px); the width is kept on this device and the model always keeps at least 420 px beside it. The right-click menu shows the row's name at the top, and the row stays marked while the menu is open.

**The tiles.** Board feet = T x W x L / 144 (inches) for each lumber part times its quantity, from its exact size (not the rounded one), with the species when there is one. Sheet goods are counted as a rough number of 4 x 8 sheets (their area divided by a sheet's, rounded up), with the stock and thickness. That count is a rough estimate; **Nesting** (below) lays the parts out on real sheets and boards, kerf included. Edge banding is not included.

**Hidden parts** (the Outliner's eye, a hidden tag, a hidden group) stay in the list with a "hidden" note. Tick **Visible only** to leave them out of the rows and the totals.

**A row click** selects that part's pieces in the model (Shift+click picks a range of rows, Ctrl+click adds or drops one). When they all sit inside one closed group or component, it opens that first, as the Outliner does; picked rows in several places select the groups or components that hold them.

**Files.**
- **CSV** saves a spreadsheet: Part, Qty; T, W, L as shown (fractions or mm); T, W, L again as decimal numbers in inches or mm (for formulas); Material, Grain, Stock (Lumber or Sheet), Board feet, Area, Notes, Summary, Board feet on (the nominal board a lumber part's board feet are counted on, "4/4 (1 in rough)"), No. (the row's number); and a Total row (pieces, board feet, sheet area, and the 4 x 8 sheet count in Summary). Empty cells are empty. A shown size with a fraction is written as `="3/4"` so Excel, LibreOffice and Google Sheets keep it as text instead of turning 3/4 into a date or 11 1/4 into a number; a plain CSV reader sees the `="..."` around it, and the decimal columns are ordinary numbers.
- **PDF** saves the cut list report as a PDF (Letter pages: the table, the totals and the note). Its columns are No. (the row's number), Part, Qty, T, W, L, Material, Grain (along L, across W or none), Bd ft / area (board feet for lumber, area for sheet goods) and Notes (grain set on the part, shaped, handed, hidden, scaled); long names and notes wrap instead of being cut off.
- **Print** prints the same report, with the same columns, on its own, without the window around it (the print preview shows only the report).
- **Labels** saves a PDF of labels, one per part, laid out for Avery 5160-size sheets (30 to a page, 2 5/8 x 1 in): name and quantity, size, stock and the grain as words and an arrow.

Each file is offered through the same save dialog as an export, named after your model ("Bookshelf cut list.csv", "Bookshelf labels.pdf").

**The bookshelf as components.** This builds the bookshelf the cut list tests use. Sizes in inches; typed values need no click first.
1. The back panel, while there is room: `R`, `34 1/2, 71 1/4`, Enter; `P`, `1/4`, Enter. Double-click it, `Q`, Right arrow, click its corner at the origin, click along its long edge, type `90` (or `-90` if it turned down into the ground): it stands up. Move it (`M`) 3/4 along red and back along green to 11. Edit > Make Component, `Back panel`.
2. Sides: `R`, `3/4, 11 1/4`; `P`, `71 1/4`. Double-click it, Make Component `Side`. `M`, tap Ctrl, click its front bottom corner, Right arrow, `35 1/4`.
3. Top: `R`, `36, 11 1/4`; `P`, `3/4`; double-click it, `M`, Up arrow, `71 1/4`. Make Component `Top`.
4. Toe kick: `R`, `34 1/2, 3/4`; `P`, `3 1/2`; move it 3/4 along red and 2 along green. Make Component `Toe kick`.
5. Shelves: `R`, `34 1/2, 11`; `P`, `3/4`; move it 3/4 along red and 3 1/2 up. Make Component `Shelf`. `M`, tap Ctrl, click a corner, Up arrow, `18`, then `x3`.

The Cut list then reads: Side 2, 3/4 x 11 1/4 x 71 1/4; Top 1, 3/4 x 11 1/4 x 36; Toe kick 1, 3/4 x 3 1/2 x 34 1/2; Shelf 4, 3/4 x 11 x 34 1/2; Back panel 1, 1/4 x 34 1/2 x 71 1/4 (sheet). That is 2,735.15625 cubic inches of finished lumber, all of it 3/4 in, so it comes from 4/4 boards: 3,646.875 cubic inches of rough 1 in lumber, **25.33 board feet**, and **1 sheet** of 1/4 in stock. Right-click the Top, Grain across: its arrow turns. Right-click the Back panel, Stock, `1/4 birch ply`, Sheet goods. Then CSV, PDF, Print and Labels.

## Nesting (cutting diagrams)

**Nesting ›** at the bottom of the Cut list opens the Nesting section under the list: every piece of every part laid out on real sheets and boards, the cuts that free them, and what to buy. It works itself out again a moment after every change you make, and it is the same in the browser and on the desktop: the same model always gives the same layout.

**What it is cut from.** Each part's stock is chosen in this order:
1. The part's own stock (right-click its row, **Stock / material...**), when that names a stock in the library ("4 x 8 MDF, 3/4"). A part named for a stock of the wrong thickness is listed as not placed.
2. Its material's stock, set in the **Stock...** dialog ("Oak" from "4/4 x 8 x 96").
3. Otherwise automatically. Sheet goods come from the sheet of their thickness (within 1/16 in, so a part drawn 3/4 in comes from 23/32 in "3/4" ply). Solid lumber comes from boards of the thinnest nominal thickness that covers it (4/4 for 3/4 in parts); all the parts of one material and thickness share one board size, the narrowest board as wide as the widest of them, so a narrow part rides on the offcuts of the wide ones.

Parts of different materials never share a sheet or a board.

**The library** (the **Stock...** button) holds the sheets and boards to cut from. A document started in mm, cm or m starts with the metric set: 2400 x 1200 sheets, 19 mm boards 2400 long, kerf 3 mm; one started in inches with 4 x 8 sheets and 4/4 boards, kerf 1/8 in. The inch set is 4 x 8 plywood sheets sold as 3/4, 1/2 and 1/4 in (actually 23/32, 15/32 and 7/32 in, as a yard sells them), 5 x 5 Baltic birch at 18 and 12 mm (sold as 3/4 and 1/2), 4 x 8 MDF at a true 3/4 in (no grain), 4/4 boards (3/4 in S4S) 4, 6, 8 and 12 in wide, and 5/4 (1 1/16 in), 6/4 (1 5/16 in), 8/4 (1 3/4 in) and 12/4 (2 3/4 in) boards 6 in wide, all 8 ft long. Every stock has a **nominal** thickness (what the yard calls it) and an **actual** one (what it measures): parts are matched to stock by the actual thickness (within 1/16 in, and a part drawn at the nominal 3/4 in still finds "3/4" ply), boards are bought in board feet on the nominal. The metric set's stocks have no nominal thickness, and their board feet go by the actual one. In the dialog: pick each material's stock (or Automatic); **Edit** or **Delete** a stock; add one (name, sheet or board, width, length, nominal, actual thickness, grain along the length or none). Typing a standard nominal (3/4, 1/2, 1/4, 5/8, 3/8 for sheets; 4/4 to 16/4 for boards) fills in the actual thickness; type over it when your supplier's differs (your 3/4 ply measures 0.709 in, your 4/4 is skip-planed to 13/16) and it stays as you typed it. **Built-in stock** puts everything back, the kerf, trim, joint loss and minimum strip included; its tooltip and the status line say what, as the Kerf and Joint loss fields show them. Lengths run along the grain. Type sizes as anywhere else ("48", "5'", "1219mm", `1-1/2"`, `1 1/2`, `1.5"`, `1½`). Every change is one undo step and is saved with the model.

**Saw, kerf and trim.** **Saw: Table saw** (the default) lays sheets out so they come apart in straight cuts from edge to edge, the way a table saw or panel saw cuts. **Tightest (CNC)** packs parts as tightly as their rectangles allow; some of its layouts need a track saw, a jigsaw or a CNC (the diagram says "not all straight cuts"). **Kerf** is the width of every cut (1/8 in to start, 3 mm in a document started in mm, cm or m; type 3/32 for a thin-kerf blade). **Trim** is taken off every edge of a sheet and both ends of a board before anything else (factory edges, checked ends). **Joint loss** is the width each glue joint costs once its edges are jointed (1/8 in to start, 3 mm in a document started in mm, cm or m; see glue-ups below). **Minimum strip** is the narrowest a glue-up's last strip is left (empty to start, reading "auto"; see glue-ups below). They all commit when you press Enter, leave the field, or stop typing. Each change is one undo step: Undo and Redo put the fields back at once, before the diagrams catch up (the diagrams and the line under them are dimmed until they do), and a change made straight after keeps what they did. When the cut list rounds to 0.5 mm, as it does for metric units, they read to the nearest 0.01 mm, so the 1/8 in kerf and joint loss read 3.18 mm. In inches they read to the nearest 1/64 in, or 0.001 in in decimal inches, a length exactly halfway reading as the upper one (3/16 in reads 0.188 in), while the exact length is kept.

**Boards.** Parts go end to end along a board. When that would take more boards than needed, narrow parts share its width: the board is crosscut into sections, each as long as its longest part, and parts that fit side by side are ripped from a section, a kerf apart. Four 1 1/2 x 40 in rails come off one 4/4 x 4 x 96 board this way, where end to end they would take two. A layout only changes like this when it saves a board.

**Glue-ups.** A solid part no board makes in one piece, because it is wider than every board of its thickness long enough for it, is planned as a glue-up: full-width strips of a board and a narrower filler, edge-glued. Each joint costs the joint loss, so a 17 in side from 6 in boards is 6 + 6 + 5 1/4 in (17 in plus two joints at 1/8 in). The strips come off the board of that thickness that makes the part from the fewest strips, so the fewest joints: that 17 in side is 12 + 5 1/8 in from 4/4 x 12 when the library has it. Where two boards take as many strips, the one the rest of that wood uses wins (the board its parts of that thickness narrow enough for a board are nested on), then the one listed first in the stock library. A board shorter than the part is never used. A filler narrower than 1 1/2 in, or than a quarter of the board when that is less, is not left thin: it and the full strip before it become two equal strips, so a 24 1/4 in top from 12 in boards is 12 + 6 1/4 + 6 1/4 in rather than 12 + 12 + 1/2 in. Type a **Minimum strip** to set your own, say 2 in where every joint shows: a last strip narrower than that is evened out the same way, never past half the board, so on a 3 in board 2 in means 1 1/2 in. 0 never evens it out, so a last strip narrower than the kerf is not made at all and the part may be left on no stock where auto would glue it (a length under the kerf does the same for a last strip between it and the kerf). Clearing the field (then Enter, or clicking away) goes back to auto. It is saved with the file, and the footer under the diagrams names it when something is glued up. The strips are tagged after their part ("4a.1", "4a.2") and nest like any other piece, so a narrow filler can share a board's width with other parts. A list above the diagrams names each glue-up and its strips. While the Nesting section is open, a glued part's row in the cut list says so too: "glued from 2 (4/4 x 12 x 96)". After a change the note goes until the nesting is worked out again, a moment later. The CSV, the printed cut list and the labels leave it out, so they read the same whether Nesting is open or not. A board counts a glued part once: "1 part in 2 strips" for a board of strips, "2 parts in 3 pieces" when it holds a whole part as well. When a part's strips are too long to share a board, each board names its share instead ("1 strip of 4a"), and the part counts once in the totals. A part some board thick enough makes in one piece is never glued, even a thicker, wider board than the rest of its wood uses. A part whose stock is set, by the part or as its material's default, is glued from that board when it is wider, since that is the board you asked for. Gluing adds only width: a part longer than every board of its thickness goes in one piece on a thicker board that holds it, when the library has one, and is otherwise still on no stock, like a part with its grain across and one that would take more than 100 strips (a board barely wider than the joint loss) or whose narrowest strip would be narrower than the kerf or 1 mm.

**Grain.** A part's grain runs along each sheet's and board's length, so a part is never turned across the grain; it turns 90 degrees only when it, or the stock (MDF), has no grain. Set a part's grain across (right-click its row) and it lies across the sheet.

**Reading it.**
- Three tiles: sheets (and which), boards (by nominal size, with the board feet you buy), and the overall yield: the parts' area over the stock's.
- **Parts on no stock**, if any, with why: no stock of its kind is that thick, the stock it names is the wrong thickness, it is larger than the stock (for a board, only when no board of its thickness can glue it up: too long, its grain across, a board no wider than the joint loss, a strip narrower than the kerf or 1 mm, or more than 100 strips), or it would fit only with its grain across. Nothing is ever dropped silently.
- A diagram per sheet or board, to scale, length left to right. Each part carries its tag: its row number in the cut list, and a letter when the row has more than one piece ("4c" is the third Shelf). Under or beside the tag are its length (its width and length on a sheet) and its name, where there is room; what does not fit whole is left out, the name first, and a wider panel shows more. Hover a part for its name and size; it lights up in the model too (and the part under the pointer in the view lights up in its diagram). Click it to select it in the model.
- **Sheets or boards that come out the same are one diagram**: the same stock, parts of the same rows of the cut list in the same places, and the same cuts in the same order. Its heading says which they are, next to each other or not, and how many: "Boards 1, 2 and 5 of 6 · 3 the same". What is used and wasted, the cuts and the count of parts under it are for each of them, not for all together. A part of the diagram stands for one part on each: "2a-d" is 2a, 2b, 2c and 2d; "2a,c..g" is every second one, 2a, 2c, 2e and 2g, as when each board takes two; "2a,b" and "2a-c,f" are the ones named; "4a-d.1" is the first strip of each of the glue-ups 4a to 4d. Where the part is too small for that at a size you can read, it says the row's number alone ("2"), and the list under the diagram has every tag. Hover the part and all its pieces light up in the model; click it and all are selected. What to buy and the three tiles count every sheet and board, as ever.
- Under each diagram, the cuts in order ("Rip to 11 1/4 in", "Crosscut to 34 1/2 in": set the fence to that), and the parts on it.

**Files.** **SVG** saves one drawing per sheet or board, 1:1 in millimetres (it prints or projects to scale): every part outlined and labelled with its tag, name and size, the overall dimensions, every cut numbered where it starts, and the cut sequence written underneath. Each diagram's own **SVG** link saves just that one, or a drawing of each of the sheets or boards it stands for. **DXF** saves every sheet and board in one file for a CNC router or a laser, in millimetres: a closed polyline per part on a layer per sheet or board (SHEET-01, BOARD-02, ...), the stock outlines on layer STOCK and the tags as text on layer LABELS, so the CAM program can cut one layer and ignore the rest. **DXF R12** is the same with old-style polylines, for programs that read only R12. **PDF** saves a booklet: a first page with what to buy (each stock and material, how many, the yield, board feet), the settings, any parts on no stock and an index; then a page per sheet or board with its diagram to scale (the parts labelled as in the panel), its parts and its cut sequence. Sheets or boards cut the same share a page and an entry in the index, and the number in a page's corner is its entry's.

**The bookshelf.** Build the bookshelf above and name its back panel 1/4 birch ply, then open Nesting: the carcass, top, shelves and toe kick (3/4 in, no material) come from **five 4/4 x 12 x 96 boards** (each side takes a board, with 24 5/8 in left that nothing fits; the top and the toe kick share one; the four shelves go two to a board) and the back from **one 4 x 8 sheet of 1/4 in**: 6,105 sq in of parts from 10,368 sq in of stock, **58.9% yield**. Name the carcass "3/4 birch ply" too and it becomes three sheets: two of 3/4 in (four 11 1/4 in strips fit across a sheet, but nothing 34 1/2 in long fits beside a 71 1/4 in side) and the back's.

## Drawing sheets

Sheets turn the model into shop drawings on paper: elevations and plans at a real scale, a section, dimensions that read the model, notes, the cut list and a title block, printed or saved as PDF, SVG, DXF or PNG. What you see on the sheet is exactly what prints.

**The Model / Sheets switch** at the start of the tab row above the view changes the window between the model and its sheets. In Sheets mode the tabs are your sheets (**+** adds one, a click shows it, double-click renames, right-click to rename, move left or right, or delete), the rail on the left holds the sheet tools, and the right panel is the **Sheet** pane. A new sheet is Letter landscape in inches (A4 when you work in metric) with half-inch margins and a title block.

**Moving around.** The wheel zooms about the pointer; drag with the middle or the right button (on a Mac, Control+drag too), or hold Space and drag, to pan; **Fit** shows the whole sheet. **Grid snap** snaps what you place and move to the sheet's grid (1/8 in to start).

**The tools.**
- **Select**: click an item (Shift adds), drag a box round several, drag to move, drag a corner to resize, drag a dimension to stand it off (a click on one only selects it). **Alt+drag inside a viewport slides its drawing** without moving the frame (to bring the bottom shelves into a detail). The arrow keys nudge the selection by the grid (Shift: ten times), Delete removes it, Ctrl+A selects everything, Esc clears the selection.
- **View**: drag a rectangle to place a viewport. The pane's **Shows** picks what it shows first: a scene (its camera, hidden tags, style and section planes), a standard view (Front, Back, Left, Right, Top (plan), Bottom, Isometric) or the 3D view's camera. A new viewport takes the largest standard scale its drawing fits at (in a document in mm, cm or m, the largest metric one), and a caption ("FRONT ELEVATION 1:12"). A sketch draws its lines too, with nothing pulled from it.
- **Dim**: pick the kind in the pane (Horizontal, Vertical, Aligned, Angle, Radius, Diameter), click two points of a viewport's drawing (the dot shows the corner, end or middle it snaps to; three for an angle, the corner first, or for an arc), then click where the dimension line goes. The number is the model's true length, written as the sheet says (fractions to 1/16 in to start), whatever the viewport's scale. On a horizontal, vertical or aligned dimension, arrows that do not fit between the extension lines go outside, pointing in, and a number that does not fit goes past one end: one with room on the sheet and no other dimension's number there, where it has one. **A dimension on the model follows it**: placed on a solid's corners, edge midpoints or edges, it stays on them when you push/pull, move, rotate or scale the solid, so widening a 30 in cabinet to 36 in makes its dimension say 36" and stretches its line to match. An end placed on a sketch line, an imported mesh or a section cut is a fixed point and stays where you put it, and so does an end whose corner an edit took away (the pane says so when a dimension is selected); so do the ends of dimensions in sheets saved before this. Delete and redraw such a dimension to put it back on the model.
- **Label**: click what it points at (a point of a drawing, or the paper), click where the text goes, type, Enter. A leader on a drawing follows it when the viewport changes, and when it points at a solid's corner or edge, when the solid changes.
- **Table**: drag a rectangle: the cut list, live. The pane picks its title, its columns, **Decimal sizes** and **Only what is shown** (hidden parts left out).
- **Image**: a PNG or JPEG (a logo, a photo of the piece) in a frame.
- **Line** (Shift: square to the page) and **Rect**: plain marks on the paper.

**The Sheet pane** shows the selected item's properties, then the paper, then the title block, then printing and exporting.
- A **viewport**: what it shows, its **Scale** (1:1, 1:2, 1:4, 1:8, 1:12, 1:16, 1:24, 1:48, and the architect scales 3", 1 1/2", 1", 3/4", 1/2" and 1/4" = 1'-0"; in a document in mm, cm or m, 1:1, 1:2, 1:5, 1:10, 1:20 and 1:50 come first, with the inch scales below), its caption, hidden lines dashed, its frame, **Fit scale** (the largest scale that fits, picked as for a new viewport), **Recentre**, **Use 3D view**, its position and size, and its order. An isometric or perspective view is never to scale: it fits its frame and is marked NTS. A perspective view from among the model, as from inside a room, shows what the camera sees, as high as in the 3D view and as wide as the frame allows. A caption Sawhorse wrote follows the view and the scale; one you typed stays.
- **Paper**: the name, the size (Letter, Legal, Tabloid, A4, A3, A2 or a custom size), portrait or landscape, the units (inches or millimetres), the margins, the grid, and how dimensions write lengths (fractions to 1/8, 1/16 or 1/32 in, decimal inches, feet and inches, millimetres).
- **Title block** (bottom right): title, project, sheet ("1 of 3" by itself when left empty), scale (left empty, it is the viewports' scale when they share one, "As noted" when they differ), date (**Today's date** fills it), drawn by (left blank), revision. Untick **Show the title block** to leave it off.
- **Print and export**: **Print...** (the system print dialog at 100%, the page at the paper's size; it can also save a PDF), **PDF** (vector, the real paper size), **PDF, all sheets** (a page each), **SVG** (paper inches or millimetres), **DXF** (paper size, in the sheet's units: lines, outlines and text on a layer per kind; dimension values are text), **PNG 150 dpi** and **PNG 300 dpi**. File > Print Sheets... prints every sheet.

Every change on a sheet is one undo step, and sheets are saved in the `.shz`.

**Scales on paper.** At 1:8 a 30 in cabinet is 3 3/4 in wide on the paper; at 1/4" = 1'-0" it is 5/8 in. A dimension on it still says 30". At 1:10 a 600 mm cabinet is 60 mm wide. The document's units (not the sheet's own) decide which scales the menu lists and which a new view and **Fit scale** pick; changing them never changes the scale of a view already on a sheet. A drawing too large for the smallest scale on the list gets 1 to a whole number that fits, such as 1:73.

**The bookshelf on a sheet.** With the bookshelf above: put a section plane down its middle (with Section, hover a shelf 18 in from the end, press Right to stand the plane square to red, click), Reverse it if the wrong half is kept, go to the Right view, pick the Shop drawing style, add a scene and call it "Section A", then deactivate the cut. Switch to Sheets and add a sheet. With View, drag a tall frame on the left for the Front view (it comes in at 1:12, since 72 in at 1:8 would not fit on Letter), a wide one at the top right for Top (plan), set to 1:8, and a short one under it showing Section A, set to 1:4 and slid down to the toe kick with Alt+drag. Dimension the width (36") under the elevation, the height (72") beside it and a shelf spacing (17 1/4"); label a fixed shelf; drag a cut-list table under the section; fill in the title block. Save it as PDF: the dimensions are text in the file, at their true values.

## From idea to shop drawings

The sections above take one feature at a time. This one puts them in order, from a first idea to a drawing you can build from.

### The process

Furniture is built in stages, so model it in stages too. Set up this way, you can draw and build the drawers while the base is still undecided.

1. **Block out the whole piece.** Draw one box at the overall size. It shows you the shape and the proportions before you spend time on the parts, and it gives you a space to build them in.
2. **Make each board a component, and name it as you go.** The cut list uses these names, so "Drawer side" tells you what you are cutting and "Solid 7" does not. Draw matching boards once and copy them: copies are counted together, and a change to one changes them all.
3. **Gather the components into packages.** A package is a group of components that you build as one job: a drawer's front, sides, back and bottom make the package "Drawer". Select them and make them one component. You can then move, copy, hide and draw the drawer as one thing.
4. **Tag each package.** A tag hides or shows a package with one click, so you can draw the drawer without the carcass in the way.
5. **Check the cut list.** Look for a missing board or a wrong size now, because it is easier to fix in the model than on a print.
6. **Draw one package.** Hide the tags of the others and save a scene for each view you need. A scene remembers the view, which tags are hidden and which section planes cut, so work on a package whose tag is hidden does not show in this drawing. A new board with no tag does show, so make it inside its package. A scene does not remember which boards or packages you hid with the eye in the Outliner. Put the scenes on a sheet, then add the dimensions, the labels and the package's cut list.
7. **Print it and build it.** Mark on the print what you change at the bench.
8. **Put those changes into the model before you draw the next package.** The next package has to fit what you built, not what you planned. The cut list and most dimensions on your sheets follow the model, but a dimension placed on a section's cut does not (see [Drawing sheets](#drawing-sheets)). Then go back to step 6 for the next package.

### The process on a small cabinet

The cabinet is 18 in wide, 12 in deep and 20 in high, with two matching drawers on a 4 in base. It has three packages: Drawer, Carcass and Base. Sizes are in inches, so use a document in fractional inches. The numbers match the steps above.

1. **Block out.** Press `R`, type `18, 12`, Enter. Press `P`, type `20`, Enter. Press Space, Ctrl+A, then Ctrl+G to group it, and hide the group with its eye in the Outliner.
2. **Make the boards.** Start with the drawer front:
   - Draw it: `R`, type `16 1/4, 3/4`, Enter, then `P`, type `7`, Enter. With nothing clicked, it starts at the origin.
   - Name it: press Space, click the new solid in the Outliner, choose Edit > Make Component and type `Drawer front`.
   - Move it up: `M`, click one of its corners, press the Up arrow, move the pointer up a little, type `4 7/8`, Enter. Then move it right the same way, with the Right arrow and `7/8`.

   Make the other boards the same way. The Left arrow moves a board back. To copy a board, tap Ctrl after pressing `M`.

   | Board | Draw | Push up | Move up | Move right | Move back | Then copy it |
   |---|---|---|---|---|---|---|
   | Drawer front | `16 1/4, 3/4` | `7` | `4 7/8` | `7/8` | | |
   | Drawer side | `1/2, 10` | `6` | `5 3/8` | `1 3/8` | `3/4` | `14 3/4` right |
   | Drawer back | `14 1/4, 1/2` | `6` | `5 3/8` | `1 7/8` | `10 1/4` | |
   | Drawer bottom | `14 1/4, 9 1/2` | `1/4` | `5 3/8` | `1 7/8` | `3/4` | |
   | Carcass side | `3/4, 12` | `16` | `4` | | | `17 1/4` right |
   | Carcass shelf | `16 1/2, 12` | `3/4` | `4` | `3/4` | | `15 1/4` up |
   | Base rail | `18, 3/4` | `4` | | | `2` | `8 1/2` back |

3. **Make the packages.** In the Outliner, select the five drawer boards (Ctrl+click adds one) and make them a component called "Drawer" (see [Groups and components](#groups-and-components)). Copy it `7 1/4` up for the second drawer. Make the carcass boards "Carcass" and the rails "Base" the same way. Delete the block-out: the packages have replaced it.
4. **Tag them.** Select everything, group it and name the group "Cabinet" (double-click its name in the Outliner). Inside it, put each package on a tag of its own: Drawer, Carcass and Base (see [Tags](#tags)). Leave the Cabinet group untagged, because hiding its tag would hide everything in it. Then press Esc until no group is open.
5. **Check.** The [cut list](#cut-list) has seven rows: four of Drawer side, and two of each of the others.
6. **Draw the drawer.** Hide the Carcass and Base tags.
   - Cut through the drawers from front to back: in the Iso view, with Section, hover a drawer front near its middle, press the Right arrow, tap Alt and click. Go to the Right view. If you do not see the cut, right-click the plane in the Outliner and choose **Reverse**. Save the scene as "Drawer section" (see [Section planes](#section-planes)).
   - Deactivate the cut, go to the Front view and save the scene as "Drawer front view" (see [Scenes](#scenes)).
   - Add a sheet with a view of each scene. In the front view, dimension the width and the height of a drawer front. In the section, label a joint. Then add a cut-list table with **Only what is shown** ticked (see [Drawing sheets](#drawing-sheets)).
7. **Print it.** Go to the "Drawer front view" scene, so that the table lists only the drawer, then save the PDF and print it at 100%.
8. **Update the model.** Say you planed 1/8 in off the top of both drawer fronts to make them fit. Go back to the model and the Iso view, double-click the cabinet, then the top drawer, then its front. Zoom in, select the front's top face, press `P`, type `-1/8`, Enter. Both fronts change, and the sheet and its table now read 6 7/8 in.

### Things that can surprise you

- **Make Unique does not reach the parts inside.** The boards in a drawer are components too, and both drawers go on sharing them. Make one drawer unique and change its front, and both fronts still change. To change only one, open that drawer and make its front unique as well.
- **A locked copy can still change.** The lock stops you opening, moving, exploding or deleting that copy, but a change made in an unlocked one still reaches it. To keep one as it is, make it and each part inside it unique, then lock it. The cut list then gives those parts rows of their own.
- **A cut-list table follows the model, not the sheet's scenes.** With **Only what is shown** ticked, it lists what the 3D view shows now. If the carcass is showing, the drawer's sheet lists it. Go to one of the package's scenes before you save its PDF, and save each package's PDF on its own: **PDF, all sheets** gives every table the same parts.
- **A new tag shows in scenes you saved before it.** Go to the scene, hide the tag, then right-click the scene's tab and choose **Update to this view**. Do this for each scene that should not show it.

## Plugins

Plugins add tools, panels and commands. Each runs in its own sandbox, apart from the app, and can do only what it asked for when you enabled it: read the model, change it (every change is one undo step), add to the window, keep its settings, save or open files through the usual dialogs, or reach the sites it lists. A plugin that stops responding is reported in the status line (with **Stop**) and stopped after 15 seconds; the app keeps working.

**The Plugins pane** is the puzzle-piece tab at the end of the right panel. It lists every plugin with its state (Off, Running, Not responding, Stopped, Crashed, Cannot load), what it asks for and its last error, and the panels of the plugins that are running, each in a section under its name (click the name to fold it).

- **Enable...** shows what the plugin asks for; Enable starts it, now and every time Sawhorse starts. What you allow is for those exact files: a new version, or another plugin with the same id (even one taking a sample's place, which the dialog points out), stays **Off** until you enable it again and see what it asks for. **Disable** stops it and takes its panels, commands and tools away.
- **Reload** restarts it (a plugin loaded from a folder is read again first).
- **Developer: console** shows what it logged; useful when something does not work.
- **Uninstall** removes a plugin you installed; **Remove** takes a plugin loaded for this session or from a folder off the list (the folder stays). The samples cannot be uninstalled, only disabled.
- **Open folder** (desktop) shows where it is on disk.

**Getting a plugin.** Plugins > Install from .zip... (or the button under the list) takes a plugin's .zip. On the desktop it goes into the app's plugin folder; in the browser, into this browser. In the browser, Load from .zip for this session runs one until you close the tab; on the desktop, Load unpacked folder runs one from a folder (for people writing plugins). Install only plugins you trust, and read what they ask for before enabling them.

**Using them.** A plugin's commands are in the Plugins menu under its name (with its shortcut, if it has one), its panels in the Plugins pane, and its tools in the last group of the tool rail. In a panel, Enter takes the value you typed and hands the keyboard back to the model, so the next tool key (R, P ...) picks a tool; after ticking a box, tool keys work straight away. Changes a plugin makes are undone with Ctrl+Z like your own; the status line names them ("Undone: Generate cabinet").

**The samples** come with Sawhorse, off until you enable them:

- **Cabinet generator**: type a width, height, depth, stock thickness, back thickness, number of shelves, back panel and toe kick (in your units), then **Generate cabinet**: a frameless cabinet whose parts are named components (Left side, Right side, Top, Bottom, Shelf 1 ..., Back, Toe kick), so the Cut list reads it straight away. With that cabinet selected the button reads **Update selected cabinet** and replaces it in place. A 30 x 72 x 12 in cabinet with three shelves lists Side 2 (3/4 x 12 x 72), Top, Bottom and Shelf 3 (3/4 x 11 3/4 x 28 1/2), Back (1/4 x 28 1/2 x 68, sheet goods) and Toe kick. **Back thickness**, right after Stock, starts at 6 mm in a metric document and 1/4 in otherwise: type 18 and the back is 18 mm thick, in the same place between the sides, and the top, bottom and shelves are that much less deep. A back thicker than 1/4 in is listed as solid stock like the sides unless you give it a material such as plywood.
- **Shelf pin holes**: pick **Pins** in the rail, hover a face and a column of holes shows; click to drill it. Type `count, pitch, diameter` (8, 32mm, 5mm to start). Esc clears the preview; one Ctrl+Z takes a column back. To drill a cabinet side, open the cabinet and the side first (double-click, or Edit Group / Component on a right-click menu): both sides get the holes, since the left one is the right one mirrored.
- **Model report**: a live report of the model (counts of solids, groups, components, instances, faces and edges, the overall size, the volume, board feet by material, warnings) with **Export report** to Markdown and CSV.

Writing plugins: `docs/PLUGINS.md`.

## When a cut goes all the way through

A push, or a Follow Me cut, that cuts a board in two leaves two solids. The piece that keeps the board's smallest face id keeps its name ("solid 3"); the other gets the next number. Both stay in the board's group. Inside a component used more than once, the cut makes that instance unique first, so the other instances are not cut.

## Settings

**Edit > Units** sets the units lengths are typed and shown in (see [Units](#the-first-ten-minutes) under The first ten minutes); the unit chip beside the Value Control Box opens the same picker.

**File > Import units** is what an STL, an OBJ or a DXF without units is read in, when the file does not say (millimetres to start; Sawhorse remembers the choice). An STL or OBJ that Sawhorse exported says "units mm" inside, so it always comes back in at its true size, whatever this is set to: a 48 in board exported and imported again is 48 in, not 48 x 25.4. The import report says which it was ("Sawhorse STL: read as millimetres, as its header says"). A part that came in too big this way in an earlier version stays that size: delete it and import the original export again, or scale it by 0.0393701 (1 / 25.4) once for each time it went out and back.

**Edit > Settings…** holds the **Display** settings and the **render service**. Under **Display**, **Interface size** (100, 125 or 150 %) draws the buttons, icons and labels larger, and **Contrast** (Normal or High) swaps the palette for one with darker ink and stronger rules, for low vision. Both are saved on this device only and do not change the model; the default (100 %, Normal) is the standard look. Under **Renders**, the **render service** is the same setting as before. Renders (and the Credits chip and the Render pane) are not part of this alpha: they appear only when a render service address is saved here and that service answers when the app starts. Without one, the line under the field says "Renders are off" and nothing about credits is shown. Nothing else in Sawhorse needs a network or an account.

## Help

The **Help** menu leads to this guide, the changelog and the source. In the desktop app it holds **User Guide** (this page on sawhorse3d.com), **What's New** (the changelog) and **Source on GitHub**, and each opens in the system's browser; the Sawhorse window stays as it is. In the browser version it also holds **Download the Desktop App** (the installers on GitHub), and each page opens in a new tab.

The menu bar shows only the menus that have something in them, in every version: File, Edit, View, Tools, Plugins and Help. There is no Draw or Window menu yet; the drawing tools are on the tool rail and their keys (see [Keys](#keys)).

## Known limits

How large a model has been tried, which SketchUp files do not open, and the hard limits: [LIMITS](https://github.com/sawhorse3d/sawhorse/blob/main/docs/LIMITS.md).

## Unsaved work

Sawhorse keeps your work in this browser as you go. If the tab closes or reloads, the status line offers **Restore unsaved work?** with Restore and Discard; Edit > Restore Unsaved Work does the same while the offer stands. Restoring brings the undo history back too. This kept work is a safety net, not a file: File > Save keeps the model as a `.shz` that File > Open opens again.

**More than one set of unsaved work.** You do not have to answer the offer: draw on, and the work it offers stays set aside, untouched, until you restore or discard it. While it waits and something else is on the status line, the line ends with **Unsaved work set aside. Click to restore or discard.** (with how many sets, when there are more than one); the click shows the offer again. File > Save, Open and New and the close question never delete work that is set aside: they deal only with the model that is open. If Sawhorse closes again before you answer, the next start offers the newest work first, says how many older sets are set aside too, and keeps them all. Discard deletes only the set it offers, and the next older one is offered at once. Each answer takes one click, or one Enter on a button you have tabbed to: the second click of a double-click answers nothing, and the buttons let go of the focus, so Enter pressed again or held down does not answer the next offer before you have read it. Restore brings the offered set back as an untitled model, and the others stay set aside: Edit > Restore Unsaved Work brings them back one at a time, newest first, as the start offered them, and they are offered again at the next start. If the model you have open holds unsaved changes when you restore, it is set aside first, as one more set, behind any others, so nothing you drew is lost. The status line says how many presses of Edit > Restore Unsaved Work come before it: "The model you had open is set aside as unsaved work: Edit > Restore Unsaved Work brings it back after 1 other set.", or "brings it back." when it is next (sets that cannot be restored here, unreadable or too large, are not counted: the menu passes over them). That order holds while Sawhorse stays open; at the next start every set is offered by the time it was last kept, newest first, so the model set aside comes before the sets that were older than it. If the model is too large to keep (over 64 MB of history), Sawhorse asks "Save the changes to this model?" first, as File > Open does. At most 5 sets are kept: a start that would keep a sixth deletes the oldest and says so on the status line ("At most 5 sets of unsaved work are kept: the oldest (...) was deleted."). Two copies of exactly the same work count as one. With several Sawhorse windows open, each new window sets aside the latest work any window kept, so one model can be set aside more than once, at different stages, and each counts toward the five.

**The window's title.** The title names the open model: a dot while it has unsaved changes, then its name (Untitled before its first save), then "- Sawhorse", as in "• shelf - Sawhorse". A browser shows it on the tab. In the desktop app the window's title bar shows the same text, so two Sawhorse windows can be told apart in the title bar and the taskbar. A very long name is cut short there, ending in "…".

**The window's size.** The desktop app's window opens 1440 by 900. On Linux, on a screen too small for that (narrower than 1440, or less than 1000 tall, as 1366 by 768 and 1600 by 900 are), it opens maximised; with more than one screen, the narrowest and the shortest decide. Un-maximised it is a smaller window, never under 900 by 600: on KDE Plasma under Wayland seven eighths of the screen each way, 1120 by 700 on a 1280 by 800 screen, and on GNOME and Cinnamon the size the desktop gives it.

**Saving in the desktop app.** A name typed in Save As without its extension gets it: `cabinet` is saved as `cabinet.shz`, and an export named `part` as `part.stl`. The Windows and macOS dialogs do this themselves; on Linux the app does. If a file of that name is already there, the app asks first ("cabinet.shz already exists. Replace it?"): Cancel saves nothing, and OK replaces the file and keeps the old copy as `cabinet.shz.bak`, as every save does. The browser build never asks this: the browser's own save dialog, or its downloads, deal with a file of the same name.

**Where the dialogs start, on Linux.** In the desktop app on Linux, File > Open, Import, Save and the exports start in the folder of the last file you opened or saved, and Sawhorse remembers that folder between starts. Save As on a model that already has a file starts in that file's folder. The first time, or when the folder is gone or cannot be read (a stick pulled out, a folder renamed), they start in Documents, or in your home folder if you have no Documents folder. If the folder cannot be checked within a second and a half (a network drive that does not answer), the dialog opens where the system starts it. A file dropped on the window, or one Sawhorse was started with, counts as opened. Plugins > Install from .zip and Plugins > Load Unpacked Folder start in the same folder, and the plugin you pick there does not change it. The folder is kept on this computer with the app's settings, and nowhere else: not in a model, an export or the work kept for Restore unsaved work?. On Windows and macOS the dialogs start where the system starts them.

**Opening a file from outside the desktop app.** On Windows, double-click a `.shz` in File Explorer, or choose Sawhorse in its Open with list: Sawhorse starts with that model, as File > Open would open it, and the title shows its name. Both installers associate `.shz` files with Sawhorse, the setup `.exe` also gives them the Sawhorse icon (the `.msi` names none), and uninstalling removes the association. On every system, the file's path after the program's name on a command line does the same, for any file File > Open takes (a `.skp` or an STL is imported, as File > Open imports it). The path can be relative to the folder you are in, `..` included: the path `..\box.shz` opens `box.shz` in the folder above. One file opens per start: a second path on the same command line is not opened. Several files selected in File Explorer and opened together start one window each.

- **Sawhorse already open.** A double-click starts a second Sawhorse window with that model, as starting Sawhorse twice does, and each window's title bar names its own model. The first window and its model are not touched, so nothing is asked there. If the first window has unsaved changes, the second window asks **Restore unsaved work?** about them before it opens the file, because the two windows keep their unsaved work in the same place; Discard there deletes only that kept copy, and the first window keeps its model. See [LIMITS](https://github.com/sawhorse3d/sawhorse/blob/main/docs/LIMITS.md#the-desktop-app).
- **Unsaved work from the last time.** If Sawhorse closed with unsaved work, it asks **Restore unsaved work?** first and says "shelf.shz opens after you answer." The question is in the middle of the model area (of the sheet area, if Sawhorse starts in Sheets mode), as well as on the status line, so the empty model under it is not taken for the file; it stays there until you answer, whatever else the status line says. Discard deletes that work and opens the file. Restore brings the work back as an untitled model and puts an **Open shelf.shz** button beside it, there and on the status line, which asks "Save the changes to this model?" first, as File > Open does. The file never takes the work's place before you answer. If you answer neither, the file stays closed: File > Open opens it. With no file waiting, the offer is on the status line only.
- **Not yet on a Mac or in a Linux file manager.** On a Mac, double-clicking a `.shz` does not open it in Sawhorse yet (macOS hands a double-clicked file to an app in a way Sawhorse does not read yet), and the installer does not claim `.shz` files. On Linux, the file manager does not offer Sawhorse for `.shz` files yet. On both, File > Open, dragging the file onto the window, and the path on a command line work.

**Closing.** File > Close, under File > Open, closes the model and leaves Sawhorse open on an empty untitled one. It is File > New under another name: with unsaved changes it asks first, "Save the changes to cabinet.shz?" ("this model" when it has no file), with three answers. **Save** saves as File > Save does, asking for a name when the model is untitled, and then closes the model. If you cancel that save, or it fails, nothing else happens: the model stays open as it was, and a save that failed says why on the status line. If the model changes while it is being saved (a file dropped on the window while the Save dialog is open), the file holds the model as it was when the save began: the model keeps its unsaved mark, the status line says so, and nothing else happens. **Discard Changes** closes the model without saving. **Cancel** keeps it as it was. Save has the focus, so Enter saves; Escape is Cancel; Discard Changes is never the default, it takes a click, or Tab and then Enter. File > New, File > Open, a file dropped on the window and a file Sawhorse was started with ask the same question in the same way, and nothing under the question takes a click or a key until it is answered. In the desktop app, closing the window (its X, Alt+F4, the taskbar's Close, the red button on a Mac) and File > Exit (Quit Sawhorse on a Mac, Quit on Linux) ask first too when there are unsaved changes: "Save the changes to cabinet.shz before Sawhorse closes?". Save saves and then closes Sawhorse. Discard Changes closes Sawhorse and, as File > New does, deletes the work kept for Restore unsaved work?. Cancel keeps the window and the model as they were. The question is in Sawhorse's own window. When that window is minimised or on another workspace, Sawhorse asks the desktop to bring it forward, and whether that happens is the desktop's choice. None of the Linux desktops tried did it: GNOME showed a notice that the window "is ready", KDE Plasma marked Sawhorse in the taskbar on one system and showed nothing on another, and Cinnamon needed a click on Sawhorse in the panel. Windows and macOS were not tried. Go back to the window and the question is there. With nothing unsaved the window closes at once. If the question does not appear (the app stopped responding), close the window again after two seconds: it then closes without waiting, and the unsaved work is offered back at the next start. That does not happen while you choose a file name after Save: the window waits for as long as the Save dialog is open (tried on Linux; not tried on Windows or macOS). On a Mac, Quit Sawhorse in the app menu (Cmd+Q) still quits without asking; use the red button or File > Quit Sawhorse. On Linux, logging out, restarting or shutting down with unsaved changes depends on the desktop. KDE Plasma closes the window first, so Sawhorse asks the same question. After Save there, the model is saved and Sawhorse closes; the logout then carried on by itself, except once, on one of the two systems tried, when it waited for Plasma's logout countdown to end. GNOME and Cinnamon do not close it first: there the desktop's own Log Out, Restart or Power Off dialog lists Sawhorse with "This model has unsaved changes" while there are unsaved changes. It is a warning and a chance to cancel, not a block: cancel that dialog, save, and log out again. GNOME logs out anyway when its dialog's countdown ends; the unsaved work is then offered back at the next start. An AppImage may not be listed by GNOME, which looks the app up by its installed desktop file. Nothing about logging out changed on Windows or macOS. The browser build has no Exit (a page cannot close its tab) and does not ask before its tab closes; it keeps your work as you go and offers it back the next time you open it.

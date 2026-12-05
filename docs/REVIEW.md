# Review file for a chat agent

Export one file from Sawhorse, hand it to an AI chat agent, and the agent checks your kitchen: measurements that look off, hinges on the wrong side, things the app's own fit check does not look at.

## For the owner

1. Draw the room with **Room layout** and make the cabinets with the **Cabinet generator**. Set up the project and the stock first if you want the cut list and the sheets checked too.
2. **File > Export > Review file (.zip)…** saves `Kitchen review 2026-12-03.zip`. Inside:
   - `Kitchen review 2026-12-03.json`, the review file;
   - `review-check.mjs`, the checker;
   - `REVIEW.md`, this guide.
3. Attach the .zip to a chat agent and say:

   > This is a Sawhorse review. Read the review file's `readme`, run `review-check.mjs` on it, then check my kitchen. List errors first, then doubts, then suggestions. Name each cabinet by its label and give numbers.

   A chat that cannot open a .zip or run code: unzip it and attach or paste the `.json` alone (about 60 KB for six cabinets, some 15 000 tokens).
4. Optional second opinion that needs no chat. Unzip, then with Node 18 or newer:

   ```
   node review-check.mjs "Kitchen review 2026-12-03.json"
   ```

   It lists errors, doubts and notes, and exits 1 when there is an error. It reads the file's raw numbers and shares no code with the app, so it can disagree with the app.

What the file does not hold: no meshes, no hole positions, no appliances, no ceiling, no sense of how you walk through the room. The agent cannot check what it cannot see; it should say so.

The export changes nothing: it reads the model and the plugins' saved settings, and writes a file.

## For the reviewing agent

You have one JSON file. Its `readme` array is the short version of this page. Lengths are metres, exact, never rounded. Angles are degrees. Say lengths back to the owner in the file's `units` and in millimetres.

What the owner wants: **errors first** (it would not fit, or would be built wrong), **then doubts** (it looks odd, the owner decides), **then suggestions**. Name each cabinet by its label and name, for example `A2 · Base 2`. Give numbers: what the file says, what you expect, how far apart. Do not invent measurements, part numbers or sources. If the file lacks what a check needs, say so.

### The packet, field by field

| Field | What it holds |
|---|---|
| `format` | `"sawhorse-review/1"`. |
| `made`, `app`, `title`, `units` | The date (local), the app's version, the document's name, its unit system (`frac-in`, `in`, `ft-in`, `mm`, `cm`, `m`). |
| `readme` | 17 lines for you, reading cold. |
| `project.setup` | The project setup: `cnc`, `tableSaw`, `trackSaw`, `finishOnSaw`, `head` (router or spindle), `spindleRpm`, the CNC `sheet` (width, length), `measuredThickness` (what the calipers read: `carcass`, `box`, `back`; null is not measured). Null when no setup was made. |
| `project.bits` | The bit for each job (`profile`, `pocket`, `narrow`, `hole`): id, name, type, diameter. |
| `project.shop` | The machine and router ids and the typed RPM. |
| `project.stock` | The stock library: each sheet or board (`name`, `kind`, `length`, `width`, `thickness`, `grain`), the material defaults, the kerf and the trim. Null when not available. |
| `room` | `walls` (`points` in plan, the inside corners, `closed`, `flip`, `height`, `thickness`; wall *i* runs from point *i* to point *i+1*, numbered from 0), `halfWalls`, `runs`, `openings`, `countertop`. Null when no room is drawn. |
| `room.runs[]` | `id`, `kind` (`base`, `wall`, `tall`), `wall` (a number, or `h1a` / `h1b` for a face of a half wall), `from` and `to` (metres along the wall), `depth`, `height`, `bottom` (how high its cabinets' bottoms are), `length`, `leftEnd` and `rightEnd` (the ends in plan, left and right as you face the wall), `facing` (a unit vector into the room). |
| `room.openings[]` | `kind` (`door`, `window`, `walkway`), `wall`, `from`, `to`, `sill`, `top`. |
| `cabinets[]` | One per cabinet the generator made. See below. |
| `others[]` | Top-level things that are not generator cabinets: `name`, `kind`, `tag`, `visible`, and `box` (null for a group). A fridge drawn as a box would be here. |
| `fitCheck` | What the app's own check says now, verbatim: `room` (each finding's `tone` and `text`; null when no room), `rows` (a row's appliance checks), `cabinets` (each cabinet's own checks). |
| `cutList` | `rows` (`name`, `quantity`, `size` as thickness, width, length, `material`, `grain`) and `sheets`. Null when not available. |
| `nesting` | `sheets`, `boards`, `yield` (parts' area over the stock's), `stocks` (per stock: `count`, `parts`, `yield`) and `unplaced` (each with `reason` and `why`). Null when not available. |
| `notes` | What could not be read when the file was made (a storage shape that made no sense). |

#### A cabinet

| Field | What it holds |
|---|---|
| `name`, `label`, `id` | The name in the model (it starts with the label when labels are current), the room label (`A2`: run letter and place along it, left to right facing the wall), or null when it is on no run. `hidden` when it is not shown. |
| `settings` | The whole normalised settings object the cabinet is built from (every length in metres). `null`, with a `note`, when none were kept. |
| `stand` | `origin`: where the carcass's left, front, bottom corner is in the model. `turnDegrees`: x turned about z from the model's +x. `upright`: false when the cabinet is tilted, scaled or mirrored (do not trust its box then). |
| `size` | `width`, `depth`, `height` of the carcass and `proud`, how far the door or drawer fronts stand in front of it. |
| `finished` | The cabinet as it stands finished, the way the owner measures it (omitted when `settings` is null). `width`, `height`: as typed (laminate on a side is in the width). `depth`: the box's depth, carcass front to back. `depthWithFronts`: `depth` plus how far the fronts stand out (0 for inset fronts or open shelves). `laminate`: `left` and `right`, the laminate glued on each side (0 for none). |
| `box` | The whole component in the model (`min`, `max`), doors, end panels and fillers included. |
| `run` | `id`, `kind`, and `from` and `to`: metres along the run from its left end. The span is the whole box. |
| `row` | The names of the cabinets in its row, left to right: cabinets side by side, turned the same way, backs in line. |
| `trimEnds` | What stands beside each side, from the side out: `panel`, `filler`, `opening` with a `width`. Panels and fillers are parts of the cabinet and inside its box. An appliance opening is empty space beside it, outside the box. |
| `plan` | The planner's summary: `error` (null, or why it refuses the settings), `parts` (`name`, `material`, `blank` x, y, z in the cabinet's axes, `copies`), `doors` (`width`, `height`, `thickness`, `hinge` side seen from the front, `hinges` count), `drawerFronts`, `hardware` (what is bought, with part numbers where a catalogue gives them), `warnings` (the planner's own "Check" and "Change bit" rows), `runner` part number, `holes` count. |

A cabinet's own axes: x across from its left side as seen from the front, y back from the carcass front (door fronts stand at negative y), z up from its bottom. Its front faces `(sin turn, -cos turn)` in plan. A cabinet on the wall of a room drawn anticlockwise faces into the room.

### What the app's fit check already covers

Do not repeat these; they are in `fitCheck`.

- Run shorter than its cabinets (by how much), a cabinet past a run's end, what is left over on a run.
- Two cabinets in each other, a cabinet in a wall or a half wall, higher than the walls, turned to face the wall or tilted.
- A base or tall cabinet in a door or walkway, a wall or tall cabinet over a window, a countertop over a window's sill.
- A run crossing a door, two runs or two openings overlapping, a run past its wall's end.
- A cabinet deeper than its run, labels out of date, cabinets on no run.
- Appliance openings against their maker's sizes (a dishwasher's width and height under the counter, a range's overhead cabinet, an over-the-range microwave), scribe fillers, the toe kick against KCMA's least, a sink against its base.
- The planner's own warnings in each `plan.warnings`: hinge spread, narrow grooves, holes smaller than the bit, hand work.

### What `scripts/review-check.mjs` covers

Each finding has an id, a level (`error`, `doubt`, `note`) and numbers. A section the file lacks is a `note` that the check was skipped.

| Id | Level | Rule |
|---|---|---|
| `run-fit` | error, note | The cabinets on a run (their boxes, which hold end panels and fillers, plus appliance openings beside them) against the run's length. Over: error, by how much. Space left: note, how much and where. |
| `overlap` | error | Two cabinets' boxes overlap in plan and in height by more than 0.5 mm. |
| `row-heights` | doubt | Base cabinets on one run whose tops differ; wall cabinets whose bottoms or tops differ. |
| `row-depths` | note | Cabinets on one run with different depths. |
| `front-plane` | doubt | Base cabinets on one run whose `finished.depthWithFronts` differ by more than 0.5 mm: their fronts are not in one plane. The odd ones out are named against the most common value, with the numbers. An older file without `finished` uses `settings.depth` plus the front's thickness (the door's own sheet if set, else the carcass's; none for inset). A cabinet deeper than its run's `depth` (a deep cabinet on an invisible wall) is left out. |
| `stock-thickness` | error | A carcass, drawer box or back thickness that matches no sheet in the stock list within 0.1 mm: its dados would be cut for a sheet the shop does not have. |
| `project-defaults` | doubt | A setting that most cabinets of one kind (base, wall, tall; three or more, more than half agreeing) share and one differs on: toe kick or none, kick height, carcass thickness, joinery, bit, front type, gap. The odd one out is named. |
| `project-settings` | doubt | A cabinet against what Project setup stored for this document (`project.cabinetDefaults`): a toe kick where the project is on ladder bases; a carcass thickness that is none of the project's carcass sheets, within 0.1 mm; edges not banded at the project's laminate facing, so its blanks are not cut short for it. Skipped when no project was applied. |
| `door-sheet` | doubt | A cabinet whose own `settings.doorThickness` (more than 0) is none of the project's sheets (`project.cabinetDefaults.stocks`), within 0.1 mm. Skipped when no project was applied. |
| `hinge-side` | doubt | One door only. (1) Hinged on the side away from a wall end or inside corner that stands at only one of its sides: the pull edge ends up hard by the wall. Hinging on the wall side lets the door swing out into the room. Not applied to a blind corner base's blind end: its door is a blind width from that wall and hinges on the other end by design. (2) Hinged toward a cabinet turned a quarter that stands in front of that end: the open door meets it. Always a doubt: the owner decides. |
| `corner-blocked` | error | A cabinet turned a quarter stands in front of another's door or drawer fronts: its far side is no further off than the cabinet is deep or its door wide, and it overlaps the fronts' width and height. Unless the cabinet in front of which it stands has `blind` on that side with a `blindWidth` that reaches past what the neighbour covers (the neighbour's depth plus how far its fronts stand out, less any filler). A missing `blind` is `none`. |
| `wall-tight` | doubt | A door or drawer cabinet hard against a wall end or inside corner with no filler or scribe beside it: the door or pull may hit the wall. Not for open shelves, nor for a cabinet blind on that side. |
| `planner-refused` | error | A cabinet whose `plan.error` is set. |
| `fit-check` | error, doubt | Every error the app's room check gave, repeated so one list has everything. Its row and cabinet warnings come as doubts. |
| `drawer-travel` | error | A drawer front (layout Drawers, equal fronts stacked from the top) pulled out its runner's length meets another cabinet's box, or a top-level box (a fridge drawn as a box), in front of it. The runner is the plan's part number: 563H5330B is 533 mm. Walls and appliances inside the Room group are not in the file and are not seen by this rule. |
| `door-swing` | error | A door leaf (layout Doors, one band, one or two leaves; blind corner bases are not read) swings 90 degrees about its hinge edge, a quarter disc in plan of the leaf's width, and meets another cabinet's box or a top-level box. Says whether hinging it the other way clears it. Same walls caveat as `drawer-travel`. |
| `unplaced` | error | Parts the nesting could not place, with the reason. |

"Hard against a wall end" means the run's end is a corner of the room's walls (or the end of an open wall) and the cabinet's box reaches it. Half walls have no wall ends.

### What to question beyond both

Look for what neither the fit check nor the script can see. Say what you would measure.

- **Clearances in front of appliances.** A dishwasher's door open, a range's oven door open, a fridge's door swing. Is there room for a person and the open door?
- **Walkways.** Aisle widths between a run and an island or a peninsula, in front of a door or walkway opening. A door in the room that swings into a cabinet.
- **Hinge sides against how the kitchen is walked through.** The script only knows walls and corner neighbours. Which way does a person approach each cabinet? A door that opens across a walkway, doors that open into each other, a door hinged toward the fridge or the sink.
- **Pulls that collide at corners.** Two pulls at the two sides of an inside corner, a pull behind another cabinet's door open, a drawer pull against an adjacent door.
- **A sink base without doors that can open.** Doors that open past a dishwasher beside it, plumbing room behind.
- **Drawers and doors against each other.** Drawers that cannot open past a door beside them at a corner; a drawer front that hits an appliance's handle.
- **Shelves too wide for their span.** Plywood shelves sag over wide spans. As a rule of thumb, not a standard, look at any shelf span over about 760 mm (30 in) and say its thickness (`settings.thickness`) and whether it is fixed or adjustable.
- **Cabinets too wide for the sheet.** Compare each part's `blank` to the sheets in `project.stock` less the trim and the kerf; a tall pantry's sides need a sheet over 4 ft. `unplaced` lists only what nesting could not place at all.
- **Heights.** Base cabinets against a dishwasher or range opening, a countertop's thickness (`room.countertop`) against a window's `sill`, wall cabinets' bottoms against the counter, tall cabinets beside wall cabinets.
- **Anything inconsistent across cabinets.** The script checks seven settings. Look at the rest of `settings`: hinge inset, pull placement, back thickness and mount, runners and slides, door and drawer reveals, edge banding, grain.
- **Measurements that look off.** A width of 23 31/32 in where 24 is meant, a gap of 0.4 mm, a thickness that is not a plywood's, a toe kick a person cannot get a toe into.
- **Things that are missing.** Fillers where a run meets a wall, end panels at an exposed side, a cabinet for the corner, a filler beside an appliance, uppers over a window.

### What the file does not hold

No meshes, no hole positions, no per-vertex data. No appliance models: an appliance is at most an opening beside a cabinet (`trimEnds`) or a box among `others`. The ceiling is the walls' height. Countertops are in `room.countertop` only: a plain slab 1 1/2 in thick by default, with no cut-outs. Cabinets with no kept settings (made by an older version) are listed with `settings: null`. The room's cabinets are those at the top of the model and shown; a cabinet inside a group is listed but belongs to no run.

## For the developer: wiring the export

`reviewPacket(input)` in `src/review/packet.ts` is pure and read only; `packetJson(packet)` writes the text; `packetFileName(title, date)` names the file. The input, and where each value is read in the app:

| `ReviewInput` field | Where it comes from |
|---|---|
| `title` | `docName ? stem(docName) : "Untitled"` (`stem` from `src/io/files.ts`). |
| `units` | The `units` state (a `UnitSystem`, `src/lib/units.ts`). |
| `appVersion` | `version` of `package.json` (`import pkg from "../package.json"`; the Tauri version is held equal by `scripts/check-tauri-version.mjs`). |
| `now` | `new Date()`. |
| `nodes`, `definitions` | `live.current.scene?.state.graph` (`SceneGraph`): `.nodes` and `.definitions`, passed as they are. |
| `cabinetStore` | `pluginsRef.current?.manager.doc.get(CABINET_PLUGIN, "cabinets")` (`PluginManager.doc` is the `DocStore`; `CABINET_PLUGIN` is in `src/cam/project.ts`). |
| `roomStore` | `pluginsRef.current?.manager.doc.get("com.sawhorse3d.room-layout", "rooms")`. No constant for that id exists yet. |
| `cutList` | `await kernel.cutList({ rounding, visible_only: false })` (`src/kernel/client.ts`), or the `cutList` state when it is current. Null is fine. |
| `nesting` | `await kernel.nest({ visible_only: false })`, or the `nesting` state when current. Null is fine. |
| `library` | `await kernel.stockLibrary()`; `nesting.library` is used when this is null. Without a library `stock-thickness` is skipped. |
| `setup` | `loadSetup()` (`src/cam/project.ts`); null when none was saved. |
| `shop` | `loadShop()` (`src/cam/store.ts`). |
| `format` (optional) | `(m) => formatLength(m, units).replace(/^~\s*/, "")`, as the room plugin writes its check. Without it the check's text is in mm or inches. |

Notes for the wiring: a document with no room passes `roomStore: null`; the plugins need not be enabled, only their stored data read. Nothing here writes to the model or to any plugin's storage.

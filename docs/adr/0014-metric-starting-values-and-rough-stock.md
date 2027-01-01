# ADR-0014: Metric starting values and rough stock

- Status: accepted for the metric set (sections 1 to 3 and the parts of section 5 listed in the note below); rough stock (section 4) is proposed and not built
- Issues: [#58](https://github.com/sawhorse3d/sawhorse/issues/58), "Metric documents should start from metric values, not converted inches"; [#26](https://github.com/sawhorse3d/sawhorse/issues/26), "Metric workshops: stock, nesting labels and totals assume US lumber" (the rough and dressed comment of 2026-11-12 and the reply after it)
- Unblocks: the width and thickness allowances of [#54](https://github.com/sawhorse3d/sawhorse/issues/54), once section 4 is built
- Source: ADR-0006 (cut list), ADR-0007 (nesting), `docs/format.md` (the stock block)

## Note, 2026-12-21: what is built

Sections 1, 2 and 3 are built as written below: `StockLibrary::metric()` (26 entries), the optional `set` on `reset_stock_library`, `Document::with_ground_sketch_in`, `document_new_in` in the WASM API, the worker's `init` with a set, and the app's rule for when a document gets which set. Section 3 includes the review on #58 of 2026-11-14 (aramshaw checked the library against what is sold in Australia and agreed with the rest, the units switch on an untouched new document included): 3 mm plywood, the 19 x 110 and 19 x 235 boards, and birch ply at both 2400 x 1200 and 1525 x 1525, which took the library from 21 entries to 26.

Of section 5, these are built: the kerf, trim and joint loss keep `fineU`'s precision, so the metric set reads "3 mm"; the **Built-in stock** button's title and the status line after it say what the button puts back, the set of the units in force, in those units ("kerf 3 mm, no trim, joint loss 3 mm, minimum strip auto, table saw" in mm); and a new stock's starting draft in the Stock dialog follows the units (1200 mm, 2400 mm, 18 mm in a metric unit). These are not built: the Nesting panel's line for a metric-unit document with no stock block, the `stock_stored` flag in the document state it would read, and a Reset message that names the set ("the built-in metric sheets and boards"). The words of the message and the title are as they were; only the numbers in them follow the set. `docs/USER-GUIDE.md` gives both sets ("The library" and "Saw, kerf and trim").

A new document has nothing to undo, and neither has a document rebuilt from its log (by Restore unsaved work, or by the replay after the kernel's worker is restarted) once the person's own steps are undone: `Document::replay` takes the steps of the ops that made the document off the undo stack when it ends (issue [#199](https://github.com/sawhorse3d/sawhorse/issues/199); as first built, the metric reset and the ground sketch could be undone after a restore). Two cases are left: unsaved work an earlier build kept with the start itself undone, once that is redone and until the next rebuild; and a file with a solid stored only as a mesh that does not rebuild as one solid, which opens as a restore and an import, and the import can be undone after a restore. The start is read from the log's first ops: the ground sketch, and the metric reset when it comes next. An inch document in which **Built-in stock** was pressed in a metric unit as the very first step has that same log, so after a restore that one press cannot be undone. An untitled, untouched document never gets there, because the units change makes it again in the metric set; one saved under a name before anything was drawn can.

Section 4 (rough stock) is not built. Nothing of it is in the kernel, the file format or the app, and the parts of the consequences, alternatives and test plan below that concern it describe the proposal.

## Context

Two requests from a metric workshop arrive at the same place: the stock block of a `.shz` file and the way the nesting reads it.

**Metric starting values (#58).** The kerf and the joint loss started at 1/8 in (`DEFAULT_KERF` and `DEFAULT_JOINT_LOSS` in `crates/kernel/src/stock.rs`). The built-in library is US goods: 4 x 8 sheets, 5 x 5 Baltic birch, 4/4 to 12/4 boards 96 in long (`StockLibrary::builtin`). With the units on mm the Nesting panel showed "Kerf 3.18 mm" (`fineU` writes millimetres to two decimals, `src/nesting/format.ts`), and a 19 mm part landed on "4/4 x 4 x 96". Two things in the app already pick their values per unit system instead of converting: the ground grid (`gridSpec`, `src/viewport/camera.ts`: 10 mm / 100 mm against 1 in / 1 ft) and the cut list's "Follow units" rounding (1/16 in against 0.5 mm, ADR-0006). The grid and the rounding are views. The kerf and the library are document data: they decide the nesting and enter the model hash.

**Rough stock (#26).** A stock is one size (`length`, `width`, `thickness`, all actual) and an optional `nominal` label (`StockDef`). The label feeds the name and the board feet bought (`board_feet`), never the fitting. A board bought rough loses thickness and width in milling before a part can come out of it. Nothing says so, so a 25 mm rough board and a 25 mm part look like a match (`thickness_fits` in `crates/kernel/src/nesting.rs`). aramshaw works to a flat 5 mm off the thickness and 5 mm off the width, whatever the size.

**What the file can say.** The stock block is one object: `stocks` (required inside the block), `defaults` and `settings` (kerf, trim, algorithm, `jointLoss`, `minStrip`) (`StockLibrary`). The model holds it as `Option<StockLibrary>`, `None` meaning the built-in inch library (`Model::stored_stock_library`). It is written only when set (the snapshot), hashed only when set, at the end of the model hash (`crates/kernel/src/hash.rs`), and a library edited back to the built-in one becomes `None` again, both in `Model::edit_stock` and on open (`Model::from_snapshot`). Before this change `ResetStockLibrary` set it to `None`.

**What decides a new document's units.** Units are not in the kernel model. The app holds them in React state, starting from the browser's remembered choice (`localStorage` key `sawhorse.units`, `loadUnits` and `saveUnits` in `src/App.tsx`; first run: fractional inches). Only the unit picker writes that choice (`chooseUnits`). Opening a `.shz` sets the units from its `units.display` but does not change the remembered choice, and an empty `.skp` opens as a new model in the file's units. The units reach the file only at save, as `units.display` (`docs/format.md`: "Display only; restored on open"). A new document is made by the worker's `init` (`src/kernel/kernel.worker.ts`), which called `document_new` (`crates/wasm-api/src/lib.rs`), which is `Document::with_ground_sketch` (`crates/kernel/src/document.rs`): one logged op that cannot be undone.

## Decision

### 1. No new marker in the file: a metric document stores its values

A document started in mm, cm or m stores the **metric set** as an ordinary stock block: the metric library with kerf 3 mm, joint loss 3 mm, no trim, table saw. Nothing in the file records which set a document started from. A document with no stock block keeps meaning the inch set, exactly as before. This works because the block is self-contained: every reader that knows the block at all (every release since the stock library shipped) reads a metric document's library, kerf and joint loss from the file and nests it the same way.

Two consequences shape the rest of the design:

- A document cannot store a metric kerf on its own. The settings live inside the block next to a required `stocks` list, so storing kerf 3 mm before the metric library existed would have stored the inch boards beside it, and those documents would keep the inch boards forever. The metric kerf, joint loss and library therefore land together.
- Because a metric document carries its library in full, the built-in metric library can be revised later without moving any saved file. Only op logs that create a metric document (goldens, the unsaved work kept for Restore) see the new values when replayed.

### 2. When a document gets the metric set

**Rule: a document takes the set of the units in force when it is created, and follows a units change until its first edit.** "In force" means what the unit chip shows at that moment, which is the remembered choice, or the units of the last file opened in this window. Millimetres, centimetres and metres are metric; fractional inches, decimal inches and feet and inches are inch (`stockSetOf`, `src/lib/stockSet.ts`).

| Event | Set |
|---|---|
| The app starts (the startup document) | The units it starts in. A browser or desktop install that last chose mm starts metric. |
| File > New, File > Close | The units in force. After opening a metric `.shz`, New is metric even if the remembered choice is inches, because the chip shows mm. |
| A units change on an **untouched** document (untitled, nothing in its log but the creation ops, nothing to undo or redo) | The document is made again in the new units' set. No undo step, nothing to save. This is the cold-open case the units hint invites ("Units: fractional inches. Click to change.", `e2e/units.spec.ts`). |
| A units change on a document with any edit, or on an opened file | Nothing. The kerf, joint loss and library stay as they are, so no nesting moves under anyone. |
| An empty `.skp` (a blank template) | A new document in the file's units, so its set (the units in force when the file names none). The set is taken from the file's units before the document is made. |
| Importing a `.skp`, DXF, STL, OBJ, 3MF or glTF with content | Nothing. An import is an edit to the current document and does not change its units; File > Import units (`IMPORT_UNITS_KEY`) is how unitless numbers are read, not the display units. If the import is the document's first edit, the set is the one it was created with. |
| Opening a `.shz` | Whatever the file stores. An old file with no stock block means the inch set whatever its `units.display` says. |
| Reset stock (the Stock dialog's **Built-in stock**) | The set of the units in force at the time: an undo step, as before. |
| The CLI (`sawhorse-cli cutlist`, `nest`) | Reads files only and creates no document; it nests what the file stores, or the inch set when nothing is stored. No change. |
| A plugin's `reset_stock_library` without `set` | The inch set, as before. A plugin may pass `set` (below). |
| Restore unsaved work | The op log is replayed, and the creation ops are in it, so the set comes back. |

The app keeps, beside the document, the set and the log hash it had when the app made it (start, New, Close, an empty `.skp`, a remake); opening a file or restoring unsaved work clears it. A document is untouched while it is untitled, its log hash is still that one (every op logged since, Undo and Redo included, changes it) and it has nothing to undo or redo (`untouched` and `remakeIn`, `src/lib/stockSet.ts`). The remake is decided in the edit queue, against the document and the units as they are when its turn comes, and is taken as saved: the new document's log length and log hash are the saved ones, so nothing is offered back after a reload.

**Rejected alternatives.**

- *Only at creation, never on a units change.* This is the strict reading of "switching the units of an existing document changes nothing". It fails the first-run metric user: the app starts in fractional inches, the status line invites a click to change units on the empty model, and the document then drawn in keeps the inch set. That is the bookcase in #26. The untouched-document exception costs nothing to anyone who has drawn something, because it never fires once there is an edit.
- *Follow the units always (like the grid).* Every units change would move the nesting and the model hash of a drawn model. Refused for the reason the maintainer gave.
- *An app-level "stock set" preference separate from the units.* A second choice to explain, and one more place for the browser and the file to disagree. The units already are that preference.
- *A marker in the file (`"stockSet": "metric"` with no library).* It would let the metric library change under saved documents, which is exactly what CONTRIBUTING forbids for the inch one, and every older reader would read such a file as inch.

**How the kernel learns the set.** The kernel knows no display units, so the app says which set:

- `ResetStockLibrary` has an optional `set` (`BuiltinSet` in `crates/kernel/src/stock.rs`): `"inch"` (the default) or `"metric"`. Its JSON is `{"op":"reset_stock_library"}` for inch, exactly as before, and `{"op":"reset_stock_library","set":"metric"}` for metric. The field is left out when it is inch, so every existing op log, its log hash (made of each op's JSON) and every golden replay are unchanged. `{"op":"reset_stock_library","set":"inch"}` reads as the inch set and is written back without `set`; any other value is refused. Metric stores `Some(StockLibrary::metric())`; inch stores `None` as before.
- A metric document is made by `Document::with_ground_sketch_in(BuiltinSet::Metric)`, beside `with_ground_sketch`: the ground sketch op, then `reset_stock_library` with `set: "metric"`, then the undo stack is cleared, the same way the ground sketch is made a logged op that cannot be undone in a new document. `with_ground_sketch_in(BuiltinSet::Inch)` is `with_ground_sketch`. The WASM API has `document_new_in(set)` ("inch" or "metric"; any other name is refused) and the worker's `init` request an optional `set`; `document_new()` is unchanged, so `e2e/shz.ts` and every caller that uses it are unchanged.
- `logIsWorth` (`src/lib/autosave.ts`) treats `reset_stock_library` like `new_sketch`, so an untouched metric document is not offered back as unsaved work.

### 3. The metric set

**Settings:** kerf 3 mm (0.003), joint loss 3 mm (0.003), trim 0, table saw (`METRIC_KERF` and `METRIC_JOINT_LOSS` in `crates/kernel/src/stock.rs`). Because 0.003 differs from `DEFAULT_JOINT_LOSS`, the file writes `jointLoss`. The kernel's limits do not change: kerf and joint loss 0 to 1/2 in (12.7 mm), trim 0 to 4 in (101.6 mm), stock 1 mm to 10 m, 200 stocks (`docs/LIMITS.md`).

**Library** (`StockLibrary::metric()`): 26 entries, built from the merchants' tables on #26 and the review on #58, picked to be generic rather than one yard's. The rule for sizes: where common metric sizes differ by a little (2400 x 1200 against 2440 x 1220 and 2500 x 1250 sheets; 135, 140 and 144 mm boards), take the smaller, because a plan laid out on the smaller size can always be cut from the larger and never the other way.

| Name | Kind | Length x width (mm) | Thickness (mm) | Grain | Nominal |
|---|---|---|---|---|---|
| `2400 x 1200 ply, 18` | sheet | 2400 x 1200 | 18 | length | none |
| `2400 x 1200 ply, 12` | sheet | 2400 x 1200 | 12 | length | none |
| `2400 x 1200 ply, 9` | sheet | 2400 x 1200 | 9 | length | none |
| `2400 x 1200 ply, 6` | sheet | 2400 x 1200 | 6 | length | none |
| `2400 x 1200 ply, 3` | sheet | 2400 x 1200 | 3 | length | none |
| `2400 x 1200 birch ply, 18` | sheet | 2400 x 1200 | 18 | length | none |
| `2400 x 1200 birch ply, 12` | sheet | 2400 x 1200 | 12 | length | none |
| `1525 x 1525 birch ply, 18` | sheet | 1525 x 1525 | 18 | length | none |
| `1525 x 1525 birch ply, 12` | sheet | 1525 x 1525 | 12 | length | none |
| `2400 x 1200 MDF, 3` | sheet | 2400 x 1200 | 3 | none | none |
| `2400 x 1200 MDF, 6` | sheet | 2400 x 1200 | 6 | none | none |
| `2400 x 1200 MDF, 9` | sheet | 2400 x 1200 | 9 | none | none |
| `2400 x 1200 MDF, 12` | sheet | 2400 x 1200 | 12 | none | none |
| `2400 x 1200 MDF, 16` | sheet | 2400 x 1200 | 16 | none | none |
| `2400 x 1200 MDF, 18` | sheet | 2400 x 1200 | 18 | none | none |
| `2400 x 1200 MDF, 25` | sheet | 2400 x 1200 | 25 | none | none |
| `19 x 42 x 2400` | board | 2400 x 42 | 19 | length | none |
| `19 x 65 x 2400` | board | 2400 x 65 | 19 | length | none |
| `19 x 90 x 2400` | board | 2400 x 90 | 19 | length | none |
| `19 x 110 x 2400` | board | 2400 x 110 | 19 | length | none |
| `19 x 135 x 2400` | board | 2400 x 135 | 19 | length | none |
| `19 x 185 x 2400` | board | 2400 x 185 | 19 | length | none |
| `19 x 235 x 2400` | board | 2400 x 235 | 19 | length | none |
| `19 x 285 x 2400` | board | 2400 x 285 | 19 | length | none |
| `32 x 135 x 2400` | board | 2400 x 135 | 32 | length | none |
| `42 x 135 x 2400` | board | 2400 x 135 | 42 | length | none |

That is 9 plywood sheets (5 plain, 4 birch), 7 MDF sheets and 10 boards (8 at 19 mm, then 32 and 42 mm).

Notes on the choices:

- The order mirrors the inch library: plywood first, then the birch sheets, then MDF, then boards narrow to wide, then thicker. Library order is the last tie-break in the automatic choice (`choose_stock` in `crates/kernel/src/nesting.rs`), so a part with no sheet word in its material ("Oak" drawn as sheet goods) lands on plain ply before MDF at the same thickness, as it does in inches.
- "ply" and "MDF" are sheet words (`SHEET_WORDS` in `crates/kernel/src/cutlist.rs`), so a material named "MDF" takes the MDF sheets and "Plywood" the plain ply. A material named "Birch ply" also takes the plain ply: the word it shares with the birch sheets, "ply", is shared by every ply sheet, "birch" is not a sheet word, and library order then puts the plain sheets first. The birch sheets are taken when a material's default names one, or a part's stock text does. (Changed: see the amendment of 2027-01-01 at the end.)
- Sheet thicknesses are where the merchants' lists overlap: ply 3, 6, 9, 12, 18 (a 7, 15 or 19 mm part still finds one within the 1/16 in sheet slack, `SHEET_THICKNESS_SLACK`, which is 1.59 mm; the change asked for in #26 item 3, a note when the sheet is thinner than the part, is separate work); birch ply 12 and 18 at both sizes; MDF the contributor's first cut, 3 to 25.
- Boards are dressed (DAR, S4S): the size given is the size you get, so they carry no milling loss and no `nominal`. 2400 is the length aramshaw called the safe default for random lengths. 19 mm is the common dressed thickness; 32 and 42 are the next two in the hardwood list. The widest board, 285, keeps glue-ups (#49) rare for ordinary panels, as the 12 in board does in inches.
- **Names** are plain ASCII (they become DXF layers and PDF headings) and read in millimetres without a unit, the way the inch names read in inches without one: sheets `<length> x <width> <material>, <thickness>`, boards `<thickness> x <width> x <length>`, which is how a metric yard writes a section.
- **Nominal for metric timber.** Metric dressed timber has no nominal name: a 19 mm board is 19 mm. So the metric library leaves `nominal` out. `nominal_inches` already falls back to the actual thickness when there is no "n/4", so the board feet of a metric board are its true volume in board feet. Bought volume in cubic metres and linear metres is the totals work on #26 and reads the same sizes. Rough metric timber is named by its sawn section (25 x 150) and would carry the milling loss of section 4; it does not need a nominal either.

The metric library is a starting point; the Stock dialog edits it as it edits the inch one.

### 4. Rough stock: two optional numbers on a board (proposed, not built)

`StockDef` would gain:

| Rust | JSON | Unit | Meaning |
|---|---|---|---|
| `thickness_loss: Option<f64>` | `thicknessLoss` | metres | What milling takes off the thickness before a part can come out of the board. |
| `width_loss: Option<f64>` | `widthLoss` | metres | What milling takes off the width (both edges together). |

The names follow `jointLoss`, the one camel-case field the block already has. Absent means dressed: the size given is the size you get.

**Validation** (`StockDef::check`, typed `StockError::BadStock` like the other size rules):

- Boards only. A sheet with either field is refused ("only a board loses size to milling"). Trim already covers a sheet's edges.
- Each, when present, finite and more than 0 and at most 1 in (0.0254 m). One inch is generous: 4/4 rough to 13/16 is 3/16 in, 8/4 to 1 3/4 is 1/4 in, and the contributor's 5 mm is under 1/4 in.
- What the board yields, `thickness - thicknessLoss` and `width - widthLoss`, each at least 1 mm (`MIN_STOCK`), and the yielded thickness no more than the yielded width, the rule every stock already keeps for its given size.
- 0 means dressed. `StockLibrary::define` turns a 0 into absent (as it turns an empty nominal into none), writers never write 0, and a reader that finds 0 reads it as absent, so a library with 0 losses hashes as one without.

**Hash.** `StockDef::hash_into` adds each loss only when present, after a tag, the way `NestSettings` adds `jointLoss`. A library without losses hashes exactly as before, so every model hash and every nesting hash (which hashes the library) is unchanged for every existing file.

**What the nesting computes.** A board has two sizes: **bought** (`length`, `width`, `thickness` as given) and **yield** (`length`, `width - widthLoss`, `thickness - thicknessLoss`). Every place that asks whether a part fits uses the yield; every place that counts what was bought uses the bought size.

- Uses the yield: `thickness_fits` for boards, the thickness classes and the class match, the narrowest-board sort, the own-best-board choice, `usable` (so `fit`, `glue_widths` and `board_layout` all see the dressed width), the cut list's `nominal_board` thickness test, and the invariant checker (`crates/kernel/src/testing.rs`).
- Uses the bought size: board feet (`board_feet`, unchanged: the nominal when it reads n/4, else the given thickness, which for a rough board is its rough thickness), the stock area that efficiency and waste divide by, so milling shows as waste, and the cubic metres and linear metres of the #26 totals.
- So a part picks stock by what a board yields. With 25 x 150 rough at 5 and 5 beside 32 x 150 rough at 5 and 5, a 25 mm part is placed on the 32 mm board (yield 27), because the 25 mm board yields 20. That is the move to thicker timber aramshaw asked for.
- Placements on a rough board are measured from the dressed board's edge and end: milling comes first, then the trim, then the cuts. The nesting result's stock piece gains an optional `dressed: [thickness, width]`, present only for a board with a loss, so the outputs can draw the dressed board and say what was bought. Results for dressed stock serialize as before.

**With `nominal`.** The nominal stays a label and the board-feet thickness. It never changes the yield. A US rough board is entered as nominal 4/4, thickness 1 in (rough), thickness loss 3/16 in, and yields 13/16 in; its board feet count 1 in, as they do now. The eight built-in inch boards do not change: they are S4S (4/4 is 3/4 in, `standard_actual`), carry no loss, and keep their bytes and hashes.

**With glue-ups (#49, #56).** Strips come from the dressed board: full strips are the dressed width, the filler is what is left, and each joint costs the joint loss, exactly as now with the dressed width in place of the width. The width loss pays for milling the rough edges; the joint loss pays for the fresh pass before glue; nothing is counted twice, and a shop that glues straight off the jointer sets the joint loss to 0. The minimum strip rule settled on #56 (the smaller of 1 1/2 in and a quarter of the board's width) reads the dressed width.

**With the cut list.** Rows keep finished sizes. The board a lumber row's board feet are counted on is chosen by yield and counted on the bought size. #54 then adds cutting sizes; its width and thickness allowances apply where a row's stock has a loss, which is the one fact this section adds.

**In the Nesting panel and the booklet.** The stock keeps its name. A rough board's caption, the booklet's Stock pieces list and the SVG title add the milling in the display units: "rough, milled to 20 x 145 mm" or "rough, milled to 13/16 x 5 3/4 in". The diagram draws the dressed board. The Stock dialog gains a **Bought** choice (Dressed, Rough); Rough shows **Thickness loss** and **Width loss**, typed like any length; with Rough chosen, typing a board nominal n/4 fills the thickness with the rough n/4 in rather than the S4S table.

**A reader that does not know the fields** (every release up to and including the one with the metric set; the kernel ignores unknown fields, it has no `deny_unknown_fields`) reads a rough board as dressed at its rough size. Its nesting and model hash differ from a new reader's, and if it saves the file it writes the library without the losses. That is the contract the stock block already states, "Readers that do not know it lose nothing but the nesting's settings" (`docs/format.md`), and it is what `jointLoss` did. The format `version` stays 1.

### 5. Display

- Kerf, trim, joint loss and the two losses are typed lengths; there is no stepper (`LengthField`, `src/components/NestingSection.tsx`). They keep `fineU`'s precision: millimetres to 0.01 with trailing zeros dropped, so the metric set reads "Kerf 3 mm", "joint loss 3 mm", "thickness loss 5 mm". Whole millimetres need no new rule; a 2.2 mm thin-kerf blade still reads 2.2 mm.
- An old metric document that means 1/8 in shows "Kerf 3.18 mm" (`fineU` rounds 3.175 to two decimals, half up). That is honest: the document does mean 1/8 in. When the units are metric and the document stores no stock block, the Nesting panel would add one line: "This model uses the inch stock (4 x 8 sheets, kerf 1/8 in). Built-in stock in the Stock dialog switches it to the metric set." Display only; the app would learn whether a library is stored from a new `stock_stored` flag in the document state (the kernel already knows, `stored_stock_library`). Not built (see the note at the top).
- The Reset message (`resetStock` in `src/App.tsx`) and the **Built-in stock** button's title (`src/components/StockDialog.tsx`) say the kerf and joint loss of the set they put back, in the units in force (`builtInStockText` in `src/nesting/format.ts`): "Stock back to the built-in sheets and boards: kerf 3 mm, no trim, joint loss 3 mm, minimum strip auto, table saw." in a metric unit. Naming the set in the message ("the built-in metric sheets and boards") is not built.
- A new stock's starting draft (`EMPTY` in `src/components/StockDialog.tsx`: 48 in, 96 in, 3/4 in) follows the units: 1200 mm, 2400 mm, 18 mm in metric (`EMPTY_METRIC`).
- Range errors keep the kernel's limits and say them in the display units ("Kerf: 0 to 12.7 mm."), as they do now.

## Consequences

- Every file saved before reads the same: same model, same model hash, same nesting. No field changes meaning; `Document::new`, `with_ground_sketch`, `document_new` and the JSON of every existing op are unchanged, so no golden in `crates/kernel/tests/golden/` and no `.skp` corpus byte moves. A new golden, `metric_new.json`, was added.
- A new metric document hashes differently from a new inch one, because it stores a library (the library is folded in at the end of the model hash). Its model hash is `492de6dcfb1d5760` and its log hash `d74b9c458f75fc66` (pinned in `a_stored_metric_library_stays_stored_and_the_inch_one_does_not`, `crates/kernel/tests/nesting.rs`); the new inch document's are `64bc4ef1f80d000f` and `08cd3420ae552529`, as before. `metric_new.json` pins a small metric bookcase: model `aa12c072fde072c5`, nesting `deb5907baa040064`, natively and under `npm run golden:wasm`.
- A metric document's `scene.json` carries the 26 stock entries: a new empty metric document's `scene.json` is 5,580 bytes against 751 for an inch one, and its `.shz` 1,173 bytes against 811 (both saved through the WASM API's `save_shz` with display units mm and no thumbnail). Older releases open it and nest it correctly.
- Revising the metric library later moves no saved file, only op-log replays of new metric documents.
- Rough stock, once built, moves the nesting only for libraries that use it. An older release that opens a file with rough boards nests them as dressed and drops the losses if it saves.
- Some things stay inch-shaped and are not settled here: the cut list's rough sheet count ("4 x 8 sheets", USER-GUIDE), the nesting totals in board feet, and the status bar's units are the #26 labels-and-totals work; North American species in the material library (`crates/export/src/library.rs`) are additive and outside the stock block.
- `docs/USER-GUIDE.md` was not changed with the metric set; a separate change on 2026-12-21 made "The library" and "Saw, kerf and trim" give both sets. A paragraph on rough boards belongs with section 4.
- ADR-0007 has a dated note pointing here.

## Alternatives considered

- **A marker for the starting set** (`"stockSet": "metric"`, the library left out). Smaller files, but the metric library could then never change without moving saved files, every older reader would nest such a file in inches, and the marker would have to be honoured by the CLI and plugins forever. The maintainer's own revision on #58 had already moved away from this.
- **Metric kerf and joint loss first, library later.** Documents made in between would store the inch boards with a 3 mm kerf and keep them. Rejected; the three land together.
- **Convert the inch defaults to round millimetres at display time** (show 3 mm, keep 3.175). The number shown would not be the number used, and the cut sequence would disagree with the saw.
- **A new `set_stock_library { library }` op** instead of `set` on the reset. More general (it could copy a library between models), but every new metric document's log would carry the whole library, and it opens a second way to write any library. It can come later if copying stock between models is wanted.
- **Rough as one flag with a fixed table of losses by size.** aramshaw reports that no yard publishes one and that a flat 5 and 5 matches how the contributor works; US practice also varies by species and by how straight the board is. Two numbers per entry cover both, with no table to maintain.
- **Losses as a nesting setting for the whole document.** One shop buys some timber rough and some dressed; a per-entry fact is what the request says.
- **Allowing losses on sheets.** Sheet goods are not milled; trim covers their edges. Refusing keeps the rule simple and can be relaxed later without a format change.
- **Raising the format `version` for the rough fields.** It would make every older release refuse every newer file, including the many with no rough stock. The stock block's stated contract and the `jointLoss` precedent cover an optional nesting field.

## Test plan

Items 1, 2, 5 to 8, 15 (its metric golden) and 16, the fuzzer's reset with both sets from item 11, and 17 as far as the metric set goes are built and pass; the rest concern rough stock and are not built.

Old files untouched:

1. Every golden in `crates/kernel/tests/golden/` keeps its model hash and nesting hash, natively and under `npm run golden:wasm`; `npm run corpus:skp` is unchanged. No golden is regenerated; a new golden is added.
2. Pin the bytes from before the change: the JSON of `StockLibrary::builtin()` and its `hash_value()` (`9e9974669f478906`), and the JSON of `Op::ResetStockLibrary` as `{"op":"reset_stock_library"}`. After the change the same values come out (`the_inch_set_keeps_its_bytes_and_hashes`).
3. Property: for any library from the existing `library()` strategy (`crates/kernel/tests/nesting.rs`) with no losses, its JSON contains neither `thicknessLoss` nor `widthLoss`, and a `.shz` round trip gives the same model hash.
4. Property: for any library and cut list, setting a loss to `Some(0.0)` through `define` gives a library equal to and hashing as the one without.
5. A snapshot that stores exactly the inch built-in library still opens as `None`; one that stores exactly `StockLibrary::metric()` stays stored (it is not the inch one).

New behaviour, kernel:

6. `StockLibrary::metric()` passes `check()`, has plain ASCII names, at most 200 entries, kerf and joint loss 0.003, and its JSON writes `jointLoss`; its 26 entries are checked one by one, in order.
7. `reset_stock_library` with `set: "metric"` stores the metric library; Undo brings the previous library back; `set: "inch"` and no `set` both store `None` and hash as a plain document (`the_stock_library_is_undoable_saved_and_hashed_only_when_changed` and `the_reset_puts_back_either_set_and_undo_puts_back_what_was_there`).
8. The metric constructor's document has an empty undo stack, a log of two ops, and replaying that log gives the same model hash.
9. Validation: a negative, NaN, infinite or over 1 in loss; a loss on a sheet; a yield under 1 mm; a yield thicker than it is wide: each refused with `BadStock`, on `define` and on open.
10. Property (the equivalence that defines rough stock): a board with losses `(a, b)` nests every cut list exactly as a dressed board of thickness `t - a` and width `w - b` with the same name and length: same choice of stock for every row, same placements and cuts, same glue-ups. Only the stock area, efficiency and board feet differ, and they equal the bought size's.
11. `check_nesting` (`crates/kernel/src/testing.rs`) checks every placed part against the yield, and the fuzzer (`crates/kernel/tests/sequences.rs`) gains `define_stock` with losses in and out of range and `reset_stock_library` with both sets (the last of these is built).
12. The worked example: 25 x 150 and 32 x 150 rough at 5 and 5, a 25 mm part: placed on 32 x 150; with only the 25 mm board: `no_stock`.
13. Glue-ups on rough stock: a 300 mm panel from 25 x 150 rough at 5 and 5 with joint loss 3 mm is glued from 145 mm strips (145 + 145 + 16), and the #56 minimum strip rule reads 145.
14. Board feet: a nominal 4/4 rough board 1 in thick with a 3/16 in loss counts 1 in; the cut list's board feet for a 3/4 in part pick the board by its 13/16 yield.
15. A new golden, `metric_new.json`: the two creation ops, then a small bookcase with a 19 mm carcass and an 18 mm back, its model and nesting hashes pinned; and a golden with rough boards. Both are new files; no existing golden moves.

New behaviour, app:

16. Unit tests: a new document created in mm has kerf 0.003 in its nesting settings; a units change on an untouched document remakes it in the new set with nothing to undo and nothing unsaved; a units change after one edit changes nothing; Reset in mm sends `set: "metric"` and in inches sends none; `logIsWorth` is false for `new_sketch` plus `reset_stock_library` (`src/lib/stockSet.test.ts`).
17. e2e (`e2e/metric-stock.spec.ts`): a cold open, switch to mm, draw a board: the Nesting panel reads "Kerf 3 mm" and the board is on `19 x ... x 2400`; save, close, reopen: the same model hash. Opening a mm file with no stock block reads "Kerf 3.18 mm", and Built-in stock then reads "Kerf 3 mm" (the one-line note is not built). The blank `.skp` fixture (`e2e/private-fixtures.spec.ts`), which starts in mm and opens an inch blank, still shows "undo 0" and inches, and the inch set.

## Pieces of work, in landing order

Each is one pull request. "Maintainer" marks the pieces that change the file format or the kernel's model hash, which CONTRIBUTING reserves.

1. **Reset message and button title follow the units** (contributor). The Reset message, the **Built-in stock** button's title. Display only. Landed before the metric set, when the set was always inch, so the text named the inch set in the units in force ("kerf 3.18 mm" in mm). Landed.
2. **Rough stock in the kernel** (maintainer: format and model hash). `thicknessLoss` and `widthLoss` on `StockDef`: serde, `check`, `define`, hash only when present; the nesting and cut list read the yield; `dressed` on the stock piece; `check_nesting`; the fuzzer; tests 2 to 4 and 9 to 14; `docs/format.md` rows; ADR-0007 note. This unblocks #54: its width and thickness allowances can key on "this row's stock has a loss". Not built.
3. **Rough stock in the app** (contributor). The Stock dialog's Bought choice and loss fields, the caption, booklet and SVG wording, the diagram drawing the dressed board, USER-GUIDE. No kernel change. Not built.
4. **The metric set in the kernel** (maintainer: model hash of new documents, op schema). `StockLibrary::metric()`, `set` on `reset_stock_library`, the metric document constructor, `document_new_in`, the `docs/format.md` paragraph, tests 5 to 8 and 15. Kerf, joint loss and library together. Landed with piece 5, without the `stock_stored` flag.
5. **The app follows the units** (contributor). The worker's `init` with a set, New, Close, startup and the empty `.skp` in the units in force, the untouched-document remake on a units change, Reset with `set`, `logIsWorth`, the new-stock draft, tests 16 and 17. Landed with piece 4, without the old-metric-document note; the USER-GUIDE changes followed separately.

## Text for `docs/format.md`

The metric paragraph is in `docs/format.md`, in the stock block's opening paragraph after "Writers leave it out when it equals the built-in library.", with the 26 entries of section 3. The rows below are for section 4 and are not in `docs/format.md`.

Change the `stocks[].length`, `width`, `thickness` row's meaning to:

| `stocks[].length`, `width`, `thickness` | number | Metres, each 1 mm to 10 m; the thickness (actual, not nominal) at most the width and the length. `length` runs along the grain. For a board with a milling loss (below), the size as bought. |

Add after the `stocks[].grain` row:

| Field | Type | Meaning |
|---|---|---|
| `stocks[].thicknessLoss` | number, optional | ([#26](https://github.com/sawhorse3d/sawhorse/issues/26)) A board bought rough: what milling takes off its thickness before a part comes out of it, metres, more than 0 and at most 1 in (0.0254). The board yields `thickness - thicknessLoss`, at least 1 mm and no more than its yielded width; parts are matched to that. Boards only: a sheet with it is refused. Absent: dressed, the thickness given is the thickness you get. Writers leave it out when absent; a reader reads 0 as absent. |
| `stocks[].widthLoss` | number, optional | ([#26](https://github.com/sawhorse3d/sawhorse/issues/26)) The same for the width, both edges together: the board yields `width - widthLoss`, at least 1 mm and no less than its yielded thickness; parts are laid out on that width, measured from the milled edge. Boards only. Board feet and the area bought use the size as given. Absent: dressed. |

## Amendment: a file with a solid given only as a mesh (2026-12-26, [#202](https://github.com/sawhorse3d/sawhorse/issues/202))

"Note, 2026-12-21: what is built" lists two cases where a rebuilt document can still undo part of its start. The second is gone: a file with a solid stored only as a mesh that does not rebuild as one solid now opens as one `restore`, like any other, so there is no import to undo (`in_one_step`, `crates/shz/src/lib.rs`). Unsaved work an earlier build kept from such a file still has the import as a step.

## Amendment: a part in birch ply comes from a birch sheet (2027-01-01)

The notes on the metric library say that a material named "Birch ply" takes the plain ply, for want of a word that tells the sheets apart. So did "Baltic birch ply", a material of the app's own library. The plan then sent a person to buy the wrong sheet. Now, of the sheets that share a sheet word with the part's material, the one whose name has the most of the material's other words comes first (`choose_stock` in `crates/kernel/src/nesting.rs`), before the closest thickness and library order. Of the two birch sizes, the 2400 x 1200 is first in the library and is taken, unless the part only fits the other.

On the built-in inch stock nothing changes: no two of its sheets share a sheet word and a thickness. "Birch ply" still comes from the 4 x 8 sheet there, and "Baltic birch ply" from the 5 x 5. Nothing is stored, so a file made before gets the new plan when it is opened.

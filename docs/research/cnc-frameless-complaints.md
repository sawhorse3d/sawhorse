# CNC frameless cabinets: complaints and what the app checks

Research for the owner's question: what do people complain about when cutting frameless (32 mm system) cabinet parts on a CNC, and which checks or reminders would help the app. Fetched 2026-12-03 with WebSearch and WebFetch, between 18:10 and 18:20 local time. Same house rules as `shelf-span-sources.md`: a quote is only text read from a fetched page, with its URL; search-result snippets are not quoted; confidence is marked.

Coverage is thin. Three Carbide 3D forum threads and one WoodWeb article were fetched and read. Two more Carbide 3D threads and several WoodWeb, Thermwood and V1 Engineering threads were seen only as search results and are **not read**. The Rockler article failed to parse. Thread counts below are threads actually read.

Confidence: **High** = fetched page text quoted; **Medium** = fetched page, paraphrased by the fetch tool; **Low** = search snippet or single reply.

---

## Part A: complaints (threads read)

| Problem | Threads read | Quote and URL | Usual fix from the thread | Conf. |
|---|---|---|---|---|
| Dado or slot width off from the bit: a 1/4 in cut came out wider than the tool | 1 | "My dado cuts are coming out 7 mm wide." (poster's 1/4 in end mill measured 6.1 mm). https://community.carbide3d.com/t/my-dado-cut-is-wider-than-my-actual-end-mill/73996 | Caliper check of the bit (gdon_2003 suspected the caliper); test-cut a slot and fit the mating piece to it (Zman); cut a smaller channel then finishing passes, and use Contour not Pocket (WillAdams). Attributed to "spindle runout or deflection." Thread did not confirm a cause. | High |
| Fingers and slots off by about 1 mm on 19.05 mm joinery | 1 | "the fingers are consistently ~1mm larger than they should be and the slots are too narrow." https://community.carbide3d.com/t/fingers-and-slots-off-from-expected/31349 | Roughing plus finishing passes; backlash offset; calibrate belt stretch ("Belt stretch is not even along the length," WillAdams). Poster measured bit at .248 in vs .25 in programmed. Pattern pointed to cutting-load deflection. Closed without a verified fix. | High |
| Depth inconsistent across a sheet (last cuts about half depth) | 1 | "Plywood is notorious for not being the correct thickness." (AsylumWoodworks) https://community.carbide3d.com/t/shapeoko-xxl-cutting-depth-inconsistent/29445 | Julien suspected Z steps lost; AsylumWoodworks pointed at sheet thickness; WillAdams said 100% engagement from cutting slots as narrow as the tool is wide. Closed with no cause stated. Spoilboard flatness not discussed. | High |
| Plywood thickness varies between sheets and across one sheet, so dados fit one sheet and not the next | 1 WoodWeb article (melamine, not plywood) | "Thickness variations in sheet goods make for loose dado joints." https://woodweb.com/knowledge_base/Consistent_Dado_Joints_with_Inconsistent_Material.html | Set zero from the spoilboard, not the material: "You have to work from the spoilboard up. Not from the material down." Medium (fetch tool summary). | Medium |
| Plywood nominal 3/4 in is under and varies; undersized bits used | 0 (Rockler not read: parse error) | Search snippet only, not quoted. | Undersized bit or measured stock. | Not read |

Counts are of threads read: dado or joint fit from bit width or deflection, 2; depth or thickness variation, 2 (the WoodWeb article counts as 1 of the 2); belt stretch or deflection, 2 (the same two Carbide threads). Out of square, shelf-pin row, hinge, tear-out, bit breakage, drawer runner, parts moving on last pass, and mislabelled parts: **0 threads read**.

Search results only, not read (do not count): WoodWeb "Machine Cutting Out of Square"; V1 Engineering "Trying to Diagnose Undersized/Oversized Parts"; Thermwood "Adjustable Shelf Holes Wish", "Offsetting hinges", "Too Many Shelf Holes"; Festool Owners Group "LR32 hole system problems with holes lining up"; Sawmill Creek "LR-32 Shelf Pin Boring on unbalanced panel". The shelf-pin search snippets mention a row out of alignment by 1 to 2 mm and a hinge and shelf-pin collision at an offset other than 37 mm; they are Low confidence and unverified.

---

## Part B: what the app already does

Read: `docs/CNC-CABINETS.md`, `src/nesting/runsheet.ts`, `src/nesting/jobsheet.ts`, the `src/c2d/rules-*.ts` headers, and `plugins/cabinet-generator/cabinet.js` refusals.

| Problem | Already covered | Gap |
|---|---|---|
| Dado width vs stock thickness | Covered. Joint clearance field, 0.4 mm start (`docs/CNC-CABINETS.md` section "3. Enter your bit and joint clearance"). Joint ladders as a test cut (section "Test cuts"). Run sheet: "Measure the sheet's thickness" in BEFORE YOU CUT (`src/nesting/runsheet.ts` line 137). Job sheet: "Measure this sheet with calipers" (`src/nesting/jobsheet.ts` line 911). | One measurement point. Nothing says to measure several points, or to cut a joint ladder on each new sheet lot. |
| Bit's real diameter differs from the name | Partial. Bit diameter field, and the bit is checked for reach (`docs/CNC-CABINETS.md` "Make and edit a cabinet" and "Check the assigned cutters"). Machine check test cut exists. | No line says to caliper the bit's cutting diameter or to measure a test slot against it. |
| Belt stretch, out-of-square gantry | Partial. Machine check test cut in "Test cuts". | No diagonal or square check step is in the run sheet. Not verified in the test-cut text. |
| Z zero on the wrong surface, spoilboard flatness | Partial. Run sheet: "Zero X and Y at the sheet's lower-left corner, Z on the top of the sheet" (`runsheet.ts` ~line 139). Section "4. Set the depths from the top of the sheet". | No flatness or re-zero reminder; spoilboard not mentioned in run sheet. |
| Parts moving on last pass | Covered. Run sheet: "Screws and clamps only where the map below shows no part" (`runsheet.ts` line 141). `rules-setup.ts` holds parts when the last pass frees them. | None noted. |
| Wrong face up, mirrored | Covered. Run sheet: "Lay the sheet show face DOWN" when a back face is up (`runsheet.ts` line 138). Section "5. Know which face is up". | None noted. |
| Edge banding not allowed for | Covered. Refusals in `plugins/cabinet-generator/cabinet.js` (lines ~1361-1380, 1424, 1438): dado too near a banded edge, hole into a banded edge. Section "Edge banding". | None noted. |
| Hinge cups and 5 mm system holes | Covered. Notes with `Check` category at `cabinet.js` ~1987-2005 (hinge cup, plate holes); refusal ~1948-1950 when a door is too short for two cups. | Shelf-pin row left/right alignment not checked in what was read. |
| Parts mislabelled after nesting | Covered. Job sheet and part labels (`docs/CNC-CABINETS.md` "Job sheet and part labels"). | None noted. |
| Tear-out, chipped laminate | Not checked in what was read. | Not covered in the read files. |
| Bit breaking in plywood, feeds | Partial. Feeds section "Feeds, speeds and your bits". | Not checked against plywood depth per pass in this read. |
| Drawer runner binding, cumulative error across a run, box racking at glue-up | Not checked. | Not covered in the read files. |

---

## Checks and reminders worth adding (ranked)

Ranked by how common the complaint (thin evidence here), how cheap it is, and how little is already covered.

1. **Measure the sheet's thickness at four spots and write down the lowest and highest.** Compares against the stock thickness in Sawhorse and the joint clearance (`docs/CNC-CABINETS.md` section 3). Where: run sheet BEFORE YOU CUT, after the current "Measure the sheet's thickness" line. Reminder only; cannot stop a job.
2. **Cut a joint ladder from each new sheet lot, not only the first sheet.** Compares against the joint clearance. Where: run sheet BEFORE YOU CUT and the Test cuts section. Reminder only.
3. **Caliper the bit's cutting diameter and cut a 1 in test slot to fit the mating piece.** Compares against the bit diameter field (1/4 in start). Where: run sheet, and the machine check test cut. Reminder only.
4. **Check the machine with a diagonal and two square cuts before the real sheet.** Compares against equal diagonals. Where: Test cuts (machine check). Reminder; could only fail a bad machine, not a good job.
5. **Check the spoilboard is flat with a straightedge, and re-zero Z after moving the sheet.** Compares against nothing in the app. Where: run sheet, next to the Z line. Reminder only.
6. **Shelf-pin rows: check left and right sides line up at the same height from the bottom.** Compares against the shelf-pin row setting if it exists (not read). Where: planner Check row. Not verified that a field exists; could refuse a valid job if the rows are set differently on purpose, so use a Check row, not a refusal.
7. **Tear-out on laminate: run a scoring pass before the through cut.** Compares against the score depth in `jobsheet.ts` (`sheetScoreDepth`). Where: Cuts and holes. Reminder; not confirmed as a complaint in the read threads.
8. **Bit breaking: warn when a pass reaches more than the bit's flute length.** Compares against flute length in the bit library. Where: review checker `rules-bit.ts`. Can stop a job only if the flute length is confirmed missing, so use a Check row.

Ordering reflects the thread evidence. Items 1 to 3 are the closest to the two dado-fit threads. Items 4 and 5 rest on the two depth and belt threads. Items 6 to 8 are from search snippets or general reasoning, not from read threads.

---

## Not found or not read

- Rockler "Getting Dadoes and Plywood Thickness to Match": fetch failed (parse error). Snippet says a nominal 3/4 in sheet often measures about 1/32 in under. Not quoted.
- Carbide threads "Cutting dado/groove in wood - Help", "Dado cut in walnut", "Chips stuck in the cut", "Not cutting through material all the way": seen only as search results.
- WoodWeb "Compensating for Material Thickness Variations", "Machine Cutting Out of Square": seen only as search results.
- Thermwood, V1 Engineering, Festool Owners Group, Sawmill Creek shelf-pin and hinge threads: seen only as search results.
- Finewoodworking, Sawmill Creek dado threads: seen only as search results.
- No threads read on r/cabinetry, r/hobbycnc, r/woodworking, CNCZone, Lumberjocks, the Vectric forum: not searched in this pass.
- No thread read on tear-out, chipped laminate, drawer runners, box racking, cumulative error, bit breakage in plywood, or mislabelled parts.
- Thread counts are small (3 Carbide threads and 1 WoodWeb article read). They are not a survey.

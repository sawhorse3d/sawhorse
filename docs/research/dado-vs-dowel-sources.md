<!-- The owner asked (2026-12-05): "research the dados with moveable drawers vs doing the dowel holes." This file answers it with sources, in the style of joinery-sources.md. Only what was read is quoted; what was not found says so. Do not edit the findings: research again and replace the file. -->

# Dados with moveable drawers, or dowel holes: the sources

Researched 2026-12-05. The question, as read: for a frameless Baltic birch carcass cut on the Shapeoko 5 Pro, should the box be joined with **dados** (what the Cabinet generator starts with: blind dados, no fastener) while the drawers stay **moveable** on a line-bored System 32 row, or should the box be joined with **8 mm dowel holes** (the plugin's `Fastener: dowels`)? Confirmat screws are the third option the plugin offers and are covered where they differ.

Three PDFs were fetched and their text extracted with macOS PDFKit; two web pages were fetched; the rest are search snippets, marked **snippet** and not used for any number the app cuts from.

**Confidence**
- **High**: a manufacturer document with the value printed in its text.
- **Medium**: a manufacturer drawing label, a document older than 2015, or a trade standard.
- **Low**: a distributor, retailer, forum or a search snippet.

**Documents**

| Key | Document | URL |
|---|---|---|
| BL-563H-SPEC | Blum Inc., *TANDEM plus BLUMOTION 563H*, 2 pages: "Application" and "Drawer and Cabinet Specifications", printed page 15, "© 2017 Blum, Inc." | https://cdn.shopify.com/s/files/1/0709/8495/8225/files/Blum-Tandem-Plus-563H-Specs.pdf (Blum's pages hosted by a retailer) |
| BL-563H-INST | Blum Inc., *TANDEM plus BLUMOTION 563H/563.* installation sheet INST-TDM563H.03.12, 2 pages, "© 2012 Blum, Inc." | https://cdn.shopify.com/s/files/1/0709/8495/8225/files/Blum-Tandem-Plus-563H-Installation_1.pdf |
| BL-P32 | Blum Inc., *Process 32 Universal Boring Pattern*, 28 pages, "Revised 4/12/04" | https://woodweb.com/knowledge_base_images/ms/Process32_041204.pdf (Blum's PDF hosted by WOODWEB) |
| HF-US11, HF-UK, AWS2 | As in joinery-sources.md (Häfele dowel drawing FC 11.124; Häfele assembly dowel 7.96; AWS Section 10) | see joinery-sources.md |
| WIKI-32 | Wikipedia, "32 mm cabinetmaking system" (snippet only) | https://en.wikipedia.org/wiki/32_mm_cabinetmaking_system |
| RG-DOWEL | ResearchGate listing, "Optimum dowel spacing for corner joints in 32-mm cabinet construction" (snippet only; the paper was not opened) | https://www.researchgate.net/publication/290433500_Optimum_dowel_spacing_for_corner_joints_in_32-mm_cabinet_construction |
| VERITAS-32 | Veritas 32 cabinetmaking system manual (snippet only) | https://www.axminstertools.com/media/downloads/474142_manual.pdf |

## 1. What makes a drawer moveable: the runner's screw holes sit on the System 32 row

| Item | Value | Unit | Source | Document / page | Conf. |
|---|---|---|---|---|---|
| Runner setback from the cabinet's front edge, frameless | "3 (1/8") Setback" | mm | BL-563H-SPEC | p. 15, "Runner mounting specifications", side view labelled "Frameless and face frame" | Medium (drawing label) |
| Cabinet-side screw positions, frameless | "37 (1-15/32")" from the front edge, then "32 (1-1/4")", "32 (1-1/4")" | mm | BL-563H-SPEC | p. 15, "Runner close-up" | Medium (drawing label) |
| The same, on the installation sheet | "New profile setback": "32 (1-1/4")", "37 (1-15/32")", "10 (13/32")", "setback 3 (1/8")"; "NOTE: Hole locations to the face of the cabinet stay the same." | mm | BL-563H-INST | p. 1 | Medium (drawing label) |
| Screws for the runner | "Wood screw for installation 606N or 606P"; "System screw for installation 662.1150.HG" | – | BL-563H-SPEC | p. 14, "Components" | High |
| Elongated holes | "Elongated holes are for ±4.5 (3/16") depth adjustment only. Additional screws must be used to secure the runner to the cabinet." | mm | BL-563H-SPEC | p. 15 | High |
| Rear fixing, frameless | "Screw locations for frameless cabinets": a table of A and B by runner (563H5330B … 563H2290B10) against "Inside cabinet depth" maximum and minimum; the plugin already holds these as `RUNNERS[].screws` from the 2021 catalogue (cabinet.js) | mm | BL-563H-SPEC | p. 15 | Medium (table read from extracted text; columns run together) |
| System 32 row: hole size and pitch | "Ø 5 typ.", "32 c. to c. typ." | mm | BL-P32 | p. 3, drawing "Standard 24" base cabinet" | Medium |
| System 32 row: front row from the front edge | "37" (24 in base: "37", "224", "93 517"; 12 in base and wall: "76 192 37") | mm | BL-P32 | p. 3 | Medium |
| What one row buys | "One line bore pattern works with all eight of Blum's drawer systems." "Cross rails can be placed between all drawers." "3/4" or 5/8" panel thickness can be used." | – | BL-P32 | p. 1, "Universal Boring Pattern" | High |
| Drawer positions on the row | The "Line bore pattern for all base cabinets" (p. 1 table) and the per-system base patterns (pp. 4–8) place every runner on the 32 mm row: a drawer is moved by moving its runner screws up or down the row | – | BL-P32 | pp. 1, 4–8 | Medium |

So "moveable drawers" is a property of the **line-bored row**, not of the carcass joint: with a full-height row at 37 mm from the front edge (the plugin's `Line boring: Full height`, lowest hole 46.5 mm above the bottom of the box, every 32 mm: joinery-sources.md section 2), a Blum 563H runner screws to the row at 37 mm and 32 mm behind it at any height, and so does a shelf pin or a hinge plate. A box joined with dados keeps every drawer moveable as long as the fixed parts (bottom, top or stretchers, any fixed shelf) are where the owner wants them for good.

## 2. Blum's drawer box figures (the numbers behind `BLUM` in cabinet.js)

| Item | Value | Unit | Source | Document / page | Conf. |
|---|---|---|---|---|---|
| Inside drawer width | "Inside drawer width must equal opening width minus 42 (1-21/32") for TANDEM to align and function optimally." | mm | BL-563H-SPEC | p. 15, "Drawer box specifications", NOTE | High |
| Outside drawer width, by side thickness | "For drawer side thickness … Deduct from opening width": 16 (5/8") → 10 (13/32"); 14 (9/16") → 14 (9/16"); 13 (1/2") → 16 (5/8"); 12 (15/32") → 18 (23/32"). "Example: For 21" opening width and a 5/8" thick drawer, 21" minus 13/32" = 20-19/32" drawer width" | mm | BL-563H-SPEC | p. 15 | High |
| Drawer side thickness | "13 (1/2") to 16 (5/8") drawer thickness" (p. 14); "Drawer side thickness maximum 16 (5/8")" (p. 15); the deduction table also lists 12 (15/32") | mm | BL-563H-SPEC | pp. 14–15 | High |
| Bottom recess | "13 (1/2") … Bottom recess" | mm | BL-563H-SPEC | p. 15, front view | Medium (drawing label) |
| Bottom clearance | "14 (9/16") … Bottom clearance" | mm | BL-563H-SPEC | p. 15 | Medium (drawing label) |
| Maximum drawer height | "Maximum drawer height = opening minus 21 (13/16")" | mm | BL-563H-SPEC | p. 15 | High |
| Minimum inside drawer width | "Minimum inside drawer width 170 (6-11/16")" | mm | BL-563H-SPEC | p. 14 | High |
| Rear hook hole | "Ø6 x 10 Bore for hook", "11 (7/16")", "13 (1/2")", "35 (1-3/8") Minimum rear notch" | mm | BL-563H-SPEC | p. 15, "Drawer back preparation" | Medium (drawing label) |
| Static load | "100 lb static load capacity" | lb | BL-563H-SPEC | p. 14 | High |
| Adjustment | "Height adjustment +3 (1/8")"; "Side-to-side adjustment ±1.5 (1/16")" | mm | BL-563H-SPEC | p. 14 | High |

## 3. Dowels and Confirmat: what they need that dados do not

| Item | Value | Unit | Source | Document / page | Conf. |
|---|---|---|---|---|---|
| Dowel holes in the rail's edge | 25 mm into the shelf (edge), 11 mm into the side (face), Häfele's 8 mm assembly dowel | mm | HF-UK | 7.96 (joinery-sources.md section 3) | Medium |
| Dowels from the front and back edges | 37 mm | mm | HF-US11 | FC 11.124 (joinery-sources.md section 3) | Medium |
| Dowel spacing, research | Snippet: "Tankut (2005) … maximum joint moment in 32mm case joints when dowels were at least 96mm apart"; "Zhang and Eckelman (1993b) claimed that the dowel spacing must be at least 76 mm". The paper was not opened. | mm | RG-DOWEL | listing page (snippet) | Low |
| Dowel spacing, jig maker | Snippet: dowel holes "may be drilled as close as 32mm (1-1/4") apart, or any multiple thereof"; construction holes "need not follow the 32mm grid" | mm | VERITAS-32 | manual (snippet) | Low |
| System holes vs construction holes | Snippet: system holes 5 mm on 32 mm centres; "Separate 8 mm holes are used for the construction dowels that join the box together." | mm | WIKI-32 | article (snippet) | Low |
| Confirmat pilot in the rail's edge | Ø5 mm, depth NOT FOUND | mm | HF-US11 | FC 11.161 (joinery-sources.md section 1) | Medium |
| A head-to-head strength test, dado vs dowel, in Baltic birch | NOT FOUND. Forum threads (woodworkingtalk, lumberjocks, sawmillcreek) hold opinions both ways; one cites a woodgears.ca test that was not opened. | – | – | – | NOT FOUND |

## 4. What this means for this shop

The Shapeoko 5 Pro is a three-axis router: it cuts and drills a sheet's **face**. Every joint the plugin offers needs something off the machine:

| Joint | On the CNC, in the same setup as the parts | Off the CNC, by hand or jig |
|---|---|---|
| Blind dados (the plugin's start) | The dado in the side's face and the tongue on the rail are both cut with the part: self-locating, the depth and the fit are the two knobs (`dadoDepth`, `fit`) | Nothing: glue and clamp. A stopped dado hides at the front edge. |
| 8 mm dowels | The 11 mm face holes in the sides | The 25 mm **edge** holes in every rail, shelf and bottom end: a doweling jig per joint (joinery-sources.md section 3). The spacing papers disagree (76 vs 96 mm) and were not opened. |
| Confirmat | The 7 mm through holes in the sides | The 5 mm **edge** pilots in every rail end, with the depth the screw maker gives (NOT FOUND for the pilot). The joint can be taken apart. |

None of the three decides whether a drawer can move. That is the System 32 row (section 1). The pairing that fits the question is therefore **dados for the fixed parts and a full-height line-bored row for everything that may move**: the Blum runner screws land on the row at 37 mm and 32 mm behind it, shelf pins and hinge plates on the same row, and a drawer is moved later by moving its runner screws along the row. Dowels or Confirmat add edge drilling at the bench for every fixed joint and buy nothing on this point; they earn their place where a dado is refused (through dados under edge banding, stock too thin for the dado and a tongue) or where a box must come apart (Confirmat).

Two cautions the sources support:
- A fixed shelf or a stretcher in a dado is fixed for good. Where the owner may want to change a bank of drawers later, keep nothing fixed between the top and the bottom: the plugin's `Top: stretchers` and no fixed shelves.
- Blum's row and the plugin's rows are the same thing only while the front row is 37 mm from the front edge and the lowest hole 46.5 mm above the bottom of the box (joinery-sources.md section 2). A side that is notched for a toe kick is measured from the notch; this shop has no toe kicks, so the row starts at the side's bottom end.

## Not found
- A manufacturer's or standard's strength comparison of dado, dowel and Confirmat joints in birch plywood.
- Blum's own statement that the 563H screw holes are "System 32" holes: the figures (37, 32, Ø5 system screw) agree with the Process 32 row, and Blum sells a "System screw for installation", but the spec sheet does not say the words.
- A pilot depth for the Confirmat edge hole; a line-bore depth from any maker (joinery-sources.md).
- The dowel-spacing paper's own text (RG-DOWEL is a listing page).

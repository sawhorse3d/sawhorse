# Tall frameless pantry interior: shelf pins, shelves, lower drawers, doors and hinges

Researched 2026-12-12 for the owner's sink base and stacked pantries. Page fetching was down that day, so unless a row says otherwise a figure here was seen only in a search summary: re-read the linked document before the app, or a saw, cuts from it. The summary of all six files is [sink-fit-and-stacked-pantries-2026-12-12.md](sink-fit-and-stacked-pantries-2026-12-12.md).

## Session limits and what was not read (read this first)

### Takeaway
In this session WebFetch failed on every host (`getaddrinfo ENOTFOUND`, also for ea.blum.com via a sub-agent) and the shell sandbox had no DNS (`curl: Could not resolve host`), so NO page or PDF was opened. Everything marked "search summary only" came from WebSearch result text, which is a model summary of pages, not a quote. Figures marked "REPO" were quoted in earlier sessions' notes in `/Users/jordan/Desktop/JavascriptProjects/sawhorse/docs/research/` when fetching worked; I re-read those notes but did NOT re-verify them against the maker's documents. No new High-confidence figure was produced in this session.

### Cited Findings
- Confidence key used below: High = maker/standard text read (only via REPO notes); Medium = REPO drawing label or retailer listing; "search summary only" = seen only in a WebSearch summary; Low = forum.
- Not read (could not open, DNS failure): https://ea.blum.com/en/number-of-hinges/ (Blum hinge-count page); https://publications.blum.com/2022/catalogue/en/108/ and /da/117/, 2024 catalogue pages 121 and 123 (Blum hinge-count charts); https://cdn.shopify.com/s/files/1/2444/1465/files/blumtandemblumotion563hgeneral.pdf; https://cdn.shopify.com/s/files/1/0709/8495/8225/files/Blum-Tandem-Plus-563H-Specs.pdf; https://xcart.wurthlac.com/skin/common_files/files/specs/Blum_Tandem_plus_Blumotion_Catalog_2021.pdf; https://woodweb.com/knowledge_base_images/ms/Process32_041204.pdf (Blum Process 32); https://diy.hettich.com/fileadmin/Media_Center/Catalogue/Ratgeber_Moebeltechnik_de_en_05-2021.pdf; https://web2.hettich.com/hbh/addon/montage/010224_03_14.pdf; https://toolstoday.com/learn/make-shelf-pin-holes; https://decore.com/downloads/wood-warranty-2; https://eaglewoodworking.com/cabinet-doors/specs-and-tolerances; https://downloads.cabinetparts.com/auto/blumtandemblumotion563hgeneral.pdf; https://www.cabinetnow.com/frameless-cabinet-specs/; https://woodweb.com/knowledge_base/116_Versus_18_Cabinet_Door_Reveals.html; https://cdn.shopify.com/s/files/1/0709/8495/8225/files/Blum_110_Degree_Hinge_Placement.pdf; https://s3.amazonaws.com/s3-absupply-net/pdf/blum_hinge_catalog.pdf.
- PDF text extraction script saved at /private/tmp/claude-501/s/449768593858/scratchpad/pdf.swift (unused; no PDF could be downloaded).

### Inferences
- A second pass with working network should open first: ea.blum.com number-of-hinges page, the Blum 2024/25 catalogue pages 121-123, and the 563H spec PDF (Blum-Tandem-Plus-563H-Specs.pdf).

### Gaps
- Everything in the remaining sections carries the limits above.

## 1. The 32 mm system for shelf pins: diameter, spacing, setback, depth, row start/stop, a middle row

### Takeaway
Blum's Process 32 drawing (as recorded in this repo) gives 5 mm holes on 32 mm centres, front row 37 mm from the front edge, first hole 46.5 mm above the bottom and last 56.5 mm below the top on a 775 mm side. No maker's line-boring DEPTH for shelf-pin holes was found (searched in earlier sessions and again now); makers' printed rear-row setbacks disagree. No maker statement on a third row for a 26 in deep box was found.

### Cited Findings
- "Ø 5 typ." and "32 c. to c. typ." (hole size and pitch). Blum Process 32 "Universal Boring Pattern", drawing BUS0126 rev. 4/12/04, PDF p.3. Medium (drawing label, read in an earlier session) — REPO `joinery-sources.md` section 2, underlying doc https://woodweb.com/knowledge_base_images/ms/Process32_041204.pdf
- Front row: "37" from the front edge, 24 in base (also "224" to a centre row "req'd. for TANDEMBOX", and "517" from the front row / "93" from the back for the rear row). Blum Process 32 p.3 drawing. Medium — REPO `joinery-sources.md` section 2; `dado-vs-dowel-sources.md` section 1 (BL-P32)
- Row ends on a 775 mm (30-1/2 in) side: first hole 56.5 mm below the top end, last hole 46.5 mm above the bottom end, "672 (22 holes)". Blum Process 32 p.3, base bore pattern. Medium (drawing; one side height only; "measured from bottom of cabinet side" for hinge-plate holes on p.4) — REPO `joinery-sources.md` section 2
- Häfele: front row 37 mm from the front edge (Variantool-N and Unitool Multi), Ø3 or Ø5 holes "consistently at 32 mm intervals". Häfele UK catalogue p.7.50 and p.7.52. High per REPO — REPO `joinery-sources.md` section 2 (HF-UK-750)
- Häfele rear row: Variantool-N 69 mm from the back edge; Unitool Multi 60 mm from the rear edge. The two Häfele jigs disagree. Häfele UK catalogue p.7.50, p.7.52. High per REPO — REPO `joinery-sources.md` section 2
- Search summary only: Wikipedia "32 mm cabinetmaking system" lists 5 mm holes on 32 mm centres, front row 37 mm from the front edge; a 12-14 mm hole depth and a rear row 37 mm from the rear edge appear in the summary. Not opened — https://www.Wikipedia.com/wiki/System_32_(furniture) (the REPO rates the Wikipedia snippet Low)
- Search summary only: Hettich's drilling template puts the first hole line at 8 mm (16 mm shelf) and 10 mm (19 mm shelf) "with connecting fittings", and the rear row 37 mm from the rear panel. Not opened — https://web2.hettich.com/hbh/addon/montage/010224_03_14.pdf (these are connector-fitting figures, not shelf-pin row ends)
- Line-bore depth for 5 mm shelf-pin holes: "NOT FOUND" from Häfele US ch. 11, Blum EU 2027/28, Blum Process 32, Hettich Connecting technology 2016 and the Hettich furniture technology guide (earlier sessions). The planner's 10 mm hole depth is "derived from pin lengths", not a maker figure — REPO `joinery-sources.md` section 2 and "What the plugin takes"
- Search summary only: a toolstoday answer says a Woodpeckers template with a retractable bit "typically produces holes 1/2 inch (12.7mm) deep". Not opened — https://answers.toolstoday.com/6433910/Depth-of-holes-in-stock-after-using-a-jig-with-a-retractable-drill-bit (Low-Medium; a retailer Q&A about a hand jig)

### Inferences
- With the REPO's own planner rule (first hole 46.5 mm above the box bottom, last 56.5 mm below the top, 32 mm grid), a tall side gets a full-height row. This generalises Blum's one drawn side height; the REPO says the generalisation is "Sawhorse's own".
- The 56.5/46.5 offsets are Blum's TANDEM/hinge-plate grid positions. They do not state where a SHELF-PIN row should start or stop; no maker text was found on that.
- For a 26 in (660 mm) deep box the drawn 24 in pattern is 37 front, 224 centre, 517 rear (93 from back). The centre row is described by Blum only as "req'd. for TANDEMBOX"; it is not described as a shelf-support row.

### Gaps
- Blum's, Häfele's and Hettich's printed hole DEPTH for shelf pins, and any printed start/stop distance for shelf-pin rows: not found.
- Any maker's rule for a third (middle) row on a deep cabinet: not found.
- Process 32 PDF could not be reopened to confirm the figures this session.

## 2. Shelf-pin load ratings and locking supports

### Takeaway
Printed Häfele ratings are per set of four supports (80 kg for steel 282.04.711) or per piece (9.40 kg for zinc 282.23.725; 12.5 kg for 282.24.710). The Hettich Sekura range is listed only as a load group (75 kg/m²) in search results. Whether a locking support stops tipping/pull-forward: no part number with a printed anti-tilt rating was confirmed, and "Secura" returned no result at all.

### Cited Findings
- Häfele 282.04.711 (steel, nickel-plated, 5 mm): "Load bearing capacity with 4 shelf supports: 80.00 kg"; "Load bearing capacity: 175 lbs"; test "ANSI/BHMA A156, Section 4.8.2, Test 7". Medium (distributor copy of Häfele data) — https://homedecorhardware.com/hf-282-04-711.html (via REPO `shelf-span-sources.md` section 5)
- Häfele 282.23.725 (zinc alloy, 5 mm): "Load bearing capacity per item: 9.40 kg"; "Load bearing capacity with 4 shelf supports: 37.60 kg"; DIN EN 16337:2013-08. The page's labels are inconsistent. Medium — https://homedecorhardware.com/hf-282-23-725.html (via REPO `shelf-span-sources.md` section 5)
- Search summary only: Häfele 282.24.710 (twin groove, 2 wedges): 12.5 kg per piece, 50 kg with 4; 282.24.730: 6.25 kg per piece, 25 kg with 4 (DIN EN 16337). Not opened — https://homedecorhardware.com/hf-282-24-710.html and https://homedecorhardware.com/hf-282-24-730.html
- Search summary only: dkhardware listings "shelf support for diameter 5 mm hole, steel, load bearing capacity 80 kg in compliance with DIN EN" (282.24.710 title and 282.41.705, "in compliance with DIN EN 1727:1998-06"). Not opened — https://www.dkhardware.com/hafele-28224710-shelf-support-for-diameter-5-mm-hole-steel-load-bearing-capacity-80-kg-in-compliance-with-din-en-product-7322356.html (conflicts with the 12.5 kg per piece / 50 kg figures for the same part number on the homedecorhardware page; unresolved)
- Search summary only: Häfele H3127 wood screw-in support 15.6 kg per piece, 62.4 kg with 4; Würth OPTIMUS 9 kg (3 mm holes), 20 kg (5 mm holes) per support. Not opened — REPO `shelf-span-sources.md` section 5
- Search summary only: Hettich Sekura 2 is "load group L 75 (75 kg/m²)"; pin diameter 5 mm "with 1 additional pin for shelf" (Sekura 1.1); "removal protection" shown as "Yes" on one article; no per-shelf kg or anti-tilt text found. Not opened — https://shop-diy.hettich.com/de_EN/Hettich/Shelf-supports/Sekura-2---Shelf-supports%2C-die-cast-zinc%2C-nickel-plated/p/9130115 and https://www.ostermann.eu/en_IE/product/pin-shelf-support-hettich-sekura-1-1
- Search summary only: Häfele 282.47.703 "Shelf Support, Heavy Duty, 5 mm Double pin for 32 mm locks, 3/4" or 1" shelves". Rating not seen. Not opened — https://homedecorhardware.com/hf-282-47-703.html
- Blum shelf-support rating: not found (Blum catalogue p.703 has none) — REPO `shelf-span-sources.md` section 5
- "Secura" (Häfele): a search for "Häfele Secura shelf support 5 mm locking load capacity" returned no result naming it. Treat the name as unconfirmed.

### Inferences
- A 5 mm zinc pin at 9.4 kg per piece, four per shelf = 37.6 kg; the steel Häfele set is 80 kg per four. Against the AWS load below (40 lb/ft², about 156 lb on a 22.5 x 25 in shelf, see section 5), the four-pin ratings are 83 lb (zinc, 37.6 kg) and 175 lb (steel, 80 kg): the zinc pin is below AWS general loading for a shelf this size; the steel set clears it. Inference only; ratings are from distributors and test set-ups differ.
- Hettich's 75 kg/m² group is a distributed-load class: 75 kg/m² on 22.5 x 25 in (0.363 m²) is 27 kg. Inference from a search-summary figure.

### Gaps
- Per-pin ratings from the maker's own PDF (Häfele 282.04.711, Hettich Sekura, Knape and Vogt, Rockler, Richelieu): not read.
- Locking (anti-tilt / anti-pull-forward) supports with a printed rating: not found.

## 3. Drilling 5 mm holes with a CNC router instead of a line borer

### Takeaway
No maker guidance on helical-bore versus plunge, peck or burn control was read. A retailer guide says CNC is suited to larger runs and sells a 5 mm spiral plunge bit made for CNC shelf holes.

### Cited Findings
- Search summary only: toolstoday's guide "Making Shelf Pin Holes Using a Drill or a CNC Router" says a CNC router is "the more efficient option for larger runs offering superior precision and consistency"; recommends a depth stop or programmed depth to "ensure that all holes are the same depth"; the page was not opened — https://toolstoday.com/learn/make-shelf-pin-holes (Medium-Low; retailer guide)
- Search summary only: Amana Spektra solid-carbide spiral plunge down-cut 5 mm bit (item 46211-K) described as designed to plunge shelf holes on a CNC. Not opened — https://www.amanatool.com/46211-k-solid-carbide-spektra-coated-spiral-plunge-5mm-dia-x-3-4-x-1-4-inch-shank.html and https://toolstoday.com/cnc-cabinet-making-sets-with-5mm-and-1-4-inch-dia-shelf-pins-1-4-inch-shank/
- Search summary only: a Shaper Tools support article "System 32 walkthrough" exists. Not opened — https://support.shapertools.com/hc/en-us/articles/8900620036379-system-32-walkthrough
- REPO: earlier research recorded WoodWeb/Thermwood/V1 shelf-pin hole threads only as search results — `cnc-frameless-complaints.md` (not counted).

### Inferences
- A 5 mm solid-carbide plunge bit at the Amana-style geometry is a standard way to bore these holes; whether the Shapeoko spindle's speeds suit it is not answered by these results (see `feeds-speeds-sources.md` for the owner's cutting data).

### Gaps
- Helical versus plunge, peck, burn and chip-clearing guidance for 5 mm holes in 3/4 in plywood: not found in a maker document.
- Hole depth: see section 1 (no maker figure).

## 4. Adjustable shelf size: clearances

### Takeaway
No maker's or AWI printed shelf-width or shelf-depth clearance was found. Search results show practice of 1/8 in off the inside width for shelves (1/4 in with clips) and only 1/16 to 1/4 in off depth.

### Cited Findings
- Search summary only: "measure the inside width of your cabinet and subtract 1/8"" and "subtract 1/16" ... to get the DEPTH needed of your adjustable shelf"; another source uses 1/4 in "for wiggle room and clip clearance"; another subtracts 1/4 in for tolerance. Sources were retailer/maker blog pages: https://kitchencabinetkings.com/glossary/adjustable-shelves/ , https://www.barkercabinets.com/Replacement-adjustable-shelf-for-cabinets-p/adjshelf.htm , https://sawdustgirl.com/?p=24916 (not opened; Low-Medium)
- Search summary only: AWS-10 mentions "Adjustable shelves shall be capable of adjusting on approximately 75 mm (3 in)" in a federal criteria document (ufgscriteriadocreport.tpub.com/12320A/12320A0006.htm); not opened, not AWS.
- AWS-10 (2014, 2nd ed.) printed p.291: "L/144 ... is the industry standard for the maximum acceptable deflection of a shelf, which permits 1/4" (6.4 mm) deflection in a 36" (914 mm) shelf." High — REPO `design-tips-sources.md` (AWS-10) from https://woodworkinstitute.com/wp-content/uploads/2015/05/Sec10_2ndEdAWS_SmBkMrkd_141001-3.pdf
- AWS-10 p.291: "Load is the total applied weight, uniformly dispersed on an individual shelf, not to exceed 200 lbs (90.7 Kg) on any one shelf"; "40 lbs per sq ft (195.3 kg/m2) for all other shelving"; "50 lbs per sq ft ... for school, hospital, and library or book shelving." High — REPO `design-tips-sources.md`
- JLC, H. Hyman, "Down With Sagging Shelves", April 1995, p.2: "I added a column for shelf loads of 60 pounds per linear foot — the expected loading from a stack of canned goods. The additional load shortens the acceptable shelf span by about 15%."; table "Allowable Shelf Spans (deflection limited to 1/400th of span)": plywood (E = 1,800,000) "3/4 x 7 1/2 26 22" (max length at 35 and at 60 lb per linear foot); "In most cases, attaching a 1x3/4-inch apron to the front of the shelf will increase the span by 50% to 75%." Medium (trade magazine) — REPO `design-tips-sources.md`; https://www.jlconline.com/wp-content/uploads/sites/4/1995/practical-engineering-down-with-sagging-shelves-tcm96-1152873.pdf
- JLC formula: d = K x wL^4 / EI, K = 5/384 = .0130 for a uniformly loaded simple beam. Medium — same.

### Inferences
- Worked check (my arithmetic with JLC's formula and JLC's plywood E of 1,800,000 psi; E of the owner's laminated sheet is NOT known): shelf 22.5 in span, 25 in deep, 0.752 in thick, I = 25 x 0.752^3 / 12 = 0.886 in^4. At the AWS 40 lb/ft², w = 40 x 25 / 144 = 6.94 lb/in, d = 0.013 x 6.94 x 22.5^4 / (1,800,000 x 0.886) = 0.0145 in (about L/1550). At 96 lb/ft² (JLC's canned-goods 60 lb per linear foot on a 7.5 in shelf scaled to area) w = 16.7 lb/in, d = 0.035 in (about L/650). Both are under AWS L/144 (0.156 in at 22.5 in) and under JLC's L/400. A 22.5 x 25 in shelf area is 3.9 ft², so 96 lb/ft² is about 375 lb, above AWS's 200 lb per-shelf cap, and 40 lb/ft² is about 156 lb.
- Deflection is not the limit here; the pin rating (section 2) and the pins' hold in plywood are. The JLC says bending strength can be ignored.
- A 25 in deep shelf set back for the door: the REPO hinge note (`pullout-pantry-sources.md`) says an open 110 deg 71B3550 stands 21.5 mm into the opening, reaching 66.5 mm back from the front (Blum CLIP top brochure pp.20-21, drawing). Shelf pins at 37 mm from the front put the shelf front within that zone; a shelf behind a door needs its front edge set back or pins placed behind. Inference; no maker rule.

### Gaps
- A maker's or AWI printed clearance (width and depth) for adjustable shelves: not found.
- E (modulus) for laminated Baltic birch: not found.

## 5. Stopped dados versus pins, and fixed shelves in a tall cabinet

### Takeaway
No authoritative statement on a "tall cabinets over N inches get a fixed shelf" rule or a maximum unsupported side height was found. Forum-level opinion only. The repo already holds the dado-vs-dowel and joinery research.

### Cited Findings
- Reddit commenter (as quoted in the brief): "Dados that stop short of the back work for adjustable shelves, but you only get fixed spacing, so most people stay with shelf pins and a drilling jig." Low (forum).
- Repo recommendation: "dados for the fixed parts and a full-height line-bored row for everything that may move"; "A fixed shelf or a stretcher in a dado is fixed for good" — REPO `dado-vs-dowel-sources.md` lines 80-83 (a reading of the sources, not a source).
- Search summary only: retail pantries mix fixed and adjustable shelves ("three adjustable shelves ... while the two remaining shelves are fixed for stability"; "reinforced middle and bottom shelves [that] can support up to 75 lbs", others "about 25 lbs per shelf"). Retail listings, not construction guidance — https://www.houzz.com/products/pantry-cabinets/features_pantry--Adjustable-Shelves (Low)

### Inferences
- With stacked boxes, each box's top and bottom act as fixed horizontals, so a separate fixed mid shelf is less needed than in a one-piece tall side; this depends on how the other researchers join the boxes.

### Gaps
- AWI/AWS, KCMA, Blum, Häfele or Hettich statement on maximum unsupported side height or "fixed shelf in tall cabinets": not found.
- Strength of a stopped dado versus a pin: not found.

## 6. Lower drawers on Blum TANDEM 563H 21 in in a 26 in deep box

### Takeaway
Blum's printed minimum inside cabinet depth for the 21 in 563H5330B is 557 mm (21-15/16 in); this was High-rated in a prior read (BL-563 p.15) and is repeated by a search summary. 100 lb static is printed; dynamic is 90 lb (retailer Q&A / search summary). A 150 lb rating belongs to the older 569 series, which was not confirmed as available. No 563H6100B data was found.

### Cited Findings
- "Least inside cabinet depth": "557 (21-15/16")" for 563H5330B; drawer length "533 (21")". Blum TANDEM plus BLUMOTION 563H spec, BL-563 p.15. High — REPO `shop-tolerance-sources.md` section 3
- "Inside drawer width must equal opening width minus 42 for TANDEM to align and function properly." (also "minus 42 (1-21/32")"). BL-563 p.15. High — REPO `shop-tolerance-sources.md`; `dado-vs-dowel-sources.md` section 2
- "drawer side thickness maximum 16 (5/8")"; "13 (1/2") bottom recess"; "14 (9/16") Bottom clearance"; "Maximum drawer height = opening minus 21 (13/16")"; "Minimum inside drawer width 170 (6-11/16")". BL-563H-SPEC pp.14-15. High (recess and clearance Medium, drawing labels) — REPO `dado-vs-dowel-sources.md` section 2
- "100 lb static load capacity". BL-563H-SPEC p.14. High — REPO `dado-vs-dowel-sources.md` line 55
- "Runner setback ... 3 (1/8")"; cabinet-side screws "37 (1-15/32")" from the front edge, then "32 (1-1/4")", "32 (1-1/4")". BL-563H-SPEC p.15. Medium (drawing labels) — REPO `dado-vs-dowel-sources.md` lines 30-31
- "Screw locations for frameless cabinets": a table of A and B by runner against "Inside cabinet depth" maximum and minimum; held as `RUNNERS[].screws` in the plugin — REPO `dado-vs-dowel-sources.md` line 35 (BL-563H-SPEC p.15). The max values are not recorded in the lines I read.
- Locking device T51.1901: "Side adjustment ±1.5 (1/16")"; "Height adjustment +3 (1/8")"; "Self-adjusting drawer length tolerance". BL-LOCK p.30. High — REPO `shop-tolerance-sources.md` section 3
- Search summary only (conflicting): Blum's installation sheet "lists a minimum of about 480 mm (18-29/32") inside cabinet depth for the 533 mm (21") runner in a 533 mm cabinet, and 557 mm (21-15/16") for the 610 mm (24") cabinet" (first search); the second search said 557 mm is for the 21 in runner (rear bracket range 557 to 599 mm) and 480 mm belongs to the 18 in runner (563H4570B). The REPO's High-rated read of BL-563 p.15 gives 557 for 563H5330B, so the 480-for-21 in reading is rejected; the 480/18 in reading is not contradicted. Sources: https://downloads.cabinetparts.com/auto/blumtandemblumotion563hgeneral.pdf and https://cdn.shopify.com/s/files/1/0709/8495/8225/files/Blum-Tandem-Plus-563H-Specs.pdf (neither opened)
- Search summary only: for face-frame installs "minimum is runner length plus setback plus 6 mm (1/4")" and "maximum with the rear bracket is runner length plus setback plus 48 mm (1-7/8")"; "For 563. series runners rear brackets and sockets cannot be used". Source: Blum 563H installation sheet, https://xcart.wurthlac.com/skin/common_files/files/specs/B563H2290B_Installation%20Instruction.pdf (not opened; face-frame formula, not the frameless table)
- Search summary only: dynamic load 90 lb for the 21 in 563H — https://www.woodworkerexpress.com/answers/5819375/What-is-the-dynamic-load-capacity-of-the-21-Blum-563H-drawer-slide ; also in the REPO `appliance-pullout-runner-sources.md` line 36 as "search summary only". A second summary says the 2021 catalogue states "100/75 lb static/dynamic ... Per ANSI/BHMA A156.9 Grade 1 standards on a 21" length drawer box" (https://xcart.wurthlac.com/skin/common_files/files/specs/Blum_Tandem_plus_Blumotion_Catalog_2021.pdf). The two dynamic figures (90 and 75 lb) disagree; unresolved.
- Search summary only: a 150 lb static / 135 lb dynamic rating belongs to the older TANDEM plus BLUMOTION 569 series, "retired ... replaced by MOVENTO 769"; no current 563H variant at 150 lb was confirmed. Not opened — https://downloads.cabinetparts.com/auto/blumtandemplusblumotionnew.pdf
- Search summary only: Blum's drawer table pairs a 610 (24") dimension with 563H5330B; 563H6100B was not found in any result.

### Inferences
- A 26 in deep box (about 25.5 in inside with the box depth and any back) is deeper than the 21 in runner needs (557 mm = 21.93 in minimum). The 563H has no rear bracket per the install sheet summary, so the runner's front-row 37 mm / 32 mm screws plus rear screws at the table's A/B positions must be used; how Blum's table treats an inside depth far above the printed maximum is not known (not read). Check the "Screw locations for frameless cabinets" maximum in the plugin's `RUNNERS` data before building a 26 in box with 21 in runners.
- If the 563H5330B maximum inside depth is below the box's inside depth, a 24 in runner (563H6100B) or a rear spacer/false back may be required. Not answerable here.
- Drawer width: inside width = opening width minus 42 mm, and Blum's drawer side maximum is 16 mm, so drawer sides must be thinner than the 0.752 in (19.1 mm) carcass sheet (the repo's deduction table is in `dado-vs-dowel-sources.md` section 2). Pantry loads: 100 lb static on 563H against canned goods; no source gave a width-versus-load limit.

### Gaps
- Printed maximum inside cabinet depth for the 563H5330B in frameless cabinets, and whether Blum allows a deeper box without a rear bracket: not read this session.
- 563H6100B (24 in) existence, minimum depth and rating: not found.
- 563H width limit versus rating: not found.
- Drawer heights suited to pantry goods: not found in a maker document.

## 7. Doors on the upper section: number of CLIP top 110 degree hinges

### Takeaway
Blum's planning page (ea.blum.com), recorded in the repo, says 2 hinges for 4-6 kg, 3 hinges for 6-12 kg, valid to 600 mm wide, one extra hinge for widths up to 650 mm. The chart of hinges by door height and weight, and Blum's top/bottom hinge spacing, were NOT obtained, so the counts for 34 in, 21 in and 55 in doors cannot be quoted from the table.

### Cited Findings
- "2 hinges are optimal for door weights of 4-6 kg" and "3 hinges are optimal for door weights of 6-12 kg". Blum, "CLIP top BLUMOTION Number of hinges". Medium (planning page, extracted) — REPO `design-tips-sources.md` (BLUM-HNG); https://ea.blum.com/en/number-of-hinges/ (same figures appear in a search summary this session)
- "The values mentioned above are valid for door widths of up to 600 mm." and "If doors with a width of up to 650 mm are installed, you will have to use an additional hinge." Same page. Medium — REPO `design-tips-sources.md`
- "For high and narrow doors, for example, it may be wise to use three hinges for extra stability". Same page. Medium — REPO `design-tips-sources.md`
- Search summary only: Blum catalogues say the hinge count "depends on front weight and front height", wider spacing between hinges gives better stability, and the load/height data "relates to front widths FB of 600 mm"; the table values were not in the summary. Not opened — https://publications.blum.com/2024/catalogue/id/123/ , https://publications.blum.com/2022/catalogue/da/117/
- AWS-10 p.291, "Hinge Selection Guide": "Follow hinge manufacturers' recommendations on number and spacing of hinges." High — REPO `design-tips-sources.md`
- Search summary only: CLIP top test door "23-5/8" height, 23-5/8" width, 3/4" thickness", weight 14.3 lb (cycle test) and 18.5 lb (load test). Not opened — https://s3.amazonaws.com/s3-absupply-net/pdf/blum_hinge_catalog.pdf and https://www.blum.com/us/en/products/hingesystems/clip-top/programme/
- Search summary only: an angle restriction clip limits CLIP top 110 degree hinges to 86 degrees. Not opened — https://cabinotch.us/media/wysiwyg/FAQ/BlumHingeSpecifications.pdf
- Door-maker warp/height limits for slab doors: no Conestoga, Barker or Decore figure was found. Search summaries said Conestoga's warranty covers "defects in material and workmanship for a period of one year from the date of shipment" with no warp or size figure (https://www.conestogawood.com/ , not opened), a retailer said glued-up slabs "over 8" wide or 24" high" are unreliable in humid-swing regions (Low), and unrelated door makers cap warp at 1/4 in on doors up to 3'0" x 7'0" with taller doors excluded (not Conestoga/Barker/Decore). Decore's wood warranty PDF https://decore.com/downloads/wood-warranty-2 was returned but not read.

### Inferences
- A 55 in single door on a 24 in wide cabinet is about 607 mm wide (24 in = 609.6 mm less reveals), which is above 600 mm and within 650 mm, so by the BLUM-HNG text it needs "an additional hinge" over the weight-based count. This is arithmetic on a cited rule; the actual count depends on the door's weight, which was not computed because no density for the laminated sheet is sourced.
- A 34 in or 21 in door pair on a 24 in cabinet is about 300 mm wide each, under 600 mm, so the weight-based rule applies. A 3/4 in plywood door of this size is probably below the 6 kg line only if the sheet is light; weigh a door before choosing 2 or 3.
- Because a 55 in door is tall and narrow, BLUM-HNG's "it may be wise to use three hinges" applies; a 55 in plywood door may be heavy enough for 3 or 4, so the Blum chart should be consulted.

### Gaps
- Blum's printed table of hinges by door height and weight, and the hinge distances from the top and bottom edges: not obtained.
- Maximum door height before warp is not warranted (Conestoga, Barker, Decore): not found.

## 8. Reveals and gaps for full overlay frameless (71B3550)

### Takeaway
No 71B3550-specific minimum gap table was read. Frameless makers' practice is a 1/8 in gap between fronts; search summaries give 1/16 in at the sides of a cabinet and 1/8 in between.

### Cited Findings
- Search summary only: Blum's 110 degree hinge placement sheet lists "Screw-on 71B3550" as a straight-arm soft-close hinge for frameless cabinets; no reveal table in the excerpt. Not opened — https://cdn.shopify.com/s/files/1/0709/8495/8225/files/Blum_110_Degree_Hinge_Placement.pdf
- Search summary only: Blum planning pages state "Hinge dimensions and gap calculation based on factory setting, mounting plate spacing 0 mm" (the 0 mm plate matches the owner's 173L8100). A distributor installation PDF's CLIP top 110 degree reveal table was said to give, for a 3/4 in door, "a minimum reveal of about 0.9-1.0 mm" with factory door gap 1.5 mm; the summary itself says this may not be the 71B3550. Not opened — https://cabinotch.us/media/wysiwyg/FAQ/BlumHingeSpecifications.pdf (Low-Medium)
- Search summary only: Canyon Creek frameless: "1/8" gap between" doors and drawer fronts, with "1/16" reveal on either side and 1/8" at the top and bottom of the cabinet. Not opened — https://www.canyoncreek.com/?p=80226 (maker page, Medium)
- Search summary only: one frameless line uses "3/32" vertical reveals and 1/8" horizontal". Source not identified.
- REPO: Blum's "Minimum gap F" table for CLIP top hinges depends on front thickness FD and drilling distance TB; the blind-corner page example gave 0.2 mm at TB 3, FD 16 (page 95 of the 2022 catalogue; a different hinge) — `corner-suite-sources.md` line 31. Not the 71B3550.
- REPO: an open 71B3550 stands 21.5 mm into the opening and its cup 3.2 mm off the door (CLIP top brochure pp.20-21, drawing) — `pullout-pantry-sources.md` lines 9-12.

### Inferences
- A 3 mm (1/8 in) gap between doors and between stacked drawer fronts is within what the maker pages above describe; a thinner side reveal is feasible per the distributor summary, but not confirmed for 71B3550.
- The Blum minimum-reveal table must be read (by thickness and TB distance) before reducing any gap below 1/8 in.

### Gaps
- Blum's printed minimum gap for the 71B3550 at the hinge side by door thickness (0.75 in): not obtained.
- A maker's statement on the 3 mm gap between stacked fronts that is a quote of a read document: not obtained (Canyon Creek is a search summary).

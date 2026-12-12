# Tall pantry: LED strip lighting, and the Shapeoko 5 Pro 4x4's real work area

Researched 2026-12-12 for the owner's sink base and stacked pantries. Page fetching was down that day, so unless a row says otherwise a figure here was seen only in a search summary: re-read the linked document before the app, or a saw, cuts from it. The summary of all six files is [sink-fit-and-stacked-pantries-2026-12-12.md](sink-fit-and-stacked-pantries-2026-12-12.md).

Researched 2026-12-12. **Access limit that shapes every confidence mark below:** in this session only `carbide3d.com` (and its CDN images) could be opened. Every other host (Häfele, Richelieu, Tresco/cabinetparts.com, Task Lighting, Kichler, Superbrightleds, Wired4Signs, ECM, IAEI, community.carbide3d.com, shop.carbide3d.com, guides.carbide3d.com, matterhackers, archive.org) failed with "getaddrinfo ENOTFOUND" or a fetch block. So only Carbide's own pages are High. Everything else is a **web-search summary only** (the search tool's paraphrase of a page, not text I read), which is marked "search summary only" and counts as Medium at best; forum content is Low. Nothing below was filled in from memory.

Already in the repo and NOT repeated: `docs/research/led-lighting-sources.md` (Class 2 limits 5 A / 100 VA, wire gauge and 3% drop, CL2 cable, driver kept reachable, 12 mm strip needs a 12 mm channel, no groove size found) and `docs/research/shapeoko5-roadmap-sources.md` (4 x 4 work area "about 48.7 x 48.7 in" from Easel only; Create Pro has tiling; Carbide's spec table did not render).

---

## B1. Cutting area, footprint, and whether a 48 x 48 in sheet and the bit reach the edge

### Takeaway
Carbide's own spec page prints no numbers in text (labels only); the 48.7 x 48.7 in travel exists only in retailer listings and the Easel machine page. Carbide's own 4x4 dimension drawings (read off the images) give the overall footprint as 62 in x 65 in x 28.75 in, not the 60 x 59 x 21 in retailers print. Nothing from Carbide says a bit can cut to the 48 in sheet edge on both axes; the published 48.7 in is machine travel, which leaves only about 0.7 in of total slack on a 48 in sheet.

### Cited Findings
- Carbide's specs page for the 4x4 has the row labels "Machine Travel: (X) x (Y)" and "Machine Footprint: (X) x (Y) x (Z)" with **no values in the page text**; the dimensions are in three drawing images under "Table Dimensions". Confidence High (that the page is blank in text) — [Shapeoko 5 Pro specs](https://carbide3d.com/shapeoko/shapeoko5pro-specs/), section "Table Dimensions", read 2026-12-12.
- **Read off Carbide's own 4x4 drawings (numbers are drawing labels, High, read off an image):** top view overall "62" / 1575 mm" wide (X) by "65" / 1651 mm" deep (Y), with a "5.25" / 133 mm" dimension from the end of the table to the outer edge at the front-right corner. Front view: "28.75" / 730 mm" tall by "62" / 1575 mm". Side view: "28.75" / 730 mm" tall by "65" / 1651 mm". — [4x4 top view](https://carbide3d.com/assets/images/specs/4x4-top.jpg), [4x4 front view](https://carbide3d.com/assets/images/specs2/4x4-front.jpg), [4x4 side view](https://carbide3d.com/assets/images/specs2/4x4-side.jpg) (the images the specs page links under "Table Dimensions"). The drawings do not say whether the 62 x 65 in includes the table's outer slats or a clearance box; they show no work-area dimension.
- Retailer listings print travel and a different footprint: "Machine Travel: 48.7 (X) x 48.7 inch (Y)" (RobotShop) and footprint "60 x 59 x 21 inch" (RobotShop, MatterHackers "4'x4' - 60" x 59" x 21""); a UK RobotShop listing gives Z 23.25 in. Medium, **search summary only** — search "Shapeoko 5 Pro 4x4 machine travel footprint specs" results: [RobotShop](https://www.robotshop.com/products/carbide-3d-shapeoko-5-pro-4x4-cnc-router), [MatterHackers](https://www.matterhackers.com/store/l/carbide-3d-shapeoko-5-pro-cnc-router). These disagree with Carbide's own drawing (62 x 65 in); prefer Carbide's drawing for floor space.
- Easel's machine page: 4x4 "48.7 x 48.7 in" with "6.1 in of Z travel (5.51 in with the Sweepy Pro dust boot)". Medium, search summary only — [Easel machine page](https://easel.com/partners/machines/carbide3d-shapeoko-5-pro). MatterHackers listing: "48.7" x 48.7" (1237 mm x 1237 mm)" and "4" clearance under the gantry". Medium, search summary only.
- Carbide's launch post (read): "Shapeoko 5 Pro 4x4 - 48" x 48"" (name only, no separate cutting area); "Z-travel on all machines is now 6" (155mm) and clearance under the gantry is 4"." High — [Introducing Shapeoko 5 Pro](https://carbide3d.com/blog/introducing-shapeoko-5-pro/).
- Same post: an optional gantry shift "allows you to move the gantry forward by 3.2"" so a user can overhang the table for edge work. High (as quoted by the fetch) — same URL. A MatterHackers listing says "3.15″ gantry shift provides additional clearance for edge cutting". Medium, search summary only.
- Carbide's own FAQ text raises the question "Does that mean the total travel is four feet?" about "4x4" naming; the search summary did not return Carbide's answer. Medium, search summary only — shop page [Shapeoko 5.1 Pro](https://shop.carbide3d.com/products/shapeoko5) (could not be opened here).
- Carbide community, user posts: Carbide Motion limits jog to the configured travel but "when executing gcode there is no limit or safety"; one 4x4 owner kept the bit centre "3/4" inside the surface" when resurfacing "thus keeping the gantry within the travel limits"; a user said the 4x4 reaches the very front edge only by moving the gantry to the forward holes (~3.2 in), and then an equal area cannot be cut at the back. Low (forum), search summary only — [Shapeoko 5 Cutting Area](https://community.carbide3d.com/t/shapeoko-5-cutting-area/66493), [search: Y- not enough travel?](https://community.carbide3d.com/t/y-not-enough-travel/86211). A staff post (William Adams, Carbide 3D) was reported to say the user "ran out of travel" and to mention the 3.2 in gantry shift (Medium, search summary only; staff role).
- Dimension labelling: **no Carbide statement was found** on whether 48.7 in is the bit-centre travel or the area the cutter edge can reach, nor on a safe margin from the Y-rails at the extremes.

### Inferences
- A 48 in sheet is inside 48.7 in travel in each axis (0.7 in total slack, about 0.35 in a side if centred), but that slack is smaller than the shop's own 1/2 in edge margin plus an out-of-square sheet. A full-width cut to the edge of a 48 in sheet on both axes is not documented by Carbide; treat a part nest as fitting inside the sheet minus the shop's margin, not at the sheet edge.
- Travel is normally the tool-centre range, so a bit could in principle cut beyond the 48.7 in by its radius, but Carbide does not print that; do not rely on it. Labelled inference.
- Floor space: plan 62 x 65 in (Carbide's drawing), not 60 x 59 in.

### Gaps
- Carbide's own printed X/Y travel and footprint text: the spec page prints blanks; no readable Carbide document with the 48.7 figure was found (the manual/guides site and community were unreachable).
- Carbide's answer to the "total travel" FAQ and any edge-clearance statement.

---

## B2. Tiling, pass-through, and a full-height (about 89 in) side with shelf-pin holes

### Takeaway
Carbide's own pages say the 5 Pro is open front to back and that the Hybrid Table lets a 4 x 8 ft sheet slide through the 4x4. Carbide Create's toolpath tiling is a Pro-only feature, indexes on the Y axis only, and Carbide staff said it gave no help aligning the tiles. Registration pins or a reference hole are the community practice. Carbide documents no accuracy figure for tiled jobs.

### Cited Findings
- "All of the machines are open from front to back so you can index larger projects through the machine in multiple cutting [passes]" and "That means our 4x4 CNC router will let you use a full 4x8 sheet of plywood." High — [Shapeoko is the most capable CNC router](https://carbide3d.com/shapeoko/capable/) (read).
- "The new Hybrid Table is pass-through capable, so you can slide a 4x8' sheet of plywood through the machine on either the 4x2' or the 4x4' sizes." High — [Introducing Shapeoko 5 Pro](https://carbide3d.com/blog/introducing-shapeoko-5-pro/) (read). A shop page was reported to say it is "designed to be open from front to back, allowing full 4x8 plywood sheets to pass through the machine without the need for cutting them down beforehand". Medium, search summary only — [Shapeoko 5.1 Pro shop page](https://shop.carbide3d.com/products/shapeoko5).
- Core vs Pro: toolpath tiling is Pro only (already in the repo notes from Carbide's page) — [Core vs Pro](https://carbide3d.com/carbidecreate/core-vs-pro/).
- Carbide's tutorial hub and Carbide Create manual search found **no official tiling documentation**; the Carbide hub page (read) lists Carbide Create guides but "Tiling: Not mentioned". High for "not on the hub page" — [Carbide hub](https://carbide3d.com/hub/). The manual PDF [carbide-create-v5.pdf](https://my.carbide3d.com/pdf/carbide-create-v5.pdf) could not be opened (host unreachable); search excerpts did not cover tiling.
- Community thread "Toolpath Tiling in Carbide Create Pro" (staff announcement of the beta, build 752): tiling is enabled on the Toolpath pane; staff said indexing is supported "only on the Y axis" because they cannot think of a commercial machine that would need X indexing; tile size is set manually (CC shows the tile and the overlap); toolpaths in the overlap are cut again for the next tile. A user asked whether the software helps with perfect alignment; the reply was "Correct." [it does not], "this is something we can work on if the feature gets a lot of use". Staff also said that if you can accurately index your stock you "should be able to get a fairly clean cut". Medium (staff posts, as summarised by search), search summary only — [Toolpath Tiling in Carbide Create Pro](https://community.carbide3d.com/t/toolpath-tiling-in-carbide-create-pro/59334).
- Users' registration practice (Low, forum, search summary only): physical pins in holes cut by the first pass are "the only way I've really come 'close enough'"; place the second pin exactly "Tile Height" from the first; a cabinet maker drills a reference hole in the overlap and starts the next tile by plunging into it, re-zeroing on the hole if the bit misses; a user suggested a Y tolerance "of .015 [0.4mm] or less" (a user's proposal, not a Carbide spec). Sources: [Tiling w/index pins](https://community.carbide3d.com/t/tiling-w-index-pins/69229), [Tiling - Index pin location](https://community.carbide3d.com/t/tiling-index-pin-location/66704), [Noob Tiling Question](https://community.carbide3d.com/t/noob-tiling-question/92471), [first tiling project advice](https://community.carbide3d.com/t/first-tiling-project-advice/101462).
- Closest to this job (Low, forum, search summary only): one user tiling a 4 x 8 x 3/4 in melamine sheet drilled shelf-pin holes first and then hit an out-of-bounds error on Y partway through; a cabinet maker reported cutting 8 ft sides with dados, shelf-pin holes and back rabbets by tiling in VCarve. Another reported a tiled cut coming out shorter than designed and only three of several tabs used. — [Noob Tiling Question](https://community.carbide3d.com/t/noob-tiling-question/92471), [Notes on using Vectric Desktop doing tiling](https://community.carbide3d.com/t/notes-on-using-vectric-desktop-doing-tiling/38556), [Problem with Toolpath Tiling](https://community.carbide3d.com/t/problem-with-toolpath-tiling/63127).
- The wording "Carbide Motion takes G-code from other programs" is in the repo notes, so a CAM that writes tiled G-code could still be run.

### Inferences
- An 89 in side exceeds the 48.7 in Y travel, so it can be cut only by indexing in Y: two (or more) tiles with an overlap, which fits Carbide's Y-only indexing and the open front/back. The alignment between tiles rests on the shop's own pins or reference holes; Carbide documents no accuracy figure. A shelf-pin hole pattern that crosses the tile seam inherits the tile-to-tile error, so the sensible design is to keep one hole row's spacing within a single tile or to cut the holes from a single registration reference (inference).
- A track saw plus a drilling jig for the shelf-pin holes on the long panels avoids tile error entirely; this is an option, not a Carbide statement.

### Gaps
- Carbide's own tiling documentation (limits, edition numbers, accuracy cautions): none found; community.carbide3d.com and guides.carbide3d.com could not be opened, so every forum quote is search summary only and unverified against the page text.
- Any Carbide statement of tiling accuracy or recommended registration: none found beyond forum practice.

---

## A1. Where the strip goes in a shelved pantry

### Takeaway
No maker guide found gives setbacks for vertical strips in a pantry. The best match is a vertical strip recessed into a side (or partition) near the front so shelves stay adjustable; a lighting-design document is reported to prefer integrated vertical placement for frameless cabinets, since overhead light rarely reaches the back. Treat all of this as Low/Medium: it is search-summary only, not a maker's setback.

### Cited Findings
- California Closets describes "a vertical strip recessed into the closet's partition" giving "a soft glow of vertical light while allowing the shelves to remain adjustable". Medium, search summary only — [California Closets lighting](https://californiaclosets.com/lighting).
- A lighting design document (an issuu PDF, title not read) was reported as saying overhead light rarely reaches the back of a cabinet and that fully integrated vertical placement is preferred for frameless cabinets. Low, search summary only — [issuu document](https://issuu.com/docs/524823e69619891c3f2856e6abb5e948).
- Alternatives reported: a strip around the inside of the door frame (DIY retailer project) and a strip on each shelf (needs more wiring). Low, search summary only — [Home Depot pantry project](https://www.homedepot.com/p/332644908), [Livingetc, where to put LED lighting in kitchen cabinets](https://www.livingetc.com/us/advice/where-to-put-led-lighting-in-kitchen-cabinets).
- Searches for Häfele, Hettich, Richelieu, Tresco, Task Lighting, Diode LED, Kichler or WAC placement and setback guidance for vertical pantry strips returned none.

### Inferences
- With adjustable shelves on pins, a strip on the shelf undersides moves with each shelf and needs a flexible lead; a fixed vertical strip in the side near the front avoids that. Labelled inference, no maker support.

### Gaps
- Maker-printed setback from the front edge for a vertical recessed strip: not found.

---

## A2. Recessed channel and groove sizes (CNC routing in a 3/4 in panel)

### Takeaway
Makers' printed routing sizes found (all search summary only) are 18 mm wide x 11 mm deep for Häfele Loox5 recess profile 1191, 18 x 6.5 mm for the Loox5 2193, 9 x 11 mm for Richelieu Apex, and 19 mm wide for a Richelieu 3/4 in profile. In 3/4 in (19.05 mm) stock these leave about 8 mm behind an 11 mm groove and about 3 mm behind a 15.88 mm one. Heat claims for aluminium channels are vendor marketing; no strip maker's datasheet requiring a channel was found.

### Cited Findings
- Häfele Loox5 **1191** (recess mounted, milky cover): "routing width 18 mm", "routing depth 11 mm". Medium, search summary only — [Häfele UK, Loox5 1191](https://www.hafele.co.uk/en/product/aluminium-profile-for-loox5-led-flexible-strip-lights-loox5-1191/P-00863792/). **1193** (angled, flush): depth 14 mm, for recess in a "minimum 16 mm board thickness". Medium, search summary only — [Häfele UK, Loox5 1193](https://www.hafele.co.uk/en/product/aluminium-profile-for-loox5-led-flexible-strip-lights-loox5-1193/P-00863788/). **2193** (angled): internal width 13.6 mm, "routing width 18 mm", "routing depth 6.50 mm"; LED points always visible. Medium, search summary only — [Häfele UK, Loox5 2193](https://www.hafele.co.uk/en/product/aluminium-profile-angled-for-loox5-led-flexible-strip-lights-loox5-2193/P-00863779/).
- Häfele **2191 and 2192** are **surface-mount/protruding** profiles (16 mm internal width, 18 mm diffuser width; 2191 clips no more than 500 mm apart, clips ordered separately), so they have no recess groove. Medium, search summary only — [Loox5 2191](https://www.hafele.co.uk/en/product/aluminium-profile-for-flexible-strip-lights-loox5-2191/P-00863770/), [Loox5 2192](https://www.hafele.co.uk/en/product/aluminium-profiles-for-led-flexible-strip-lights-loox5-2192/P-00863778/). A price-list page conflicts on 2191's height (9.5 mm vs 13 mm) with "dimensional data not binding".
- Häfele Loox5 **Flex** strip: "push fit into 6.5 x 6 mm groove". Medium, search summary only — [Häfele UK, Loox5C Flex](https://www.hafele.co.uk/en/product/loox5c-flex-led1350-24v-9.6w-3k-558mm/83301241/).
- Richelieu **Apex recessed (SKU 3055379)**: "designed for recessed installation in a blind groove or through a milled groove that is 9 mm wide and 11 mm deep". Richelieu **3/4 in** profile: "to be installed in a 19 mm (3/4-inch) groove". Richelieu **5/8 in recessed**: "recessed depth 5/8 in (15.88 mm)", overall width 26.65 mm, height 11.5 mm. Medium, search summary only — [Richelieu Apex](https://www.richelieu.com/ca/en/category/lighting-hardware-and-accessories/led-profiles/apex-recessed-profile/1208358/sku-3055379), [Richelieu 5/8 in](https://www.richelieu.com/us/en/category/lighting-hardware-and-accessories/led-profiles/aluminum-profile-5-8-recessed/1192827/sku-30145350?unit=m).
- Superlighting MS-7.8x9A: 9 mm height, 7.6 mm body; the listing tells you to measure the body and not cut to the 12.4 mm flange width. Medium, search summary only — [Superlighting product spec](https://www.superlightingled.com/product_spec.php?products_id=7370).
- Heat: LEDCO says a well-conducting aluminium profile can extend a 10 W/m strip's lifespan "by 30-50%" over an insulating surface; the source calls it a vendor estimate. Medium (vendor, not a test), search summary only — [LEDCO](https://ledco.ca/en/category/why-choose-aluminum-profiles-for-your-led-strips). Several channel vendors say plastic channels "are not recommended for high-output LED strips" ([Wired4Signs aluminium vs plastic](https://www.wired4signsusa.com/blogs/led-projects-blog/aluminum-vs-plastic-led-channels), search summary only). The search found **no strip maker's datasheet** stating a channel is required.
- Not found: Klus MICRO-K and PDS-O groove dimensions, Diode LED CHROMAPATH recessed dimensions, and any maker caution on groove depth in 3/4 in material. (The repo notes already say Klus MICRO-NK is a 10 mm-wide strip channel.)

### Inferences
- Panel left behind a groove in 3/4 in (19.05 mm, arithmetic): 19.05 - 11 = 8.05 mm; 19.05 - 6.5 = 12.55 mm; 19.05 - 15.88 = 3.17 mm. Laminated or real-thickness plywood may be thinner than nominal; measure. An 8 mm web behind an 11 mm groove is thin where shelf-pin holes (5 mm holes, about 12 mm deep in common practice) also go in the same side: keep the groove clear of the pin column and check, since no maker was found that cautions on this. Marked inference; the 5 mm hole size is not sourced here.
- The numbers differ between makers, so the groove must be sized to the channel actually bought (measure the body), as the Superlighting listing also says.

### Gaps
- Klus, Diode LED, Hettich, Tresco/Task Lighting printed groove sizes; the Häfele installation sheet itself (listing pages were search summaries; the Häfele catalogue PDF https://files.hafele.co.uk/CatalogFiles/www/25L1-56.pdf could not be downloaded here).

---

## A3. Door-activated switching

### Takeaway
Häfele Loox IR door sensors are listed (retailers, search summary only) with a 12 mm drill hole, 12/24 V, about 0.30 W and a 0-100 mm sensing range. Task Lighting's T-DSS-30W-IR is a face-mount IR door switch; Tresco has a wired double door sensor listed with a 5/16 in hole and 7 in range. All hole sizes and ranges are retailer data; no maker sheet was opened.

### Cited Findings
- Häfele Loox LED door sensor switch (soft on/off): "drill hole 12 mm", "sensor range 0-100 mm", "12V & 24V", "about 0.30 W". The adjustable model **833.89.334** (door sensor or touch-free dimmer): "sensor range 0-75 mm". Mechanical door switch **833.89.059**: 12 mm or 13 mm hole depending on the listing, 12/24 V, "350 mA / 700 mA" rating. Medium, search summary only — [hwt-pro](https://www.hwt-pro.com/en/lighting/switches-dimmers/646/haefele-loox-led-door-sensor-switch-gentle-on-and-off-for-all-lights-in-system-12-v-24), [Hardware Hut, 833.89.059](https://hardwarehut.com/products/hafele-loox-led-door-contact-switch-each-black-833-89-059), [DK Hardware, 833.89.334](https://dkhardware.com/hafele-83389334-sensor-switch-hfele-loox-adjustable-modular-design-switching-function-on-off-soft-touchless-or-d-product-8094345.html), [Häfele 833.89.059 manual](https://electrical4less.co.uk/wp-content/uploads/2023/04/83389059-Instruction-Manual.pdf) (could not be opened).
- Task Lighting **T-DSS-30W-IR** (IR door/drawer switch): "1-1/2" detection area", body "3/8" x 1" x 1-1/4"", 12-24 V DC, mount "on the face frame of cabinet, facing outward", place it "as close to the light source as possible" and not exposed to light when meant to be inactive; no hole diameter given. Medium, search summary only — [cabinetparts.com T-DSS-30W-IR](https://www.cabinetparts.com/p/task-lighting-lighting-for-cabinets-and-furniture-led-cabinet-lighting-HRTDSS30WIR-p68662), manual at [lightbulbs.com PDF](https://www.lightbulbs.com/catalog/product_pdfs/task%20lighting/tzuzubhfm8fhqn1j50ii.pdf) (could not be opened).
- Tresco **PowerSync wired double door sensor** (12/24 V, recess or surface): "recessed diameter 5/16"", "sensor range 7"", door open = light on. Tresco round single door sensor (discontinued): 1/2 in (13 mm), range 1/16-2 in (2-50 mm). Tresco **FREEDiM** wireless door sensor: magnet-activated, 3 V CR2025 battery. Medium, search summary only — [PowerSync double](https://www.cabinetparts.com/p/tresco-revashelf-lighting-for-cabinets-and-furniture-led-cabinet-lighting-TRSLPSCTLDS2NI1-p142556), [round single](https://www.cabinetparts.com/p/tresco-revashelf-lighting-for-cabinets-and-furniture-led-cabinet-lighting-TRLRSDSNI1-p119702), [FREEDiM](https://build.com/tresco-l-wlds-1/s1769926).

### Inferences
- "Double door" in the Tresco name suggests one sensor for a pair of doors, but the listing text found does not say how it senses two doors; unconfirmed.
- Hole sizes (12 mm, 5/16 in, 13 mm) are retailer figures; confirm against the sheet in the box before routing.

### Gaps
- Wiring diagrams, one-sensor-for-two-doors behaviour, and the maker's sheets themselves.

---

## A4. Power and code

### Takeaway
What was found is secondary: the 30 V ac / 60 V dc limit (15 V ac / 30 V dc where wet contact is likely), the requirement for listed Class 2 or an assembled listed system under 411.4, and a trade Q&A saying CL2/CL3 cable can be concealed in a wall only when the power supply is listed Class 2 or 3. The code text was not read; driver accessibility text was not found.

### Cited Findings
- 2023-era text as reported: operating voltage of low-voltage lighting systems "shall not exceed 30 volts ac or 60 volts dc"; if wet contact is likely, "15 volts ac or 30 volts dc". Under 2014 numbering (411.3/411.4): Class 2 power sources and lighting equipment connected to them "shall be listed"; 411.4(B) allows a system assembled from listed parts (low-voltage luminaires, a low-voltage luminaire power supply, a Class 2 power supply, fittings). Medium, search summary only — [ECM, Code rules for low-voltage lighting](https://www.ecmweb.com/content/article/20887089/code-rules-for-low-voltage-lighting), [IAEI, Low voltage lighting systems operating at 30 volts or less](https://iaeimagazine.org/2004/november2004/low-voltage-lighting-systems-operating-at-30-volts-or-less/); numbering differs by edition.
- IAEI Q&A (as summarised): power-limited Article 725 cable can serve low-voltage lighting when a listed Class 2 or 3 power supply feeds it; "most lighting power supplies are not Class 2 or 3", in which case Chapter 3 wiring methods apply. A Mike Holt forum post paraphrases 411.4(A) as allowing CL2 wiring in a wall cavity in a raceway or under 725.52. Medium (IAEI), Low (forum), search summary only — [IAEI Signaling systems](https://iaeimagazine.org/features/signaling-systems/), [Mike Holt forum](https://forums.mikeholt.com/threads/class-2-power-limited-circuit.27337/latest).
- UL 2108 covers low-voltage lighting systems (a white paper, not read) — [Low Voltage White Paper](https://cleanlife.gitbook.io/low-voltage-white-paper/1jEInMDfuMgKVVOpgGvw/applicable-codes). The IAEI item found on UL 2108 dates from 2000 and is historical. UL 8750: nothing found.
- Superbrightleds has a Class 2 / UL / NEC strip power supply guide that was returned but not opened — [What is Class 2](https://www.superbrightleds.com/blog/what-is-class-2-a-guide-to-ul-nec-power-supplies-strip-lights.html).
- Already covered in the repo (do not restate): 5 A/100 VA Class 2 limits, wire gauge, drop, CL2 cable types, keeping the driver reachable, not on a small-appliance receptacle circuit.

### Inferences
- For a DIY cabinet job the safe reading is: listed Class 2 driver, listed strips, CL2/CL3 where cable leaves the cabinet, and ask the local inspector, since the sources found disagree on which wiring chapter applies.

### Gaps
- NEC 411, 725 and UL 2108/8750 text: not read. Driver-accessibility provision: not found. Maker voltage-drop run lengths for a named strip: not searched beyond the repo notes.

---

## A5. Carrying wire between stacked boxes and to the driver

### Takeaway
Nothing was found. No search was made that returned a maker's guidance on grommets, plug-in leads or chases between stacked boxes.

### Cited Findings
- None. (The repo's led-lighting-sources.md already quotes Fine Homebuilding on a 1/2 in hole through a cabinet side and a mini-chase in a bottom panel.)

### Inferences
- A two-pin plug-in connection at each box joint would let a box come off; no maker source seen supports a specific part.

### Gaps
- Häfele Loox plug-in leads/connectors, Hettich, Richelieu routing guidance: not found (host unreachable).

---

## A6. Colour temperature, CRI, lumens per foot

### Takeaway
No maker printed a pantry recommendation. Product data seen: Häfele tape light 2700 K, Kichler 2700-3000 K at CRI 93, and a vendor range of 175-525 lm/ft for under-cabinet work.

### Cited Findings
- A Häfele-branded tape light is listed at "2700K Warm White ... ideal for cabinet interior and ambient lighting"; Häfele lists "Luminous Flux per Meter: 440 lm" (arithmetic: 440 / 3.281 = about 134 lm/ft). Medium, search summary only — [Häfele HAF83374336 via cabinetparts](https://www.cabinetparts.com/p/hafele-lighting-for-cabinets-and-furniture-led-cabinet-lighting-HAF83374336-p134353).
- Kichler cabinet lights are offered at 3000 K (285 lm) and a 2700 K model of 177 lm at 93 CRI. Medium, search summary only — [Kichler 12 in, Rexel](https://rexelusa.com/p/968985/kichler/12-led-cabinet-light-3000k-285-lumen-120v-white/783927493352/4u30k12wht), [Kichler 8 in, Gexpro](https://www.gexpro.com/p/965017/kichler/8-led-cabinet-light-2700k-177-lumen-120v-white/783927493321/4u27k08wht).
- A vendor lists "175 to 525 lumens per foot" for under-cabinet and 100-350 for accent; "great lighting starts at a CRI of 90". Medium (vendor), search summary only — [Flexfire LEDs](https://flexfireleds.com/top-4-considerations-before-buying-flexible-led-strip-lights/).

### Inferences
- Not a maker recommendation for pantries; any 2700-3000 K, CRI 90+ choice is the shop's decision.

### Gaps
- A maker-printed pantry or cabinet-interior recommendation.

---

## Not read list (all objectives)
- https://carbide3d.com/shapeoko/shapeoko5pro-specs/ numbers in text: blank on the page (the drawings were read).
- https://shop.carbide3d.com/products/shapeoko5, https://community.carbide3d.com/ (all threads cited above), https://guides.carbide3d.com/, https://my.carbide3d.com/pdf/carbide-create-v5.pdf: host does not resolve here; search summary only.
- https://files.hafele.co.uk/CatalogFiles/www/25L1-56.pdf, Häfele UK/US/CA product pages, Häfele door-sensor manuals: not resolvable.
- https://www.richelieu.com/..., https://www.cabinetparts.com/..., https://www.lightbulbs.com/... (Task Lighting PDF), https://www.kichler.com/tips-guides/..., https://www.superbrightleds.com/..., https://www.wired4signsusa.com/..., https://www.ecmweb.com/..., https://iaeimagazine.org/..., matterhackers.com, web.archive.org: not resolvable or blocked.
- Tresco, Hettich, Diode LED, Klus, WAC guides: no search result gave a readable page.
- NFPA 70 (NEC) Articles 411, 725/722, UL 2108, UL 8750: the standards' text.

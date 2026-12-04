# Under-cabinet LED lighting: sources

What Room layout's **6 · Under-cabinet lights** (`plugins/room-layout/lights.js`) uses, each figure with where it came from. "Fetched" means the page itself was read; "snippet" means only a search result's text was seen. Researched 2026-11-30. This is planning, not electrical advice: the local code and the inspector or electrician have the final say.

## The strip: BTF-LIGHTING FCOB WS2814 RGBW (Amazon B0D1V3V9P8)

| | Value | Source |
|---|---|---|
| Model | FCOB-24V-896L-W-IP30-SPI | Amazon listing, item model number (snippet); [specpicks](https://www.specpicks.com/product/B0D1V3V9P8) (fetched) |
| Voltage | 24 V DC only | specpicks (fetched); [amazon.com.au](https://www.amazon.com.au/BTF-Lighting-Flexible-Density-Tracking-Projects/dp/B0D1V3V9P8) title "24V 896LED/m 16IC/m 12mm Wide" (snippet) |
| Colours | RGB and one white, 6000K; no warm white | specpicks: "RGB+Cool White 6000K" (fetched) |
| Width | 12 mm | specpicks: "Flexible 12mm COB strip" (fetched); amazon.com.au title |
| Cut interval | 62.5 mm, every 56 LEDs | specpicks: "cut marks every 2.5in (62.5mm)" (fetched); [BTF collection page](https://www.btf-lighting.com/collections/fcob-rgbw-ic-led-strips): "cuts every 56 LEDs (62.5mm)" (snippet) |
| Watts | **22 W/m used**. BTF: "DC24V-22W/m" (snippet). specpicks and amazon.com.au: 80 W for 5 m, 16 W/m. They disagree; the higher figure is used so no driver or wire is undersized. | |
| Reel | 16.4 ft (5 m); 3 m listings exist | specpicks "Item Length 16.4 feet" (fetched) |
| Comes with | No power supply, no controller | listing title "(No Adapter or Controller)" |
| One feed's run | **Not given by BTF.** Sawhorse uses **4 m**: 24 V COB strips are about 5 m on one feed ([Signlite](https://www.signliteled.com/24v-cob-led-strip-max-run-length/), fetched, for standard strips; [QuinLED](https://quinled.info/quinled-dig-cob-rgbw-896-160/), snippet: "5m is good with a single injection"), and a strip's own drop grows with its watts a metre (drop = r·i·L²/2 for a load spread along it), so at 22 W/m against about 14 W/m the run shortens by √(14/22): 5 × 0.80 = 4.0 m. Sawhorse's estimate, labelled so. | |
| Data line | WS2814: no extra circuit up to 2 m between points ([WS2814 datasheet](https://www.superlightingled.com/PDF/SPEC/WS2814-RGBW-Datasheet.pdf), as a vendor quotes it, snippet). BTF gives no figure. Over 2 m the plan says to add a signal amplifier or move the controller. | |

## Class 2 drivers

| | Value | Source |
|---|---|---|
| Up to 20 V | 5 A, and 5 × V watts: **25 W at 5 V, 60 W at 12 V** | [Sola/Hevi-Duty Class 2 note](https://hallaweb.jlab.org/tech/Detectors/public_html/hall_a/miscellaneous_info/sola_introNECclass2_rg.pdf) (fetched; NEC 2002): "5A for output voltages up to 20Vdc"; "100W (or 5 times Vout if the output voltage is in the range from 0 to 20Vdc)". [Globtek](https://www.globtek.com/en/technical-articles/limited-power-sources-lps-iec62368-1-vs-ul1310-for-ac-dc-power-supplies-and-adapters) (fetched): "limited to 5A when the open-circuit output voltage is <=20V" |
| Over 20 to 30 V | **100 VA** | Globtek: "cannot provide more than 100VA of continuous apparent power under any loading condition" (fetched); Sola; ECM (snippet) |
| Sizes sold | 12 V 60 W, 24 V 96 W (4 A) | Mean Well PLC/PLN-100 (snippet), Hatch LV96-24 (snippet) |
| Mean Well's own words | "its output current and power are under the limitation shown in UL 1310 Table 30.1" | [Mean Well FAQ](https://www.meanwell.com/qa.aspx?c=11) (fetched) |
| Load at most 80% of the rating | **Sawhorse's margin.** No driver maker's note giving 80% was found (Mean Well derates for heat and altitude). | |
| Two drivers never tied together | "Class 2 or Class 3 power sources shall not have the output connections paralleled or otherwise interconnected unless listed for such interconnection" (NEC 725.121(B)) | [ECM, NEC requirements for interconnected power sources](https://www.ecmweb.com/national-electrical-code/code-basics/article/55136607/nec-requirements-for-interconnected-power-sources) (snippet) |

So a lit length that draws more than one driver's 80% is cut into pieces wired apart (+, − and data), each on its own driver; an addressable strip gets a controller on each driver, so the data's ground does not join two drivers. Feeds inside one piece (for the strip's own copper) all come from that piece's driver.

The NEC table itself (Chapter 9, Table 11(B)) was not read from NFPA's text; the figures above are three secondary sources that agree.

## Wire

| | Value | Source |
|---|---|---|
| Most drop | 3% | [Wired4Signs](https://www.wired4signsusa.com/blogs/led-technical-blog/part-2-why-wire-size-matters-in-low-voltage-led-systems) (fetched): "You should never allow more than 3% voltage drop from your power supply to your LED load." Some charts allow 5% or 10% (LEDCO); 3% is the strictest found. |
| Copper, ohms per 1000 ft | Stranded at 75 °C, as NEC Chapter 9 Table 8 sizes it: 18: 7.97, 16: 5.01, 14: 3.15, 12: 1.98 | Worked from solid copper at 20 °C ([Wikipedia, American wire gauge](https://en.wikipedia.org/wiki/American_wire_gauge), fetched: 6.385, 4.016, 2.525, 1.588) × (1 + 0.00393 × 55) × 1.026 for stranding. Checks: Table 8's 12 AWG is 1.98 ([Mike Holt](https://www.mikeholt.com/instructor2/img/product/pdf/1220452413sample.pdf), snippet), stranded 14 AWG 3.14 ([d-central](https://d-central.tech/asic-wire-sizing-reference/), snippet). At 20 °C solid the 3% would pass wire that drops about 3.7% warm and stranded. |
| Method | drop = 2 × length × ohms per length × amps (both conductors) | Checks against Wired4Signs' table: 24 V 5 A 20 ft gives 14 AWG and 12 V 5 A 15 ft gives 12 AWG, as theirs; at 24 V 3 A 10 ft theirs says 16 where 18 is within 3% ("Always round up for safety"). |
| Cable in the wall | CL2-rated (CL2, CL2R, CL2P, or CL3 types) | [ECM, Class 2 remote-control and signaling](https://www.ecmweb.com/national-electrical-code/code-basics/article/21247070/remote-control-and-signaling-circuits-class-2) (fetched, pre-2023 numbering; the 2023 NEC moved these rules to Article 722) |
| Wire length | the path along the walls and up, × 1.1, plus 18 in at each end | 1.1 is Sawhorse's own. 18 in: This Old House, "leave at least 18 inches of wire exposed" (snippet) |
| Past a door, walkway or window | the shortest way round it: over its header (12 in above its head: a 2 x 12 header is 11-1/4 in deep) or under a window's rough sill (2 in), between the bottom plate (1-1/2 in) and the double top plate (3 in), round the room either way. A door whose header reaches the top plates has no way past it in the wall: run the wire through the ceiling or floor. | Sawhorse's own, from lumber sizes. Exact for this measure: Dijkstra on the grid of the openings' edges |
| A feed over a window | the wire comes out of the wall inside the upper, above the window's header, and down through a hole in the cabinet's bottom (Fine Homebuilding's "hole in the cabinet back") | Sawhorse's own route; said in the plan |
| Which end a piece is fed from | each separately wired piece from whichever of its ends has the shorter wire (a strip over a window cannot be fed from over the window's header) | Sawhorse's own |

## Where the power goes (the recommended layout)

1. **The driver stays reachable**: in a cabinet you can open (the sink base, or the cabinet nearest the switch), never buried in the wall. Boxes must stay accessible (NEC 314.29, secondary sources); no source said a driver may sit in a wall cavity. A Mike Holt forum electrician puts it "in a lower cabinet, often under the sink" (snippet).
2. **Feed it from a lighting circuit**, switched or always on, **not a countertop receptacle**: the 20 A small-appliance circuits "must not supply outlets for luminaires or appliances" (NEC 210.52(B)(2), [ECM](https://www.ecmweb.com/national-electrical-code/code-basics/article/20901808/receptacles-in-dwellings), fetched).
3. **The power supply is listed Class 2** (NEC 725.121(A), ECM fetched; 411.4(B)(2) "a Listed power supply", [IAEI](https://iaeimagazine.org/columns/ul-question-corner/ul-question-corner-low-voltage-led-luminaire-drivers/), fetched).
4. **Low voltage in the wall, kept apart from 120 V**: Class 2 cable is not run in a box or raceway with power conductors unless a barrier separates them (725.136, ECM fetched). Separate stud bays are the simple way.
5. **Out of the wall just under each upper, at its feed end**: [Fine Homebuilding](https://www.finehomebuilding.com/project-guides/wiring/retrofit-undercabinet-lights-in-frameless-cabinets) (fetched) brings power in through the cabinet and routes a mini-chase in the bottom panel; between cabinets, "Drill a 1/2-in. hole through the cabinet side." This Old House: the wire exits "slightly above the planned bottom edge of the cabinet" (snippet).
6. **Each lit length is its own feed**: a hood, a window, a step in the cabinets' bottoms or a corner breaks the strip, and the next length gets its own cable from the driver. A length over one driver's share is cut into pieces wired apart, each on its own driver (NEC 725.121(B)); a piece longer than one feed runs is fed again partway, from the same driver, with the + cut there.
7. **Addressable strips** (this one) need a controller on each driver, beside it, and a data wire with each piece's first feed (3 conductors there). Dimming and colour are the controller's, not a wall dimmer's: a wall switch may switch the driver, but the controller must have power to remember its settings.

Not resolved: the 2023 NEC's wording for the cable types (Article 722); whether an inspector treats a driver as a box (314.29); GFCI near the sink for strips (no source found).

## Channel

The strip is 12 mm wide: the channel must be **at least 12 mm inside**. A 10 mm channel (KLUS MICRO-NK: "Accommodates LED strips up to 10mm wide", [Superbrightleds](https://www.superbrightleds.com/micro-nk-extrusion), fetched) does not fit. LEDSpace ALU05 is 12.2 mm inside (snippet). No source gave a router groove size for a recessed channel: measure the channel you buy.

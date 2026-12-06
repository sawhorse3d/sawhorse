# Dado and groove clearance on CNC-cut cabinets: the sources

Researched 2026-12-06 for the fit report and the joint clearances (`docs/ASSEMBLY-GUIDE-PLAN.md`). Every row below comes from a page opened and read during that research. Search snippets were not used as sources.

**The short of it.** No maker's document and no standard with a clearance number was found. Everything found is from trade forums: shop owners saying what they use. They agree closely, and what they use is what Sawhorse already starts a cabinet with. So these are **starting values**, and the number to trust is the one the shop's own joint ladder gives (`9 · Test cuts` in the Cabinets panel).

**Confidence**
- **High**: a manufacturer document with the value printed in its text.
- **Medium**: a manufacturer drawing label, or a trade standard.
- **Low**: a distributor, retailer or forum.

"NOT FOUND" means it was looked for and no source was found.

**Documents**

| Key | Document | URL |
|---|---|---|
| WW-PLY | WOODWEB Knowledge Base, "Plywood Thicknesses and Dado Widths" (forum thread, May 14, 2006) | https://woodweb.com/knowledge_base/Plywood_Thicknesses_and_Dado_Widths.html |
| WW-INCON | WOODWEB Knowledge Base, "Consistent Dado Joints with Inconsistent Material" (March 27, 2008) | https://woodweb.com/knowledge_base/Consistent_Dado_Joints_with_Inconsistent_Material.html |
| WW-OPT | WOODWEB Knowledge Base, "Optimizing CNC Joinery for Assembly Productivity" (March 12, 2015) | https://woodweb.com/knowledge_base/Optimizing_CNC_Joinery_for_Assembly_Productivity.html |
| WW-BLIND | WOODWEB Knowledge Base, "Blind Dado Versus Confirmat Construction with a Nested-Base CNC Setup" (December 10, 2007) | https://woodweb.com/knowledge_base/Blind_Dado_Versus_Confirmat_Construction.html |
| TW-FACT | Thermwood forum (eCabinet Systems), "Factors affecting fit and depth clearances" (July 2013) | https://www.thermwood.com/forums/viewtopic.php?p=70811 |
| TW-THIN | Thermwood forum, "Thinner tenons or wider dados?" (November 2007) | https://www.thermwood.com/forums/viewtopic.php?p=37086 |
| TW-BACK | Thermwood forum, "Fit Clearances for backs" (June 2013) | https://www.thermwood.com/forums/viewtopic.php?p=70666 |
| TW-DADO | Thermwood forum, "Dado Fit and Depth Clearances" (July 2006), page 1 | https://www.thermwood.com/forums/viewtopic.php?p=15550 |
| MV-CLR | Microvellum Community, "Dado Clearance problem" (no date shown) | https://community.microvellum.com/portal/en/community/topic/dado-clearance-problem |
| BL-563-INST | Blum, Inc., "TANDEM plus BLUMOTION 563H/563. installation instructions", INST-TDM563H-563.01.13 (© 2013), 6 pages | https://xcart.wurthlac.com/skin/common_files/files/specs/B563H2290B_Installation%20Instruction.pdf (Blum's PDF hosted by a distributor) |

The Thermwood forum is the software maker's own board, but every number on it below was posted by a user, not by Thermwood staff. The staff posts read give no number.

## What the planner takes from these, and what it does not

| The planner | From |
|---|---|
| A new cabinet's **Fit**: the dado 0.015 in (0.4 mm in a metric document) wider than the sheet, half on each side | Unchanged. It sits inside what the shops report: 0.010 to 0.020 in (TW-THIN), ".015" for melamine (TW-FACT), 0.005 to 0.010 in for a hand-fitted dado (WW-PLY). **A starting value**: no maker's figure was found. |
| The Fit may be set from 0 to 1 mm (0.04 in) | Unchanged. The loosest a shop reported using is 0.030 in, 0.76 mm (TW-FACT), called "plenty of slop" by another; 1 mm is the planner's own ceiling. |
| A tongue stops 0.5 mm (0.020 in) short of its dado's floor | Unchanged. Shops report a depth clearance of 0.020 to 0.030 in (TW-FACT, WW-INCON). **A starting value.** |
| A back or drawer bottom keeps 1/32 in from its groove's floor | Unchanged, the planner's own. No source gives a number for the floor of a back's groove. |
| A back's groove is as much wider than the back as a dado is than a rail | Unchanged for now. One contributor makes a 1/4 in back's groove 1/32 in wider (WW-OPT); one shop found backs "fitting rather tight" in a full dado (TW-BACK). The plan's stage "Fit, by joint" gives the back its own number so a shop can loosen it alone. |
| The same number whatever the sheet's thickness | No source gives a clearance by thickness. They give one number and say what moves it: how much the sheet's thickness varies. |
| A limit for "too loose" | NOT FOUND. Not invented: the fit report flags a joint against the shop's own range once the shop has set one. |

## 1. How much wider than the part a dado is cut

| Item | Value | Unit | Source | Who and where | Conf. |
|---|---|---|---|---|---|
| Fit clearance, what it is | "Fit Clearance is the amount that the dado slot is larger than the nominal thickness of the component that fits into it." | – | TW-THIN | Joe Soto (a user), Nov 11, 2007 | Low |
| Fit clearance, the usual range | "In general, a 0.010” to 0.020” fit results in a joint that is both strong and easy to assemble." | in | TW-THIN | Joe Soto (a user), Nov 11, 2007 | Low |
| How it is applied in eCabinets | "Dado is widened on EACH side." (said to come from Thermwood's machine training; the trainer is not named) | – | TW-THIN | Steve Dyches (a user), Nov 28, 2007 | Low |
| Particle board and MDF of even thickness | "If the material is all of a consistent thickness then .015-.02 should work fine for particle board and mdf." | in | TW-FACT | Daniel Odom (a cabinet shop, a user), Jul 7, 2013 | Low |
| Melamine | "I usually just use .015 for melamine fit clearance" | in | TW-FACT | Daniel Odom, Jul 7, 2013 | Low |
| Why not 0.010 | "So for .01 to work everything would have to be set up dead on and you're machining perfectly flat material"; "in reality somethings always going to be a little off and you need a little room for glue too" | in | TW-FACT | Daniel Odom, Jul 7, 2013 | Low |
| Loose or tight | "when the material does vary then you'd want to err on the side of too much slop vs too tight."; "It's also easier to assemble somewhat loose joints as opposed to perfectly tight." | – | TW-FACT | Daniel Odom, Jul 7, 2013 | Low |
| A shop that cuts for others | 0.030 fit, 0.020 depth ("I reconfirmed that my Thermwood shop uses 0.020 for the depth clearance and 0.030 for the fit clearance."). The reply: ".03 fit clearance means plenty of slop in the joints. Should work fine though I usually go a bit tighter than that." | in | TW-FACT | Leon Rudan (a customer of that shop), Jul 8, 2013; Daniel Odom, same day | Low |
| Thermwood's videos, as a user recalls them | "the videos suggest it be 0.010"-0.018" and a depth clearance of 0.030"" (the videos were not seen) | in | TW-FACT | Leon Rudan, Jul 7, 2013 | Low (second hand) |
| A dado cut and fitted by hand | "I machine a dado anywhere from .005" to .010" wider that the part thickness." | in | WW-PLY | contributor B | Low |
| The same, on a table saw | "Get the exact thickness, and add .005" with shims to your dado blade." | in | WW-PLY | contributor A | Low |
| A glued joint | "A good rule of thumb for glue joint clearance on things like mortise and tenon is from .004" to .008"." (for yellow glue) | in | WW-PLY | contributor B | Low |
| How snug | "the joint should be just snug enough so that you can drive the boards together with your hat." | – | WW-PLY | contributor E | Low |
| The software's own default fit clearance (eCabinets, Microvellum, Mozaik, Cabinet Vision) | NOT FOUND. Microvellum has a setting named Dado Clearance ("It adjusts the width of the dados that are cut into the sides.", MV-CLR); no page read gives its default. Mozaik's help page refused the fetch (403). | – | – | – | NOT FOUND |
| A clearance in AWI/AWS or KCMA | NOT FOUND (the AWS 2nd edition Section 10 excerpt in `joinery-sources.md` was not searched again for it) | – | – | – | NOT FOUND |
| A clearance by sheet thickness (1/2 in against 3/4 in) | NOT FOUND | – | – | – | NOT FOUND |

## 2. How deep: the gap under the tongue

| Item | Value | Unit | Source | Who and where | Conf. |
|---|---|---|---|---|---|
| Depth clearance | "say .02-.03 depending on the glue/material" | in | TW-FACT | Daniel Odom, Jul 7, 2013 | Low |
| Depth clearance | "If the tenon is .25 long, make the dado .28 deep." | in | WW-INCON | contributor M | Low |
| Why | "significant variations in the thickness of the material used require one to use a larger depth clearance" (as the poster's shop told him) | – | TW-FACT | Leon Rudan, Jul 7, 2013 | Low |
| What moves it at the machine | "The tightness of the joint is more likely to be influenced by waste-board thickness and tool length accuracy"; "even then it can still be off by a .003 +- and can fluctuate throughout the day depending on humidity." | in | TW-FACT | Daniel Odom, Jul 7 and 8, 2013 | Low |

## 3. Backs and drawer bottoms in grooves

| Item | Value | Unit | Source | Who and where | Conf. |
|---|---|---|---|---|---|
| A 1/4 in back's groove | "I would tell the software you are using 9/32 as a thickness." (1/32 in, 0.8 mm, over the back) | in | WW-OPT | contributor C | Low |
| Backs in a full dado | "they seem to be fitting rather tight and some times we have to trim them down a bit to fit." (no number) | – | TW-BACK | Scott Marshburn (a shop, a user), Jun 1, 2013 | Low |
| A back's dado against the others | "I would make the full dado for the back very sloppy (compared to the blind dados)" (no number) | – | TW-DADO | David Hall (an eCabinets beta tester), Jul 20, 2006 | Low |
| A drawer bottom's groove | NOT FOUND. Blum's installation instructions give the bottom's recess (13 mm) and the drawer's inside width, and nothing about the bottom's groove (BL-563-INST). | – | – | – | NOT FOUND |

## 4. Why a clearance is needed at all: the sheet varies

| Item | Value | Unit | Source | Who and where | Conf. |
|---|---|---|---|---|---|
| Melamine board | "We use melamine board, and it varies in thickness from .73 to .78." | in | WW-INCON | the questioner | Low |
| One maker's melamine | "the variance is rarely more than a hundredth or so anyway." | in | WW-INCON | contributor M | Low |
| Within a batch of plywood | "a matter of a few thousandths most of the time within the same batch." | in | WW-PLY | contributor B | Low |
| Within a sheet | "A single sheet will have thickness variations all over it." | – | WW-PLY | contributor C | Low |
| When it breaks the joints | "more than 15 thou variation will cause problems." (without software that measures the sheet) | in | WW-BLIND | contributor J | Low |
| What Blum says of it | "NOTE: Because material thickness may vary, the inside drawer width must equal opening width minus 42 for TANDEM to align and function properly" | mm | BL-563-INST | p. 2 | High |
| What to do | "Before you start cutting, check out the thickness of the material." (WW-BLIND, contributor S); "take several measurements from different places on the parts." (WW-PLY, contributor B); "I would also do a few test cabinets as part of your planning." (WW-OPT, contributor M) | – | – | – | Low |

## What this means for a Shapeoko and caliper-measured sheets

This is a reading of the rows above, not a source.

- 0.015 in is the middle of what CNC cabinet shops report, on machines stiffer than a Shapeoko. It is not a tight fit: it is 0.19 mm of air on each side of the rail.
- Every source ties the number to the sheet, not to the joint: the dado is cut for the thickness typed. A sheet 0.010 in thicker than typed takes up most of a 0.015 in fit. Measuring each sheet, which this shop does, is what the sources ask for.
- None of them can say what one machine's bit and run-out do to a dado's width. The joint ladder can: five dados a step apart in the real sheet, cut by the real bit. The one the plywood slides into by hand is the shop's number.

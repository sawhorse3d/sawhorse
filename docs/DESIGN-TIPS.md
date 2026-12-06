# Design tips

The **Tips** switch in the Room panel (under the status line, off to start) adds a group of one-line notes after the check's findings. Each is a place in the room where a quoted measure is short. Each has its source key in the line and, under **Why?**, the quote and where it is read, word for word from [research/design-tips-sources.md](research/design-tips-sources.md). The switch is kept in the plugin's app settings, like the grid.

Off, nothing changes: the findings, the model and the files are as they were (`src/plugins/room-tips.test.ts` and `room-tips-panel.test.ts` say so). On, the panel shows at most six, in the order below; more says "Tips (first 6 of 9)".

Tips are worked out when the room is checked (a model or selection change), not when the pointer moves. On a six-cabinet room one call takes about 0.1 ms. The code is `plugins/room-layout/tips.js` and the small modules it reads (`tipsgeo.js` what stands on each wall, `tipscorner.js` inside corners, `tipsends.js`, `tipsaisle.js`, `tipsland.js`, `tipsapp.js` the tips, `tipswhy.js` the quotes); each uses the room's own helpers (`membership`, `frontLine`, `spansLeft`, `obstacleCabs`, `sSpan`, `footprint`) and adds no geometry of its own beyond merging spans and distances between boxes.

## The tips

Every length the tip tests is the source's own; inches and millimetres are the source's pairs. A length counts as "at least" the limit to within half a millimetre (the room's tolerance), so 42 in and 1067 mm both pass the aisle.

| # | Tip | What the app measures | Source key (research file's tip) |
|---|---|---|---|
| 1 | A run stops 2 in (50 mm) or less from a wall: the end cabinet or a filler scribes to the wall | The free space from a wall's end to the first cabinet or appliance of a floor (base or tall) run, with no door or walkway in it | BK-BF, AWS-10 p. 290, JLC-SC (1, 2) |
| 2 | 2 in to under 9 in (the room's narrowest run) left at a wall: a filler of that size, or a wider end cabinet. A door is good to 600 mm (23 5/8 in), wider takes an extra hinge; no drawer width limit was found | The same free space | BLUM-HNG, and the research file's NOT FOUND line for drawer width (7) |
| 3 | An inside corner where two runs meet with no corner cabinet in it (empty, or a plain cabinet): say what fills it | Two floor runs that reach the corner (or the other's strip) with something built; a cabinet named blind, lazy susan, carousel, diagonal or corner within 1 1/2 in of the corner, or an appliance there, means no tip | AWS-10 p. 285, JLC-SC, NKBA-KPG Guideline 29 (3, 4, 19) |
| 4 | Facing runs less than 42 in (1067 mm) apart | Counter front to counter front: each base run's cabinet fronts plus the top's overhang when the top is on (`frontLine`), a tall run's cabinets' fronts; runs whose cabinets overlap along the wall | NKBA-KPG Guideline 6 (13) |
| 5 | A base run less than 36 in (914 mm) from a wall or half wall that faces it, with no run on it | The same distance, to the face | NKBA-KPG Guideline 7 (14) |
| 6 | A sink with less than 24 in (610 mm) of countertop on one side and 18 in (457 mm) on the other, either way round. At an inside corner, 3 in (76 mm) to the corner counts as 24 when the return has 21 in (533 mm) or less | Countertop: the base cabinets of the wall's base runs joined where they touch, and a dishwasher a top runs over; it stops at a range or other opening, the wall's end, or the inside corner (the front of the run that meets it). Measured from the sink's bowl edge (`cab.sink`) | NKBA-KPG Guideline 11 (15) |
| 7 | A range with less than 12 in (305 mm) on one side and 15 in (381 mm) on the other | The same, from the range's opening (its box and clearances) | NKBA-KPG Guideline 17 (16) |
| 8 | A refrigerator with less than 15 in (381 mm) of countertop beside it, on both sides, and none across | The same; the sources say "on the handle side", the model does not know the handle side, so either side counts. A 15 in counter across, within 48 in (1219 mm) of the fridge's front, also counts (the same Guideline's other lines) | NKBA-KPG Guideline 16 (17) |
| 9 | A dishwasher more than 36 in (914 mm) from the nearest sink edge, or with less than 21 in (533 mm) of standing room to a run at a right angle | Box to box distance to each sink bowl; from the dishwasher's edge to the front of a base or tall run that meets the corner | NKBA-KPG Guideline 13 (18) |

Each tip appears once for each place: one for each wall end, corner, pair of runs, run and wall, sink, range, refrigerator and dishwasher.

## What it does not say

- **Not measured** (the research file's tips 5, 6, 8 to 12, 20): a base filler matched by a wall filler, base and wall alignment at corners, drawer front stacks, shelf spans and aprons (the cabinet plugin's own check rows; see the wide-shelf row, which quotes AWS and JLC), a range opening's width, doors against appliances.
- **Oven landing** (Guideline 23), **microwave landing** (22) and **two landings that touch** (24) are left out: only the cooktop, sink and refrigerator ones are.
- **Not found** in any readable source (the research file says so, and no tip claims it): a filler's least width from a maker, a drawer's width limit, a maximum single door width, a range-to-corner distance, odd-width cabinet steps.
- **The handle side** of a refrigerator, **the sink's countertop height and depth** (NKBA wants 28 to 45 in high and 16 in deep to count; only base cabinets deeper than 16 in count here), and a **gap between cabinets** (countertop frontage is cabinets that touch).
- A corner unit is recognised **by its name** (blind, lazy susan, carousel, diagonal, corner): the room does not know it otherwise. INFERRED convention.
- A dead corner (two fillers, no cabinet in it) is an empty corner to the tip: it still says so.

## Two sources that disagree

The wide-shelf row in the Cabinet panel quotes both AWS (the sag of a shelf is its length over 144: 1/4 in in 36 in) and JLC (a 3/4 in plywood shelf at 26 in, 22 in for canned goods, "before it sags visibly"). They disagree (JLC is far stricter) and the row picks neither: it still advises only past 36 in between the sides, as before.

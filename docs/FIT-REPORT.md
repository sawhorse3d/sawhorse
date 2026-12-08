# The fit report

The fit report lists every joint and gap of a cabinet. It measures each one from the very shapes the cut files are made from, then compares it with the cabinet's settings. Each line says whether the two agree.

Today it runs from the command line only. A button in the app is the next stage. These commands print the report of a starting cabinet (a preset), not yet of your own kitchen:

```
FIT_REPORT=mixed npx vitest run src/fit/report.print.test.ts
FIT_REPORT=mixed:metric npx vitest run src/fit/report.print.test.ts
FIT_REPORT=all npx vitest run src/fit/report.print.test.ts
```

## What a line says

Every line has one of three verdicts.

- **"as the settings give"**: the measured number and the expected number agree within 0.01 mm. For example:

  `Left side's dado for Bottom is 0.2500 in deep and Bottom is in it by 0.2303 in, as the settings give.`

- **"to look at"**: the two numbers differ, or two parts are in each other, or a part has no way in. These lines come first, under the heading "To look at". A line of the first kind gives the measured number, the number the settings give, and where that number comes from. Two parts in each other read like this (the form; no starting cabinet has one):

  `Left side and Bottom are in each other by 0.110 mm.`

  A part with no way in reads like this:

  `Back has no straight way out past the parts around it: it cannot be put in either.`

- **"Measured only"**: the settings give no number for this joint or gap, so the report shows the measurement and does not judge it. For example:

  `Back in Left side, at the dado's end below it: 0.1556 in. Measured only.`

The first line of the report gives the count, such as "16 parts, 13 joints, 0 to look at".

## What it compares

| Joint or gap | What is measured | What it should be | Where that number comes from |
|---|---|---|---|
| A rail, divider or fixed shelf in a side | The wood either side of the tongue in the dado, the gap at the dado's floor, the dado's depth, and each end | Half the Fit on each side; a floor gap of 0.5 mm; the dado depth; at a stopped dado, the bit's width plus 1/32 in at the notch | The cabinet's Fit (half each side) and Dado depth. The 0.5 mm is the planner's own starting value: "no maker's or standard's figure was found". The notch is "the planner's own rule" |
| A nailer in a side | The wood in front of the nailer, above it and below it, the gap at the dado's floor, and the dado's depth | Half the Fit above and below (below a bottom nailer, which stands on the Bottom, the stock's thickness and half the Fit: its dado runs into the Bottom's); a floor gap of 0.5 mm; the dado depth; in front, half the Fit, or the front wall of the back's groove where the nailer's dado runs into it | The cabinet's Fit, Dado depth, and where its back sits. The 0.5 mm is the planner's own starting value |
| The back in its groove | The wood either side of the back, the floor gap, and the groove's depth | Half the Fit on each side; with Wide back groove on, half of what is left when the back's thickness is taken from the bit's width plus 1/64 in; a floor gap of 1/32 in; the groove depth | The cabinet's Fit, or the Wide back groove setting. The 1/64 in is the planner's own starting value. 1/32 in is the planner's own starting value. The depth is the cabinet's Back groove depth |
| A drawer or tray bottom in its groove | The wood either side, the floor gap, and the groove's depth | Half the Fit on each side; a floor gap of 1/32 in; the lesser of half the drawer side's thickness or 1/4 in | The cabinet's Fit. 1/32 in is the planner's own starting value. The depth is "the planner's own starting value", with no maker's or standard's figure |
| The gap between two fronts (doors and drawer fronts, overlay only) | The gap between their faces, side to side and up and down | The cabinet's Gap | The cabinet's Gap setting |
| A loose shelf beside a side | The gap between the shelf's end and the side | 1/32 in | The planner's own starting value |
| A drawer box beside the cabinet's side (TANDEM runners) | The gap between the drawer box and the side | 21 mm less the drawer side's thickness | Blum's installation instructions for TANDEM runners: the drawer's inside width is the opening less 42 mm, so each side has 21 mm less the drawer side's thickness |

With **Shop sizes** on (the cabinet's `shopStep`), each part a person measures is rounded down to the step by letting these gaps grow, half on each side: the floor gap under a tongue, a back's or a drawer bottom's groove floor across, a loose shelf's gap at each side. The report works out the larger gap from the settings again (the inside width, the tongue, the step) and says "as the settings give" when they agree. The gap between two fronts may then be anything from the Gap to the Gap and one step: each front lost up to half a step at each edge.

Some numbers are the planner's own starting values, not figures from a maker or a standard. They are the 0.5 mm floor gap, the 1/32 in gap, the drawer bottom's groove depth, and the 1/64 in of the wide back groove. Research found no maker's or standard's figure for them. The Fit is the shop's own number. Set it from the joint ladders in "9 · Test cuts".

A rail whose face is level with the side's end, such as a stretcher, sits in a dado open on that side. No cheek is expected there. The same goes for a back set at the rear edge (inset 0): it sits in a rabbet, with wood in front of it and none behind.

## What it also checks

- **Parts in each other.** Any two parts that share wood by more than 0.001 mm are an error, and the line says by how much.
- **A straight way out.** Every part must have a straight way out past the other parts. A part with none is an error, because it cannot be put in.
- **A drawer or tray pulled out the front.** A drawer or tray must be able to come straight out the front past everything except the doors. If something is in its way, the line names that part and by how much.

## Measured only

The report shows these, and does not judge them:

- The ends of a back's groove, and the rear end of a rail's dado.
- The wood above a top nailer, if any is found.
- The space beside a MOVENTO drawer. The Blum page the planner quotes is for TANDEM.
- The trash pull-out's bin frame, which meets its back through a slot. Its faces are listed as gaps, with a note.
- Any pair of parts that overlap in a way that is not a dado or a groove. Their faces are listed as gaps, with a note.
- Every other gap between two parts closer than 25 mm. These appear in the CSV form of the report only, not in the text.

## What it cannot see

- **The real sheet's thickness.** The dados are cut for the thickness typed, so measure the sheet.
- **The bit's real width and run-out.** The joint ladder in "9 · Test cuts" shows them.
- **A part edited by hand in the model after the cabinet was built.** The report measures the cabinet as the planner makes it from its settings. A check that the model still matches is a later stage.
- **Runners, hinges and screws, which are not drawn.** The space a runner needs beside the drawer is compared. The holes for runners and hinges against their mates are a later stage.
- **Glue.** The report measures dry wood.
- **Two fronts further apart than 25 mm are not compared with each other.** They are not treated as neighbours, so no line is given for them.

## How it is checked itself

The measuring is held against the older sampled measure on the same parts, and the two must agree. Every starting cabinet, in inch and in metric, banded or not, must agree with its own settings. Deliberate errors must each be caught: a part moved by a fraction of a millimetre, and a wrong Fit. The checks are in `src/fit/*.test.ts`.

# Review of the owner's kitchen, 2026-12-07

An adversarial pass over the saved kitchen "still-fckd + trash_norange" (2026-12-06) for math, sizes, fit and clearance, asked for with: "I don't want to be working with N.0023 inches. There needs to be some room for error, but not enough that my kitchen is messed up." The sources it rests on are in [shop-tolerance-sources.md](shop-tolerance-sources.md).

## What was found, and what became of it

| # | Found | Now |
|---|---|---|
| K1 | Trash 37's box was 31.8189 in tall: a 36 1/2 in counter less a 30 mm slab less the 3 1/2 in ladder, unrounded. | Heights are rounded down to 1/16 in (1 mm metric): 31 13/16 in, shimmed up to the counter. A cabinet made before is offered the new height with one button. |
| K2 | Only Pantry 31 was on a run; the rest stood on none, one run ran past its wall's end, Drawer base 34 crossed half wall 2. | #74 (a run through a half wall is said, with a button that stops it) and #76 (a cabinet made or moved against a wall goes on a run). Cabinets placed before stay where they are: move each once with Place. |
| K3 | Wall 35 and 36 sat at 3 1/2 in, in the base row. | #76: Place hangs a low upper over the bases. The two in the saved file need moving once. |
| K4 | Drawer box sides 20.9843 in (533 mm) for a 21 in runner. | With Shop sizes in an inch document on Blum's US runners, 21 in: Blum prints "533 (21")" (BL-563 p. 15). |
| K5 | Pantry door one leaf, 23 7/8 x 89 3/8 in. | Open: a question for the owner (below). |
| K6 | Run A 24.002 in deep; a run starting 0.05 in from its wall. | Covered by K7's rounding for the parts; the run's own numbers are the room's, left as drawn. |
| K7 | Parts no one can measure: top 22.9566, shelf 22.1998, back 23.0585 x 88.5585, drawer front 11.2083 in. | **Shop sizes** (Materials, and on for new projects): every part a person measures on a whole 1/32 in (1 mm), each joint the same or looser. Top 22 15/16, back 23 1/32 in. |

## How the rounding was checked

- The planner's tests (`src/fit/shopsizes.test.ts`, `src/plugins/heights-grid.test.ts`): every preset, inch and metric, faced and not, every part on the step and none longer, joints never tighter.
- The fit report re-derives each gap on its own (`src/fit/expected.ts`) and passes every one of those cabinets.
- A browser test (`e2e/shop-sizes.spec.ts`) ticks the box on a 0.752 in sheet and reads 22 15/16 in and 23 1/32 in off the cut list.

## Left as they were, on purpose

- **The drawer's inside width** stays opening less 42 mm, exact: Blum says it "must equal" that and prints no tolerance.
- **A farmhouse sink's rails and posts** and a **trash unit's bin frame** keep their exact sizes: they are set by the sink and the bought frame, not by a tape.
- **Typed sizes** (width, height, depth) are not rounded: what is typed is what is built.

## Questions for the owner

1. **The pantry door (K5).** One leaf, 89 3/8 in tall. Keep it one leaf, or two doors one over the other? (No maker's limit on a door's height was looked up in this review.)
2. **The slab.** Makers call 3 cm "1 1/4 in"; 30 mm is 1.1811 in. Type the slab's measured thickness when it comes.
3. **Depth.** It still means the box, without the doors. Say if it should mean the finished depth.

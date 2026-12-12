# Facts read from the owner's kitchen file, and arithmetic on them

Read 2026-12-12 by the coordinating session from `DELETEMEafterreview/fix-this-blindcorner.shz` (the saved kitchen the owner pointed at), by unpacking it and reading `plugin-data.json` and the node names in `scene.json`. The file was not opened in the app. These are the owner's own numbers, not a maker's. All inches.

## Project settings in the file (High: read directly)

| Setting | Value |
|---|---|
| Ceiling | 96 |
| Gap under the ceiling | 3 (the owner now says "3-4 in"; their own sum used 4) |
| Ladder base (2x4 on edge) | 3 1/2 |
| Finished counter height | 36 1/2 |
| Slab | 30 mm (1.181 in) |
| Bottom of the uppers | 55 |
| Sheet (the one stock) | 0.752 thick, named "Laminted" |
| Laminate facing | 0.9 mm |
| Back | 0.252 (6.4 mm) |

## Cabinets on the refrigerator wall, in order along the wall (High: read directly)

| Label | Size W x H x D | From - to along the wall | Bottom above floor |
|---|---|---|---|
| A1 Pantry 66 | 24 x 89 1/2 x 26 | -0.5 to 23.5 (against the corner wall) | 3 1/2 |
| B1 Wall 69 (over the refrigerator) | 37 x 22 x 26 | 23.5 to 60.5 | 71 (top at 93) |
| A2 Pantry 68 | 24 x 89 1/2 x 26 | 59.5 to 83.5 | 3 1/2 |
| C1 Drawer base 70 | 25 1/2 x 31 13/16 x 26 | 83.5 to 109 | 3 1/2 |
| C2 Drawer base 71 | 25 1/2 x 31 13/16 x 26 | 109 to 134.5 | 3 1/2 |
| E1, E2 uppers over C1, C2 | 25 1/2 x 38 x 12 | same as C1, C2 | 55 (top at 93) |

The refrigerator in the room record: 36 wide, 70 tall, 29 deep, with 1/2 in clear each side and 1 in above.

Both pantries are one box each, 89 1/2 in tall, "doors" layout, 4 fixed shelves, one door.

## Two things wrong in the file as saved

1. **The second pantry overlaps the cabinet over the refrigerator by 1 in.** Pantry 68 starts at 59.5; Wall 69 ends at 60.5. The opening between the pantries is 36.0 in, the same as the refrigerator, where the room record asks for 37 (1/2 in each side). Moving Pantry 68, C1, C2, E1 and E2 1 in along the wall fixes it; the wall has about 3 in spare past C2.
2. **There is no sink base and no sink anywhere in the file.** So the sink question cannot be checked against a drawn cabinet; it can only be answered as "this sink needs a base at least this wide".

## Which sides of the pantries show

- Pantry 66's outer side is against the corner wall: hidden.
- Both pantries' inner sides face the refrigerator: seen only in the 1/2 in gap, and above 71 in they are covered by the cabinet over the refrigerator.
- **Pantry 68's outer side is the one that shows.** Below 35 5/16 in it is covered by drawer base C1 (3 1/2 + 31 13/16). From 35 5/16 to 36 1/2 the slab's end covers it. From 36 1/2 to 55 in the whole 26 in depth shows (the backsplash zone). From 55 to 93 in the back 12 in is covered by upper E1, and the front 14 in shows.

## Arithmetic (the coordinating session's own, not a source)

Largest part the bed takes: a 48 in sheet less the owner's 1/2 in margin at each edge = 47 in. (The machine's travel is in the CNC notes; it is not confirmed from Carbide's own page.)

Pantry height: 96 - 3 1/2 - 3 = 89 1/2 with a 3 in gap; 96 - 3 1/2 - 4 = 88 1/2 with a 4 in gap.

**Two boxes.** Both sides at most 47 in means the lower box is between 42 1/2 and 47 in tall (89 1/2 total) or 41 1/2 and 47 (88 1/2 total). The seam is then 45 to 50 1/2 in above the floor: 8 1/2 to 14 in above the counter, in the part of Pantry 68's side that shows across its full depth.

**A seam at counter height does not work with two boxes.** A lower box ending at the counter (33 in of box) leaves an upper box of 56 1/2 in (55 1/2 with a 4 in gap): over 47, so its sides do not fit the bed.

**Three boxes, seams on lines the kitchen already has** (3 in gap, 89 1/2 total):

| Box | From - to above floor | Box height | Fits 47 in |
|---|---|---|---|
| Lower (drawers) | 3 1/2 to about 36 | about 32 1/2 | yes |
| Middle (shelves) | about 36 to 71 | about 35 | yes |
| Top (shelves) | 71 to 93 | 22 | yes |

- The lower seam sits inside the slab's thickness (the slab's end covers 35 5/16 to 36 1/2), so on Pantry 68's showing side it is hidden by the countertop. A seam 1/2 in below the finished counter (36 in when the counter is 36 1/2) has about 1/2 in of slab above it and 11/16 in below it. If the counter height changes, the seam moves with it: about 1/2 in below the finished counter.
- The upper seam is at 71 in, the bottom of the cabinet over the refrigerator, so the top box is the same 22 in as that cabinet and their doors line up across the wall. On the refrigerator side it is hidden. On Pantry 68's showing side the back 12 in is behind upper E1 and the front 14 in shows.
- With a 4 in gap the top box and the cabinet over the refrigerator both become 21 in.
- What still shows: 14 in of seam at 71 in on one side of one pantry. A one-piece end panel over that side from the counter up would be 93 - 36 1/2 = 56 1/2 in long by 26 in: over 47, so a track-saw part (a plain rectangle, no machining).

**Standing a one-box pantry up.** The diagonal of an 89 1/2 x 26 in side is 93.2 in; of 88 1/2 x 26, 92.2 in. Both are under the 96 in ceiling, so tilt-up is not what forces a split here. The bed is.

**Sink bases on this shop's sides** (inside = outside - 2 x 0.752):

| Base | Inside |
|---|---|
| 30 | 28.496 |
| 33 | 31.496 |
| 36 | 34.496 |
| 39 | 37.496 |

**Lower drawers.** Box depth 26 in less the 0.252 in back leaves well over the 21 15/16 in (557 mm) Blum prints as the least inside depth for the 21 in runner the owner bought (earlier research in `docs/research/hardware-sources.md`).

# ADR-0015: Joints that lengthen a part (half lap and tenon)

- Status: proposed, not built. Merging this settles the text. The change to the file format and the model hash is a separate decision, and no code starts before it.
- Issue: [#25](https://github.com/sawhorse3d/sawhorse/issues/25), "Feature - Adding joint types" (the design of 2026-11-14, the reply after it, and the reply of 2026-12-31)
- Source: ADR-0005 (components), ADR-0006 (cut list), ADR-0007 (nesting), ADR-0014 (the form of this record, and an optional field an older release does not know), `docs/format.md`

"Agreed on #25" marks what the issue settled. Everything else is this draft's proposal.

## Context

A rail joined with a half lap or a tenon is cut longer than it looks in the finished piece: the joint goes into the other part. The cut list measures each part as it is modelled (`crates/kernel/src/cutlist.rs`), so today the length is right only when the joint is drawn. A rail drawn shoulder to shoulder is listed shoulder to shoulder, and cut to that it is too short to make its joint.

Butt joints, loose tenons and dowels do not change a board's length. Half laps and tenons do, so they come first (agreed on #25).

## Decision

### 1. What a joint is

**Agreed on #25:**

- Rails are drawn shoulder to shoulder. A joint adds length in the cut list and the nesting. It changes no solid.
- A joint belongs to a component, so every copy gets it. It names the **part** (the rail), the **other** component (the leg), the kind, and optionally its own ratio.
- A joint's **allowance** at an end is its ratio times the other part's size along the rail's length, where they meet. It is not the other part's thickness: a frame rail's tenon goes into the stile's width. For a square leg the two are the same.
- A tenon's ratio starts at two thirds. The project can change the starting ratios, and a joint can have its own.
- There is no field for which end. Every end of the part that meets the other component has the joint.
- Components only. Plain solids and groups can follow through `PartRef`.

**This draft:**

- Changes one thing: a half lap's ratio starts at 1, not at the one half of #25. In a flat frame the rail laps the stile's full width. A rail let halfway into a leg is set to one half.
- Adds one: a joint can have a fixed length in place of a ratio, for a joint whose depth does not follow the other part, such as a 6 mm housing. Zero is a length, for a joint that adds none.
- **Every ratio and length is the user's to change, at any time**, for one joint or for the project. The app suggests a starting value and never insists on one.

### 2. In the file

Two optional top-level fields of `scene.json`, each written only when it says something (agreed on #25):

```json
"joints": [
  { "part": 2, "other": 1, "kind": "tenon" },
  { "part": 2, "other": 3, "kind": "half_lap", "ratio": 0.4 },
  { "part": 4, "other": 1, "kind": "housing", "length": 0.006 }
],
"joint_defaults": { "tenon": 0.6 }
```

| Field | Type | Meaning |
|---|---|---|
| `joints[].part`, `joints[].other` | integer | Definition `id`s (lane 28), not indices. |
| `joints[].kind` | string | The joint's name, 1 to 64 characters. `half_lap` and `tenon` are the two the app offers. Any other is a label: it is shown, and never changes the length. |
| `joints[].ratio` | number, optional | 0 to 1, times the other part's size along the rail. |
| `joints[].length` | number, optional | Metres, 0 to 1. Added as it is at each end that meets. Not with `ratio`. |
| `joints[].details` | object, optional | Kept for later: facts about a joint that never change a size, such as the number of tails. Kept as it is, and not shown. |
| `joint_defaults.half_lap`, `joint_defaults.tenon` | number, optional | The project's ratios, in the same range as `ratio`. Absent: 1 and 2/3. |

Ratios are fractions, not percents (agreed on #25), so two thirds is stored as the nearest double and not as 67.

Rules this draft adds:

- **For every other kind the length is in the numbers, never in the name.** A `half_lap` or a `tenon` with neither number takes the project's ratio, and the built-in 1 and 2/3 are part of the format and never change. A writer gives every other kind a `ratio` or a `length`, so a release that has never heard of a dovetail still lists its length correctly. An entry of another kind with neither number is kept, adds nothing and says "no length given". `set_joint` refuses to make one.
- **What a release does not know, it keeps and reports.** An entry with a field it does not know is kept, with the same values, through edits, Make Unique and saving. It adds nothing, and the row says "joint from a newer Sawhorse". So a later joint that needs more (width as well as length, or one end only) adds a field. A release with this design then reports it rather than listing a wrong size. Something that changes no size goes in `details` instead, and is not reported. An unknown name in `joint_defaults` is kept and changes nothing. This is an exception to the rule that readers ignore unknown fields, and `docs/format.md` will say so.
- **A later field must not hold an id.** Make Unique and the purge change only `part` and `other`, so an id anywhere else would go stale. A joint that needs one is a change of the format.
- **An entry is at most 4 KB as JSON.** The size and the count of entries are checked with the other reading limits, before anything is built.
- **One entry for a `part` and `other`**, not counting entries with an unknown field. A second would be a second joint at the same ends. So a rail cannot have a tenon into a leg at one end and a half lap into another copy of the same leg at the other.
- **`part` and `other` may be the same definition**, for a pinwheel frame, where each member butts against the next. In an ordinary frame the stiles and the rails must be two components: as one, the row reports that its copies differ. A copy never meets itself.
- **Order means nothing.** Entries are written and hashed sorted by `part`, then `other`, then the rest. An entry is hashed as its JSON text, with keys sorted at every level and numbers as Sawhorse writes them.
- **Written only when it differs.** A default equal to the built-in one is left out, and `joint_defaults` with nothing in it is left out. A joint's own `ratio` is kept even when it equals the default, because it must not follow a later change of the default.
- **Refused on open, with a message:** an id that is not in `definitions`, an empty or overlong `kind`, both a `ratio` and a `length`, a second entry for the same pair, a known number out of range, an entry over 4 KB, and more than 1,000 entries. Opening a file never repairs it (`docs/format.md`, rule 4). `null` reads as absent, in an unknown field too.

### 3. In the kernel's model

- **Ops.** Every change is an op, one undo step, allowed in a batch: `set_joint { part, other, kind, ratio?, length? }` (adds the entry or replaces the pair's), `remove_joint { part, other }` and `set_joint_defaults { half_lap?, tenon? }` (a field left out goes back to the built-in ratio). They refuse what opening refuses, in the same words. `set_joint` changes only the pair's known entry and keeps its `details`. Entries with an unknown field are left alone. `remove_joint` removes every entry of the pair.
- **Hash.** At the end of the model hash, after the sheets, and only when present: a tag, the count, then each entry, with its unknown fields and `details`; then the defaults under a tag of their own. A file with no joints keeps its hash (agreed on #25).
- **A definition that goes.** `Model::tidy` purges a definition no copy uses. Entries naming it, as `part` or `other`, go with it, in the same undo step (agreed on #25).
- **A definition that is copied.** Make Unique, and any edit that forks a definition (`Model::fork`), copies its entries to the new definition. #25 says so for the rail. This draft does the same when the definition is the `other`: otherwise making one leg unique would silently shorten the rails that meet it. An entry with the definition on both sides gives three more: new with new, new with old, and old with new. A rail that never meets the new leg then says "not seated" for it, and that entry can be removed. So does a pinwheel member made unique, for the entry of new with new. No length changes.
- **At 1,000 entries**, `set_joint` and any edit that would copy entries past the limit are refused, so the app never saves a file it cannot open.
- **Explode.** Exploding the last copy of a leg leaves plain solids and purges the definition, so its joints go. The rails are then listed at their drawn length. The app says so when it happens.

### 4. Finding the joint

Worked out on every cut list from where the parts are, and never stored. It reads each copy's box as the cut list already measures it (`PartBox`: three axes, T <= W <= L).

For each copy of the part, its two **ends** are the faces of its box across its L axis. An end **meets** a copy of the other component when:

1. one of the other box's axes is parallel to the part's L axis, by the cut list's own test (`parallel`), and it is not that box's L axis;
2. the face of that box that faces the end is within 0.01 mm of it (`POINT_MERGE`), on either side;
3. the two rectangles overlap by more than 0.01 mm along each of their four edge directions, the end's two and the other face's two. A leg that leans across the rail is turned against it, so the end's own two directions are not enough.

The depth is the other box's size along that axis, and the allowance is the ratio times the depth, or the joint's own length. One end meeting two copies of the other component at one depth counts once. Depths and allowances are equal when they agree to 0.1 micrometre, as row sizes are (`qbits`), and the row uses its first copy's.

**When a joint adds nothing.** The row names the joint and says why. Its other joints still add theirs. #25 agreed this for copies that disagree, and this draft uses it for every case:

| Case | The row says | |
|---|---|---|
| No end of any copy in the row meets the other component | not seated | agreed on #25 |
| An end's rectangle comes within 0.01 mm of the other component's box, or is inside it, and none of that box's axes is parallel to the part's L | not square | agreed on #25, as an angled rail |
| The end meets the other part along that part's own length | end to end | this draft |
| The joint adds a different length in different copies | the copies differ, and which | agreed on #25; see below |
| The entry has a field this release does not know | joint from a newer Sawhorse | this draft |
| The entry is of another kind and has no number | no length given | this draft |
| One end has more than one joint that adds length, or meets copies of the other component at different depths | more than one joint at one end | this draft |

- **One bad end stops the joint.** When either end is not square, is end to end, or has more than one joint, the whole joint adds nothing. An end that meets nothing is only "one end".
- **Copies that differ.** First the allowances at each copy's two ends are compared, all joints together and in either order. When they agree, "the copies differ" is not reported. So after Make Unique on one leg, a rail between the old leg and the new one still matches its siblings. When they do not agree, each joint is compared by itself, and only those that differ add nothing.
- **One end of two.** A joint that meets at one end only adds one allowance, and the note says "tenon one end". That may be right, or it may be a gap in the drawing: a 699 mm rail drawn in a 700 mm gap is listed at 729, not 760.
- **Rows, not components.** A copy scaled to another size has a row of its own already, and is compared only with its own row.
- **Hidden copies count.** Hiding a leg must not shorten a rail. Visible only changes which copies and rows are listed, never a length.
- **Assemblies have no box.** A component that holds a group or another component is not a part (ADR-0006). `set_joint` refuses one. One that becomes an assembly later keeps its entries: as `other` it reads as not seated, and as `part` it has no row to add to.
- **A copy laid out beside the model**, for an exploded view, meets nothing, so it differs from its siblings. The row names it.

### 5. In the cut list and the nesting

- **L is the total** (agreed on #25): the drawn length plus the allowance at each end that meets. It is added to the exact length, and rounding stays display only, once, at the end.
- **The drawn length is shown beside it as Inside**, with a note such as "tenon both ends", only when some row has a joint (agreed on #25). With no joints every output reads as today, byte for byte, and the cut list's hash does not move. With them, `inside` and the joint notes are hashed after the row.
- **`CutRow::size`, `rounded` and `steps` carry the total.** `CutRow` gains an optional `inside` (metres, exact) and an optional list saying what each joint does, both left out when the row has no joint. The number then follows, without a change of its own, in all that reads a row's size: where the nesting fits a part and what it reports as too large, board feet, areas, the rough sheet count, the CSV, the report, the labels, `sawhorse-cli`, the MCP server and plugins.
- **Three places must keep the drawn length:** the grouping of copies into rows, each occurrence's box (`Occurrence::bbox`, which the grain arrows are drawn along), and the `hollow` test, which compares a solid's volume with its box. With the total in that test a sound thick rail could be called hollow and dropped from the totals.
- **The reason does not follow by itself.** The MCP server's row (`crates/mcp/src/tools.rs`), the plugins' cut list (`src/plugins/model.ts` and its type), the sheet table (`crates/export/src/table.rs`) and the app's `rowNotes` (`src/cutlist/format.ts`) each list the fields they pass on. Each gains `inside` and the joint notes, with `docs/MCP.md` and the plugin docs. Without that, a joint that adds nothing would be silent there.
- **The app's row keys** use the part and its rounded size. Two scaled rows can reach one total, so the keys gain `inside`.
- **The CSV's Inside column goes after No.**, so the columns before it keep their places.
- **A cut list table on a sheet is the cut list, so it shows the total** beside drawings that show the drawn length. Its Notes column has to carry the joint note. Today it leaves out notes the pane has ([#244](https://github.com/sawhorse3d/sawhorse/issues/244)). An Inside column there would be one more value for a saved `columns` list, and is not in this design.

### 6. In the app

- Right-click the rail's end where it meets the other part: **Joint > Tenon** or **Half lap**. Selecting both parts is the way in when the end is not clear (agreed on #25).
- The same menu changes the joint's ratio or length, or removes it. The project's ratios are set in the Cut list pane.
- The joint shows as a light outline past the end. It is drawn over the view only. Drawing sheets, dimensions and exports show the drawn length (agreed on #25).
- The guide says plainly that the model stays shoulder to shoulder and that only the cut list and the nesting show the total (agreed on #25).

## Consequences

- **Every file saved before reads the same:** same model, same hashes, same cut list. No golden and no `.skp` corpus byte moves.
- **An older release opening a file with joints** ignores both fields, since the reader ignores what it does not know. It shows the drawn lengths, with no warning, and a board cut to those is too short for its joint. If it saves the file, the joints are gone. Tried on a development build between alpha.7 and alpha.8 (`33e84f5`), with a `joints` list added by hand to a file it had saved: it opened with no note and the same model hash, listed the 700 mm rail of the second worked example as 700, and wrote the file without the list. The format `version` stays 1, as for rough stock in ADR-0014. This case is harder: `docs/format.md` says writers must not put required meaning into new fields without raising `version`. The other choice is to raise it only in a file that has joints. An older release would refuse that file with its message to update, and open every other file as before. This is decided with the format change.
- **Unsaved work kept for Restore** is a log of ops, so an older release cannot replay one that holds a joint op. A log that starts from an opened file with joints, and has no joint op of its own, should replay there with the joints gone (read in the code, not tried).
- **A later kind of joint that only adds length needs no change to the format.** The table below goes through the common ones. This holds between releases that have this design. A release from before it still ignores every joint.
- **The other part's cut size does not change.** A mortise takes wood out of the leg, and the leg is cut to the same size.
- **Where the box test stops.** These go in `docs/LIMITS.md` (text below):
  - On a tapered leg the depth is the blank's, so the allowance is a little long. #25 says never short. That holds where the rail meets a face of the blank. A rail drawn to a tapered face stops inside the blank's box, and past 0.01 mm it is not seated: it is listed short, and the row says so.
  - The depth is the other part's whole box. For an L-shaped or curved part, or several pieces drawn as one component, that can be far more than the wood the rail meets, and the end may meet the box where there is no wood. A side frame of two 45 mm legs and a rail, drawn as one component, has a 690 mm box.
  - A rail no longer than it is wide (100 mm between the legs, 120 mm wide) has its L across the rail. Its ends are then the wrong faces, and it is not seated.
  - A rail already drawn with its tenons ends inside the leg. It is not seated, so the joint is not counted twice.

## Which joints this covers

The lengths are typical, and a starting point only. The part drawn between the others gets the length. The other is drawn at its full length.

| Joint | Added at each end | In the file |
|---|---|---|
| Butt, dowel, biscuit, pocket screw, loose tenon | nothing | no entry, or `length` 0 to show its name |
| Cross halving, two rails crossing in mid-length | nothing | no entry |
| Blind tenon | about 2/3 of the other part | `ratio` |
| Through tenon, bridle joint | all of it | `ratio` 1 |
| Through tenon left proud | all of it and a little more | `length` |
| Half lap, the rail let halfway into a leg | 1/2 | `ratio` 0.5 |
| Half lap in a flat frame, the rail across the stile's full width | all of it | the default, 1 |
| Through dovetail, box joint | all of it | `ratio` 1 |
| Half-blind dovetail | about 2/3 to 3/4 | `ratio` |
| Housing (dado), rebate, sliding dovetail | a set depth | `length` |
| Mitre, with the rail drawn square between the sides | all of it | `ratio` 1 |
| Cope and stick | the cutter's depth | `length` |
| Scarf, end to end | a set length | not in v1: end to end is reported |
| Panel in grooves, tongue and groove | width as well as length | not in v1: needs a new field |

## Alternatives considered

- **Half laps start at one half**, as #25 had it. It suits a rail let halfway into a leg. In a flat frame with 90 mm stiles it cuts the rail 45 mm short at each end, and a board cut long can be trimmed where a short one cannot.
- **Only the kinds a release knows, and refuse the rest.** Every release with joints would then refuse a file with a dovetail in it.
- **Ignore an unknown field, as elsewhere in the file.** A joint that also adds width would be listed at the wrong size with no word.
- **Cut the tenon and the mortise into the solids.** The cut list would be right with no new field. It is a much larger feature, and every stretch of the carcass would have to cut them again. Agreed on #25 to leave for later.
- **Name the end** ("start" or "end" of the length). The cut list turns each axis to point the same way in the world (`canonical`), so a rail turned end for end swaps its start and its end.
- **Name a face or a vertex.** It would not survive the rail being redrawn.
- **Accept an end anywhere inside the other part's box.** It would seat a rail drawn to a tapered face, and count a joint twice on a rail drawn with its tenons.
- **Take the longer of two joints at one end.** The row would show a length for a joint that cannot be cut as drawn.
- **Add nothing to the whole row when one joint is reported.** A length with one joint of two in it can look right. #25 chose the joint alone, and the note says which one is missing.
- **Only fixed lengths, no ratios.** A tenon would not follow the leg when the leg gets thicker.
- **Follow the other part's thickness.** Wrong for a frame rail, whose tenon goes into the stile's width.
- **A joint on each copy.** Copies of a rail are cut the same. Copies that need different joints are different parts, and Make Unique says so.
- **Keep L as drawn and add a total beside it.** Every reader of L (the nesting, the CSV, the labels, plugins) would show the length that is too short until it was changed.

## Test plan

Old files untouched:

1. Every golden keeps its model, cut list and nesting hash, natively and under `npm run golden:wasm`, and `npm run corpus:skp` is unchanged. A new golden with joints is added.
2. Property: a model with no joints writes neither field. Its cut list JSON, CSV, report, labels and nesting are byte for byte what they were.

The worked examples of #25, each from parts drawn shoulder to shoulder:

3. A 600 mm rail between 45 mm legs, half laps with their own ratio of one half: 22.5 + 22.5, so **645 mm**.
4. A 700 mm rail between 45 mm legs, tenons at two thirds: 30 + 30, so **760 mm**.
5. A 400 mm rail between a 70 mm leg (a tenon with its own ratio of one half) and a 45 mm rail (a half lap with its own ratio of one half): 35 + 22.5, so **457.5 mm**. The 45 mm rail is 20 mm thick and 45 mm wide, so a depth taken from its thickness gives 445 and fails.

Finding the joint:

6. The 760 mm rail of item 4 with the rail turned end for end, mirrored, and with the whole frame turned about a skew axis and moved 1 km: 760 each time. The frame and a turned copy of it in one model stay one row at 760.
7. Item 4 with the carcass stretched 100 mm gives 860. With 60 mm legs and the rail as it was it gives 780.
8. An end 0.01 mm from the leg on either side is seated, and just past that is not. Faces that overlap by 0.01 mm are not enough, and just past that are.
9. Each row of the table in section 4, with its words and with nothing added for that joint: a leg moved away, a splayed leg, two rails end to end, one copy of two at a single leg, two joints at one end. In item 5, moving the 45 mm rail away leaves 435 and a note. A leaning leg is seated when it touches the rail and not when it is clear of it. A 699 mm rail in the 700 mm gap reads 729 and "tenon one end". Two copies of the leg at one end and one depth count once. A rail with a square leg at one end and a splayed one at the other gets nothing from that joint.
10. A rail drawn to a tapered face, one no longer than it is wide, and one drawn with its tenons: each reported and adding nothing. A tapered leg met on a face of its blank adds the blank's depth.
11. A hidden leg, a leg on a hidden tag, and Visible only: the length does not change.
12. Make Unique on a rail, on a leg, and on a member of a pinwheel frame: no length changes. At the entry limit it is refused. Explode the last leg: its entries go, and the app says so. Delete the last leg: its entries go. Undo brings them back with the same hash.

The file and the ops:

13. A half lap with no ratio adds the other part's full size: 690 in item 3. Changing a default changes the joints without a ratio of their own, and not one whose own ratio equals the old default. `set_joint` refuses an assembly; a part that becomes one later reads as not seated. Scaled copies keep their own rows. A round trip through `.shz` keeps the joints and the hash, in a model where ids have gaps. Entries added in another order give the same hash.
14. Everything section 2 refuses is refused on open and by its op, changing nothing. A ratio and a length of exactly 0 and 1 are accepted; negative, above 1, NaN and infinity are not. An entry with another kind and a `ratio`, and one with a `length`, give their lengths; one with neither adds nothing and says so. A 700 mm rail with a 6 mm housing at both ends is 712. An entry with an unknown field opens, adds nothing, says so, and comes back unchanged after an edit, Make Unique and a save. One with `details` is kept and adds its length, and `set_joint` on that pair keeps them. With a known and an unknown entry for one pair, `set_joint` changes only the known one and `remove_joint` takes both. `null` reads as absent. An unknown name in `joint_defaults` comes back after a save. An entry over 4 KB is refused.
15. The fuzzer (`crates/kernel/tests/sequences.rs`) gains the three ops, with ids that are gone and ratios out of range. Undo and replay give the same hash.
16. The cost of finding the joints with 1,000 entries and the most copies a model may hold is measured, and bounded before the work.

What reads the length:

17. A rail that fits a board as drawn and not with its joints is reported as too large by the nesting.
18. The MCP row, the plugins' cut list and the sheet table carry `inside` and the note of a joint that adds nothing. Two scaled rows that reach one total stay two rows in the app. The cut list's hash changes when only a note changes. Board feet, area and the labels use the total. A thick rail near the `hollow` limit is not called hollow because of its joints.
19. Unit and e2e tests in the app: the menu on the rail's end, a changed and a removed joint, the project's ratios, the outline, Inside and the note in the pane, the report and the CSV, and a sheet's dimension still reading the drawn length.

## Pieces of work, in landing order

Each is one pull request. "Maintainer" marks what CONTRIBUTING reserves.

1. **The list in the file** (maintainer: format and model hash). Both fields, the three ops, Make Unique and purge, `docs/format.md`, tests 1, 2 and 15, and the file, op, hash and undo parts of 12 to 14.
2. **The cut list and the nesting** (contributor). Section 4, `inside` and the notes in every output, `docs/LIMITS.md`, the paragraph in `docs/USER-GUIDE.md` on what the lengths mean, dated notes in ADR-0006 and ADR-0007, tests 3 to 11 and 16 to 18, and the lengths and notes in 12 to 14.
3. **The app** (contributor). The menu, the outline, the pane, the rest of `docs/USER-GUIDE.md`, test 19 and the message in 12.

Piece 1 alone would let a file hold joints that no cut list shows, so 1 and 2 belong in the same release.

## Text for `docs/LIMITS.md`

Under a heading "Joints", with piece 2:

- A joint's allowance comes from the other part's box, which for a tapered leg is its blank. The allowance is then a little long where the rail meets a face of the blank. A rail drawn to a tapered face is reported as not seated and adds nothing.
- For an L-shaped or curved part, or several pieces drawn as one component, that box can be far larger than the wood the rail meets.
- A joint that meets at one end only adds one allowance. The row says "one end": check for a small gap at the other.
- A joint on a rail that is not square to the other part is reported and adds nothing.
- A rail no longer than it is wide is measured with its length the other way, so its joints are reported as not seated.
- The model stays shoulder to shoulder. Drawing sheets, dimensions and exports show that length. Only the cut list and the nesting show the length to cut.

# ADR-0015: Joints that lengthen a part (half lap and tenon)

- Status: proposed, not built. Merging this settles the text. The change to the file format and the model hash is a separate decision, and no code starts before it.
- Issue: [#25](https://github.com/sawhorse3d/sawhorse/issues/25), "Feature - Adding joint types" (the design of 2026-11-14, the reply after it, and the reply of 2026-12-31)
- Source: ADR-0005 (components), ADR-0006 (cut list), ADR-0007 (nesting), ADR-0014 (the form of this record, and an optional field an older release does not know), `docs/format.md`

"Agreed on #25" marks what the issue settled. Everything else is this draft's proposal, and the points that need an answer are under Open questions.

## Context

A rail joined with a half lap or a tenon is cut longer than it looks in the finished piece: the joint goes into the other part. The cut list measures each part as it is modelled (`crates/kernel/src/cutlist.rs`), so today the length is right only when the joint is drawn. A rail drawn shoulder to shoulder is listed shoulder to shoulder, and cut to that it is too short to make its joint.

Butt joints, loose tenons and dowels do not change a board's length. Half laps and tenons do, so they come first (agreed on #25).

## Decision

### 1. What a joint is

**Agreed on #25:**

- Rails are drawn shoulder to shoulder. A joint adds length in the cut list and the nesting. It changes no solid.
- A joint belongs to a component, so every copy gets it. It names the **part** (the rail), the **other** component (the leg), the kind, and optionally its own ratio.
- A joint's **allowance** at an end is its ratio times the other part's size along the rail's length, where they meet. It is not the other part's thickness: a frame rail's tenon goes into the stile's width. For a square leg the two are the same.
- The ratios start at one half for a half lap and two thirds for a tenon. The project can change either, and a joint can have its own.
- There is no field for which end. Every end of the part that meets the other component has the joint.
- Components only. Plain solids and groups can follow through `PartRef`.

### 2. In the file

Two optional top-level fields of `scene.json`, each written only when it says something (agreed on #25):

```json
"joints": [
  { "part": 2, "other": 1, "kind": "tenon" },
  { "part": 2, "other": 3, "kind": "half_lap", "ratio": 0.4 }
],
"joint_defaults": { "tenon": 0.6 }
```

| Field | Type | Meaning |
|---|---|---|
| `joints[].part`, `joints[].other` | integer | Definition `id`s (lane 28), not indices. |
| `joints[].kind` | string | `half_lap` or `tenon`. |
| `joints[].ratio` | number, optional | More than 0 and at most 1. Absent: the project's ratio for the kind. |
| `joint_defaults.half_lap`, `joint_defaults.tenon` | number, optional | The project's ratios, in the same range. Absent: 1/2 and 2/3. |

Ratios are fractions, not percents (agreed on #25), so two thirds is stored as the nearest double and not as 67.

Rules this draft adds:

- **One entry for a `part` and `other`.** A second would be a second joint at the same ends. So a rail cannot have a tenon into a leg at one end and a half lap into another copy of the same leg at the other.
- **`part` and `other` may be the same definition**, for a frame of four like members. A copy never meets itself.
- **Order means nothing.** Entries are written and hashed sorted by `part`, then `other`.
- **Written only when it differs.** A default equal to the built-in one is left out, and `joint_defaults` with nothing in it is left out. A joint's own `ratio` is kept even when it equals the default, because it must not follow a later change of the default.
- **Refused on open, with a message:** an id that is not in `definitions`, an unknown `kind`, a second entry for the same pair, a ratio out of range, and more than 1,000 entries. Opening a file never repairs it (`docs/format.md`, rule 4). `null` in an optional field reads as absent.

### 3. In the kernel's model

- **Ops.** Every change is an op, one undo step, allowed in a batch: `set_joint { part, other, kind, ratio? }` (adds the entry or replaces the pair's), `remove_joint { part, other }` and `set_joint_defaults { half_lap?, tenon? }` (a field left out goes back to the built-in ratio). They refuse what opening refuses, in the same words.
- **Hash.** At the end of the model hash, after the sheets, and only when present: a tag, the count, then each entry; then the defaults under a tag of their own. A file with no joints keeps its hash (agreed on #25).
- **A definition that goes.** `Model::tidy` purges a definition no copy uses. Entries naming it, as `part` or `other`, go with it, in the same undo step (agreed on #25).
- **A definition that is copied.** Make Unique, and any edit that forks a definition (`Model::fork`), copies its entries to the new definition. #25 says so for the rail. This draft does the same when the definition is the `other`: otherwise making one leg unique would silently shorten the rails that meet it.

### 4. Finding the joint

Worked out on every cut list from where the parts are, and never stored. It reads each copy's box as the cut list already measures it (`PartBox`: three axes, T <= W <= L).

For each copy of the part, its two **ends** are the faces of its box across its L axis. An end **meets** a copy of the other component when:

1. one of the other box's axes is parallel to the part's L axis, by the cut list's own test (`parallel`);
2. the face of that box that faces the end is within 0.01 mm of it (`POINT_MERGE`), on either side;
3. the two faces overlap by more than 0.01 mm in both directions.

The depth is the other box's size along that axis, and the allowance is the ratio times the depth. One end meeting two copies of the other component at one depth counts once.

**When a joint adds nothing.** The row says why:

| Case | The row says | |
|---|---|---|
| No end of any copy meets the other component | not seated | agreed on #25 |
| An end touches the other component's box, and none of that box's axes is parallel to the part's L | not square | agreed on #25, as an angled rail |
| Copies in the row come to different allowances | the copies differ, and which | agreed on #25; see below |
| One end has more than one joint, or meets copies of the other component at different depths | more than one joint at one end | this draft |

- **Copies that differ.** They are compared by the allowances at their two ends, in either order, and not entry by entry. After Make Unique on one leg, a rail between the old leg and the new one still has the same two allowances as its siblings. When copies differ the row adds nothing at all, not even for a joint they agree on, because a length with one joint of two in it looks right and is not.
- **Rows, not components.** A copy scaled to another size has a row of its own already, and is compared only with its own row.
- **Hidden copies count.** Hiding a leg must not shorten a rail. Visible only still changes the quantity alone.
- **Assemblies have no box.** A component that holds a group or another component is not a part (ADR-0006). `set_joint` refuses one. One that becomes an assembly later keeps its entries: as `other` it reads as not seated, and as `part` it has no row to add to.
- **A copy laid out beside the model**, for an exploded view, meets nothing, so it differs from its siblings. The row names it.

### 5. In the cut list and the nesting

- **L is the total** (agreed on #25): the drawn length plus the allowance at each end that meets. It is added to the exact length, and rounding stays display only, once, at the end.
- **The drawn length is shown beside it as Inside**, with a note such as "tenon both ends", only when some row has a joint (agreed on #25). With no joints every output reads as today, byte for byte, and the cut list's hash does not move.
- **`CutRow::size`, `rounded` and `steps` carry the total.** `CutRow` gains an optional `inside` (metres, exact) and an optional list saying what each joint does, both left out when the row has no joint. What reads a row's size then follows without a change of its own: where the nesting fits a part and what it reports as too large, board feet, areas, the rough sheet count, the CSV, the report, the labels, `sawhorse-cli`, the MCP server and plugins.
- **Three places must keep the drawn length:** the grouping of copies into rows, each occurrence's box (`Occurrence::bbox`, which the grain arrows are drawn along), and the `hollow` test, which compares a solid's volume with its box. With the total in that test a sound thick rail could be called hollow and dropped from the totals.
- **The CSV's Inside column goes last**, so the columns before it keep their places.
- **A cut list table on a sheet is the cut list, so it shows the total** beside drawings that show the drawn length. Its Notes column has to carry the joint note. Today it leaves out notes the pane has ([#244](https://github.com/sawhorse3d/sawhorse/issues/244)). An Inside column there would be one more value for a saved `columns` list, and is not in this design.

### 6. In the app

- Right-click the rail's end where it meets the other part: **Joint > Tenon** or **Half lap**. Selecting both parts is the way in when the end is not clear (agreed on #25).
- The joint shows as a light outline past the end. It is drawn over the view only. Drawing sheets, dimensions and exports show the drawn length (agreed on #25).
- The guide says plainly that the model stays shoulder to shoulder and that only the cut list and the nesting show the total (agreed on #25).

## Consequences

- **Every file saved before reads the same:** same model, same hashes, same cut list. No golden and no `.skp` corpus byte moves.
- **An older release opening a file with joints** ignores both fields, since the reader ignores what it does not know. It shows the drawn lengths, with no warning, and a board cut to those is too short for its joint. If it saves the file, the joints are gone. Tried on a build of `main` at `33e84f5` (0.1.0-alpha.7), with a `joints` list added by hand to a file it had saved: it opened with no note and the same model hash, listed the 700 mm rail of the second worked example as 700, and wrote the file without the list. The format `version` stays 1, as for rough stock in ADR-0014. This case is harder than that one, and it is the first open question.
- **Unsaved work kept for Restore** is a log of ops, so an older release cannot replay one that holds a joint op.
- **A later kind of joint** (a dovetail) would be refused by a release that knows only these two. That is better than a length silently short, and the change that adds one decides it.
- **The other part's cut size does not change.** A mortise takes wood out of the leg, and the leg is cut to the same size.
- **Where the box test stops.** These go in `docs/LIMITS.md` (text below):
  - On a tapered leg the depth is the blank's, so the allowance is a little long. That holds where the rail meets a face of the blank. A rail drawn to a tapered face stops inside the blank's box, and past 0.01 mm it is not seated.
  - A part shorter along the rail than it is wide (100 mm between the legs, 120 mm wide) has its L across the rail. Its ends are then the wrong faces, and it is not seated.
  - A rail already drawn with its tenons ends inside the leg. It is not seated, so the joint is not counted twice.

## Open questions

1. **The format `version`.** This draft keeps 1, so an older release shows a short length and says nothing. `docs/format.md` says a change an old reader would misread raises the version. ADR-0014 refused that because every older release would then refuse every newer file. Here the version could be raised only in a file that has joints: an older release would refuse that file with its message to update, and open every other file as before. Which is it?
2. **A rail drawn to a tapered face** is reported as not seated. Accepting an end anywhere inside the other part's box would seat it, and would also count a joint twice on a rail drawn with its tenons. This draft prefers the report. Is that right?
3. **Two joints at one end** add nothing and say so. Taking the longer of the two is the alternative.

## Alternatives considered

- **Cut the tenon and the mortise into the solids.** The cut list would be right with no new field. It is a much larger feature, and every stretch of the carcass would have to cut them again. Agreed on #25 to leave for later.
- **Name the end** ("start" or "end" of the length). The cut list turns each axis to point the same way in the world (`canonical`), so a rail turned end for end swaps its start and its end.
- **Name a face or a vertex.** It would not survive the rail being redrawn.
- **Store the allowance in millimetres.** It would not follow the leg when the leg gets thicker.
- **Follow the other part's thickness.** Wrong for a frame rail, whose tenon goes into the stile's width.
- **A joint on each copy.** Copies of a rail are cut the same. Copies that need different joints are different parts, and Make Unique says so.
- **Keep L as drawn and add a total beside it.** Every reader of L (the nesting, the CSV, the labels, plugins) would show the length that is too short until it was changed.

## Test plan

Old files untouched:

1. Every golden keeps its model, cut list and nesting hash, natively and under `npm run golden:wasm`, and `npm run corpus:skp` is unchanged. A new golden with joints is added.
2. Property: a model with no joints writes neither field. Its cut list JSON, CSV, report, labels and nesting are byte for byte what they were.

The worked examples of #25, each from parts drawn shoulder to shoulder:

3. A 600 mm rail between 45 mm legs, half laps at one half: 22.5 + 22.5, so **645 mm**.
4. A 700 mm rail between 45 mm legs, tenons at two thirds: 30 + 30, so **760 mm**.
5. A 400 mm rail between a 70 mm leg (a tenon with its own ratio of one half) and a 45 mm rail (a half lap): 35 + 22.5, so **457.5 mm**. The 45 mm rail is 20 mm thick and 45 mm wide, so a depth taken from its thickness gives 445 and fails.

Finding the joint:

6. The 760 mm rail of item 4 with the rail turned end for end, mirrored, and with the whole frame turned about a skew axis and moved 1 km: 760 each time.
7. Item 4 with the carcass stretched 100 mm gives 860. With 60 mm legs and the rail as it was it gives 780.
8. An end 0.01 mm from the leg on either side is seated, and just past that is not. Faces that overlap by 0.01 mm are not enough, and just past that are.
9. Each row of the table in section 4, with its words and with nothing added: a leg moved away, a splayed leg, one copy of two at a single leg, two joints at one end.
10. The three limits above, each reported and adding nothing, and a tapered leg met on a face of its blank adding the blank's depth.
11. A hidden leg, a leg on a hidden tag, and Visible only: the length does not change.
12. Make Unique on a rail and on a leg: no length changes. Delete the last leg: its entries go. Undo brings them back with the same hash.

The file and the ops:

13. A round trip through `.shz` keeps the joints and the hash, in a model where ids have gaps. Entries added in another order give the same hash.
14. Everything section 2 refuses is refused on open and by its op, changing nothing. A ratio of exactly 1 is accepted; 0, negative, above 1, NaN and infinity are not.
15. The fuzzer (`crates/kernel/tests/sequences.rs`) gains the three ops, with ids that are gone and ratios out of range. Undo and replay give the same hash.
16. The cost of finding the joints with 1,000 entries and the most copies a model may hold is measured, and bounded before the work.

What reads the length:

17. A rail that fits a board as drawn and not with its joints is reported as too large by the nesting.
18. Board feet, area and the labels use the total. A thick rail near the `hollow` limit is not called hollow because of its joints.
19. Unit and e2e tests in the app: the menu on the rail's end, the outline, Inside and the note in the pane, the report and the CSV, and a sheet's dimension still reading the drawn length.

Items 3 to 5 were checked by a throwaway script that applied section 4's rules to the cut list JSON of the same build: 645, 760 and 457.5. So were the end-for-end and skew turns of item 6, and the second and third limits of item 10.

## Pieces of work, in landing order

Each is one pull request. "Maintainer" marks what CONTRIBUTING reserves.

1. **The list in the file** (maintainer: format and model hash). Both fields, the three ops, Make Unique and purge, `docs/format.md`, tests 1, 2 and 12 to 15.
2. **The cut list and the nesting** (contributor). Section 4, `inside` and the notes in every output, `docs/LIMITS.md`, dated notes in ADR-0006 and ADR-0007, tests 3 to 11 and 16 to 18.
3. **The app** (contributor). The menu, the outline, the pane, `docs/USER-GUIDE.md`, test 19.

Piece 1 alone would let a file hold joints that no cut list shows, so 1 and 2 belong in the same release.

## Text for `docs/LIMITS.md`

Under a heading "Joints", with piece 2:

- A joint's allowance comes from the other part's box, which for a tapered leg is its blank. The allowance is then a little long where the rail meets a face of the blank. A rail drawn to a tapered face is reported as not seated and adds nothing.
- A joint on a rail that is not square to the other part is reported and adds nothing.
- A rail shorter than it is wide is measured with its length the other way, so its joints are reported as not seated.
- The model stays shoulder to shoulder. Drawing sheets, dimensions and exports show that length. Only the cut list and the nesting show the length to cut.

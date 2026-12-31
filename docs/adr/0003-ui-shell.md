# ADR-0003: UI shell

- Status: Accepted, 2026-10-11. Mock approved by the maintainer: "mock looks great". Lane 3 (feel) and lane 4 (transforms) implemented, 2026-10-11. Lane 30 (2026-11-09, #36): the Orbit (O) and Pan (H) tools in a sixth rail group and on the View menu, and Alt+drag orbits; see the lane-30 section below.
- Deciders: the maintainer
- Source: `docs/DECISIONS.md` seed; approved mock `docs/mock/sawhorse-mock.html`

## Context

People who already model furniture have SketchUp in their hands: the keys, the push/pull gesture, typing a length mid-gesture. Sawhorse should feel familiar without copying anyone's look, and it must work as a zero-install browser demo as well as a desktop app.

## Decision

- Build exactly the mock: the approved mock (local copy below). Local copy at `docs/mock/sawhorse-mock.html`.
- Layout: top bar (menus, view buttons Iso/Top/Front/Right/Persp, Credits chip); left tool rail with SketchUp-2017 default keys (Space select, E erase, L line, R rect, C circle, A arc, P push/pull, M move, Q rotate, S scale, F offset, W follow-me, T tape, D dimension, B paint); viewport; right panel tabs Outliner / Tags / Cut list / Render; bottom Value Control Box (typed length/angle/count mid-gesture; units in, ft-in, fractional in, mm, cm, m).
- Inference colours are OURS: endpoint lime, midpoint teal, on-edge amber, on-face violet. Not SketchUp's.
- Own glyphs, own layout. No copied icons, no pixel-for-pixel UI (Tetris v. Xio).
- Stack: Tauri 2.x (stay off 3.0 alpha), Vite, React, TypeScript, three.js (WebGL2; WebGPU behind a flag), Vitest, Playwright. Browser build is first-class (the zero-install demo).

## Consequences and implementation status (lane 1)

- Components: `TopBar`, `ToolRail`, `Viewport`, `SidePanel`, `ValueBar` in `src/components/`. Tokens (`src/styles/tokens.css`) and layout CSS (`src/styles/app.css`) are copied from the mock with the same class names, so the two can be diffed. Fonts (Barlow Condensed, IBM Plex Sans, IBM Plex Mono) are self-hosted through `@fontsource` so the desktop app works offline.
- Light and dark follow `prefers-color-scheme`; `?theme=light|dark` forces one (screenshots, demos).
- Viewport: three.js WebGL2, Z-up metres like the kernel, orthographic iso-feel default camera (eye in the -X/-Y/+Z octant), Top/Front/Right ortho views and a Persp view; 6 in grid; RGB axes; faces coloured with the mock's three face tokens by normal; edges from the kernel. Render on demand only. Middle button orbits, Shift+middle and right button pan, wheel zooms; the left button belongs to tools.
- Coarse hover inference (screen space, edges occlusion-tested) shows OUR four colours with the mock's tip and legend. The real inference engine lives in `crates/inference` (inference lane).
- Value Control Box: always visible, as the approved mock renders it (its `hidden` toggle never took effect because `.vcb label` sets `display:flex`). Tools that take no value show it read-only as "Measurements". Typing a digit, `.`, `-`, `/`, `'`, `"` or `,` while a value tool is active jumps into the box (SketchUp-style "just type"). The unit label opens a picker (lane 24; it cycled until then); a typed suffix (`mm`, `cm`, `m`, `in`, `"`, `ft`, `'`) always wins.
- Lane-1 wiring: Push/Pull (P) + distance and Rect (R) + `w,h` drive the kernel; other value tools say which lane brings them.
- Side panel panes carry the mock's example content until their lanes land. The Credits chip shows 0 and the Render pane says the service is not connected (no fake balance, nothing charged).
- Tauri 2 scaffold in `src-tauri/` (2.12.3 resolved), guarded by `scripts/check-tauri-version.mjs`.

## Implementation status (lane 3, feel)

- Navigation (`src/viewport/engine.ts`, `camera.ts`): middle-drag orbits, Shift+middle and right drag pan, the wheel zooms to the cursor; Iso / Top / Front / Right / Persp; View > Perspective toggles parallel and perspective with the same framing; Shift+Z zooms extents. Automatic fitting only ever grows the working box, so drawing something small never zooms in on it. The grid replaces lane 1's 6 in grid: 1 in and 1 ft lines in inch units, 10 mm and 100 mm in metric, fading by on-screen density; negative axes dashed. Back, Left and Bottom on the View menu since #30; the top bar keeps the mock's five.
- Tools are plain TypeScript classes behind one `ToolHost` (`src/tools/tool.ts`); `ToolDriver` (`driver.ts`) pumps pointer events, asks the kernel for the inference (the coarse lane-1 hover inference is gone) and serialises edits, so keys pressed straight after a click act on the result of that click.
- Built: Select (window / crossing, Shift adds, Ctrl toggles, double-click selects the solid), Erase (click or drag, one undo step), Line, Rectangle and Rotated Rectangle, Circle and Polygon, Arc and 3-Point Arc, Push/Pull (press-drag-release with a live preview, click-move-click, typed mid-gesture, double-click repeat, Ctrl new face), Tape (measure, guide lines, guide points), Dimension, Edit > Delete Guides.
- Value Control Box: one grammar for every tool (`src/lib/vcb.ts`); each tool says which forms it takes; Esc clears the entry, Ctrl+Z works while typing, a tool key into an untouched box switches tools.
- Inference colours: the mock's four plus intersection magenta, centre blue, parallel / perpendicular indigo, from-point grey, guide tan, grid sage, axes red / green / blue (`src/lib/inferenceStyle.ts`, tokens in `src/styles/tokens.css`, light and dark). The legend keeps the mock's four.
- Not yet: Move, Rotate, Scale, Offset, Follow Me, Paint say "arrives in a later lane". The Outliner, Tags and Cut list panes still carry the mock's example content (lane 5 and the cut-list lane).
- User-facing summary: `docs/USER-GUIDE.md`.

## Implementation status (lane 4, transforms)

- Built: Move (M), Rotate (Q), Scale (S), Offset (F), Follow Me (W), all through the one tool framework, unit-tested against the fake host and driven end to end in Playwright. Details for users: `docs/USER-GUIDE.md`.
- Previews:
  - Move and Rotate draw the moving edges (green while copying).
  - Rotate draws the protractor: a ring with 15 degree ticks in the axis colour, the swept arc and the angle.
  - Scale draws the bounding box and its grips (small squares, filled under the cursor, the fixed point round in the warning colour). Grips are labels pinned to world points, so they need no new overlay type.
  - Offset shows the kernel's own result for the current distance.
  - Follow Me shows the path in the accent colour.
- Keys:
  - A tap of Ctrl copies (Move, Rotate) or switches Scale to about-centre. A tap of Alt switches Move's autofold.
  - Arrow keys lock axes (Move), the protractor plane (Rotate) or nothing.
  - Taps and arrows wait for clicks still on their way, so a fast "click, then arrow" acts on that click.
- Status line:
  - Names solids "solid N" by the kernel's display number and faces "face N" by persistent id; kernel refusals are reworded before they show.
  - Can carry actions: the dev autosave's "Restore unsaved work?" with Restore / Discard (also Edit > Restore Unsaved Work).
  - Amended 2026-11-25 ([#115](https://github.com/sawhorse3d/sawhorse/issues/115), from [#141](https://github.com/sawhorse3d/sawhorse/pull/141)): while a file the desktop app was started with waits for that answer, the same question, buttons and file name are shown over the model area too, in its middle (`src/components/StartupNotice.tsx`, a layer of its own in the model's grid area, so Sheets mode, which hides the 3D view, shows it over the sheet area), and after Restore so is the file's Open button. With no file waiting the offer is on the status line only.
- Rect: the preview labels each side's length and direction ("12 in −red") with ticks at the first corner, and the message states them.
- Not yet: Paint says "arrives in a later lane". The Outliner, Tags and Cut list panes still carry the mock's example content (lane 5 and the cut-list lane).

## Implementation status (lane 5, groups and components)

- The Outliner and Tags panes are live (they replace the mock's example rows, in its layout: indented rows with a muted kind hint, the tag swatch). The Cut list pane says plainly that it is not built yet (lane 7) instead of showing example rows.
- Scene tabs sit in their own row above the viewport (not in the mock; styled like the side panel's tabs). The rail and the side panel span that row.
- Keys added: Ctrl+G (Make Group), Ctrl+Shift+G (Explode); Esc closes the open group or component after cancelling the gesture and clearing the selection.
- Outside the open group or component the model is drawn faded and the open one gets a dashed box (our own drawing, in the accent colour); the HUD shows the trail ("Edit: Model › Carcass › Side").
- Panel glyphs (eye, lock, chevrons, tag, bin, plus) are our own 16 px line drawings in `src/components/glyphs.tsx`.
- User-facing summary: `docs/USER-GUIDE.md` (Groups and components, Tags, Scenes).

## Implementation status (lane 24, units where the eye lands)

- Issue #13: a YouTuber's first look at the browser demo "only gives me inches" (the cycling chip was found a minute later). Three changes, no kernel change, no hash change:
  - The unit chip beside the Value Control Box is a click target that opens a **unit picker** (`src/components/UnitPicker.tsx`: Millimetres, Centimetres, Metres, Decimal inches, Feet and inches, Fractional inches, each with 0.3 m written in it, the current one checked and focused; Esc, a click outside or the chip closes it). **Edit > Units** lists the same six (checked) and a Choose… that opens the picker, so there is a menu path to spell out in the guide. The chip's own label is the sentence it stands for ("Units: fractional inches. Click to change.").
  - On an empty document (no solids, no edges, no imported meshes) the **status line** ends with that sentence as a button that opens the picker; a message or the first stroke replaces it.
  - The **browser demo only** (`VITE_WEB_DEMO=1`, never the desktop app) shows a one-sentence first-run hint above the chip (`src/components/UnitsHint.tsx`); "Got it" or opening the picker dismisses it for good on that browser (`localStorage`, like the demo banner).
- Tests: `src/components/ValueBar.test.tsx` (the chip, the picker, the status line, the hint), `src/App.test.tsx` (the chip, Edit > Units), `src/lib/units.test.ts` (the choices), `e2e/units.spec.ts` (a cold open names the units; one pick makes a typed 300 come out as 300 mm; the choice survives a reload; Edit > Units). The other specs pick units through `setUnits` in `e2e/helpers.ts`.

## Implementation status (lane 30, orbit without a middle button)

- Issue #36: on a MacBook with only its trackpad, panning (two-finger click and drag, the right button) and zooming (pinch) worked and nothing orbited, because orbit was the middle button's alone. Two ways in, no kernel change:
  - **The Orbit tool (O) and the Pan tool (H)**, SketchUp 2017's keys, in a sixth rail group after Section (the same way lane 12 added Section's group; the group sits below the fold of the rail in a window under about 820 px tall, as Section nearly did, so the View menu lists both too: "Orbit O", "Pan H", checked while active). Under them a plain left-drag orbits (Shift pans) or pans. Esc goes back to the tool active before them (Select if that was a plugin's tool whose plugin has stopped). Glyphs are our own: a ball with a turning ring, an open hand.
  - **Alt (Option) + left-drag orbits, Alt+Shift pans**, in every tool whose `keepsAlt()` is false: all but Paint (Alt+click samples) and Section Plane (Alt reverses). A plugin's tool is treated as a built-in without an Alt meaning.
- How: the camera controller (`src/viewport/controls.ts`) asks its host what a left press does (`NavHost.leftButton`; the app answers with `leftButtonNav` in `src/tools/navigate.ts`) and, for "orbit" or "pan", runs the middle button's own start, move and end, so the pivot, the marker, the clamps and the look-at point are the same code. The controller hears the press before React does; the app drops that press and its double-click before the tool driver, and moves still reach the tool as during a middle-drag.
- A drag switched by Shift keeps the button it was pressed with (the switch used to take the button of the move that carried it, -1, so a middle-drag switched to a pan once and stayed one, and its release was heard only at the next move).
- An Alt tap (Move's autofold, Section Plane's reverse) now fires when Alt is let go with no key and no pointer press since it went down; it fired on the key going down, so holding Alt for an Alt+drag would have switched Move's autofold. Section Plane's Alt+click now places the plane reversed as the guide said (the tap on the way down used to reverse it first, and the click reversed it back).
- 2026-11-09, macOS: a left press with Control (not Cmd) is the right click, as in every Mac app (`isMacControlClick`, `src/lib/platform.ts`, with `isMac()`, the app's first OS check). `leftButtonNav` answers "pan" for it in every tool, the Orbit and Pan tools and Paint and Section Plane included, so it goes through the same left-button path; the drag keeps it from its press, through Control let go and Shift. Cmd stays the tools' Ctrl there. A tap of Control is its release with nothing between, on macOS only, as Alt's is.
- Tests: `src/viewport/controls.test.ts` (Alt+left: the same pivot and the same camera as a middle drag; Alt+Shift pans and Shift let go orbits; a plain left press in a tool is not taken; under Orbit and Pan), `src/tools/navigate.test.ts` (the rule per tool, Paint, Section, a plugin's tool), `src/App.test.tsx` (O, H, Esc back to the tool before, the View menu, the Alt tap), `e2e/orbit-trackpad.spec.ts`.

## Amendment: a status line's buttons answer once (2026-11-26, [#145](https://github.com/sawhorse3d/sawhorse/issues/145))

"Can carry actions" (above) holds as written. The actions' buttons, on the status line and on the notice over the model, now answer one click or one Enter: the second click of a double-click runs nothing, and the button gives up the focus, the one that answered as well as one a second click lands on (`answerOnce`, `src/components/answerOnce.ts`). With more than one set of unsaved work kept, an answer to "Restore unsaved work?" draws the next offer in the same place, and its button of the same name is the same element, so a double-click or a second Enter answered the next offer unread. Every message with buttons is a one-time answer (the offer's Restore and Discard, the Open button after Restore, a failed restore's Discard, the Cancel of an import or an open), so the rule holds for all of them.

## Amendment: the status line says when a long edit is running (2026-11-29, [#144](https://github.com/sawhorse3d/sawhorse/issues/144))

"Status line" (above) holds as written. Once a request to the kernel has waited about a second for its answer (`BUSY_AFTER_MS`, `src/kernel/client.ts`), the status line says "Working… N s" in place of the last step's words, and the cursor over the model is `progress`; both go when it answers. It names nothing but that something is running. A message with actions is left as it is. Nothing is blocked. A request's wait counts from its turn, the later of when it was sent and when the one before it was answered (`KernelClient.busySince`), and the app is told only of a wait that has lasted that second (`onBusy`), so short requests cost no drawing. The status line is a live region (`role="status"`). The seconds are `aria-hidden`, so they are not in its accessible text, which stays "Working…" while the count changes (read from the accessibility tree in a headless browser build): a reader is not given a new text every second. A real screen reader was not tried. The mark is `data-busy` on the status line and on the viewport, not `aria-busy`, which on a live region holds its words back.

## Amendment: interface size and high contrast (2026-12-30, [#205](https://github.com/sawhorse3d/sawhorse/issues/205))

The mock's colours and px sizes ("Build exactly the mock", above) hold as the **default**. Two per-viewer overrides sit beside it, in Edit > Settings… > Display: **Interface size** (100, 125, 150 %) and **Contrast** (Normal, High). Both are attributes on `<html>` (`data-ui-scale`, `data-contrast`) written by `src/lib/a11y.ts`, kept in `localStorage`, applied before the first paint in `src/main.tsx`.

- `--ui-scale` (`src/styles/tokens.css`) multiplies the sizes in `app.css` and `drawings.css` through `calc(... * var(--ui-scale))`: font sizes, the 20 px tool glyphs, the rail's width, dialog and menu widths. Gaps, borders and most padding keep their px, and so does the side panel's width, which is the viewer's to drag. The mock's default (no attribute) is `--ui-scale: 1`, so the approved mock is unchanged at 100 %.
- `data-contrast="high"` swaps the palette (near-black ink on white in light, white on near-black in dark; rules at about 6:1 and an accent at about 10:1) and keeps the tool key caps at full strength instead of the mock's 60 % opacity. The 3D view repaints on a contrast change: `Viewport.tsx` observes `data-contrast` beside `data-theme`.
- A menu, a submenu or a dialog stays inside the window at every size, from 1024 x 700 up. `src/components/inWindow.ts` places the menus and marks what is too tall (`data-tall`), and only what is marked scrolls: a box that can scroll is drawn on its own layer, which moves its text by a fraction of a pixel, and at 100 % the pixels are the mock's. A submenu is fixed to the window rather than laid out in its menu, since a menu that scrolls cuts off what is laid out in it.
- No kernel, `.shz` or golden change: both settings are UI only and per device.

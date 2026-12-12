# From an empty kitchen to parts on the bench

Each step: where to click, what you get, and the section of the long guide that covers it. The long guide is [CNC-CABINETS.md](CNC-CABINETS.md).

On an empty model, choose **Draw the room** or **Make cabinets** in the Outliner. Each opens its section in **Kitchen**. On first use, click **Enable Room layout…** or **Enable Cabinet…**, review the permissions and choose **Enable**. Press Tab after a jump to reach the first control in that section.

### Build a measured run

1. Draw the wall. Click **Run** in the Kitchen toolbar, click the start, point along the wall and type the length followed by Enter. You can also click both ends.
2. Choose **Lowers**, **Uppers** or **Both**. The countertop on an empty base run previews the space. Building only uppers replaces that empty run and removes its countertop.
3. Check the box depths and widths. A clear 56 in gives two 28 in cabinets per row. At one wall the starting 1/2 in allowance leaves 55 1/2 in, or two 27 3/4 in cabinets. The blue button builds the suggestion. The other width buttons build those layouts directly.
4. If you build lowers first, **Mirror** copies their widths and joints above them at the upper cabinet depth. **Choose different widths** opens a separate upper run. A window, tall cabinet or existing wall run can prevent a full match.

To fill just a gap, measure inside an existing run or use its **Fill** button. To change an individual box, click **Edit** and select it. Undo the Room fit, then any separate ladder, then the cabinets. Both rows of a paired build share one cabinet step.

### Work one cabinet at a time

**Room**, **Cabinet**, **Rows** and **Plugins** each fill the sidebar.

- In **Cabinet > Overview**, pick **Start from**. Use **Size** or **Layout** to change the design. Check the name and the message by **Generate** at the bottom.
- Press **Place** above the editor. Move the selected cabinet to the run and click to put it down. Press **Edit** to return to selection and change its settings in place.
- Press **Appliances**. Choose the kind, then place it in the model or add it to a run. **Edit** returns to your cabinet settings. Check the cabinet name before making another change.
- To start the next cabinet, use **New cabinet** at the bottom. **Add another like this** makes a copy.

### Editing a kitchen

Enable **Room layout** and **Cabinet generator** in Kitchen → Plugins. If you enabled Cabinet generator before it could ask Room for opening sizes, review the new request and enable it again.

- **Place** previews the front with a heavy line. With Snap on, move into the corner. If the first wall is blocked, look for the neighbouring wall and a green outline. Check the wall name before clicking.
- Type a width or depth in **Cabinet**. An existing ladder changes with the box. Occupied run ends and countertops follow in a separate Room undo step when needed. Undo the Room step first and the cabinet edit second. An allowance drawn past the row stays available. **Close gaps** moves that space to the free end of the run.
- Use **Uppers over it** in **Rows** to line up one upper with each base cabinet. Room labels the new row when it finishes fitting.
- Set the appliance dimensions and clearances in **Appliances** from your model's installation instructions. **Right of** and **Left of** allow for the appliance beside the end cabinet. **Above a refrigerator** uses its side and top clearances. A linked upper follows the appliance. If there is too little space, move or resize the upper first.
- In an existing file, press **Fit runs and tops to cabinets** in Room. This changes the runs and tops while keeping cabinet positions. Rows lists any cabinet opening that differs from the appliance. When ladders overlap, select the row and choose which ladder settings to keep before fitting the opening. The opening repair moves the row and uppers that match its bases exactly. Check the remaining door and drawer clearances in Rows before cutting.

### Shop setup and layout

1. **Project setup.** Click **Shop > Project setup…** (or the machine chip at the top right). Answer the hardware questions (the machine, the router or spindle). Under **Stock**, name each carcass sheet and type its caliper thickness. On the **Cabinets** step, under **Base**, pick **Toe kick in each cabinet** or **Ladder base, no toe kicks**. Further down, under the **Edges** heading, pick **Laminate facing** if you face edges with laminate. Click **Apply**.
   You get: the sheets, CNC setup and the new-cabinet thicknesses set once, as one undo step.
   Guide: [Set up your shop once](CNC-CABINETS.md#set-up-your-shop-once).

2. **Draw the room.** Choose **Kitchen > Room**. In the **Room layout** panel, open **Room**: pick **Wall** in the row at the top, then click the room's inside corners. Walls come out straight and catch the ends already drawn; pick **Half wall**, **Invisible**, **Walkway**, **Door** or **Window** as you go and the line carries on. Type a length and press Enter for an exact wall. The plan under the status line shows every length and says whether the walls close; **Change wall** corrects a length; **Raise the walls** when they agree. Open **Runs**: click **Draw a run**, then a wall where it starts and where it ends, or pick a wall under **Wall to fill** and click **Fill wall 2 with a run** (it names the wall). For cabinets back to back with no wall, paint that stretch **Invisible**. A door, window or walkway on a wall already drawn: pick it in the same row, then click its two edges on the wall.
   You get: walls, runs lettered A, B, C, and openings, all on the room's tags.
   Guide: [Lay out the whole kitchen](CNC-CABINETS.md#lay-out-the-whole-kitchen).

3. **Make cabinets.** In **Kitchen > Cabinet**, pick **Start from**, for example **Base · door and shelf**. Under **4 · Materials**, pick **Sheet**. Click **Generate** (the button says where the cabinet goes). The new cabinet is selected, so the panel now edits it. To make the next one, press **New cabinet** at the bottom of the editor (or click empty space), then pick **Start from** and click **Generate** again. For a row, pick **Where it goes** > **Right of** or **Left of** the last cabinet. Around a corner, pick **Around the corner, right of the row** (or left). For a dead corner, pick **Closing a dead corner, right of X** or **left**. For a blind end, pick **Blind corner base · door, blind right** under **Start from**, or set **11 · Ends, fillers and openings > Blind corner**.
   You get: a cabinet, selected. Each later change rebuilds it in place until you press **New cabinet**.
   Guide: [Make and edit a cabinet](CNC-CABINETS.md#make-and-edit-a-cabinet), [Build a row of cabinets](CNC-CABINETS.md#build-a-row-of-cabinets), [Blind corner base](CNC-CABINETS.md#blind-corner-base).

4. **Put them on runs.** Select the cabinet. Click **Place** above the editor, move the selected cabinet over the run and click to drop it. Or, for a cabinet on no run, press **Add Base 3 to run A**: it goes to the first free space that fits. Read the check at the top of the room panel. For space left over at a run's end, open **Rows and base frames** and press **Filler**, **Scribe filler**, **Make X wider**, **End panel** or **New cabinet**.
   To hang uppers over a row: select one of its cabinets and press **Uppers over it** (one upper per base cabinet, at the project's heights); then press **Make run B for them** in the Room panel.
   You get: each cabinet on its run, labelled (for example **A1 · Base 1**). Red lines in the check are things that do not fit.
   Guide: [Lay out the whole kitchen](CNC-CABINETS.md#lay-out-the-whole-kitchen), [End panels, fillers and appliance openings](CNC-CABINETS.md#end-panels-fillers-and-appliance-openings).

5. **Check rows and base frames.** Select a cabinet of the row and open **Rows and base frames**. Read **Differs from Project setup** at its top: it lists every cabinet in the model that differs, not only the row's. Press the button under the line that matches: **Remove its toe kick**, **Use the laminate facing**, or choose its sheet in **4 · Materials**. For a base frame under the row, press **Put the row on a base frame** after reading its cut list.
   You get: the row named with its length and depth. Each fix is one undo step.
   Guide: [Put a row on a base frame](CNC-CABINETS.md#put-a-row-on-a-base-frame).

6. **Nest.** In the **Nesting** section, your sheets are the ones Project setup made (**Stock…** shows and edits them). Turn on **Share sheets** to let parts of the same plywood share a sheet (it is off to start). For parts longer than the bed, turn on **Track saw what won't fit**.
   You get: the parts placed on sheets, with the count of sheets and loads.
   Guide: [Nest the parts and save the CNC files](CNC-CABINETS.md#nest-the-parts-and-save-the-cnc-files). Share sheets has no section yet.

7. **Save the job's files.** In the **Nesting** section, click **CNC files**, or **Carbide Create files** for `.c2d` files with the toolpaths already set. Chrome and Edge ask once for a folder. Other browsers save one .zip.
   You get: a job folder, for example `Kitchen 2026-12-03/`, with `Run sheet.txt` (or `Job sheets.txt`) at its top and the sheets in `CNC/`. A second save that day is `Kitchen 2026-12-03 (2)/`.
   Guide: [Nest the parts and save the CNC files](CNC-CABINETS.md#nest-the-parts-and-save-the-cnc-files), [Or save Carbide Create files, already set up](CNC-CABINETS.md#or-save-carbide-create-files-already-set-up).

8. **Build the plans.** Click **Shop > Build plans (PDF)…** (also **Build plans** beside the file buttons in Nesting).
   You get: `Plans/Install plan.pdf`, a page per wall, `Plans/Assembly sheets.pdf`, a page per cabinet, and `Plans/Parts checklist.pdf`, every piece to tick off in the order to assemble, all in the job folder.
   Guide: [Build plans: the install plan and the assembly sheets](CNC-CABINETS.md#build-plans-the-install-plan-and-the-assembly-sheets).

9. **Have it reviewed.** Click **Shop > Review file (.zip)…**. It saves `Kitchen review 2026-12-03.zip`. Attach the .zip to a chat agent and say: "This is a Sawhorse review. Read the review file's `readme`, run `review-check.mjs` on it, then check my kitchen. List errors first, then doubts, then suggestions. Name each cabinet by its label and give numbers." A chat that cannot open a .zip takes the `.json` alone. Optional, with Node 18 or newer: `node review-check.mjs "Kitchen review 2026-12-03.json"`.
   You get: the .zip with the review file (`.json`), `review-check.mjs` and `REVIEW.md`.
   Guide: [Have a chat agent review the kitchen](CNC-CABINETS.md#have-a-chat-agent-review-the-kitchen), and [REVIEW.md, for the owner](REVIEW.md#for-the-owner).

10. **At the machine.** Open each `.c2d` in `CNC/` in Carbide Create, watch the simulation, save it there, and cut. Open `Run sheet.txt` for the order, the bits, the dial and feeds, where to stop, and each part's label.
    You get: one sheet per `.c2d`, cut in the order the run sheet gives.
    Guide: [Set up the CAM job](CNC-CABINETS.md#set-up-the-cam-job), [Test cuts](CNC-CABINETS.md#test-cuts-prove-the-setup-before-the-real-sheet), and for the `.c2d` files, [Skip the setup](CAM-CARBIDE-CREATE.md#skip-the-setup-carbide-create-files).

## When something is wrong

| What you see | What to press |
|---|---|
| Room check: a cabinet past its run's end, or gaps between cabinets | **Close gaps in run A** |
| Room check: a run shorter than its cabinets | **Change run**, or make a cabinet narrower |
| Room check: a base run crosses a door | **Stop run A at the door** |
| Room check: two cabinets overlap | Place one again |
| Room check: labels out of date | **Label cabinets** |
| Room check: cabinets on no run | **Add Base 3 to run A**, or **Place a cabinet** and click the run |
| Rows and base frames: "has a toe kick" under a ladder base | **Remove its toe kick** |
| Rows and base frames: "edges are not the facing" | **Use the laminate facing** |
| Rows and base frames: a thickness is not a project sheet | Choose its sheet in **4 · Materials** |
| Blind corner warning: a cabinet stands round a corner in front of another's fronts | **Make Base 1 blind: right end in the corner** |
| A cabinet's label is gone after a rebuild | **Label cabinets** in the room check |
| Carbide Create files or CNC files refused | Read the reason in the Nesting section and fix that item; nothing is saved until it passes |
| The save gives one .zip, not a folder | Use Chrome or Edge, which ask for a folder once |

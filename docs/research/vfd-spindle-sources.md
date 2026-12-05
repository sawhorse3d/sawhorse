# VFD spindle: sources

Read 2026-12-05, before the Carbide 3D 65 mm VFD spindle arrives (the week of 2026-12-07). It replaces the Carbide Compact Router on the Shapeoko 5 Pro. Earlier notes from 2026-11-29 are folded in. Nothing here is built into the app yet: [`docs/ROADMAP.md`](../ROADMAP.md), "Now: the VFD spindle", says what will be and in what order.

Carbide 3D's own pages are marked **[Carbide]**. Forum posts are marked **[forum]**: they are opinions or one user's report, never a spec.

## The spindle

| Fact | Source |
|---|---|
| 65 mm, air-cooled, enclosed VFD, 110 V, 12 A, 1,200 W rated | **[Carbide]** [65 mm VFD spindle, ER-16 guide](https://guides.carbide3d.com/65mm-vfd-er16/) (the older `carbide3d.com/hub/docs/65mm-er16-spindle/` redirects there) |
| 8,000 to 24,000 RPM, ±5%; "RPM is fully controlled by your G-code" (no dial) | **[Carbide]** same guide |
| ER-16 collets in the kit: 1/8, 1/4 and 3/8 in. No 8 mm collet in the kit. ER16M nut; 22 mm wrench for the nut, 16 mm for the shaft | **[Carbide]** same guide |
| Needs a 15 A outlet at 110 V; run it at 15 to 30 °C | **[Carbide]** same guide |
| A warm-up cycle in Carbide Motion's Quick Actions: before cutting, after more than 2 days idle, or below 15 °C | **[Carbide]** same guide |
| Shapeoko 5 Pro mounting: the mount moves to the middle M6 holes (four M6 x 35), and the nose sits 4 to 5 in below the mount's bottom "for most users" | **[Carbide]** same guide |
| Collet: put the collet in the nut first, then the bit, at least to the back of the collet; take the bit out before separating the nut | **[Carbide]** same guide |
| Fault codes: Err01 over-current, Err04 and Err08 supply voltage (110 V ±10%), Err31 spindle wiring | **[Carbide]** same guide |
| Carbide Motion: run the New Machine Setup Wizard and choose "VFD Spindle"; BitRunner off; the Spindle Enable button must be lit | **[Carbide]** guide; [forum] [troubleshooting thread](https://community.carbide3d.com/t/shapeoko-5-spindle-vfd-troubleshooting/79582) |

**Not published by Carbide:** a collet-nut torque, a runout check, and a power or torque curve against RPM. One forum reply says the spindle "will never need its full 1.2 kW unless you stall it" ([forum](https://community.carbide3d.com/t/65mm-vfd-spindle-power-requirements/79407)). Generic VFD writing on torque at low speed is about other spindles and is not used here.

**8 mm ER-16 collet:** Carbide 3D sells none that was found. Third-party ones exist: Techniks 04216-08 (already in [`docs/HARDWARE.md`](../HARDWARE.md)), Southeast Tool SE04216-8mm, Holex 308920-8. Fit against this spindle is not confirmed by Carbide.

## The bits

| Fact | Source |
|---|---|
| #213: 8 mm rougher, 8 mm shank, for VFD spindles only (not the Compact Router); speeds and feeds are in Carbide Create 834 and later | **[Carbide]** [#213 shop page](https://shop.carbide3d.com/products/213-8mm-roughing-cutter) |
| #214: 8 mm compression, same notes | **[Carbide]** [#214 shop page](https://shop.carbide3d.com/products/214-8mm-compression-cutter) |
| Carbide Create's own library (read from the app on 2026-11-29): both bits 26 mm of flute; #213 3 flutes, #214 2 flutes. Shapeoko hardwood: 1,500 mm/min, plunge 300, 18,000 RPM, 0.75 mm a pass. Softwood: 1,800, plunge 350, 18,000, 1.5 mm. Carbide labels all of these untested. No plywood or MDF table. | **[Carbide]** Carbide Create's built-in tool tables (`Carbide 3D+Shapeoko+<material>.csv` inside the app) |
| The #214's up-cut length (where the up-shear part ends) | **Not published.** The shop page's spec fields are blank. It has to be measured on the bit. |
| A compression bit's first pass should go "a tad deeper" than the up-cut part, or the top face tears | [forum] [Nomad #214 cut depth](https://community.carbide3d.com/t/nomad-214e-cut-depth/104023) (one user's test on scrap); trade: [WOODWEB, melamine chipping](https://woodweb.com/knowledge_base/Melamine_Chipping.html) |
| Carbide's 0.75 to 1.5 mm passes are "ridiculously conservative" for 8 mm bits | [forum] same Nomad thread (opinion) |

Carbide's passes are shallower than any compression bit's up-cut part, so they cannot be used as written on laminated sheet: the first pass would cut the top face with up-shear.

## Carbide Create and Carbide Motion

| Fact | Source |
|---|---|
| RPM is set per tool in Carbide Create; 24,000 is the top speed it will program | [forum] [VFD spindle speed](https://community.carbide3d.com/t/vfd-spindle-speed/73897), [VFD max speed](https://community.carbide3d.com/t/question-about-vfd-max-speed/68479) |
| Carbide Create writes `M3S<rpm>`; the post must be Shapeoko | [forum] [Fusion post, VFD not starting](https://community.carbide3d.com/t/fusion-360-post-vfd-not-starting/65549) |
| With the VFD chosen, "ask for router speed" is greyed out | [forum] VFD spindle speed thread |
| Build 764 asked to set 24,000 RPM after Start; whether 876 still does is not known | [forum] [VFD not respecting RPM](https://community.carbide3d.com/t/carbide-vfd-not-respecting-rpm/67404) |
| The VFD's display can read below the speed asked for: 16,350 at 18,000 in one report, 22,380 at 23,999 in another; 5 to 10% under at high speed | [forum] [VFD speeds, 5 Pro](https://community.carbide3d.com/t/vfd-speeds-5-pro/67551), VFD spindle speed thread |
| How a .c2d file stores the machine's spindle choice | **Not public.** To be read from a file the owner saves in Carbide Create, the way the toolpath fields were ([`docs/CAM-CARBIDE-CREATE.md`](../CAM-CARBIDE-CREATE.md)). |

## Things owners report in the first week (all forum)

- **Dust shoe:** the spindle is longer than the router, and a sweep boot may need the higher mount ([65 mm spindle height](https://community.carbide3d.com/t/65mm-spindle-height-on-new-5pro-part-2/87913)).
- **GFCI:** some outlets with ground-fault protection trip on VFD noise. Ask a licensed electrician; do not take the forum's word ([GFCI and spindle problems](https://community.carbide3d.com/t/gfci-and-spindle-problems/71483)).
- **BitSetter:** re-measure tools after the swap. No Carbide note on it was found.
- **Hearing:** "use hearing protection even for the quieter setup" (Carbide staff, in the power thread).

## What only the shop can measure

1. The #214's up-cut length and flute count (calipers and eyes), and the #213's flute count.
2. Which 8 mm ER-16 collet is on hand, and that it seats fully in the nut.
3. Runout, with a dial indicator if one is on hand.
4. The VFD's displayed RPM at 8,000, 16,000, 18,000 and 24,000 (`M3 S8000` and so on in Carbide Motion's MDI, then `M5`).
5. Clearance from the shortest bit to the spoilboard, and the dust shoe's fit.
6. Whether Carbide Create 876 shows the 24,000 RPM prompt.

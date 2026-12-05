# The VFD spindle: first day

For swapping the Carbide Compact Router for the Carbide 3D 65 mm VFD spindle on the Shapeoko 5 Pro. Every step is from [Carbide's guide](https://guides.carbide3d.com/65mm-vfd-er16/) unless it says otherwise. Sources and what is still unknown: [`docs/research/vfd-spindle-sources.md`](research/vfd-spindle-sources.md).

> Carbide's guide is the authority. If anything here disagrees with it, follow the guide and tell us.

## Before you start

- **Power:** a 15 A outlet at 110 V. Whether it can be a GFCI outlet is a question for a licensed electrician: some owners report trips from VFD noise.
- **Room temperature:** 15 to 30 °C (59 to 86 °F).
- **On hand:** the kit's 22 mm and 16 mm wrenches, the **8 mm ER-16 collet** for the #213 and #214 (the kit has only 1/8, 1/4 and 3/8 in), calipers, and hearing protection.

## Mount and wire

1. Jog the carriage to the front with Z in the middle, then power off and unplug the machine.
2. Take out the Compact Router and its cable.
3. Move the spindle mount to the **middle M6 holes** (four M6 x 35). Lower the spindle until its nose is **4 to 5 in below the mount's bottom**.
4. Run the spindle cable through the drag chain with slack, and check that nothing pinches through the full travel.
5. Connect the VFD as the guide shows: the Pro adapter (communication) cable, the spindle's power lead and the mains cable. Keep the VFD's vents clear.

## Carbide Motion

6. Power on. Run the **New Machine Setup Wizard** and choose **VFD Spindle**. Turn **BitRunner off**.
7. Power the VFD and press **Spindle Enable** (it must be lit, or the spindle will not run).
8. Run the **warm-up cycle** from **Quick Actions**. Run it again before cutting after more than 2 days idle, or below 15 °C.
9. **Check the speeds.** In the MDI, send `M3 S8000` and read the VFD's display, then `M3 S16000`, `M3 S18000` and `M3 S24000`. Stop with `M5`. Write the four readings down: forum owners report 5 to 10% under at high speed (opinion), and Sawpeoko will keep your own correction.
10. **Re-measure your tools.** The spindle is a different length than the router: let the BitSetter measure each bit again.

## Collets and bits

11. Seat the **collet in the nut first**, then put the bit in at least to the back of the collet, and snug the nut with both wrenches. Carbide gives no torque figure.
12. To change bits, take the bit out before separating the nut from the collet.
13. **Measure the #214 compression bit** with calipers: its **up-cut length** (from the tip to where the flutes change direction), its flute count and its flute length. Do the same for the #213 (flutes). Sawpeoko needs the up-cut length before it will cut a laminated sheet with the #214: its first pass has to go deeper than that.
14. Check the clearance from the shortest bit to the spoilboard, and that the dust shoe fits. The spindle is longer than the router.

## Carbide Create (876)

15. Set the machine to the **Shapeoko 5 Pro with the VFD spindle**, and keep the post processor on **Shapeoko**. RPM is then set per tool and goes into the file (`M3 S…`). There is no dial.
16. Note whether Carbide Create asks to set 24,000 RPM when a job starts. An older build did (forum).
17. **Save one small file in Carbide Create with the spindle chosen and send it over.** It shows how the file stores the spindle, so Sawpeoko's own files can match it. This is the same probe method that confirmed the toolpath fields.

## First cut

18. Use scrap of the real sheet. Cut one slot with the #214, its first pass deeper than the up-cut length, and look at both faces for chipping.
19. Keep the readings from steps 9, 13 and 14, and the test slot. They go into Project setup when the spindle work lands ([`docs/ROADMAP.md`](ROADMAP.md), "Now: the VFD spindle").

## If it stops

- The guide lists the VFD's fault codes: Err01 over-current, Err04 or Err08 supply voltage (110 V ±10%), Err31 spindle wiring.

# Shapeoko 5 Pro roadmap: sources

Read 2026-12-05 for the plan at the top of [`docs/ROADMAP.md`](../ROADMAP.md). Vendor pages are marked **[vendor]**. Forum and trade posts are marked **[forum]** or **[trade]**: they are opinions, never a spec. Where nothing could be read, that is said.

## The machine

| Fact | Source |
|---|---|
| Ships with no spindle; a 65 mm mount takes the Carbide Compact Router or the VFD spindle; BitSetter included; 16 mm X/Y ballscrews | **[vendor]** [Shapeoko 5 Pro specs](https://carbide3d.com/shapeoko/shapeoko5pro-specs/) (the page's table did not render; read from its summary) |
| 4 x 4 work area about 48.7 x 48.7 in | Secondary: [Easel's machine page](https://easel.com/partners/machines/carbide3d-shapeoko-5-pro). Not confirmed on Carbide's own page. |
| Moves "up to 5,000 mm/min" | [forum] quoted from Carbide's design team, [Introducing the Shapeoko 5 Pro](https://community.carbide3d.com/t/introducing-the-shapeoko-5-pro/52365). **Not in a readable spec**: a machine-time estimate must start from a typed value. |
| Compact Router dial speeds | Two retailers disagree with each other. The app keeps Carbide's own shop-page table and a 2020 staff chart (`src/cam/data.ts`, [`feeds-speeds-sources.md`](feeds-speeds-sources.md)). |

## Carbide Create and Carbide Motion

| Fact | Source |
|---|---|
| Core and Pro have the same 2D and 2.5D design and V-carving. Pro only: 3D, rest machining, ramped entry, **toolpath tiling** (projects bigger than the bed), and G-code for other machines. Core writes G-code for Carbide machines only. | **[vendor]** [Core vs Pro](https://carbide3d.com/carbidecreate/core-vs-pro/) |
| Carbide Motion takes G-code from other programs. G40, G43, G49 and G54 to G59 are accepted and ignored. | **[vendor]** [Carbide Motion](https://carbide3d.com/carbidemotion/), [supported G-codes](https://carbide3d.com/hub/faq/supported-gcodes) |
| VCarve's inch post runs; a Fusion 360 header was refused | [forum] [VCarve to Carbide Motion](https://community.carbide3d.com/t/vcarve-gcode-output-file-to-cm-compatible-format/4243), [Fusion post not recognised](https://community.carbide3d.com/t/fusion-360-post-prosses-nc-file-not-recognized-grbl-carbide-3d-processo-selected/19812) |
| Tabs: no Carbide feature page was found | Not found |

## What Shapeoko cabinet makers ask for (all opinion)

- **Holding a sheet:** screws, weights, tabs, vacuum ([workholding for nested cabinetry](https://community.carbide3d.com/c/how-to/workholding/38), [holding down material](https://community.carbide3d.com/t/holding-down-material/83319), [tab tear-out](https://community.carbide3d.com/t/how-do-i-avoid-tab-tear-out/64641)). Vacuum is called the only way to hold a whole sheet flat ([Sawmill Creek](https://sawmillcreek.org/goto/post?id=2825098)).
- **Order:** pockets first, outlines last, so a part keeps its stock around it ([toolpath ordering strategy](https://community.carbide3d.com/t/toolpath-ordering-strategy/34544)).
- **Tool changes:** extra BitSetter trips cost time ([skipping trips to the BitSetter](https://community.carbide3d.com/t/skipping-unnecessary-trips-to-the-bitsetter/43091), [unnecessary movement](https://community.carbide3d.com/t/project-setup-efficiency-unnecessary-movement/77720)).
- **Dogbones:** drawn into the design by hand ([a box in a few toolpaths](https://community.carbide3d.com/t/a-box-in-2-or-3-or-4-maybe-5-toolpaths-and-a-few-operations/47039/9)).
- **Melamine and HPL:** too light a chipload rubs and chips, and a compression bit wants a lead-in, not a plunge. [trade] [WOODWEB: melamine chipping](https://woodweb.com/knowledge_base/Melamine_Chipping.html), [feed and depth in melamine](https://woodweb.com/knowledge_base/Feed_Rate_and_Cut_Depth_for_Melamine.html), [chip-out on HPL](https://woodweb.com/knowledge_base/Chipout_on_HPL_panels.html). Feed charts are starting points: [ToolsToday](https://toolstoday.com/learn/why-feed-rate-recommendations-arent-speed-limits).

## What cabinet software offers

- **Mozaik:** true-shape nesting, posts for many machines, simulation, part labels, job costing. **[vendor]** [feature comparison](https://www.mozaiksoftware.com/products/feature-comparison), [Mozaik CNC](https://www.mozaiksoftware.com/mozaik-products/mozaik-cnc)
- **Cabinet Vision:** programs routers, drilling machines, panel saws and edgebanders. **[vendor]** [xOptimizer](https://hexagon.com/products/cabinet-vision-xoptimizer)
- **Not read:** each program's edge-banding reports, remnant tracking and line boring in detail. Check them before building those items.

## What keeps woodworkers in SketchUp

- **OpenCutList:** cut lists, diagrams, labels, cost. [project](https://opencollective.com/lairdubois-opencutlist-sketchup-extension); woodworkers call a cut list with diagrams the most useful plugin ([Woodcraft, opinion](https://www.woodcraft.com/blogs/shop-knowledge-guides/the-best-of-sketchup)).
- **Joint Push Pull** and **Follow Me** ([SketchUcation](https://sketchucation.com/plugin/715-jointpushpull), [SketchUp blog](https://blog.sketchup.com/home/sketchup-extensions-i-wish-i-knew-about-sooner-as-an-architectural-designer)).
- **Cabinet and CNC extensions:** AD Wood, Fabber ([SketchUp blog](https://sketchup.trimble.com/en/blog/article/accelerate-your-woodworking-workflow-with-fabber)), EZ Cabinet ([forum](https://forums.sketchup.com/t/i-built-a-cabinet-extension-that-fits-into-a-existing-sketchup-workflow/349357)).
- **Why people stay:** no study or survey was found; the list in the roadmap is from the features above and Sawhorse's own "Not yet" list.

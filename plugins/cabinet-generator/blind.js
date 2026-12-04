// @ts-check
// A blind corner base: a wide base cabinet that runs into an inside corner. The next cabinet
// stands round the corner, turned a quarter, in front of one end of it; the part of the front
// hidden behind that neighbour has no door. Beside the door is a fixed panel in door plywood,
// screwed to a stile of carcass plywood behind it. Pure geometry, refusals and shop rows: build()
// in cabinet.js makes the door and the parts from them. A cabinet with `blind: "none"` never
// calls this (docs/research/blind-corner-sources.md).
//
// Axes are the cabinet's (cabinet.js): x across from its left side, y = 0 the carcass front with
// the fronts in front of it at negative y, z up. Written for "right" (the right end in the
// corner); "left" is the exact mirror about x = W/2.
const IN = 0.0254;
const MM = 0.001;

/** The stile behind the blind panel: 4 in (inch), 100 mm (metric). Sawhorse's starting value,
 * not a standard: no source gives a frameless blind stile. @param {boolean} metric */
export const blindStile = (metric) => (metric ? 100 * MM : 4 * IN);

/** Whether a cabinet is a blind corner base. @param {{ blind: string }} s */
export const blindOn = (s) => s.blind === "left" || s.blind === "right";

/**
 * Where the door's blind edge, the panel and the stile are, across the cabinet. W is the width,
 * g the gap, B the blind width (the corner end of the carcass to the door's edge line), P the
 * panel's width, S the stile's. Right: the door ends at W - B - g/2, the panel runs from
 * W - B + g/2 for P, the stile from the same line for S. `hinge` is the door's: the end away from the corner.
 * @param {{ blind: string, width: number, gap: number, blindWidth: number, blindPanel: number }} s @param {boolean} metric
 * @returns {{ side: "left" | "right", hinge: "left" | "right", door: number, panel: [number, number], stile: [number, number] }}
 */
export function blindLayout(s, metric) {
  const { width: W, gap: g, blindWidth: B, blindPanel: P } = s;
  const S = blindStile(metric);
  if (s.blind === "right") {
    const x = W - B + g / 2;
    return { side: "right", hinge: "left", door: W - B - g / 2, panel: [x, x + P], stile: [x, x + S] };
  }
  const x = B - g / 2;
  return { side: "left", hinge: "right", door: B + g / 2, panel: [x - P, x], stile: [x - S, x] };
}

/**
 * What cannot be built, as a message that says what to change, or null. The door's own limits
 * (too wide, no room left) are build()'s, with the door.
 * @param {import("./cabinet.js").Sizes} s @param {boolean} metric @param {(m: number) => string} say a length as text
 * @returns {string | null}
 */
export function blindIssue(s, metric, say) {
  if (!blindOn(s)) return null;
  if (s.layout !== "doors") return "A blind corner base takes the Doors layout (shelves are fine): set Style to Doors and shelves, or Blind corner to None.";
  if (s.front !== "overlay") return "A blind corner base takes full overlay fronts: set Fronts to Full overlay, or Blind corner to None.";
  if (!(s.blindWidth > 0)) return "The blind width must be more than 0: it runs from the corner end of the cabinet to the door's edge.";
  const S = blindStile(metric);
  if (!(s.blindPanel >= S - 1e-9)) return `The blind panel is narrower than the ${say(S)} stile behind it: make the panel at least ${say(S)} wide.`;
  const L = blindLayout(s, metric);
  const past = Math.max(L.panel[1] - s.width, -L.panel[0]);
  if (past > 1e-9) return `The blind panel runs ${say(past)} past the cabinet's end: make the blind width larger, or the panel narrower.`;
  const t = s.thickness;
  if (L.stile[0] < t - 1e-9 || L.stile[1] > s.width - t + 1e-9) return "The blind stile would stand in a side of the cabinet: change the blind width, or make the panel narrower.";
  return null;
}

/**
 * The Hand rows of Cuts and holes: the stile's fastening and the panel's, and the hinge side.
 * @param {import("./cabinet.js").Sizes} s @param {boolean} metric
 * @param {{ say: (m: number) => string, exact: (m: number) => string, panelHeight: number, stileHeight: number }} f
 * @returns {string[][]}
 */
export function blindRows(s, metric, f) {
  const L = blindLayout(s, metric);
  const t = s.thickness;
  // The panel is door plywood: the doors' own thickness when they are cut from another sheet
  // than the box (cabinet.js doorThick; not imported here, cabinet.js imports this file).
  const td = s.doorThickness > 0 ? s.doorThickness : t;
  const S = blindStile(metric);
  const top = s.top === "stretchers" ? "front stretcher" : "top";
  return [
    ["Blind stile", `${f.say(S)} wide, ${f.exact(t)} thick, ${f.say(f.stileHeight)} tall, carcass plywood, grain up its height. Butted, nothing cut: stand it on the bottom with its face flush with the carcass front, ${f.say(L.stile[0])} from the cabinet's left side, behind the blind panel. Screw down through the ${top} and up through the bottom into its ends; not drilled`, "-", "-", "Hand"],
    ["Blind panel", `${f.say(s.blindPanel)} x ${f.say(f.panelHeight)} in door plywood, ${f.exact(td)}, fixed (no hinges, no holes), ${f.say(s.gap)} from the door's edge: screw it to the blind stile from inside the cabinet`, "-", "-", "Hand"],
    ["Door", `Hinged on the ${L.hinge} end, away from the corner, so it opens away from the corner. Makers hinge this door from the blind panel on a blind corner hinge; this is ordinary CLIP top hinges on the cabinet's side`, "-", "-", "Check"],
  ];
}

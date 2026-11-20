// F4: a Drilling toolpath that cannot cut its layer (a joint, or a hole wider than the bit) becomes
// a Pocket toolpath with the same bit. Only when that bit fits every shape and reaches all of it;
// otherwise a smaller bit or a redrawn shape is the person's call.
import { mm, type Decide, type Json } from "./fix-edit";
import { fitBit } from "./fit";
import { flatten } from "./geometry";
import type { C2dShape } from "./model";
import { unreached } from "./reach";
import { wideHole } from "./rules-tool";

/** The keys of a Pocket toolpath as Carbide Create 876 writes them, from the Drilling toolpath's. */
function pocketJson(j: Json, d: number, name: string): Json {
  const pocket: Json = {
    angle: 0, climb: false, enable_ramping: false, enable_rest: false, enabled: j.enabled, end_depth: j.end_depth, name,
    ramp_angle: 20, rest_diameter: d, speeds: j.speeds, start_depth: j.start_depth, stepdown: j.stepdown, stepover: d / 2,
    stock_to_leave: 0, tolerance: 0.01, tool: j.tool, toolpath_group: j.toolpath_group, toolpath_layers: j.toolpath_layers,
    elements: j.elements, type: "pocket_toolpath", use_parallel: false, uuid: j.uuid, version: 1,
  };
  return Object.fromEntries(Object.entries(pocket).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** Does a bit of this diameter fit the shape (closed, room for the bit) and reach all of it? */
function bitSuits(s: C2dShape, d: number): boolean {
  const rings = flatten(s);
  return rings !== null && rings.every((r) => r.closed) && fitBit(rings, d / 2) === "fits" && unreached(rings, d / 2) === null;
}

export const drillToPocket: Decide = (x) => {
  const tp = x.tp;
  if (tp.type !== "drilling_toolpath") return null;
  const wanted = x.cuts.every((c) => (c.info.kind === "pocket" || wideHole(c.info, tp)) && c.shapes.length > 0 && c.shapes.every((s) => bitSuits(s, tp.toolDiameter)));
  if (!wanted) return null;
  const joint = x.cuts.some((c) => c.info.kind === "pocket");
  const run = (j: Json): Json => pocketJson(j, tp.toolDiameter, String(j.name ?? "").replace("Drilling", joint ? "Pocket" : "Pocket (holes)"));
  return { text: `Drilling → Pocket toolpath, same ${mm(tp.toolDiameter)} mm bit, stepover half the bit, no Stock to Leave`, run };
};

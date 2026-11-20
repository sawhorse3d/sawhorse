// One toolpath's JSON as a C2dToolpath: what it cuts, how deep, which side, tabs, passes, speeds.
// A field that is missing or not understood is null (or false), never a guess; the rules decide
// what a null means. Returns a text instead when the toolpath's basics cannot be read.
import type { C2dToolpath } from "./model";
import { depthNum, isObj, num, strs } from "./read-util";

/** The tool's number as Carbide Create shows it: the model if it has one, else the number. */
function toolNumber(tool: Record<string, unknown>): string {
  if (typeof tool.model === "string" && tool.model !== "") return tool.model;
  return typeof tool.number === "number" || typeof tool.number === "string" ? String(tool.number) : "";
}

/** A cutout's depth is its cut depth plus its break-through; an unreadable break-through is no depth. */
function cutoutDepth(cut: number | null, through: unknown, breakThrough: number | null): number | null {
  if (cut === null) return null;
  if (through === undefined || through === null) return cut;
  return breakThrough === null ? null : cut + breakThrough;
}

const NUMBERS = ["stock_to_leave", "stepdown", "depth_per_pass", "stepover", "tab_height", "ofset_dir"];
const FLAGS = ["ignore_tabs", "flip_inside_outside"];

/** A setting that is there but is not a number (or not a true/false) is not read as a default. */
function garbled(j: Record<string, unknown>): boolean {
  const sp = isObj(j.speeds) ? j.speeds : {};
  const badNum = (o: Record<string, unknown>, k: string) => o[k] !== undefined && num(o[k]) === null;
  return NUMBERS.some((k) => badNum(j, k)) || ["feedrate", "plungerate", "rpm"].some((k) => badNum(sp, k)) || FLAGS.some((k) => j[k] !== undefined && typeof j[k] !== "boolean");
}

export function readToolpath(id: number, j: Record<string, unknown>, thickness: number | null): C2dToolpath | string {
  const tool = j.tool;
  const layers = strs(j.toolpath_layers ?? []);
  const shapes = strs(j.elements ?? []);
  const d = isObj(tool) ? num(tool.diameter) : null;
  if (typeof j.type !== "string" || typeof j.enabled !== "boolean" || !layers || !shapes || !isObj(tool) || d === null || d <= 0 || garbled(j)) return "a toolpath's fields";
  const cutout = j.type === "cutout";
  const speeds = isObj(j.speeds) ? j.speeds : {};
  const breakThrough = cutout ? depthNum(j.break_through, thickness) : null;
  const cut = depthNum(j.cut_depth, thickness);
  return {
    id,
    name: typeof j.name === "string" ? j.name : j.type,
    type: j.type,
    enabled: j.enabled,
    groupOff: false,
    layers,
    shapes,
    depth: cutout ? cutoutDepth(cut, j.break_through, breakThrough) : depthNum(j.end_depth, thickness),
    startDepth: depthNum(j.start_depth, thickness),
    stockToLeave: num(j.stock_to_leave) ?? 0,
    toolDiameter: d,
    offsetDir: j.type === "contour" ? num(j.ofset_dir) : null,
    flipped: cutout && j.flip_inside_outside === true,
    ignoreTabs: j.ignore_tabs === true,
    tabHeight: num(j.tab_height),
    breakThrough,
    passDepth: num(cutout ? j.depth_per_pass : j.stepdown),
    stepover: num(j.stepover),
    feed: num(speeds.feedrate),
    plunge: num(speeds.plungerate),
    rpm: num(speeds.rpm),
    toolNumber: toolNumber(tool),
    toolVendor: typeof tool.vendor === "string" ? tool.vendor : "",
    toolType: num(tool.type),
    toolAngle: num(tool.angle),
    toolCorner: num(tool.corner_radius),
  };
}

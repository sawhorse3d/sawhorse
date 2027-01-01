// The tool rail. Keys are the SketchUp-2017 defaults people's hands already know
// (ADR-0003); glyphs are our own (see components/glyphs.tsx).

export type BuiltinToolId =
  | "select" | "erase"
  | "line" | "rect" | "circle" | "arc"
  | "pushpull" | "move" | "rotate" | "scale" | "offset" | "follow"
  | "tape" | "dim" | "paint"
  | "section"
  | "orbit" | "pan";

/** A plugin's tool (lane 11): `plugin:<plugin id>/<tool id>`. */
export type PluginToolId = `plugin:${string}`;

export type ToolId = BuiltinToolId | PluginToolId;

export interface ToolDef {
  id: ToolId;
  /** Short label under the glyph. */
  label: string;
  /** KeyboardEvent.key that activates the tool (lower case; " " is Space; "" for none). */
  key: string;
  /** What the key cap in the rail shows. */
  keyCap: string;
  /** Status-bar hint shown when the tool is active. */
  hint: string;
  /** Value Control Box label, or null when the tool takes no typed value. */
  vcb: string | null;
  /** Plugin tools: an SVG path (24 x 24) for the rail, and the plugin's name. */
  icon?: string;
  plugin?: string;
}

export const TOOL_GROUPS: ToolDef[][] = [
  [
    { id: "select", label: "Select", key: " ", keyCap: "␣", hint: "Click an entity. Drag for a window. Double-click a group to edit it. Alt+drag orbits.", vcb: null },
    { id: "erase", label: "Erase", key: "e", keyCap: "E", hint: "Click or drag over edges, guides, dimensions. Ctrl softens and smooths, Shift hides, Ctrl+Shift unsoftens.", vcb: null },
  ],
  [
    { id: "line", label: "Line", key: "l", keyCap: "L", hint: "Click to start. Type a length and press Enter. Closed loops form faces.", vcb: "Length" },
    { id: "rect", label: "Rect", key: "r", keyCap: "R", hint: "Click two corners. Type 24,12 for exact size.", vcb: "Dimensions" },
    { id: "circle", label: "Circle", key: "c", keyCap: "C", hint: "Click center, then radius. Type a radius and press Enter.", vcb: "Radius" },
    { id: "arc", label: "Arc", key: "a", keyCap: "A", hint: "Two-point arc. Click ends, then bulge. Type a radius or 12s for segments.", vcb: "Bulge" },
  ],
  [
    { id: "pushpull", label: "Push", key: "p", keyCap: "P", hint: "Click a face and move. Type 3/4 for 3/4 in. Double-click repeats the last distance.", vcb: "Distance" },
    { id: "move", label: "Move", key: "m", keyCap: "M", hint: "Click, move, click. Ctrl copies. Type 36 then x3 for an array.", vcb: "Distance" },
    { id: "rotate", label: "Rotate", key: "q", keyCap: "Q", hint: "Set the protractor on a face, click the start angle, then the end. Type 90.", vcb: "Angle" },
    { id: "scale", label: "Scale", key: "s", keyCap: "S", hint: "Drag a grip. Type 2 for 2x, or 48in for an absolute size.", vcb: "Scale" },
    { id: "offset", label: "Offset", key: "f", keyCap: "F", hint: "Click a face, move inward or outward. Type 3/4.", vcb: "Distance" },
    { id: "follow", label: "Follow", key: "w", keyCap: "W", hint: "Select a path, then click a profile face to extrude it along the path.", vcb: null },
  ],
  [
    { id: "tape", label: "Tape", key: "t", keyCap: "T", hint: "Click two points to measure. Click an edge and move for a guide.", vcb: "Length" },
    { id: "dim", label: "Dim", key: "d", keyCap: "D", hint: "Click two points, then place the dimension line.", vcb: null },
    { id: "paint", label: "Paint", key: "b", keyCap: "B", hint: "Click a face to paint the active material. Alt+click picks one up; press O to orbit.", vcb: null },
  ],
  [
    // Lane 12: no default key (SketchUp 2017 had none either).
    { id: "section", label: "Section", key: "", keyCap: "", hint: "Click a face to cut the model there. Alt reverses it, the arrow keys lock it to an axis, Enter places it. Press O to orbit.", vcb: null },
  ],
  [
    // Lane 30 (issue #36): the left button orbits or pans, for a trackpad without a middle
    // button. SketchUp 2017's keys; Esc goes back to the tool before (src/tools/navigate.ts).
    { id: "orbit", label: "Orbit", key: "o", keyCap: "O", hint: "Drag to orbit around the point under the cursor. Shift+drag pans. Esc goes back to the tool before.", vcb: null },
    { id: "pan", label: "Pan", key: "h", keyCap: "H", hint: "Drag to pan: the point you grab stays under the cursor. Esc goes back to the tool before.", vcb: null },
  ],
];

export const TOOLS: ToolDef[] = TOOL_GROUPS.flat();

const BY_KEY = new Map(TOOLS.filter((t) => t.key).map((t) => [t.key, t]));
const BY_ID = new Map(TOOLS.map((t) => [t.id, t]));

export function toolForKey(key: string): ToolDef | undefined {
  return BY_KEY.get(key.length === 1 ? key.toLowerCase() : key);
}

/** Plugin tools on the rail (the plugin group), set by the plugin system as plugins start and stop. */
let pluginDefs = new Map<string, ToolDef>();

export function setPluginTools(defs: ToolDef[]): void {
  pluginDefs = new Map(defs.map((d) => [d.id, d]));
}

export function pluginTools(): ToolDef[] {
  return [...pluginDefs.values()];
}

export function isPluginTool(id: ToolId): id is PluginToolId {
  return id.startsWith("plugin:");
}

export function toolById(id: ToolId): ToolDef {
  const t = BY_ID.get(id) ?? pluginDefs.get(id);
  if (t) return t;
  // A plugin tool whose plugin just stopped: a neutral stand-in until the app switches away.
  if (isPluginTool(id)) return { id, label: "Plugin tool", key: "", keyCap: "", hint: "This plugin is not running.", vcb: null };
  throw new Error(`unknown tool ${id}`);
}

/** #78: the box's labels for what Select has selected: its sizes, in the order they are shown
 * and typed. */
export const SOLID_SIZES = "Length, width, thickness";
export const FLAT_SIZES = "Length, width";

/**
 * What the unit chip beside the Value Control Box shows for a value label (lane 23b): the
 * document's length unit for a length, a degree sign for an angle, and nothing for a factor
 * or a count (Scale's "2" is two times, not two millimetres; a circle's segments and a
 * polygon's sides are counts). A read-only box (no tool value) keeps the length chip, which
 * is where the units are changed.
 */
export function valueUnitKind(label: string | null): "length" | "angle" | "none" {
  if (label === "Angle") return "angle";
  if (label === "Scale" || label === "Segments" || label === "Sides") return "none";
  return "length";
}

/**
 * Whether a keydown should start typing into the Value Control Box (SketchUp-style: just
 * type). Digits, a decimal point, a sign, a fraction slash, feet and inch marks, and the
 * array prefixes (x, *) reserved for Move.
 */
export function startsValueEntry(key: string): boolean {
  return key.length === 1 && /[0-9.\-/'",~x*]/i.test(key);
}

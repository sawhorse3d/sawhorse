import { layerJob } from "../cam/layers";
import type { Shop } from "../cam/store";
import type { Nesting } from "../kernel/types";
import type { NestProblem } from "./cnc";
import { pieceNumber, type Units } from "./format";
import { findPocketCutters } from "./gcode/tool-inventory";
import { jobSheet } from "./jobsheet";
import type { MeasuredNest } from "./measure";

/** What CNC setup still has to be told about one bit, over every layer of every sheet it cuts. */
interface BitNeeds {
  name: string;
  own: boolean;
  /** The deepest cut its flutes do not reach (or are not known to), and the layer that asks for it. */
  reach: { depth: number; layer: string } | null;
  collet: boolean;
  layers: Set<string>;
  sheets: Set<number>;
}

/**
 * Checks the same per-layer assignments as the job sheet; never silently substitutes a bit.
 * What a bit lacks in CNC setup (ownership, cutting length, shank and collet) is said once for the
 * bit, with the deepest cut it must reach, not once for every layer of every sheet it cuts. What
 * is wrong with one layer (no bit, a bit that does not fit) is said for that layer.
 */
export function cncToolProblems(n: Nesting, measured: MeasuredNest | null, shop: Shop, units: Units, options: { profiles?: boolean } = {}): NestProblem[] {
  const out: NestProblem[] = [];
  const bits = new Map<string, BitNeeds>();
  for (const [index, piece] of n.pieces.entries()) {
    if (piece.saw) continue;
    const js = jobSheet({ n, index, measured, shop, units, file: "", ownerOf: () => null });
    for (const layer of js.layers) {
      if (!layer.cut || (options.profiles === false && layer.kind === "profile")) continue;
      const reasons: string[] = [];
      const tool = layer.tool;
      const width = layer.narrowest?.width ?? Math.max(piece.length, piece.width) + 1;
      const depth = layerJob(layer.name)?.depth ?? piece.thickness + 0.0005;
      if (!tool) reasons.push("no bit chosen: choose a bit in CNC setup");
      else {
        const own = tool.confirmedOwned !== true;
        const short = tool.cuttingLength == null || tool.cuttingLength < depth - 1e-9;
        const collet = tool.shank == null || !shop.collets?.length || !shop.collets.some((s) => Number.isFinite(s) && tool.shank != null && Math.abs(s - tool.shank) <= 1e-6);
        if (own || short || collet) {
          const b = bits.get(tool.id) ?? { name: tool.name, own: false, reach: null, collet: false, layers: new Set<string>(), sheets: new Set<number>() };
          b.own ||= own;
          b.collet ||= collet;
          if (short && (!b.reach || depth > b.reach.depth)) b.reach = { depth, layer: layer.name };
          b.layers.add(layer.name);
          b.sheets.add(index);
          bits.set(tool.id, b);
        }
        if (layer.fits !== true) reasons.push(tool.diameter == null ? `${tool.name}'s diameter is unknown` : `${tool.name} does not fit`);
        const match = findPocketCutters({ width, depth }, [{ ...tool, confirmedOwned: true }], shop.collets ?? null);
        // The matcher also rejects malformed dimensions and collet lists.
        if (!match.found && !reasons.length && !own && !short && !collet) reasons.push("its size or the collet sizes are incomplete");
      }
      if (layer.narrowest?.approx) reasons.push("width is approximate: check it in CAM");
      if (!reasons.length) continue;
      const fix = layer.suggested && layer.suggested !== tool && layer.kind ? layer.suggested : null;
      const text = `${reasons.join("; ")}.${fix ? ` Try ${fix.name}.` : !tool || layer.fits === false ? " No bit in your library fits." : ""}`;
      out.push({ kind: "toolfit", tag: pieceNumber(piece), name: layer.name, text, ...(fix && layer.kind ? { bit: { kind: layer.kind, id: fix.id, name: fix.name } } : {}) });
    }
  }
  // One line a bit, first: what to tick and type for it in CNC setup > Tools.
  const perBit: NestProblem[] = [...bits.values()].map((b) => {
    const reasons = [
      b.own ? `confirm you own ${b.name}` : "",
      b.reach ? `needs a cutting length of ${Number((b.reach.depth * 1000).toFixed(3))} mm or more (${b.reach.layer})` : "",
      b.collet ? "confirm its shank and collet" : "",
    ].filter(Boolean);
    return { kind: "toolfit", tag: "", name: b.name, text: `${reasons.join("; ")}.`, detail: `In CNC setup > Tools. It cuts ${[...b.layers].join(", ")} on ${b.sheets.size} ${b.sheets.size === 1 ? "sheet" : "sheets"}.` };
  });
  return [...perBit, ...out];
}

// Which nodes of the model are cabinets, and where each stands: the same reading the two plugins
// do in their own main.js (cabinet generator: `placed`, `entryOf`; room layout: `cabinets`), done
// here from plain data so the review file needs no plugin running. Read only; every read of the
// plugin's document storage is guarded: a shape that makes no sense is a note, never a throw.
import type { Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { keptFor, keptMetric, unpack, validFrame, type Kept } from "../../plugins/cabinet-generator/keep.js";
import { apply, compose, IDENTITY, invert, type Frame } from "../../plugins/cabinet-generator/row.js";
import { sinkShown } from "../../plugins/cabinet-generator/sinkbase.js";
import { frontProud, trimEnds } from "../../plugins/cabinet-generator/trim.js";
import type { Cab as RoomCab } from "../../plugins/room-layout/room.js";

export type V3 = [number, number, number];
/** A node as the scene graph has it (kernel types GraphNode: pass `graph.nodes`). */
export interface PacketNode {
  id: number;
  kind: "group" | "instance";
  name: string | null;
  label: string;
  definition: number | null;
  parent: number | null;
  tag: string | null;
  visible: boolean;
  xform: Frame;
}
/** A component definition's box in its own axes (GraphDefinition: pass `graph.definitions`). */
export interface PacketDefinition {
  id: number;
  name: string;
  min: V3;
  max: V3;
}
/** A cabinet the generator made, as the review reads it. `sizes` is null when no settings were kept. */
export interface Made {
  id: number;
  node: PacketNode;
  name: string;
  sizes: Sizes | null;
  metric: boolean;
  /** The carcass's own axes in the model: x across from its left side, y back from its front, z up. */
  world: Frame;
  /** The whole component's box in the model, doors and fillers included; null without a definition. */
  box: { min: V3; max: V3 } | null;
  note?: string;
}

const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** A node's frame in the model: its parents' transforms, outermost first, then its own. */
function worldOf(byId: Map<number, PacketNode>, id: number | null | undefined): Frame {
  let m = IDENTITY;
  const seen = new Set<number>();
  for (let n = id == null ? undefined : byId.get(id); n && !seen.has(n.id); n = n.parent == null ? undefined : byId.get(n.parent)) {
    seen.add(n.id);
    m = compose(n.xform, m);
  }
  return m;
}

const finiteFrame = (f: Frame | undefined) => !!f && f.linear?.length === 3 && f.linear.every((r) => r?.length === 3 && r.every(Number.isFinite)) && f.translation?.length === 3 && f.translation.every(Number.isFinite);

/** The box of a definition under a frame: the lowest and highest corner of its eight corners. */
export function boxUnder(world: Frame, min: V3, max: V3): { min: V3; max: V3 } {
  const pts: V3[] = [];
  for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) pts.push(apply(world, [x, y, z]));
  return { min: [0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k]))) as V3, max: [0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k]))) as V3 };
}

/**
 * Every cabinet of the generator among the nodes: an instance with an entry kept for it, or a copy
 * of a component that has one (Move with Ctrl, copy and paste), as `entryOf` finds it.
 * `store` is the plugin's document value for the key "cabinets" (raw, as read).
 */
export function cabinetsOf(nodes: PacketNode[], defs: PacketDefinition[], store: unknown, docMetric: boolean): { made: Made[]; notes: string[] } {
  const notes: string[] = [];
  if (store != null && (typeof store !== "object" || Array.isArray(store))) notes.push("The cabinet generator's kept settings are not a record: every cabinet is read as having none.");
  const all = record(store) as Record<string, Kept>;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const byDef = new Map(defs.map((d) => [d.id, d]));
  const kids = new Map<number, number[]>();
  const copies = new Map<number, number[]>();
  for (const n of nodes) {
    if (n.parent != null) kids.set(n.parent, [...(kids.get(n.parent) ?? []), n.id]);
    if (n.kind === "instance" && n.definition != null) copies.set(n.definition, [...(copies.get(n.definition) ?? []), n.id]);
  }
  const made: Made[] = [];
  for (const node of nodes) {
    if (node.kind !== "instance") continue;
    let entry = keptFor(all, node.id, kids.get(node.id) ?? [])?.kept;
    if (!entry && node.definition != null)
      for (const other of copies.get(node.definition) ?? []) {
        if (other === node.id) continue;
        entry = keptFor(all, other, kids.get(other) ?? [])?.kept;
        if (entry) break;
      }
    if (!entry) continue;
    const name = node.name ?? node.label;
    if (!finiteFrame(node.xform)) {
      notes.push(`${name}: its transform is not a set of numbers; it is left out.`);
      continue;
    }
    const metric = keptMetric(entry, docMetric);
    let sizes: Sizes | null = null;
    try {
      const s = unpack(entry, metric);
      sizes = s ? { ...(s as Sizes), name } : null;
      // A setting newer than this app's normalize (it drops what it does not know): keep it raw.
      const raw = record(entry.d);
      if (sizes) for (const k of ["blind", "blindWidth"]) if (!(k in sizes) && k in raw) (sizes as unknown as Record<string, unknown>)[k] = raw[k];
    } catch (e) {
      notes.push(`${name}: its kept settings could not be read (${e instanceof Error ? e.message : String(e)}).`);
    }
    const parent = worldOf(byId, node.parent);
    const own = compose(parent, node.xform);
    const world = compose(own, validFrame(entry.frame) ?? IDENTITY);
    const def = node.definition == null ? undefined : byDef.get(node.definition);
    const m: Made = { id: node.id, node, name, sizes, metric, world, box: def ? boxUnder(own, def.min, def.max) : null };
    if (!sizes) m.note = "No settings were kept for this cabinet (made by an older version, or the document's store was full): its size is its box; it cannot be planned.";
    made.push(m);
  }
  return { made, notes };
}

/** A cabinet as the generator's row functions see it. */
export function asChecked(m: Made & { sizes: Sizes }) {
  return { id: m.id, name: m.name, width: m.sizes.width, depth: m.sizes.depth, height: m.sizes.height, world: m.world, ends: trimEnds(m.sizes), sizes: m.sizes, metric: m.metric };
}

/**
 * What the room plugin counts as a cabinet: an instance at the top of the model, shown, not a
 * test cut, a base frame or part of the room. Its frame and box are its transform and its
 * component's box, except for a cabinet of the generator's (`made`, from `cabinetsOf`): the
 * generator builds one beside a neighbour already turned, under an unturned transform, and its
 * kept frame says how, so the room's frame is the kept one and the box is read in it (the room
 * plugin reads the same from the cabinet's parts: plugins/room-layout/main.js `cabinets`).
 */
export function roomCabsOf(nodes: PacketNode[], defs: PacketDefinition[], roomGroup: number | null, made: Made[] = []): RoomCab[] {
  const byDef = new Map(defs.map((d) => [d.id, d]));
  const kept = new Map(made.map((m) => [m.id, m]));
  const out: RoomCab[] = [];
  for (const n of nodes) {
    if (n.kind !== "instance" || n.parent != null || !n.visible || n.id === roomGroup || !finiteFrame(n.xform)) continue;
    if (n.tag === "Test cuts" || n.tag === "Room walls" || n.tag === "Room runs" || n.tag === "Room tops" || /^Base frame\b/.test(n.label)) continue;
    const d = n.definition == null ? undefined : byDef.get(n.definition);
    if (!d || !(d.max[0] > d.min[0] && d.max[1] > d.min[1] && d.max[2] > d.min[2])) continue;
    const name = n.name ?? n.label;
    const m = kept.get(n.id);
    // Standing up (a tilted cabinet is read as it is), and a frame that differs from the transform's.
    const upright = Math.abs(n.xform.linear[2][2] - 1) < 1e-4 && Math.abs(n.xform.linear[0][2]) < 1e-4 && Math.abs(n.xform.linear[1][2]) < 1e-4;
    if (m && upright && finiteFrame(m.world) && [0, 1].some((c) => [0, 1, 2].some((r) => Math.abs(m.world.linear[r][c] - n.xform.linear[r][c]) > 1e-4))) {
      const box = boxUnder(compose(invert(m.world), n.xform), d.min, d.max);
      out.push({ id: n.id, name, min: box.min, max: box.max, world: m.world });
    } else out.push({ id: n.id, name, min: d.min, max: d.max, world: n.xform });
    // A farmhouse sink is drawn in its cabinet, its apron in front of the doors, and is no part of it: the box starts at the doors.
    if (m?.sizes && upright && sinkShown(m.sizes).length) {
      const c = out[out.length - 1];
      const front = apply(invert(c.world), m.world.translation)[1] - frontProud(m.sizes);
      c.min = [c.min[0], Math.max(c.min[1], front), c.min[2]];
    }
  }
  return out;
}

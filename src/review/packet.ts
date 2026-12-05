// The review packet: one JSON file describing a kitchen (its room, its cabinets, the stock, the cut
// list and what the app's own fit check says), for an AI chat agent to check and comment on.
// Pure and read only: the caller passes plain data in (see ReviewInput), nothing here touches the
// model or any saved cabinet. Lengths are metres, never rounded in the data.
// Guide: docs/REVIEW.md. The independent checker: scripts/review-check.mjs.
import { isMetric, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { rigid, rowOf, type Frame } from "../../plugins/cabinet-generator/row.js";
import { checksAround } from "../../plugins/cabinet-generator/blindrow.js";
import { frontProud, laminateOf, trimChecks, trimEnds } from "../../plugins/cabinet-generator/trim.js";
import { check, membership, type Room } from "../../plugins/room-layout/room.js";
import { applianceFindings } from "../../plugins/room-layout/appliances.js";
import type { ProjectSetup } from "../cam/project";
import type { Shop } from "../cam/store";
import type { CutList, Nesting, StockLibrary } from "../kernel/types";
import { asChecked, boxUnder, cabinetsOf, roomCabsOf, type Made, type PacketDefinition, type PacketNode } from "./cabinets";
import { compactJson } from "./json";
import { planSummary } from "./plansummary";
import { findRoom, roomSection } from "./roomsummary";
import { cutListSection, nestingSection, projectSection, README } from "./sections";

export type { PacketDefinition, PacketNode } from "./cabinets";

/** What the app passes in. Each value is read where the comment says (docs/REVIEW.md, "Wiring"). */
export interface ReviewInput {
  /** The document's name without its extension ("Untitled" when it has none). */
  title: string;
  /** The document's unit system id ("frac-in", "mm" ...). */
  units: string;
  appVersion: string;
  now: Date;
  /** The model's tree: `scene.state.graph.nodes` and `.definitions`. */
  nodes: PacketNode[];
  definitions: PacketDefinition[];
  /** Plugin document storage, raw: `pluginManager.doc.get(CABINET_PLUGIN, "cabinets")`. */
  cabinetStore: unknown;
  /** `pluginManager.doc.get("com.sawhorse3d.room-layout", "rooms")`. */
  roomStore: unknown;
  /** `pluginManager.doc.get(CABINET_PLUGIN, "project")`: the project every cabinet is meant to follow (docs/PROJECT-DEFAULTS.md). */
  projectStore?: unknown;
  cutList: CutList | null;
  nesting: Nesting | null;
  /** `nesting.library`, or the kernel's `stockLibrary()`. */
  library: StockLibrary | null;
  setup: ProjectSetup | null;
  shop: Shop | null;
  /** Writes a length in the document's units, for the check's own text. Default: mm or inches. */
  format?: (m: number) => string;
}

const IN = 0.0254;
const FINISHED_README = "Each cabinet's `finished` is its measure as built and glued: `width` as typed (laminate on its sides is in it), `depth` of the box, `depthWithFronts` that plus how far its fronts stand out, and the `laminate` on each side.";
const dateOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** "Kitchen review 2026-12-03.json": the title, a name a file can have. */
export function packetFileName(title: string, date: Date): string {
  const t = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim() || "Untitled";
  return `${t} review ${dateOf(date)}.json`;
}

export const packetJson = (packet: unknown): string => `${compactJson(packet)}\n`;

const turnOf = (w: Frame) => {
  const deg = (Math.atan2(w.linear[1][0], w.linear[0][0]) * 180) / Math.PI;
  return deg === 0 ? 0 : deg;
};
/** Standing straight up (turned about z only, not scaled or mirrored). */
const upright = (w: Frame) => rigid(w) && [w.linear[2][0], w.linear[2][1], w.linear[0][2], w.linear[1][2]].every((v) => Math.abs(v) < 1e-6) && Math.abs(w.linear[2][2] - 1) < 1e-6;

/** The cabinet as it stands finished (the owner measures it so): its typed width (laminate in it), height, the box's depth, that and the fronts' proud, and the laminate glued on each side. */
function finishedOf(s: Sizes) {
  const { left, right } = laminateOf(s);
  return { width: s.width, height: s.height, depth: s.depth, depthWithFronts: s.depth + frontProud(s), laminate: { left, right } };
}

function cabinetEntry(m: Made, on: { run: { id: string; kind: string }; t0: number; t1: number; label: string } | undefined, row: string[]) {
  const s = m.sizes;
  const tilted = !upright(m.world);
  return {
    id: m.id,
    name: m.name,
    label: on?.label ?? null,
    hidden: !m.node.visible,
    settings: s,
    metric: s ? m.metric : null,
    ...(m.note ? { note: m.note } : {}),
    stand: { origin: m.world.translation, turnDegrees: turnOf(m.world), upright: !tilted, ...(tilted ? { note: "Tilted, scaled or mirrored: its turn and box are not to be trusted." } : {}) },
    size: s ? { width: s.width, depth: s.depth, height: s.height, proud: frontProud(s) } : null,
    ...(s ? { finished: finishedOf(s) } : {}),
    box: m.box,
    run: on ? { id: on.run.id, kind: on.run.kind, from: on.t0, to: on.t1 } : null,
    row,
    trimEnds: s ? trimEnds(s) : null,
    plan: s ? planSummary(s, m.metric) : null,
  };
}

/** The review packet for a kitchen, as plain JSON-serialisable data. */
export function reviewPacket(input: ReviewInput) {
  const { nodes, definitions: defs } = input;
  const notes: string[] = [];
  const metric = isMetric(input.units);
  const fmt = input.format ?? ((m: number) => (metric ? `${Math.round(m * 1e4) / 10} mm` : `${Math.round((m / IN) * 1000) / 1000} in`));
  const found = findRoom(nodes, input.roomStore);
  const room: Room | null = found.room;
  const { made, notes: cabNotes } = cabinetsOf(nodes, defs, input.cabinetStore, metric);
  notes.push(...found.notes, ...cabNotes);
  const rcabs = roomCabsOf(nodes, defs, found.group, made);

  const on = new Map<number, { run: { id: string; kind: string }; t0: number; t1: number; label: string }>();
  let roomFindings: { tone: string; text: string }[] | null = null;
  if (room) {
    try {
      for (const [id, list] of membership(room, rcabs).byRun) {
        const run = room.runs.find((r) => r.id === id);
        if (run) for (const x of list) on.set(x.cab.id, { run, t0: x.t0, t1: x.t1, label: x.label });
      }
      roomFindings = [...check(room, rcabs, fmt), ...applianceFindings(room, rcabs, fmt)].map((f) => ({ tone: f.tone, text: f.text }));
    } catch (e) {
      notes.push(`The room's check could not run (${e instanceof Error ? e.message : String(e)}).`);
    }
  }

  const checked = made.filter((m): m is Made & { sizes: Sizes } => !!m.sizes).map(asChecked);
  const rowsDone = new Set<string>();
  const rowFindings: { cabinets: string[]; text: string }[] = [];
  const own: { cabinet: string; text: string }[] = [];
  const entries = made.map((m) => {
    let row: string[] = [];
    if (m.sizes) {
      try {
        const r = rowOf(checked, m.id);
        row = r.map((c) => c.name);
        const key = r.map((c) => c.id).sort((a, b) => a - b).join(",");
        if (!rowsDone.has(key)) {
          rowsDone.add(key);
          for (const text of checksAround(r, checked, m.metric)) rowFindings.push({ cabinets: row, text });
        }
        for (const text of trimChecks(m.sizes, m.metric)) own.push({ cabinet: m.name, text });
      } catch (e) {
        notes.push(`${m.name}: its row or checks could not be worked out (${e instanceof Error ? e.message : String(e)}).`);
      }
    }
    return cabinetEntry(m, on.get(m.id), row);
  });

  const ids = new Set(made.map((m) => m.id));
  const byDef = new Map(defs.map((d) => [d.id, d]));
  const others = nodes
    .filter((n) => n.parent == null && !ids.has(n.id) && n.id !== found.group)
    .map((n) => {
      const d = n.definition == null ? undefined : byDef.get(n.definition);
      return { id: n.id, kind: n.kind, name: n.name ?? n.label, tag: n.tag, visible: n.visible, box: d ? boxUnder(n.xform, d.min, d.max) : null };
    });

  return {
    format: "sawhorse-review/1",
    made: dateOf(input.now),
    app: input.appVersion,
    title: input.title,
    units: input.units,
    readme: [...README, FINISHED_README],
    project: projectSection(input.setup, input.shop, input.library ?? input.nesting?.library ?? null, input.projectStore ?? null),
    room: room ? roomSection(room) : null,
    cabinets: entries,
    others,
    fitCheck: { room: roomFindings, rows: rowFindings, cabinets: own },
    cutList: cutListSection(input.cutList),
    nesting: nestingSection(input.nesting),
    notes,
  };
}

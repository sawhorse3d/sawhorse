import { flushSync } from "react-dom";
import { lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TopBar, type MenuItem } from "./components/TopBar";
import { DemoBanner } from "./components/DemoBanner";
import { isWebDemo } from "./lib/site";
import { helpLinks, openLink } from "./lib/help";
import { ToolRail } from "./components/ToolRail";
import { Viewport, type KernelState, type ViewportPointer } from "./components/Viewport";
import { SidePanel, type PaneId } from "./components/SidePanel";
import { CutListReport } from "./components/CutListReport";
import { rowKey } from "./components/CutListPane";
import { NestingSection } from "./components/NestingSection";
import { ShoppingSection } from "./components/ShoppingSection";
import { nestingPdf } from "./nesting/booklet";
import { jobSheets, jobSheetsText, type JobSheet } from "./nesting/jobsheet";
import { DXF_TYPE, nestingDxf, type DxfFlavour } from "./nesting/dxf";
import { builtInStockText, exactU, fineU, lenU, pieceNumber, pieceTitle, reasonText, sizeUnit } from "./nesting/format";
import { scoreDepthOf } from "./nesting/sawFinish";
import { measureNest, type MeasuredNest } from "./nesting/measure";
import { asDrawnOps, cncNotes, cutProblems, handWork, handWorkText, isBlocking, nestProblems, routerShare, routerSheetProblems, sawShare, type HandWork, type NestProblem } from "./nesting/cnc";
import { caliperKey, caliperProblems, rememberSheets } from "./nesting/caliper";
import { CABINET_PLUGIN, ROOM_PLUGIN, applyToShop, cabinetDraft, cabinetProject, loadSetup, orderedRunner, saveSetup, shopSetup, stockPlan, withProjectBits, type ProjectSetup } from "./cam/project";
import { AppStore } from "./plugins/store";
import { cabinetFinish, finishOps, loadFinishes, pullDraft, roomFinish, saveFinishes, type Finishes } from "./finishes/finishes";
import { renestPatch } from "./nesting/spacingFix";
import { leadProblems, lastCheck } from "./nesting/sheetGate";
import { loadShop, onShop, profileBit, saveShop, toolById as shopToolById, type Shop } from "./cam/shop";
import { cncSaveMessage, exportBlock, guardedSave, handWorkNote, NEST_REPLACED, sameStamp, shopExportBlock, stampOf, type NestStamp } from "./nesting/exportGuard";
import { cncToolProblems } from "./nesting/tool-preflight";
import { cncDxfOptions } from "./nesting/tool-layers";
import { sheetC2d, sheetTime, type SheetTime } from "./nesting/c2dJob";
import { runSheetsText, type RunSheet } from "./nesting/runsheet";
import { jobSaySaved, saveJob, ZIP_TYPE, type JobFile } from "./io/jobFolder";
import { reviewFiles } from "./review/exportReview";
import { planFiles } from "./plans/planFiles";
import pkg from "../package.json";
import { loadOptions } from "./c2d/options-store";
import { assemblyIndex } from "./lib/assembly";
import { applyFromLibrary, ownStockMaterials, patchSettings, type NestSettingsPatch } from "./nesting/settingsQueue";
import type { NestProblemRequest } from "./components/NestProblemDialog";
import { overflowOps, sheetSetOps } from "./nesting/sheetset";
import { pieceFileName, pieceSvg, SVG_TYPE } from "./nesting/svg";
import { grainOverlay } from "./cutlist/arrows";
import { csvBytes, CSV_TYPE } from "./cutlist/csv";
import { labelsPdf, reportPdf } from "./cutlist/documents";
import { bandingByItem, followRounding, GRAIN_WORDS, resolveRounding, sizeStyle, type RoundingChoice } from "./cutlist/format";
import { loadCutRounding, saveCutRounding } from "./cutlist/rounding-store";
import { currencyForLocale, priceList, shoppingCsvBytes, shoppingList, SHOPPING_CSV_TYPE, type ShopPrefs } from "./cutlist/shopping";
import { loadShopPrefs, saveShopPrefs } from "./cutlist/shop-store";
import { PDF_TYPE } from "./cutlist/pdf";
import type { CutList, CutRow, Grain, Nesting, NestSettings, Placement, Rounding, StockDef, StockLibrary, StockPiece } from "./kernel/types";
import { ValueBar, type StatusMessage } from "./components/ValueBar";
import { createKernel, KernelUnavailableError, type EditResult, type EmptySkp, type KernelClient, type RestartInfo } from "./kernel/client";
import { CancelHandle, RequestDropped } from "./kernel/cancel";
import { useRenderGate } from "./credits/gate";
import type { DocState, Entity, KernelOp, MeshData, SceneData, V3 } from "./kernel/types";
import { describeTarget, nextTarget, type Target } from "./lib/edit";
import { entityKey, eraseOps, heldByModel, objectOf, selectionHighlight, selectionLookup, withHover } from "./lib/entities";
import { thumbnailUrl } from "./lib/thumbnail";
import { useBusySeconds } from "./lib/busy";
import { contextTrail, describeNode, entityShown, graphOf, hidSomething, nodeById, objectParent, quoted, reachableContext, scopeEntity, solidsIn } from "./lib/scope";
import { meshIndex } from "./lib/meshIndex";
import { isMac, quitLabel } from "./lib/platform";
import { contextPick, describe } from "./tools/select";
import type { OverlayItem } from "./viewport/engine";
import { startsValueEntry, toolById, toolForKey, type ToolId } from "./lib/tools";
import { formatLength, formatVolume, M_PER_IN, UNIT_CHOICES, unitInfo, UNIT_SYSTEMS, type UnitSystem } from "./lib/units";
import type { Projection, ViewId, ViewportEngine } from "./viewport/engine";
import { gridSpec, projectionForView, VIEWS } from "./viewport/camera";
import { EMPTY_VIEW, type Tool, type ToolEvent, type ToolHost, type ToolView } from "./tools/tool";
import { SelectTool } from "./tools/select";
import { EraseTool } from "./tools/erase";
import { RectTool } from "./tools/rect";
import { PushTool } from "./tools/push";
import { MoveTool } from "./tools/move";
import { RotateTool } from "./tools/rotate";
import { MateTool } from "./tools/mate";
import { ScaleTool } from "./tools/scale";
import { OffsetTool } from "./tools/offset";
import { FollowTool } from "./tools/follow";
import { LineTool } from "./tools/line";
import { CircleTool } from "./tools/circle";
import { ArcTool } from "./tools/arc";
import { DimensionTool, TapeTool } from "./tools/tape";
import { annotationView } from "./lib/annotations";
import { InferenceMemory, kernelResolver, ToolDriver, type Resolver } from "./tools/driver";
import { estimatedLabelSize } from "./lib/dimPick";
import { menuTarget, ViewMenu, viewMenuItems, type ViewMenuTarget } from "./components/ViewMenu";
import { noticeMessage, StartupNotice } from "./components/StartupNotice";
import { friendlyError, setNameSource } from "./lib/names";
import { stepKey } from "./lib/steps";
import { explodeOps } from "./lib/curves";
import { adoptOffered, autosaveEnabled, clearAutosave, clearOffered, describeAutosave, droppedNote, loadOffered, logIsWorth, MAX_AUTOSAVE_BYTES, olderNote, saveAutosave, setAside, takeAutosaves, unmarked, type Offer } from "./lib/autosave";
import { ALL_EXTENSIONS, extensionOf, IMPORT_TYPES, isTauri, onTauriDrop, pickFile, readBrowserFile, saveFile, saveFileLate, SHZ, stem, takeTauriPaths, zipFiles, type FileHandle, type PickedFile } from "./io/files";
import { closeHandler, desktopShell } from "./io/closing";
import { goesAhead, unsavedQuestion, type AskOptions, type SaveResult, type UnsavedOutcome, type UnsavedPrompt } from "./io/unsaved";
import { notOpenedNote, openLabel, startupOrder, takeStartupFile, waitingNote } from "./io/startup";
import { showTitle } from "./io/title";
import { EXPORTS, MTL_TYPE, textureType, type ExportChoice } from "./io/exports";
import type { ExportOptions, ImportUnit, OpOutcome } from "./kernel/types";
import type { Report } from "./components/ImportReport";
import { NameDialog, type NameRequest } from "./components/NameDialog";
import { UnsavedDialog } from "./components/UnsavedDialog";
import { Deferred } from "./components/Deferred";
import { SceneTabs } from "./components/SceneTabs";
import { ModeSwitch, type WorkMode } from "./sheets/SheetTabs";
import { runSheetExport, type SheetExportKind } from "./sheets/runExport";
import type { OutlineRow, OutlinerAction } from "./components/Outliner";
import { TAG_PALETTE, hexToRgb } from "./components/TagsPane";
import { applySelection } from "./lib/entities";
import { isEditableText, keyBelongsToControl } from "./lib/focus";
import type { Item, SceneDef } from "./kernel/types";
import { useCredits } from "./credits/useCredits";
import { storageNote } from "./credits/device";
import { NothingToRenderError, renderPasses } from "./render/passes";
import { PaintTool, type PaintContext } from "./tools/paint";
import type { ActiveRef } from "./components/MaterialsPane";
import type { LibraryEntry, MaterialInfo, Shadows } from "./kernel/types";
import { compactStyle, fullStyle, gridAfterScene, gridShown, materialNameFor, sniffImage, texturePathFor, toBase64, type FullStyle } from "./lib/looks";
import { usePlugins } from "./plugins/usePlugins";
import { clickedFace, viewClick } from "./plugins/viewLines";
import { pickFile as pickAnyFile } from "./io/files";
import type { AppBridge } from "./plugins/manager";
// Lane 12: section planes.
import { SectionTool } from "./tools/section";
import { isNavTool, leftButtonNav, OrbitTool, PanTool } from "./tools/navigate";
import { activeSectionHere, describeSection, sceneSectionsOf, sectionById, sliceExportRefused } from "./lib/sections";

/** #117: the one group or component (`null`: the model) that holds every item, or
 * `undefined` when they are in more than one place. */
export function oneParent<T>(items: T[], parentOf: (it: T) => number | null): number | null | undefined {
  const parents = new Set(items.map(parentOf));
  return parents.size === 1 ? [...parents][0] : undefined;
}

/** The solids, groups and components a selection stands for (a face or edge stands for its
 * solid), each once, in selection order. */
export function itemsOf(es: Entity[]): Item[] {
  const out: Item[] = [];
  // Lane 16b: numbers, not a JSON string per entity (a select-all of 100,000 solids made
  // 100,000 strings each time the menus were drawn).
  const nodes = new Set<number>();
  const objects = new Set<number>();
  const node = (n: number) => {
    if (!nodes.has(n)) {
      nodes.add(n);
      out.push({ node: n });
    }
  };
  const object = (o: number) => {
    if (!objects.has(o)) {
      objects.add(o);
      out.push({ object: o });
    }
  };
  for (const e of es) {
    if (e.kind === "node") node(e.node);
    else if (e.kind === "object" || e.kind === "face") object(e.object);
    else if ((e.kind === "edge" || e.kind === "vertex") && e.owner.kind === "object") object(e.owner.id);
  }
  return out;
}

/** A name not in `taken`: "Scene 1", "Scene 2"... */
export function nextName(stem: string, taken: string[]): string {
  for (let k = taken.length + 1; ; k++) if (!taken.includes(`${stem} ${k}`)) return `${stem} ${k}`;
}

/** The dashed box around the open group or component (nothing at the model level). */
export function contextBoxOverlay(st: import("./kernel/types").DocState | null): OverlayItem[] {
  const g = st?.graph;
  if (!st || !g || g.context === null) return [];
  const inside = new Set(solidsIn(g, g.context));
  const boxes = st.solids.filter((s) => inside.has(s.id));
  if (!boxes.length) return [];
  const lo = [0, 1, 2].map((k) => Math.min(...boxes.map((b) => b.min[k])));
  const hi = [0, 1, 2].map((k) => Math.max(...boxes.map((b) => b.max[k])));
  const c = (x: number, y: number, z: number): [number, number, number] => [x ? hi[0] : lo[0], y ? hi[1] : lo[1], z ? hi[2] : lo[2]];
  const pts: [number, number, number][] = [];
  for (const [a, b] of [
    [c(0, 0, 0), c(1, 0, 0)], [c(1, 0, 0), c(1, 1, 0)], [c(1, 1, 0), c(0, 1, 0)], [c(0, 1, 0), c(0, 0, 0)],
    [c(0, 0, 1), c(1, 0, 1)], [c(1, 0, 1), c(1, 1, 1)], [c(1, 1, 1), c(0, 1, 1)], [c(0, 1, 1), c(0, 0, 1)],
    [c(0, 0, 0), c(0, 0, 1)], [c(1, 0, 0), c(1, 0, 1)], [c(1, 1, 0), c(1, 1, 1)], [c(0, 1, 0), c(0, 1, 1)],
  ])
    pts.push(a, b);
  return [{ kind: "segments", points: pts, color: "--accent", width: 1.25, dashed: true }];
}

/** What the Value Control Box offers before anything is typed: 12 in up, 24 x 16 in rectangles. */
export const DEFAULT_DISTANCE = 12 * M_PER_IN;
export const DEFAULT_RECT: [number, number] = [24 * M_PER_IN, 16 * M_PER_IN];

// The dialogs are downloaded the first time they open (components/Deferred.tsx), not at start-up.
const StockDialog = lazy(() => import("./components/StockDialog").then((m) => ({ default: m.StockDialog })));
const CncSetupDialog = lazy(() => import("./components/CncSetupDialog").then((m) => ({ default: m.CncSetupDialog })));
const FinishesDialog = lazy(() => import("./components/FinishesDialog").then((m) => ({ default: m.FinishesDialog })));
const ProjectSetupDialog = lazy(() => import("./components/ProjectSetupDialog").then((m) => ({ default: m.ProjectSetupDialog })));
const NestProblemDialog = lazy(() => import("./components/NestProblemDialog").then((m) => ({ default: m.NestProblemDialog })));
const SettingsDialog = lazy(() => import("./components/SettingsDialog").then((m) => ({ default: m.SettingsDialog })));
const ImportReport = lazy(() => import("./components/ImportReport").then((m) => ({ default: m.ImportReport })));
const SheetsWorkspace = lazy(() => import("./sheets/SheetsWorkspace").then((m) => ({ default: m.SheetsWorkspace })));


const UNITS_KEY = "sawhorse.units";
/** The Cut list pane's Nesting section was left open (lane 9). */
const NEST_OPEN_KEY = "sawhorse.nestingOpen";
/** Wait this long after the last edit before nesting again (typing a kerf, dragging). */
const NEST_DEBOUNCE_MS = 200;
/** With only the Shopping list open (no diagrams to follow along), wait longer: a run of edits
 * is nested once at its end. The nesting is asked for after the edits already sent (it joins
 * the edit queue's tail) and is not itself put in that queue, so no edit waits for it in the
 * app; the kernel's worker still answers one request at a time, so an edit sent while a large
 * nesting runs is applied when it ends. Nothing is nested while neither section is open. */
const SHOP_NEST_DEBOUNCE_MS = 750;
const BY_ASSEMBLY_KEY = "sawhorse.cutlist.byAssembly";

function loadNestOpen(): boolean {
  try {
    return localStorage.getItem(NEST_OPEN_KEY) === "1";
  } catch {
    return false;
  }
}

/** The Cut list pane's Shopping list section was left open. */
const SHOP_OPEN_KEY = "sawhorse.shoppingOpen";

function loadShopOpen(): boolean {
  try {
    return localStorage.getItem(SHOP_OPEN_KEY) === "1";
  } catch {
    return false;
  }
}

/** The browser's language, for money and numbers (none in a test without a navigator). */
const LOCALE = typeof navigator !== "undefined" ? navigator.language : undefined;

/** What selecting a nested piece selects. */
function entityOfItem(item: Item): Entity {
  return "node" in item ? { kind: "node", node: item.node } : { kind: "object", object: item.object };
}

function sameItem(a: Item, b: Item): boolean {
  return "node" in a ? "node" in b && a.node === b.node : "object" in b && a.object === b.object;
}

/** Model or Sheets (lane 12), per viewer. */
const MODE_KEY = "sawhorse.mode";
function loadMode(): WorkMode {
  try {
    return localStorage.getItem(MODE_KEY) === "sheets" ? "sheets" : "model";
  } catch {
    return "model";
  }
}

const IMPORT_UNITS_KEY = "sawhorse.importUnits";
const IMPORT_UNITS: { id: ImportUnit; label: string }[] = [
  { id: "mm", label: "Millimetres" },
  { id: "cm", label: "Centimetres" },
  { id: "m", label: "Metres" },
  { id: "in", label: "Inches" },
  { id: "ft", label: "Feet" },
];

function loadImportUnits(): ImportUnit {
  try {
    const v = localStorage.getItem(IMPORT_UNITS_KEY);
    if (v && IMPORT_UNITS.some((u) => u.id === v)) return v as ImportUnit;
  } catch {
    /* storage blocked */
  }
  return "mm";
}

/** "1 solid", "2 solids", "2 meshes", "3 sketches": words ending in s, x, sh or ch take "es". */
export const plural = (n: number, w: string) => `${n} ${n === 1 ? w : /(?:s|x|sh|ch)$/.test(w) ? `${w}es` : `${w}s`}`;

/** One line for the status bar after an import or open. */
/** Lane 15: the solids the Styles pane's Soften control acts on: every solid the selection
 * names (a solid, one of its faces or edges). Groups and components are opened first. */
export function softenTargetOf(selection: Entity[]): { objects: number[]; label: string } | null {
  const ids = new Set<number>();
  for (const e of selection) {
    if (e.kind === "object" || e.kind === "face") ids.add(e.object);
    else if (e.kind === "edge" && e.owner.kind === "object") ids.add(e.owner.id);
  }
  if (!ids.size) return null;
  return { objects: [...ids], label: `${ids.size} solid${ids.size === 1 ? "" : "s"} selected` };
}

/** What a scene saves of the document's looks: the style and the sun as the document holds
 * them (lane 10; null: the defaults) and, always, whether the ground grid shows (lane 26,
 * issue #6), so a scene saved with the default style, which is stored as no style, still
 * brings the grid back. */
export function sceneLooksOf(st: Pick<import("./kernel/types").DocState, "style" | "shadows">): Pick<SceneDef, "style" | "shadows" | "grid"> {
  return { style: st.style ?? null, shadows: st.shadows ?? null, grid: gridShown(st.style) };
}

/** The status line after going to scene `name` from style `before` (lane 10's wording): the
 * tags it hides, and the grid when going to it hid or showed it (lane 26). */
export function sceneNote(name: string, sc: Pick<SceneDef, "hidden_tags" | "style" | "grid">, before: import("./kernel/types").Style | null | undefined): string {
  const parts: string[] = [];
  if (sc.hidden_tags?.length) parts.push(`hides ${sc.hidden_tags.map(quoted).join(", ")}`);
  const grid = gridAfterScene(sc, before);
  if (grid !== gridShown(before)) parts.push(grid ? "grid shown" : "grid hidden");
  return `Scene ${quoted(name)}${parts.length ? `: ${parts.join("; ")}` : ""}.`;
}

export function describeImport(name: string, o: OpOutcome, graph?: import("./kernel/types").SceneGraph | null): string {
  if (o.kind === "restored") return `Opened ${name}: ${plural(o.objects, "solid")}${o.meshes ? `, ${plural(o.meshes, "mesh")} (not solid)` : ""}.`;
  if (o.kind !== "imported") return `Imported ${name}.`;
  const parts = [plural(o.objects.length, "solid")];
  if (o.meshes.length) parts.push(`${plural(o.meshes.length, "mesh")} that ${o.meshes.length === 1 ? "is" : "are"} not solid`);
  if (o.groups.length) {
    // Top-level groups and component instances (the graph tells which is which).
    const kinds = o.groups.map((id) => graph?.nodes.find((n) => n.id === id)?.kind ?? "group");
    const groups = kinds.filter((k) => k === "group").length;
    const instances = kinds.length - groups;
    if (groups) parts.push(plural(groups, "group"));
    if (instances) {
      const defs = new Set(o.groups.map((id) => graph?.nodes.find((n) => n.id === id)?.definition).filter((d) => d !== null && d !== undefined));
      parts.push(`${plural(instances, "component instance")} (${plural(defs.size, "component")})`);
    }
  }
  if (o.sketches.length) parts.push(`strokes in ${plural(o.sketches.length, "sketch")}`);
  return `Imported ${name}: ${parts.join(", ")}.`;
}

function loadUnits(): UnitSystem {
  try {
    const v = localStorage.getItem(UNITS_KEY);
    if (v && UNIT_SYSTEMS.some((u) => u.id === v)) return v as UnitSystem;
  } catch {
    /* storage blocked: fall back to the default */
  }
  return "frac-in";
}

function saveUnits(u: UnitSystem): void {
  try {
    localStorage.setItem(UNITS_KEY, u);
  } catch {
    /* per-viewer convenience only */
  }
}

/** One op per part named (rows of one part, a scaled copy's, name it once); several are one
 * batch, so one Undo puts them all back. */
function partOps(rows: CutRow[], make: (row: CutRow) => KernelOp): KernelOp {
  const seen = new Set<string>();
  const ops: KernelOp[] = [];
  for (const row of rows) {
    const k = JSON.stringify(row.target);
    if (seen.has(k)) continue;
    seen.add(k);
    ops.push(make(row));
  }
  return ops.length === 1 ? ops[0] : { op: "batch", ops };
}
function partNames(rows: CutRow[]): string {
  return rows.length === 1 ? quoted(rows[0].name) : `${rows.length} parts`;
}

type Message = StatusMessage | null;

/** The cuts measured for a file of the nesting, once: the cuts in the file's own parts (the
 * router's share for the CNC files), and the track saw's share when it has one. */
interface NestCuts {
  shop: Shop;
  cuts: MeasuredNest | null;
  saw: { measured: MeasuredNest | null } | null;
}

/** An edit whose op is built from the stock library when its turn comes (`applyFromStock`): a
 * stand-in for that op where the edit queue only asks "an op, not undo or redo". */
const STOCK_STEP: KernelOp = { op: "batch", ops: [] };

/** The status line after the nesting settings change. */
function nestSettingsText(s: NestSettings, u: Parameters<typeof fineU>[1]): string {
  return `Nesting: kerf ${fineU(s.kerf, u)}, trim ${s.trim > 0 ? `${fineU(s.trim, u)} per edge` : "none"}${s.jointLoss !== undefined ? `, joint loss ${fineU(s.jointLoss, u)}` : ""}${s.minStrip !== undefined ? `, minimum strip ${fineU(s.minStrip, u)}` : ""}${s.sheetSize ? `, sheets ${lenU(Math.min(s.sheetSize.width, s.sheetSize.length), u)} × ${lenU(Math.max(s.sheetSize.width, s.sheetSize.length), u)}` : ""}, ${s.algorithm === "guillotine" || s.finishSaw ? "table saw (straight cuts edge to edge)" : "tightest layout"}${s.finishSaw ? `, finish on the saw (score ${fineU(scoreDepthOf(s, sizeUnit(u) === "mm"), u)} deep)` : ""}${s.mix ? ", scrap mode (grain and material ignored)" : ""}${s.share && !s.mix ? ", sheets shared across materials (grain kept)" : ""}.`;
}

/** Lane 43 (#7): a selection and Push/Pull target to keep through an undo or a redo. */
interface KeptSelection {
  selection: Entity[];
  target: Target | null;
}

/** Lane 43 (#7): what a tool left selected after a step and what was selected before it,
 * between the states the step went `from` and `to`. */
interface RememberedStep {
  from: string;
  to: string;
  before: Entity[];
  beforeTarget: Target | null;
  after: Entity[];
  afterTarget: Target | null;
}

/** Give the plugins the finishes they draw with (their own stores; nothing is kept when storage is blocked). */
function shareFinishes(f: Finishes) {
  try {
    new AppStore(CABINET_PLUGIN).set("finishes", cabinetFinish(f));
    new AppStore(ROOM_PLUGIN).set("finishes", roomFinish(f));
  } catch {
    /* the plugins keep their own colours */
  }
}

/** The box a dimension's number is drawn in, in pixels (#129): measured from a number the
 * view shows with the same text (`.vlabel.dim`, src/styles/app.css), else estimated from the
 * label style. Cached by text, since a label's size depends on nothing else. */
const dimLabelSizes = new Map<string, [number, number]>();
function dimLabelSize(text: string): [number, number] {
  const known = dimLabelSizes.get(text);
  if (known) return known;
  for (const el of document.querySelectorAll<HTMLElement>(".vp .vlabel.dim")) {
    if (el.textContent === text && el.offsetWidth > 0) {
      const size: [number, number] = [el.offsetWidth, el.offsetHeight];
      if (dimLabelSizes.size > 500) dimLabelSizes.clear();
      dimLabelSizes.set(text, size);
      return size;
    }
  }
  return estimatedLabelSize(text);
}

export function App() {
  const [toolId, setToolId] = useState<ToolId>("select");
  const tool = toolById(toolId);
  const [units, setUnits] = useState<UnitSystem>(loadUnits);
  const [scene, setScene] = useState<SceneData | null>(null);
  const [kernelState, setKernelState] = useState<KernelState>("loading");
  // #144: when the request the kernel is working on was sent, and the seconds to show for it.
  const [busySince, setBusySince] = useState<number | null>(null);
  const busy = useBusySeconds(busySince);
  const [kernelNote, setKernelNote] = useState<string | null>(null);
  const [vcb, setVcb] = useState("");
  const [message, setMessageRaw] = useState<Message>(null);
  // Every error that reaches the status line is reworded: kernel refusals (and the file,
  // export and import errors that carry them) name things by public id, which people never
  // see (src/lib/names.ts).
  /** What the status line was last given (lane 107: an import's line is not put up twice). */
  const shownRef = useRef<Message>(null);
  const setMessage = useCallback((m: Message) => {
    const shown = m && m.error ? { ...m, text: friendlyError(m.text) } : m;
    shownRef.current = shown;
    setMessageRaw(shown);
  }, []);
  /** After undo / redo, when another model takes this one's place (New, Close, Open, the
   * unsaved work restored), after Delete erased the selection (#85), and after an edit from
   * outside the tool that removed or hid something, or changed what is selected (#111: the
   * Outliner's Delete, Explode Curve, Make Group, Make Component and Explode, and the
   * Outliner's eye, Edit > Hide, a tag, a scene or Close Group when they hide something or
   * take something out of the selection): the active tool's gesture is void, what it worked out from the model is stale (#76), and
   * the measurements box shows its default again. */
  const afterHistoryRef = useRef<() => void>(() => undefined);
  const [selection, setSelection] = useState<Entity[]>([]);
  const [hover, setHover] = useState<Entity | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  /** Lane 43 (#7): where the last op that landed went from and to ({@link stepKey}), and
   * Push/Pull's target before it, for the tool host's rememberSelection. */
  const lastStep = useRef<{ from: string; to: string; target: Target | null } | null>(null);
  /** Lane 43 (#7): the selections tools remembered around their steps, newest last, at most 200. */
  const stepSelections = useRef<RememberedStep[]>([]);
  const [toolView, setToolView] = useState<ToolView>(EMPTY_VIEW);
  // The open document: its name, where it lives (for Save), the log length when last saved.
  const [docName, setDocName] = useState<string | null>(null);
  const fileHandle = useRef<FileHandle | undefined>(undefined);
  const [savedLogLen, setSavedLogLen] = useState<number | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [nameRequest, setNameRequest] = useState<NameRequest | null>(null);
  const [activeScene, setActiveScene] = useState<string | null>(null);
  const [editingTag, setEditingTag] = useState<string | null>(null);
  const [focusTags, setFocusTags] = useState(0);
  const [importUnits, setImportUnits] = useState<ImportUnit>(loadImportUnits);
  // The cut list (lane 7): worked out by the kernel while its pane is open.
  const [pane, setPane] = useState<PaneId>("outliner");
  // Materials and styles (lane 10): the library, the active material, swatch images, a live
  // shadows preview while a slider moves.
  const [library, setLibrary] = useState<LibraryEntry[]>([]);
  const libraryRef = useRef<LibraryEntry[]>([]);
  libraryRef.current = library;
  const [activeMat, setActiveMatState] = useState<ActiveRef>(null);
  const activeMatRef = useRef<ActiveRef>(null);
  const setActiveMat = useCallback((a: ActiveRef) => {
    activeMatRef.current = a;
    setActiveMatState(a);
  }, []);
  const [swatches, setSwatches] = useState<Record<string, string>>({});
  const [shadowPreview, setShadowPreview] = useState<Shadows | null>(null);
  const [focusMaterials, setFocusMaterials] = useState(0);
  const [engineObj, setEngineObj] = useState<ViewportEngine | null>(null);
  // Lane 12: the model, or its drawing sheets (the 3D view stays loaded under them).
  const [mode, setModeState] = useState<WorkMode>(loadMode);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const setMode = useCallback((m: WorkMode) => {
    setModeState(m);
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      /* a per-viewer convenience only */
    }
  }, []);
  const cutOpen = pane === "cutlist";
  const [cutStart] = useState(loadCutRounding);
  const [cutPick, setCutPick] = useState<RoundingChoice>(cutStart.choice);
  const [cutPinned, setCutPinned] = useState(cutStart.pinned);
  const cutRounding = resolveRounding(cutPick, units);
  const cutStyle = sizeStyle(cutRounding, units);
  // The nesting writes lengths as the cut list does (lane 9).
  const nestUnits = useMemo(() => ({ r: cutRounding, style: cutStyle }), [cutRounding, cutStyle]);
  const [cutVisibleOnly, setCutVisibleOnly] = useState(false);
  // By assembly: a heading per cabinet and base frame in the cut list (kept on this device).
  const [cutByAssembly, setCutByAssemblyState] = useState(() => {
    try {
      return localStorage.getItem(BY_ASSEMBLY_KEY) === "1";
    } catch {
      return false;
    }
  });
  const setCutByAssembly = useCallback((on: boolean) => {
    setCutByAssemblyState(on);
    try {
      localStorage.setItem(BY_ASSEMBLY_KEY, on ? "1" : "0");
    } catch {
      // Storage refused (a private window): it lasts for this session.
    }
  }, []);
  const [cutList, setCutList] = useState<CutList | null>(null);
  /** The cut list report is being printed (it is drawn only then). */
  const [printing, setPrinting] = useState(false);
  const [cutProblem, setCutProblem] = useState<string | null>(null);
  // Nesting (lane 9): the parts laid out on stock by the kernel while its section is open.
  const [nestOpen, setNestOpen] = useState<boolean>(loadNestOpen);
  const nestShown = cutOpen && nestOpen;
  // The Shopping list: its sheets and boards are the nesting's, so it is worked out while
  // either section is open. Its prices are the shop's, kept on this device, not in the model.
  const [shopOpen, setShopOpen] = useState<boolean>(loadShopOpen);
  const shopShown = cutOpen && shopOpen;
  const [stockOpen, setStockOpen] = useState(false);
  // The Stock dialog (Shop > Stock…) reads the nesting's library, so it is worked out for it too.
  const nestWanted = nestShown || shopShown || stockOpen;
  const [shopPrefs, setShopPrefsState] = useState<ShopPrefs>(() => loadShopPrefs(currencyForLocale(LOCALE)));
  const setShopPrefs = useCallback((p: ShopPrefs) => {
    setShopPrefsState(p);
    saveShopPrefs(p);
  }, []);
  const [nesting, setNesting] = useState<Nesting | null>(null);
  /** #56: the scene `nesting` was worked out for, so the cut list's glue-up notes come only
   * from a nesting of the model as it is (not one kept from before an edit, or from before
   * the section was closed and opened again). */
  const [nestScene, setNestScene] = useState<unknown>(null);
  const [nestProblem, setNestProblem] = useState<string | null>(null);
  const [nestBusy, setNestBusy] = useState(false);
  // What each nesting was worked out for, and the nesting as it stands now (read by the saves
  // at the moment of a click, which a render may not have caught up with).
  const nestStamps = useRef(new WeakMap<Nesting, NestStamp>());
  const nestNow = useRef<{ nesting: Nesting | null; pending: boolean; failed: boolean }>({ nesting: null, pending: false, failed: false });
  // What each cut list was worked out for: the shopping list saves only a cut list and a
  // nesting both of the model as it is (shopExportBlock).
  const cutStamps = useRef(new WeakMap<CutList, NestStamp>());
  /** A new or opened document: the last one's cut list and nesting are not shown for it, not
   * even for the moment its own take to work out. */
  const forgetResults = useCallback(() => {
    setCutList(null);
    setNesting(null);
    setNestProblem(null);
    nestNow.current = { nesting: null, pending: false, failed: false };
  }, []);
  const [nestHover, setNestHover] = useState<Entity | null>(null);
  // CNC setup: shop data kept on this device (src/cam/store.ts), never the model's.
  const [cncSetupOpen, setCncSetupOpen] = useState(false);
  /** The tab CNC setup opens on: Bits when a nest problem sends you there for a bit, else its first tab. */
  const [cncTab, setCncTab] = useState<"tools" | undefined>(undefined);
  const [projectOpen, setProjectOpen] = useState(false);
  const [finishes, setFinishes] = useState(loadFinishes);
  const [finishesOpen, setFinishesOpen] = useState(false);
  const [pullsNeeded, setPullsNeeded] = useState<number | null>(null);
  // The saved project setup, for the top bar's machine chip (read again when it is applied).
  const [savedSetup, setSavedSetup] = useState<ProjectSetup | null>(() => loadSetup());
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Camera: the requested standard view (re-applied when viewSeq changes), the projection,
  // zoom-extents requests, and what the camera actually shows (null after an orbit).
  const [view, setViewState] = useState<ViewId>("iso");
  const [viewSeq, setViewSeq] = useState(0);
  const [projection, setProjection] = useState<Projection>("parallel");
  const [fitSeq, setFitSeq] = useState(0);
  const [camView, setCamView] = useState<ViewId | null>("iso");
  const setView = useCallback((v: ViewId) => {
    setViewState(v);
    setViewSeq((n) => n + 1);
    setProjection(projectionForView(v));
  }, []);
  const zoomExtents = useCallback(() => setFitSeq((n) => n + 1), []);

  const vcbRef = useRef<HTMLInputElement>(null);
  const kernelRef = useRef<KernelClient | null>(null);
  const engineRef = useRef<ViewportEngine | null>(null);
  // Latest state for the tool host (tools live outside React).
  const live = useRef({ scene, units, selection, target, vcbEditing: false, vcbFor: null as ToolId | null, lastError: null as string | null });
  // Copy a React state value into `live` only when it changed since the last render. The
  // handlers write `live` first (imperatively) and React state after; a render that runs
  // before React has applied those updates (a keystroke renders urgently and skips the
  // edit's pending updates) must not put the stale values back: that lost the Push target
  // between "draw a rectangle" and "type a distance" when the keys came fast.
  const seen = useRef({ scene, units, selection, target });
  {
    const prev = seen.current;
    const next = { scene, units, selection, target };
    if (prev.scene !== scene) live.current.scene = scene;
    if (prev.units !== units) live.current.units = units;
    if (prev.selection !== selection) live.current.selection = selection;
    if (prev.target !== target) live.current.target = target;
    seen.current = next;
  }
  // The plugin system (lane 11; set further down, read by callbacks and toolFor).
  const pluginsRef = useRef<ReturnType<typeof usePlugins> | null>(null);
  // Edits run one at a time, in order.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const editsPending = useRef(0);

  const fail = useCallback((err: unknown) => {
    const raw = err instanceof Error ? err.message : String(err);
    // Kernel refusals name things by public id; the status line never shows raw ids.
    const text = friendlyError(raw);
    if (err instanceof KernelUnavailableError) {
      // #155: a kernel given up on stays "error" (it was loaded, and failed); the note says to reload.
      setKernelState((s) => (s === "error" ? s : "missing"));
      setKernelNote(text);
    } else {
      setMessage({ text, error: true });
    }
  }, []);

  // ---- dev autosave (IndexedDB): the op log after every edit; offered back on reload ----
  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Lane 64 (#94): the unsaved work set aside and not yet restored or discarded, the one to
   * offer first at the front (newest first at start; on the Edit menu while any is there). The
   * state is for what is drawn, the ref for the answers. */
  const [offers, setOffersRaw] = useState<Offer[]>([]);
  const offersRef = useRef<Offer[]>([]);
  const setOffers = useCallback((o: Offer[]) => {
    offersRef.current = o;
    setOffersRaw(o);
  }, []);
  /** Said once, with the first offer, when the start deleted the oldest work (MAX_OFFERS). */
  const droppedRef = useRef("");
  /** The log length of a new empty model (set at start): a restored model is unsaved. */
  const emptyLogLen = useRef<number | null>(null);
  /** Lane 16: said once per model when its history is too large to autosave. */
  const autosaveTooLarge = useRef(false);
  /** Lane 16: the log hash of the model as last saved, opened or started new. While the
   * model is still that, there is nothing to recover and no autosave is kept. */
  const cleanLogHash = useRef<string | null>(null);
  const markClean = useCallback((logHash: string | null) => {
    cleanLogHash.current = logHash;
    autosaveTooLarge.current = false;
    void clearAutosave();
  }, []);
  const scheduleAutosave = useCallback(() => {
    if (!autosaveEnabled()) return;
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    autosaveTimer.current = setTimeout(() => {
      const k = kernelRef.current;
      if (!k) return;
      if (cleanLogHash.current !== null && live.current.scene?.state.log_hash === cleanLogHash.current) {
        void clearAutosave();
        return;
      }
      // The client keeps the log (lane 16): no round trip to a kernel that may be busy.
      const ops = k.logTexts();
      const json = k.logJson();
      void saveAutosave(json, { savedAt: Date.now(), solids: live.current.scene?.state.stats.objects ?? 0, steps: ops.length, worth: logIsWorth(ops) })
        .then((kept) => {
          if (kept || autosaveTooLarge.current) return;
          autosaveTooLarge.current = true;
          setMessage({ text: `Autosave is off for this model: its history is larger than ${MAX_AUTOSAVE_BYTES / 1024 / 1024} MB. Save it as a file (File > Save).`, error: false });
        })
        .catch(() => undefined);
    }, 300);
  }, []);

  /** Run one kernel request (an op, undo or redo); the scene and push target follow.
   * `restore` (lane 43, #7: undo and redo of a step a tool remembered) may name the selection
   * and target to keep instead of the ones in place, still only where they exist. */
  const run = useCallback(
    (request: (k: KernelClient) => Promise<EditResult>, op: KernelOp | null, describe?: (r: EditResult) => string, restore?: (r: EditResult) => KeptSelection | null): Promise<EditResult | null> => {
      editsPending.current++;
      const next = queue.current.then(async () => {
        const kernel = kernelRef.current;
        if (!kernel) return null;
        try {
          const fromKey = stepKey(live.current.scene?.state);
          const fromTarget = live.current.target;
          const r = await request(kernel);
          // Lane 43 (#7): where the last op went from and to, for rememberSelection.
          lastStep.current = op ? { from: fromKey, to: stepKey(r.scene.state), target: fromTarget } : null;
          const keep = restore?.(r) ?? null;
          // Tools read the host synchronously right after this resolves (a key waiting on
          // the edit), so the live copy is updated here, not on the next render.
          live.current.scene = r.scene;
          setNameSource(r.scene.state, r.scene.mesh);
          setScene(r.scene);
          setKernelState("ready");
          const parts = r.scene.mesh.parts;
          const exists = (t: Target | null) =>
            !!t && parts.some((p) => (t.kind === "face" ? p.kind === "face" && p.owner === t.object && p.index === t.face : p.kind === "region" && p.owner === t.sketch && p.index === t.region));
          const prev = keep ? keep.target : live.current.target;
          const t = op ? nextTarget(op, r.outcome, prev) : exists(prev) ? prev : null;
          live.current.target = t;
          setTarget(t);
          // Drop selected entities the model no longer has (#110: edges, points, curves,
          // guides and dimensions too, not only faces, regions and groups), that the editing
          // context no longer offers, or that are no longer drawn (hidden, by the eye, a tag
          // or a scene): Delete must never erase what nobody can see.
          const sel = (keep ? keep.selection : live.current.selection).filter((e) => {
            if (!entityShown(e, r.scene.state)) return false;
            if (!heldByModel(e, r.scene.mesh, r.scene.state, r.scene.sections)) return false;
            const s = scopeEntity(e, r.scene.state);
            return !!s && entityKey(s) === entityKey(e);
          });
          live.current.selection = sel;
          setSelection(sel);
          setHover(null);
          if (describe) setMessage({ text: describe(r), error: false });
          live.current.lastError = null;
          scheduleAutosave();
          return r;
        } catch (err) {
          // #158, #169: an import or open dropped by its Cancel before it reached the kernel
          // changed nothing and is said nowhere.
          if (err instanceof RequestDropped) return null;
          live.current.lastError = friendlyError(err instanceof Error ? err.message : String(err));
          // Refusals by message, for tests and the lane report (tilted-plane boolean refusals).
          const w = window as unknown as { __sawhorse?: { refusals?: Record<string, number> } };
          w.__sawhorse = w.__sawhorse ?? {};
          const tally = (w.__sawhorse.refusals = w.__sawhorse.refusals ?? {});
          tally[live.current.lastError] = (tally[live.current.lastError] ?? 0) + 1;
          fail(err);
          return null;
        }
      });
      void next.finally(() => editsPending.current--);
      queue.current = next;
      return next;
    },
    [fail],
  );

  // A transform (Move, Rotate ...) of nodes that a plugin follows (model.followTransforms) goes
  // to the kernel with that plugin's ops in ONE batch, so one undo step undoes all of it. With
  // no follower this is the plain apply, as before.
  const applyFollowed = useCallback(
    async (op: KernelOp, describe?: (r: EditResult) => string): Promise<EditResult | null> => {
      // The transform (alone, or the one in a batch with sections or sketch geometry along):
      // the manager finds it (movingIn) and plans the followers' ops, the same way for a
      // plugin's own batch (model.batch), so the two cannot drift. Two or more transforms of
      // nodes in one batch are not followed (no tool builds such a batch today: xform.ts makes one).
      const ops = op.op === "batch" ? op.ops : [op];
      const manager = pluginsRef.current?.manager;
      let plan: Awaited<ReturnType<NonNullable<typeof manager>["planBatch"]>>;
      try {
        plan = (await manager?.planBatch(ops)) ?? null;
      } catch (err) {
        // A follower that refused: the transform is not made, and the reason says why.
        setMessage({ text: `Not moved: ${err instanceof Error ? err.message : String(err)}`, error: true });
        return null;
      }
      if (!plan) return run((k) => k.apply(op), op, describe);
      const planned = plan;
      let outcomes: unknown[] | null = null;
      const r = await run((k) => k.namedBatch("Move", [...ops, ...planned.ops]), op, describe);
      if (r) outcomes = r.outcome.kind === "batch" ? r.outcome.outcomes : null;
      await planned.after(r ? outcomes : null);
      return r;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run],
  );
  const apply = useCallback(
    (op: KernelOp, describe?: (r: EditResult) => string) => {
      if ((op.op === "transform" || op.op === "batch") && pluginsRef.current?.manager.hasFollowers()) return applyFollowed(op, describe);
      return run((k) => k.apply(op), op, describe);
    },
    [run, applyFollowed],
  );
  // Plugin batches are named undo steps (lane 11): the step is known by its depth and the
  // model hash right after it, so a name is only shown for exactly that state.
  const namedSteps = useRef<{ depth: number; hash: string; name: string }[]>([]);
  const stepName = (depth: number | undefined, hash: string | undefined) => namedSteps.current.find((n) => n.depth === depth && n.hash === hash)?.name ?? null;
  /** Lane 43 (#7): the step a remembered selection belongs to (`from` and `to`, by
   * {@link stepKey}): Undo from `to` to `from` selects `before`; Redo from `from` to `to`
   * selects `after`. */
  const remembered = (from: string, to: string) => {
    const all = stepSelections.current;
    for (let i = all.length - 1; i >= 0; i--) if (all[i].from === from && all[i].to === to) return all[i];
    return null;
  };
  const undo = useCallback(
    () => {
      const before = live.current.scene?.state;
      const name = stepName(before?.undo_depth, before?.stats.hash);
      const at = stepKey(before);
      return run(
        (k) => k.undo(),
        null,
        (r) => `Undone${name ? `: ${name}` : ""}. ${r.scene.state.undo_depth} more step(s) to undo.`,
        (r) => {
          const s = remembered(stepKey(r.scene.state), at);
          return s && { selection: s.before, target: s.beforeTarget };
        },
      ).then((r) => {
        if (r) afterHistoryRef.current();
        return r;
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run],
  );
  const redo = useCallback(
    () => {
      const at = stepKey(live.current.scene?.state);
      return run(
        (k) => k.redo(),
        null,
        (r) => {
          const name = stepName(r.scene.state.undo_depth, r.scene.state.stats.hash);
          return `Redone${name ? `: ${name}` : ""}. ${r.scene.state.redo_depth} more step(s) to redo.`;
        },
        (r) => {
          const s = remembered(at, stepKey(r.scene.state));
          return s && { selection: s.after, target: s.afterTarget };
        },
      ).then((r) => {
        if (r) afterHistoryRef.current();
        return r;
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run],
  );

  // Lane 37 (#45): the file the desktop app was started with, while it waits for the answer to
  // "Restore unsaved work?" (src/io/startup.ts): Restore offers it beside the restored work,
  // Discard opens it. (Lane 64: the offer's text is written when it is shown, so a ref is all.)
  const startupWaitingRef = useRef<string | null>(null);
  /** #115: the same, for drawing the notice over the model while the file waits. */
  const [startupWaiting, setStartupWaitingState] = useState<string | null>(null);
  const setStartupWaiting = useCallback((path: string | null) => {
    startupWaitingRef.current = path;
    setStartupWaitingState(path);
  }, []);
  /** The waiting start-up file, no longer waiting. */
  const takeStartupWaiting = useCallback(() => {
    const path = startupWaitingRef.current;
    if (path !== null) setStartupWaiting(null);
    return path;
  }, [setStartupWaiting]);
  /** Opens a start-up file the way a dropped file opens (set below, where that is defined). */
  const openStartupRef = useRef<(path: string) => Promise<void>>(async () => {});

  /** The offer of the front piece of set-aside work (`before` goes first), or null with none. */
  const offerMessage = useCallback((before = ""): StatusMessage | null => {
    const list = offersRef.current;
    const a = list[0];
    if (!a) return null;
    const usable = a.state === "ok";
    const path = startupWaitingRef.current;
    const notes = [list.length > 1 ? olderNote(list.length - 1) : "", droppedRef.current, path ? waitingNote(path) : ""].filter(Boolean);
    const after = notes.length ? ` ${notes.join(" ")}` : "";
    return {
      text: `${before}${usable ? `Restore unsaved work? ${describeAutosave(a)}.` : `Unsaved work was kept in this browser, but ${describeAutosave(a)}; it is set aside, not loaded.`}${after}`,
      error: !usable,
      offer: true,
      actions: usable
        ? [
            { label: "Restore", run: () => restoreRef.current(a) },
            { label: "Discard", run: () => discardRef.current(a) },
          ]
        : [{ label: "Discard", run: () => discardRef.current(a) }],
    };
  }, []);
  /** The status line's offer of the front piece of set-aside work (`before` goes first). */
  const showOffer = useCallback(
    (before = "") => {
      const m = offerMessage(before);
      if (m) setMessage(m);
    },
    [setMessage, offerMessage],
  );

  /** The question over unsaved changes (#120; made below, with the files): Save, Discard Changes, Cancel. */
  const askUnsavedRef = useRef<(a?: AskOptions) => Promise<UnsavedOutcome>>(async () => "cancelled");

  const restore = useCallback(
    (a: Offer) => {
      const k = kernelRef.current;
      // Answered already (a second click): nothing to restore twice.
      if (!k || !offersRef.current.some((o) => o.id === a.id)) return;
      // Off the list at once, before the queue gets to it.
      droppedRef.current = "";
      setOffers(offersRef.current.filter((o) => o.id !== a.id));
      editsPending.current++;
      const next = queue.current.then(async () => {
        // Lane 64 (#94): the model open now goes, so unsaved work in it is set aside first,
        // as one more offer, at the back of the list: the offer line and the Edit menu take the
        // front, so every other set comes back before this one (the next start orders by time).
        // Nothing to keep when it is as it was started, saved or opened, or holds no work.
        // An autosave still waiting is not needed: the log below is what it would write. Were it to
        // run during the replay, it would write that same log to `current`, which the move into
        // `current` below then replaces (and a start keeps one of two exact copies).
        if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
        autosaveTimer.current = null;
        const ops = k.logTexts();
        const clean = cleanLogHash.current !== null && live.current.scene?.state.log_hash === cleanLogHash.current;
        let kept: Offer | null = null;
        if (!clean && logIsWorth(ops)) {
          kept = await setAside(k.logJson(), { savedAt: Date.now(), solids: live.current.scene?.state.stats.objects ?? 0, steps: ops.length, worth: true });
          // Too large to keep, or storage failed: the question File > Open asks (#120: with
          // Save; asked from inside the edit queue, and whatever the unsaved mark says, since
          // it is the log that says there is work here).
          if (!kept && !goesAhead(await askUnsavedRef.current({ queued: true, always: true }))) {
            setOffers([a, ...offersRef.current]);
            return;
          }
        }
        try {
          // The log goes to the kernel as the text it was kept as (lane 16).
          const json = await loadOffered(a.id);
          if (json === null) throw new Error("the unsaved work kept in this browser cannot be read");
          // #149: unsaved work an older build set aside is replayed guarded.
          const s = await k.replay(json, { guarded: unmarked(a) });
          // The restored work is this session's now: its offer becomes this session's autosave.
          await adoptOffered(a.id);
          // The sets the Edit menu restores before this model: those it can load (it skips
          // the unreadable and the too large).
          const others = offersRef.current.filter((o) => o.state === "ok").length;
          if (kept) setOffers([...offersRef.current, kept]);
          // An untitled model, as at start: Save never writes it over the file that was open.
          if (docNameRef.current !== null) {
            pluginsRef.current?.documentOpened(null);
            setDocName(null);
          }
          fileHandle.current = undefined;
          cleanLogHash.current = null;
          setSavedLogLen(emptyLogLen.current);
          live.current.scene = s;
          setNameSource(s.state, s.mesh);
          setScene(s);
          live.current.target = null;
          setTarget(null);
          live.current.selection = [];
          setSelection([]);
          afterHistoryRef.current();
          const restored = `Restored your unsaved work: ${s.state.stats.objects} solid${s.state.stats.objects === 1 ? "" : "s"}, ${a.steps} steps (undo works as before).${kept ? ` The model you had open is set aside as unsaved work: Edit > Restore Unsaved Work brings it back${others ? ` after ${others === 1 ? "1 other set" : `${others} other sets`}` : ""}.` : ""}`;
          // A start-up file was waiting for this answer: it is offered, not opened, so the
          // restored work stays in front of the person, and opening it asks about the work.
          const waiting = takeStartupWaiting();
          // #115: shown over the model area too (StartupNotice), as the offer was.
          if (waiting) setMessage({ text: `${restored} ${notOpenedNote(waiting)}`, error: false, startup: true, actions: [{ label: openLabel(waiting), run: () => void openStartupRef.current(waiting) }] });
          else setMessage({ text: restored, error: false });
          setFitSeq((n) => n + 1);
          scheduleAutosave();
        } catch (err) {
          // Kept aside, still offered: Discard removes it. The open model is as it was (a
          // refused log leaves the kernel's document alone), so what was set aside of it goes
          // back to being this session's autosave, kept once; it stays an offer only if
          // storage fails to move it.
          const broken: Offer = { ...a, state: "unreadable" };
          const back = kept ? await adoptOffered(kept.id) : true;
          setOffers([broken, ...offersRef.current, ...(kept && !back ? [kept] : [])]);
          setMessage({ text: `Could not restore the unsaved work: ${friendlyError(err instanceof Error ? err.message : String(err))}`, error: true, offer: true, actions: [{ label: "Discard", run: () => discardRef.current(broken) }] });
        }
      });
      void next.finally(() => editsPending.current--);
      queue.current = next;
    },
    [scheduleAutosave, takeStartupWaiting, setOffers],
  );
  const restoreRef = useRef(restore);
  restoreRef.current = restore;
  const discardRestore = useCallback(
    (a: Offer) => {
      if (!offersRef.current.some((o) => o.id === a.id)) return;
      const rest = offersRef.current.filter((o) => o.id !== a.id);
      droppedRef.current = "";
      setOffers(rest);
      void clearOffered(a.id);
      // Lane 64: older work set aside is offered at once; a start-up file waits for it too.
      if (rest.length) {
        showOffer("Unsaved work discarded. ");
        return;
      }
      setMessage({ text: "Unsaved work discarded.", error: false });
      // Lane 37: a start-up file waiting for this answer opens now (its own message follows).
      const waiting = takeStartupWaiting();
      if (waiting) void openStartupRef.current(waiting);
    },
    [takeStartupWaiting, setOffers, showOffer],
  );
  const discardRef = useRef(discardRestore);
  discardRef.current = discardRestore;

  // ---- files ---------------------------------------------------------------------------

  const dirty = !!scene && savedLogLen !== null && scene.state.log_len !== savedLogLen;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  // Lane 39: in the desktop app the window's title bar shows the same text (src/io/title.ts).
  useEffect(() => {
    void showTitle(`${dirty ? "• " : ""}${docName ? stem(docName) : "Untitled"} - Sawpeoko`);
  }, [dirty, docName]);

  const closeShell = useMemo(() => (isTauri() ? desktopShell() : null), []);

  // #120: the question over unsaved changes is the app's own dialog, in both builds, with
  // three answers (src/io/unsaved.ts): Save saves as File > Save does and then carries on,
  // Discard Changes carries on, Cancel does not. While a save chosen there runs, the desktop
  // shell is told so ("saving"), so that a close request does not take a person choosing a
  // file name for a page that has stopped (src-tauri/close-guard).
  const [unsavedPrompt, setUnsavedPrompt] = useState<UnsavedPrompt | null>(null);
  const saveRef = useRef<(as: boolean, o?: { signal?: AbortSignal; queued?: boolean }) => Promise<SaveResult>>(async () => "failed");
  const unsaved = useMemo(
    () =>
      unsavedQuestion({
        unsaved: () => dirtyRef.current,
        name: () => docNameRef.current,
        show: setUnsavedPrompt,
        save: (o) => saveRef.current(false, o),
        beat: closeShell ? () => void closeShell.say("saving").catch(() => undefined) : undefined,
      }),
    [closeShell],
  );
  askUnsavedRef.current = unsaved.ask;

  /** True when the model may be replaced: it has no unsaved changes, or the person says so (Discard Changes, or Save and it is saved). `queued`: asked from inside the edit queue. */
  const confirmDiscard = useCallback(async (queued = false) => goesAhead(await unsaved.ask({ queued })), [unsaved]);

  // Lane 35 (#44): in the desktop app the shell asks before the window closes over unsaved
  // changes (src/io/closing.ts): it is told whether there are any, and asks the page when a
  // close request finds some. The question is the one above, with "before Sawpeoko closes";
  // Discard Changes does to the autosave what File > New does (deletes it) and closes, Save
  // saves and closes, Cancel keeps everything. `discard` below runs before the window closes
  // after a save as well: the save's own delete of the autosave is not waited for.
  useEffect(() => {
    void closeShell?.say(dirty ? "unsaved" : "saved").catch(() => undefined);
  }, [closeShell, dirty]);
  useEffect(() => {
    if (!closeShell) return;
    const handle = closeHandler({
      shell: closeShell,
      unsaved: () => dirtyRef.current,
      ask: () => unsaved.ask({ closing: true }),
      discard: async () => {
        if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
        autosaveTimer.current = null;
        await clearAutosave();
      },
      failed: (text) => setMessage({ text, error: true }),
    });
    let off = () => {};
    let gone = false;
    void closeShell
      .onRequest(() => void handle())
      .then((f) => (gone ? f() : (off = f)))
      .catch(() => undefined);
    return () => {
      gone = true;
      off();
    };
  }, [closeShell, setMessage, unsaved]);

  /** Lane 107: the imports and opens picked and not yet ended, each with its line (null when
   * none was put up: the kernel given up on or absent, #163). */
  const requestsRef = useRef<{ cancel: CancelHandle; line: StatusMessage | null }[]>([]);
  /** #158, #169: an import's or an open's own status line, "Importing NAME…" or "Opening
   * NAME…" (the only place those words are made), with its own Cancel, and the Cancel's
   * handle for the kernel. The Cancel stops that request alone while the kernel runs it, and
   * drops it before that; dropped, its line goes: the line of the request the kernel is
   * running takes its place, or with none, what the status line shows with no message (the
   * tool's hint, or "Working…" while an edit runs). When the request is handed to the kernel
   * and its line is not showing (it waited behind another import or open), it is put up
   * again. `end` when the request has ended. */
  const requestLine = useCallback(
    (verb: "Importing" | "Opening", name: string) => {
      const entry: { cancel: CancelHandle; line: StatusMessage | null } = {
        cancel: new CancelHandle(() => {
          if (entry.line && shownRef.current !== entry.line) setMessage(entry.line);
        }),
        line: null,
      };
      const cancel = entry.cancel;
      if (kernelRef.current?.givenUp === false) {
        entry.line = {
          text: `${verb} ${name}…`,
          error: false,
          actions: [
            {
              label: "Cancel",
              run: () => {
                if (cancel.cancel("cancelled by you") !== "dropped") return;
                const running = requestsRef.current.find((e) => e !== entry && e.line && e.cancel.state === "running");
                setMessage(running?.line ?? null);
              },
            },
          ],
        };
        setMessage(entry.line);
      }
      requestsRef.current.push(entry);
      return {
        cancel,
        end: () => {
          requestsRef.current = requestsRef.current.filter((e) => e !== entry);
        },
      };
    },
    [setMessage],
  );

  /** Bring a file into the model as one undo step (`.skp` through openskp, the rest through the kernel's readers). */
  const importBytes = useCallback(
    async (f: PickedFile) => {
      const ext = extensionOf(f.name);
      // Lane 16: a long import can be stopped (the kernel restarts from the last step). #163: a
      // kernel given up on refuses it at once, and the status line keeps the words to reload;
      // with no kernel at all (no Web Workers) there is nothing to ask or cancel either.
      // #158, #169: the Cancel is this import's alone (requestLine).
      const { cancel, end } = requestLine("Importing", f.name);
      let notes: string[] = [];
      let empty: EmptySkp | null = null;
      const r = await run(
        async (k) => {
          const res = ext === ".skp" ? await k.importSkp(f.name, f.bytes, cancel) : await k.importFile(f.name, f.bytes, { units: importUnits }, cancel);
          notes = res.notes;
          if (!("empty" in res && res.empty)) return res as EditResult;
          // Lane 15: an empty SketchUp file (a blank template) opens as an empty model in its
          // own units and style, in place of the current one.
          empty = res.empty;
          // Asked from inside the edit queue: a Save chosen here must not wait for it.
          if (!(await confirmDiscard(true))) throw new Error(`${f.name} is an empty model; the current model was kept.`);
          let n = await k.newDocument();
          const face = res.empty.style?.face;
          if (face) n = await k.apply({ op: "set_style", style: { face } } as KernelOp);
          return n;
        },
        null,
        (res) => (empty ? `Opened ${f.name}: an empty model.` : describeImport(f.name, res.outcome, res.scene.state.graph)),
      );
      end();
      if (!r) {
        // Dropped by its Cancel: as if the file had never been picked.
        if (cancel.state === "dropped") return;
        setReport({ title: `Could not import ${f.name}`, lines: [live.current.lastError ?? "refused"], error: true });
        return;
      }
      if (empty) {
        const e = empty as EmptySkp;
        forgetResults();
      pluginsRef.current?.documentOpened(null);
        setDocName(null);
        fileHandle.current = undefined;
        setSavedLogLen(r.scene.state.log_len);
        if (e.units && UNIT_SYSTEMS.some((x) => x.id === e.units)) {
          setUnits(e.units as UnitSystem);
          live.current.units = e.units as UnitSystem;
        }
        setReport({ title: `Opened ${f.name}: an empty model`, lines: notes });
        setSelection([]);
        afterHistoryRef.current();
        setView("iso");
        return;
      }
      const kernelNotes = r.outcome.kind === "imported" ? r.outcome.notes : [];
      setReport({ title: describeImport(f.name, r.outcome, r.scene.state.graph), lines: [...notes, ...kernelNotes] });
      const w = window as unknown as { __sawhorse?: Record<string, unknown> };
      w.__sawhorse = { ...(w.__sawhorse ?? {}), lastImport: { name: f.name, outcome: r.outcome, notes: [...notes, ...kernelNotes] } };
      setFitSeq((n) => n + 1);
    },
    [run, importUnits, confirmDiscard, requestLine],
  );

  /** Open a .shz in place of the current model. */
  const openBytes = useCallback(
    async (f: PickedFile) => {
      if (!(await confirmDiscard())) return;
      // #163: as for an import, nothing to cancel when the kernel is given up on or absent.
      // #158, #169: and the Cancel is this open's alone; dropped, it leaves the document as it is.
      const { cancel, end } = requestLine("Opening", f.name);
      let info: { notes: string[]; opened: { display_units: string | null } } | null = null;
      const r = await run(
        async (k) => {
          const res = await k.openShz(f.bytes, cancel);
          info = res;
          return res;
        },
        null,
        (res) => describeImport(f.name, res.outcome, res.scene.state.graph),
      );
      end();
      if (!r || !info) {
        if (cancel.state === "dropped") return;
        setReport({ title: `Could not open ${f.name}`, lines: [live.current.lastError ?? "refused"], error: true });
        return;
      }
      const opened = info as { notes: string[]; opened: { display_units: string | null; plugin_data?: string | null } };
      // The plugins' document stores came back through the kernel (lane 16): the app never
      // unzips a user's file itself.
      forgetResults();
      pluginsRef.current?.documentOpened(f.name, opened.opened.plugin_data ?? null);
      setDocName(f.name);
      fileHandle.current = f.handle;
      setSavedLogLen(r.scene.state.log_len);
      // Opened: the file is the copy to go back to (lane 16).
      markClean(r.scene.state.log_hash);
      const du = opened.opened.display_units;
      if (du && UNIT_SYSTEMS.some((x) => x.id === du)) {
        setUnits(du as UnitSystem);
        live.current.units = du as UnitSystem;
      }
      setReport(opened.notes.length ? { title: `Opened ${f.name}`, lines: opened.notes } : null);
      // Live first: the active tool reads the selection as soon as it is told (#76), and an
      // id selected in the old model can name something in this one.
      live.current.selection = [];
      setSelection([]);
      afterHistoryRef.current();
      setFitSeq((n) => n + 1);
    },
    [run, confirmDiscard, markClean, requestLine],
  );

  /** Route files (picked, dropped): a .shz opens, anything else is imported. */
  const takeFiles = useCallback(
    async (files: PickedFile[]) => {
      for (const f of files) {
        const ext = extensionOf(f.name);
        if (ext === ".shz") await openBytes(f);
        else if (ALL_EXTENSIONS.includes(ext)) await importBytes(f);
        else setMessage({ text: `${f.name}: not a file Sawpeoko can open (use .shz, .skp, STL, 3MF, glTF, OBJ, DXF or SVG).`, error: true });
      }
    },
    [openBytes, importBytes],
  );

  /** Dropped or chosen browser files, one at a time (lane 16): each is checked by its name
   * and size before it is read, and taken in before the next is read. */
  const takeBrowserFiles = useCallback(
    async (files: File[]) => {
      for (const f of files) {
        if (!ALL_EXTENSIONS.includes(extensionOf(f.name))) {
          setMessage({ text: `${f.name}: not a file Sawpeoko can open (use .shz, .skp, STL, 3MF, glTF, OBJ, DXF or SVG).`, error: true });
          continue;
        }
        try {
          await takeFiles([await readBrowserFile(f)]);
        } catch (e) {
          setMessage({ text: e instanceof Error ? e.message : String(e), error: true });
        }
      }
    },
    [takeFiles],
  );

  /** File > New, and File > Close (lane 35, #44), which is the same: the current model goes
   * (asked first over unsaved changes) and an empty untitled one takes its place. */
  const newDocument = useCallback(async (how: "new" | "close" = "new") => {
    if (!(await confirmDiscard())) return;
    // By the name it has now: Save at the question may just have given it one.
    const closed = docNameRef.current ? stem(docNameRef.current) : "Untitled";
    const r = await run((k) => k.newDocument(), null, () => (how === "close" ? `Closed ${closed}.` : "New model."));
    if (r) {
      forgetResults();
      pluginsRef.current?.documentOpened(null);
      setDocName(null);
      fileHandle.current = undefined;
      setSavedLogLen(r.scene.state.log_len);
      markClean(r.scene.state.log_hash);
      setReport(null);
      setSelection([]);
      afterHistoryRef.current();
      setView("iso");
    }
  }, [run, confirmDiscard, markClean]);

  const openDialog = useCallback(async () => {
    try {
      const f = await pickFile([SHZ, ...IMPORT_TYPES]);
      if (f) await takeFiles([f]);
    } catch (e) {
      setMessage({ text: `Could not open the file: ${e instanceof Error ? e.message : String(e)}`, error: true });
    }
  }, [takeFiles]);

  const importDialog = useCallback(async () => {
    try {
      // A .shz picked here opens, as from Open.
      const f = await pickFile([SHZ, ...IMPORT_TYPES]);
      if (f) await takeFiles([f]);
    } catch (e) {
      setMessage({ text: `Could not import the file: ${e instanceof Error ? e.message : String(e)}`, error: true });
    }
  }, [takeFiles]);

  /** Save As in a browser that has no save picker, or would not open it: the file is a download, so its name is asked with the app's own dialog (src/components/NameDialog.tsx). Null: cancelled. */
  const askSaveName = useCallback(
    (stem: string) =>
      new Promise<string | null>((resolve) => {
        setNameRequest({ title: "Save As", label: "File name", value: stem, ok: "Save", onOk: resolve, onCancel: () => resolve(null) });
      }),
    [],
  );
  /** File > Save and Save As. How it ended, for the question over unsaved changes (#120): `signal` gives up on a save not yet written, and `queued` is a save asked for from inside the edit queue, which waiting for the queue would stop for good. */
  const save = useCallback(
    async (as: boolean, o: { signal?: AbortSignal; queued?: boolean } = {}): Promise<SaveResult> => {
      const k = kernelRef.current;
      if (!k) return "failed";
      try {
        const untitled = !docNameRef.current;
        const name = `${docNameRef.current ? stem(docNameRef.current) : "Untitled"}.shz`;
        // What the file holds: the model as it is when it is serialised. A change that lands
        // while the save is on its way (a file dropped on the window, a plugin's batch) is not
        // in it, and stays unsaved (#120: what was waiting on this save does not go ahead over it).
        let written = live.current.scene?.state;
        let size = 0;
        // In a browser, where the file goes is picked first, on the person's click: its save
        // picker does not open once the click is too long ago, and the thumbnail and the model
        // take a moment. Then the bytes are made and written. On the desktop the bytes come
        // first and the dialog after, as before (saveFileLate). Save As starts in the folder of
        // the file the model has (#71); in a browser with no picker it asks the name (never a
        // download under a name nobody chose).
        const res = await saveFileLate(name, SHZ, as ? undefined : fileHandle.current, { beside: as ? fileHandle.current : undefined, signal: o.signal, askName: as ? askSaveName : undefined }, async () => {
          if (!o.queued) await queue.current;
          const png = (await engineRef.current?.snapshotThumbnail(512)) ?? new Uint8Array();
          // Plugins' document-scoped stores ride along as plugin-data.json (lane 11), written by
          // the kernel's own writer (lane 16).
          const bytes = await k.saveShz(live.current.units, png, pluginsRef.current?.manager.doc.json() ?? "");
          written = live.current.scene?.state;
          size = bytes.length;
          return bytes;
        });
        if (!res) return "cancelled";
        const writtenLen = written?.log_len ?? null;
        const writtenHash = written?.log_hash ?? null;
        setDocName(res.name);
        // At once, not at the next render, for what was waiting on this save (#120): File >
        // Close after Save says which model it closed, and a close request that waited for
        // the save finds nothing left unsaved.
        docNameRef.current = res.name;
        const now = live.current.scene?.state;
        const changed = (now?.log_len ?? null) !== writtenLen || (now?.log_hash ?? null) !== writtenHash;
        dirtyRef.current = changed;
        fileHandle.current = res.handle;
        setSavedLogLen(writtenLen);
        // Saved: this session's autosave is not needed to get the work back (lane 16), unless
        // the model changed while it was being saved.
        markClean(writtenHash);
        if (changed) scheduleAutosave();
        const kb = `${(size / 1024).toFixed(0)} KB`;
        // A download says where it went: no dialog of the system's showed it going.
        const saved = res.downloaded ? `Saved ${res.name} to your browser's downloads (${kb}): this browser cannot ask where to put it.${untitled && !as ? " Save As names it." : ""}` : `Saved ${res.name} (${kb}).`;
        setMessage({ text: changed ? `${saved} The model changed while it was being saved, so it is still marked unsaved.` : saved, error: false });
        return "saved";
      } catch (e) {
        setMessage({ text: `Could not save: ${e instanceof Error ? e.message : String(e)}`, error: true });
        return "failed";
      }
    },
    [askSaveName, markClean, scheduleAutosave],
  );
  saveRef.current = save;

  /** What an export takes: the selected solids (and what is in selected groups and components), or everything visible. */
  const exportScope = useCallback((): ExportOptions["scope"] => {
    const objs = new Set<number>();
    const g = graphOf(live.current.scene?.state);
    for (const e of live.current.selection) {
      if (e.kind === "object") objs.add(e.object);
      if (e.kind === "face") objs.add(e.object);
      if (e.kind === "node") solidsIn(g, e.node).forEach((o) => objs.add(o));
    }
    return objs.size ? { objects: [...objs], meshes: [] } : undefined;
  }, []);

  /** The face or sketch region an outline export draws: the one selected, or the Push/Pull target. */
  const outlineTarget = useCallback((): ExportOptions["outline"] | null => {
    const faces = live.current.selection.filter((e) => e.kind === "face" || e.kind === "region");
    const pick = faces.length === 1 ? faces[0] : null;
    if (pick?.kind === "face") return { kind: "face", owner: pick.object, index: pick.face };
    if (pick?.kind === "region") return { kind: "region", owner: pick.sketch, index: pick.region };
    const t = live.current.target;
    if (t?.kind === "face") return { kind: "face", owner: t.object, index: t.face };
    if (t?.kind === "region") return { kind: "region", owner: t.sketch, index: t.region };
    return null;
  }, []);

  const exportAs = useCallback(
    async (c: ExportChoice) => {
      const k = kernelRef.current;
      if (!k) return;
      const base = docName ? stem(docName) : "Untitled";
      const opts: ExportOptions = { scope: exportScope() };
      if (c.needs === "outline") {
        const o = outlineTarget();
        if (!o) {
          setMessage({ text: "Select one face (or sketch region) to export its outline.", error: true });
          return;
        }
        opts.outline = o;
        opts.scope = undefined;
      }
      if (c.needs === "view") {
        const e = engineRef.current;
        if (!e) return;
        opts.view = e.viewSpec();
      }
      if (c.id === "obj") opts.mtl_file = `${base}.mtl`;
      try {
        await queue.current;
        const bytes = await k.exportFile(c.id, opts);
        const res = await saveFile(`${base}${c.type.extensions[0]}`, bytes, c.type);
        if (!res) return;
        if (c.id === "obj" && (live.current.scene?.state.materials.length ?? 0) > 0) {
          await saveFile(`${base}.mtl`, await k.exportFile("mtl", {}), MTL_TYPE);
          // The texture images the MTL names (map_Kd <file>), saved beside it (lane 10).
          const st = live.current.scene?.state;
          const used = new Set((st?.materials ?? []).filter((m) => m.held && m.texture).map((m) => m.texture as string));
          for (const t of st?.textures ?? []) {
            if (!used.has(t.path)) continue;
            const file = t.path.split("/").pop() ?? t.path;
            await saveFile(file, await k.texture(t.path), textureType(t.mime));
          }
        }
        setMessage({ text: `Exported ${res.name}: ${c.hint}.`, error: false });
      } catch (e) {
        setMessage({ text: `Export refused: ${e instanceof Error ? e.message : String(e)}`, error: true });
      }
    },
    [docName, exportScope, outlineTarget],
  );

  // Desktop drag-and-drop arrives through Tauri (see src-tauri/src/lib.rs).
  useEffect(() => {
    let off = () => {};
    void onTauriDrop(
      (files) => takeFiles(files),
      (text) => setMessage({ text, error: true }),
    ).then((f) => (off = f));
    return () => off();
  }, [takeFiles]);
  // Lane 37 (#45): the file the desktop app was started with opens exactly as a dropped one.
  openStartupRef.current = (path: string) =>
    takeTauriPaths(
      [path],
      (files) => takeFiles(files),
      (text) => setMessage({ text, error: true }),
    );

  useEffect(() => {
    const k = createKernel();
    kernelRef.current = k;
    if (!k) {
      setKernelState("missing");
      setKernelNote("Web Workers are not available here.");
      return;
    }
    // Lane 16: when the kernel had to be restarted (it failed, hung or was cancelled), show
    // the document rebuilt from its log and say so.
    k.onRestart = (info: RestartInfo) => {
      if (info.scene) {
        live.current.scene = info.scene;
        setNameSource(info.scene.state, info.scene.mesh);
        setScene(info.scene);
        setKernelState("ready");
      } else {
        // Given up on (it kept failing): nothing more will run; the message says to reload.
        setKernelState("error");
      }
      const w = window as unknown as { __sawhorse?: Record<string, unknown> };
      w.__sawhorse = { ...(w.__sawhorse ?? {}), lastRestart: { reason: info.reason, error: info.error ?? null, rebuilt: !!info.scene && !info.error } };
      setMessage(
        info.error
          ? { text: `The modeller stopped (${friendlyError(info.reason)}) and the model could not be rebuilt: ${friendlyError(info.error)}`, error: true }
          : { text: `The modeller stopped (${friendlyError(info.reason)}) and was restarted from your last step: nothing was lost, and undo works as before.`, error: true },
      );
    };
    // #144: what the kernel is working on, for the status line and the cursor.
    k.onBusy = setBusySince;
    // Tests (?kerneltest=1): make the next import fail inside the kernel (or, #162, hang), or (lane 28) the next
    // save refuse, or (#144) the next edit run long.
    try {
      if (new URLSearchParams(window.location.search).get("kerneltest") === "1") {
        const w = window as unknown as { __sawhorse?: Record<string, unknown> };
        w.__sawhorse = { ...(w.__sawhorse ?? {}), kernelTest: { failNextImport: (how?: string) => k.failNextImport(how), failNextSave: () => k.failNextSave(), stallNextEdit: (ms: number) => k.stallNextEditForTest(ms), busySince: () => k.busySince(), restarts: () => k.restarts, wasmBytes: () => k.wasmBytes() } };
      }
    } catch {
      /* no URL */
    }
    k.init()
      .then(async (s) => {
        setNameSource(s.state, s.mesh);
        live.current.scene = s;
        setScene(s);
        setKernelState("ready");
        setSavedLogLen(s.state.log_len);
        emptyLogLen.current = s.state.log_len;
        let offered = false;
        if (autosaveEnabled()) {
          // Never blocks the start (lane 16): a record that cannot be read or is too large is
          // offered for discarding only. Lane 64 (#94): every piece of work set aside is
          // offered, newest first.
          try {
            const found = await takeAutosaves();
            if (found.offers.length) {
              droppedRef.current = droppedNote(found.dropped);
              setOffers(found.offers);
              showOffer();
              offered = true;
            }
          } catch {
            /* nothing kept */
          }
        }
        // Lane 37 (#45): the file the desktop app was started with, asked for only now that
        // the last run's work is set aside (opening a file deletes this session's autosave),
        // and kept waiting while that work is offered back (src/io/startup.ts).
        let path: string | null = null;
        try {
          path = await takeStartupFile();
        } catch {
          /* a shell that cannot say: no start-up file */
        }
        const order = startupOrder(path, offered);
        if (path !== null && order === "wait") {
          setStartupWaiting(path);
          // The offer again, now saying the file waits for the answer.
          showOffer();
        } else if (path !== null && order === "open") void openStartupRef.current(path);
      })
      .catch((err) => {
        if (err instanceof KernelUnavailableError) {
          setKernelState("missing");
          setKernelNote(err.message);
        } else {
          setKernelState("error");
          setKernelNote(`Kernel error: ${err instanceof Error ? err.message : String(err)}`);
        }
      });
    return () => {
      k.dispose();
      kernelRef.current = null;
    };
  }, []);

  // Read-only hooks for e2e tests: every solid with its display number, bounds and volume,
  // and the scene graph (groups, components, the open context).
  useEffect(() => {
    const w = window as unknown as { __sawhorse?: Record<string, unknown> };
    w.__sawhorse = { ...(w.__sawhorse ?? {}), solids: () => live.current.scene?.state.solids ?? [], graph: () => live.current.scene?.state.graph ?? null };
  }, []);

  // Lane 22: every sketch region in the view with its world rings (outer first) and its
  // sketch's plane, read from the kernel once the queued edits have landed.
  useEffect(() => {
    const w = window as unknown as { __sawhorse?: Record<string, unknown> };
    w.__sawhorse = {
      ...(w.__sawhorse ?? {}),
      regions: async () => {
        await queue.current;
        const k = kernelRef.current;
        const scene = live.current.scene;
        if (!k || !scene) return [];
        const seen = new Set<string>();
        const out: { sketch: number; region: number; rings: V3[][]; normal: V3 | null; origin: V3 | null }[] = [];
        for (const p of scene.mesh.parts) {
          if (p.kind !== "region" || seen.has(`${p.owner}:${p.index}`)) continue;
          seen.add(`${p.owner}:${p.index}`);
          const info = scene.state.sketches.find((s) => s.id === p.owner);
          out.push({ sketch: p.owner, region: p.index, rings: await k.outline("region", p.owner, p.index), normal: info?.normal ?? null, origin: info?.origin ?? null });
        }
        return out;
      },
      // Lane 23: the curves in view (sketch curves and solids' rims) as the mesh names them,
      // each with how many segments of the view are its own.
      curves: async () => {
        await queue.current;
        const m = live.current.scene?.mesh;
        if (!m?.curves) return [];
        const count = new Map<number, number>();
        for (const c of m.edgeCurve ?? []) if (c > 0) count.set(c - 1, (count.get(c - 1) ?? 0) + 1);
        return m.curves.map((c, i) => ({ ...c, edges: count.get(i) ?? 0 }));
      },
    };
  }, []);

  // ---- cut list (lane 7) ------------------------------------------------------------------

  // Worked out again after every edit while the pane is open (read-only; never an undo step).
  useEffect(() => {
    if (!cutOpen || !scene) return;
    const k = kernelRef.current;
    if (!k) return;
    let stale = false;
    void queue.current
      .then(() => {
        const stamp = stampOf(live.current.scene?.state, cutVisibleOnly);
        return k.cutList({ rounding: cutRounding, visible_only: cutVisibleOnly }).then((l) => ({ l, stamp }));
      })
      .then(({ l, stamp }) => {
        if (stale) return;
        const shown = l ? { ...l, style: cutStyle } : l;
        if (shown && stamp) cutStamps.current.set(shown, stamp);
        setCutList(shown);
        setCutProblem(null);
      })
      .catch((e) => !stale && setCutProblem(`The cut list could not be worked out: ${friendlyError(e instanceof Error ? e.message : String(e))}`));
    return () => {
      stale = true;
    };
  }, [cutOpen, scene, cutRounding, cutVisibleOnly, cutStyle]);

  // The nesting: worked out again a moment after the last edit while its section is open
  // (read-only; kerf, trim and the algorithm are document settings, so they are edits too).
  useEffect(() => {
    if (!nestWanted || !scene) return;
    const k = kernelRef.current;
    if (!k) return;
    let stale = false;
    setNestBusy(true);
    nestNow.current.pending = true;
    const t = window.setTimeout(() => {
      void queue.current
        .then(() => {
          // The model as the kernel has it when the request is sent (edits run one at a time,
          // and a later one is sent after this): what this nesting is of.
          const stamp = stampOf(live.current.scene?.state, cutVisibleOnly);
          return k.nest({ visible_only: cutVisibleOnly }).then((n) => {
            if (stamp) nestStamps.current.set(n, stamp);
            return n;
          });
        })
        .then((n) => {
          if (stale) return;
          nestNow.current = { nesting: n, pending: false, failed: false };
          setNesting(n);
          setNestScene(scene);
          setNestProblem(null);
          setNestBusy(false);
        })
        .catch((e) => {
          if (stale) return;
          // The nesting on screen is of the model before this one: it is not saved from.
          nestNow.current = { ...nestNow.current, pending: false, failed: true };
          setNestBusy(false);
          setNestProblem(`The nesting could not be worked out: ${friendlyError(e instanceof Error ? e.message : String(e))}`);
        });
    }, nestShown ? NEST_DEBOUNCE_MS : SHOP_NEST_DEBOUNCE_MS);
    return () => {
      stale = true;
      window.clearTimeout(t);
    };
  }, [nestWanted, nestShown, scene, cutVisibleOnly]);

  // Read-only hooks for tests: the cut list and the nesting for any options, straight from
  // the kernel.
  useEffect(() => {
    const w = window as unknown as { __sawhorse?: Record<string, unknown> };
    w.__sawhorse = {
      ...(w.__sawhorse ?? {}),
      cutList: async (o?: { rounding?: Rounding; visible_only?: boolean }) => {
        await queue.current;
        return kernelRef.current?.cutList({ rounding: o?.rounding ?? "sixteenth", visible_only: !!o?.visible_only }) ?? null;
      },
      nest: async (o?: { visible_only?: boolean; algorithm?: "guillotine" | "maxrects" }) => {
        await queue.current;
        return kernelRef.current?.nest(o ?? {}) ?? null;
      },
    };
  }, []);

  const setRounding = useCallback(
    (r: RoundingChoice) => {
      setCutPick(r);
      // A pinned choice follows the pick; back to Follow units unpins.
      saveCutRounding(r, cutPinned && r !== "follow");
      if (cutPinned && r === "follow") setCutPinned(false);
    },
    [cutPinned],
  );
  const pinRounding = useCallback(
    (pin: boolean) => {
      setCutPinned(pin);
      saveCutRounding(cutPick, pin);
      setMessage({ text: pin ? "Cut list rounding kept for next time." : "Cut list rounding kept for this session only.", error: false });
    },
    [cutPick],
  );

  // ---- tools -----------------------------------------------------------------------------

  const fmt = useCallback((m: number) => formatLength(m, units), [units]);
  const u = unitInfo(units);
  const fmtRef = useRef(fmt);
  fmtRef.current = fmt;

  const toolsRef = useRef<Map<ToolId, Tool> | null>(null);
  const activeRef = useRef<Tool | null>(null);
  /** The active tool's id as of the last selectTool, ahead of the render that shows it. */
  const toolIdRef = useRef(toolId);
  /** Lane 30: the tool Esc goes back to from the Orbit or Pan tool. */
  const navReturnRef = useRef<ToolId>("select");
  /** Lane 30: Alt is down and nothing else (no key, no pointer press) has happened since,
   * so letting it go is a tap (Move's autofold, Section Plane's reverse). */
  const altTapRef = useRef(false);
  /** The same for Control on macOS, where Control+click is the right click (it pans): a tap
   * of Control (Move and Rotate copy, Scale about the centre) is its release with nothing
   * between, so a Control+drag pan does not switch copying. */
  const ctrlTapRef = useRef(false);
  const host = useMemo<ToolHost>(
    () => ({
      units: () => live.current.units,
      fmt: (m) => fmtRef.current(m),
      unitLabel: () => unitInfo(live.current.units).short,
      scene: () => live.current.scene,
      mesh: () => live.current.scene?.mesh ?? null,
      state: () => live.current.scene?.state ?? null,
      apply: (op, describe) => apply(op, describe),
      lastError: () => live.current.lastError,
      status: (text, error = false) => setMessage(text === null ? null : { text, error }),
      showValue: (text) => {
        if (!live.current.vcbEditing) setVcb(text);
      },
      selection: () => live.current.selection,
      setSelection: (es) => {
        live.current.selection = es;
        setSelection(es);
      },
      hover: (e) => setHover(e),
      changed: () => setToolView(activeRef.current?.view() ?? EMPTY_VIEW),
      context: () => live.current.scene?.state.graph?.context ?? null,
      enterGroup: (g) => {
        live.current.selection = [];
        setSelection([]);
        void apply({ op: "set_context", node: g }, (r) => `Editing ${describeNode(r.scene.state.graph, g)}. Esc closes it.`);
      },
      keepInView: (points) => engineRef.current?.keepInView(points),
      toScreen: (p) => engineRef.current?.worldToScreen(p) ?? [0, 0],
      target: () => live.current.target,
      rememberSelection: (before) => {
        // Lane 43 (#7): only for the op that just landed (nothing has changed the model since).
        const last = lastStep.current;
        const to = stepKey(live.current.scene?.state);
        if (!last || last.to !== to || !to) return;
        const step: RememberedStep = { from: last.from, to, before, beforeTarget: last.target, after: live.current.selection, afterTarget: live.current.target };
        stepSelections.current = [...stepSelections.current.filter((s) => s.from !== step.from || s.to !== step.to).slice(-199), step];
      },
      outline: async (t) => {
        const k = kernelRef.current;
        if (!k) return [];
        try {
          switch (t.kind) {
            case "face":
              return await k.outline("face", t.object, t.face);
            case "region":
              return await k.outline("region", t.sketch, t.region);
            case "curve":
              return await k.outline("curve", t.sketch, t.curve);
            case "rim":
              return await k.outline("rim", t.object, t.curve);
          }
        } catch {
          return [];
        }
      },
      setTarget: (t) => {
        live.current.target = t;
        setTarget(t);
      },
      offsetPreview: async (source, distance) => {
        const k = kernelRef.current;
        if (!k) return "The kernel is not ready.";
        try {
          return await k.offsetPreview(source, distance);
        } catch (err) {
          return friendlyError(err instanceof Error ? err.message : String(err));
        }
      },
      pickSection: (x, y) => engineRef.current?.pickSection(x, y) ?? null,
    }),
    [apply],
  );
  /** The active material as the Paint tool and the preview see it (a library material
   * before its first use looks like one without its image). */
  const activeInfo = (): MaterialInfo | null => {
    const a = activeMatRef.current;
    if (!a) return null;
    const inModel = live.current.scene?.state.materials.find((m) => m.name === a.name);
    if (inModel) return inModel;
    if (a.from === "library") {
      const e = libraryRef.current.find((x) => x.name === a.name);
      if (e) return { name: e.name, color: e.color, texture: e.texture, held: false, size: e.size ?? undefined, stock: e.stock };
    }
    return null;
  };
  const paintCtx = useMemo<PaintContext>(
    () => ({
      active: activeInfo,
      paint: async (target, what) => {
        const m = activeInfo();
        const k = kernelRef.current;
        if (!m || !k) return false;
        const paintOp: KernelOp = { op: "paint", target, material: m.name };
        const inModel = live.current.scene?.state.materials.some((x) => x.name === m.name);
        // A library material goes into the model with the first coat: one undo step.
        let op: KernelOp = paintOp;
        if (!inModel && activeMatRef.current?.from === "library") {
          try {
            op = { op: "batch", ops: [...(await k.libraryOps(m.name)), paintOp] };
          } catch (err) {
            setMessage({ text: friendlyError(err instanceof Error ? err.message : String(err)), error: true });
            return false;
          }
        }
        const r = await apply(op, () => `Painted ${what} ${m.name}.`);
        if (r && activeMatRef.current?.from === "library") setActiveMat({ from: "model", name: m.name });
        return !!r;
      },
      sample: async (object, face) => {
        const k = kernelRef.current;
        if (!k) return null;
        await queue.current;
        const name = await k.sample(object, face).catch(() => null);
        if (name) setActiveMat({ from: "model", name });
        return name;
      },
      preview: (p) => engineRef.current?.setPaintPreview(p),
      faceUvs: async (object, face, uv) => (await kernelRef.current?.faceUvs(object, face, uv)) ?? new Float32Array(),
      setPartUvs: (part, uvs) => engineRef.current?.setPartUvs(part, uvs),
      materialOf: (part) => (part.material ? (live.current.scene?.state.materials.find((m) => m.name === part.material) ?? null) : null),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [apply],
  );
  if (!toolsRef.current) {
    toolsRef.current = new Map<ToolId, Tool>([
      ["select", new SelectTool(host)],
      ["erase", new EraseTool(host)],
      ["line", new LineTool(host)],
      ["rect", new RectTool(host)],
      ["circle", new CircleTool(host)],
      ["arc", new ArcTool(host)],
      ["tape", new TapeTool(host)],
      ["dim", new DimensionTool(host)],
      ["pushpull", new PushTool(host)],
      ["move", new MoveTool(host)],
      ["rotate", new RotateTool(host)],
      ["scale", new ScaleTool(host)],
      ["offset", new OffsetTool(host)],
      ["follow", new FollowTool(host)],
      ["mate", new MateTool(host)],
      ["paint", new PaintTool(host, paintCtx)],
      ["section", new SectionTool(host)],
      ["orbit", new OrbitTool(host)],
      ["pan", new PanTool(host)],
    ]);
  }
  const toolFor = (id: ToolId): Tool | null => toolsRef.current?.get(id) ?? pluginsRef.current?.toolFor(id) ?? null;
  const paintTool = toolsRef.current.get("paint") as PaintTool;
  const active = toolFor(toolId);
  // The keys and the Value Control Box talk to the tool selectTool chose last (toolIdRef, set
  // there synchronously), never to this render's state: a key's render (SyncLane) can run
  // before the render of a switch made outside an event ("p" waiting for the rectangle's edit,
  // DefaultLane), and must not hand the next value ("6") back to the old tool. Looked up again
  // here so a reloaded plugin's tool is the one that answers.
  activeRef.current = toolFor(toolIdRef.current);

  const driverRef = useRef<ToolDriver | null>(null);
  const memoryRef = useRef(new InferenceMemory());
  /** What is under a canvas point, as the tools see it (#107: the right-click reads it too). */
  const resolverRef = useRef<Resolver | null>(null);
  if (!driverRef.current) {
    driverRef.current = new ToolDriver(
      (resolverRef.current = kernelResolver(
        () => kernelRef.current,
        () => engineRef.current,
        () => {
          const g = gridSpec(live.current.units);
          return [g.minor, g.major];
        },
        memoryRef.current,
        (inf) => {
          (window as unknown as { __sawhorse?: Record<string, unknown> }).__sawhorse = {
            ...((window as unknown as { __sawhorse?: Record<string, unknown> }).__sawhorse ?? {}),
            lastInference: inf,
          };
        },
        // #129: the dimensions' numbers and extension lines, picked by Select and Erase.
        () => {
          const dims = live.current.scene?.state.dimensions;
          return dims?.length ? { dims, text: (d) => fmtRef.current(d.length), size: dimLabelSize } : null;
        },
      )),
      () => activeRef.current ?? (toolsRef.current!.get("select") as Tool),
    );
  }
  // ---- plugins (lane 11) -------------------------------------------------------------------
  const docNameRef = useRef(docName);
  docNameRef.current = docName;
  const selectToolRef = useRef<(id: ToolId) => void>(() => undefined);
  const [focusPlugins, setFocusPlugins] = useState(0);
  const pluginBridge = useMemo<Omit<AppBridge, "dialog">>(
    () => ({
      scene: () => live.current.scene,
      kernel: () => kernelRef.current,
      settled: () => queue.current,
      units: () => live.current.units,
      docName: () => docNameRef.current,
      selection: () => live.current.selection,
      select: (es) => {
        live.current.selection = es;
        setSelection(es);
      },
      applyBatch: async (name, ops, plugin, signal) => {
        // Lane 16: a batch still waiting in the edit queue when its plugin stops is dropped.
        const r = await run(
          (k) => (signal?.aborted ? Promise.reject(new Error(`${plugin} stopped before "${name}" ran; nothing changed`)) : k.namedBatch(name, ops)),
          null,
          () => `${plugin}: ${name}. Ctrl+Z undoes it in one step.`,
        );
        if (!r) throw new Error(live.current.lastError ?? "refused");
        namedSteps.current = [...namedSteps.current.filter((n) => n.depth !== r.scene.state.undo_depth).slice(-199), { depth: r.scene.state.undo_depth, hash: r.scene.state.stats.hash, name }];
        return r.outcome.kind === "batch" ? r.outcome.outcomes : [r.outcome];
      },
      status: (text, kind, actions) => setMessage({ text, error: kind === "error", actions }),
      // Lane 17: a plugin's save asks before a browser download; its open needs the person's click.
      saveFile: (name, bytes, type, opts) => saveFile(name, bytes, type, undefined, opts),
      pickFile: (types, opts) => pickAnyFile(types, { requireActivation: true, signal: opts?.signal }),
      activateTool: (id) => selectToolRef.current(id as ToolId),
      activeTool: () => toolIdRef.current,
      fetch: (url, init) => window.fetch(url, init),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run],
  );
  const showPlugins = useCallback(() => setFocusPlugins((n) => n + 1), []);
  const plugins = usePlugins({ bridge: pluginBridge, toolHost: host, scene, selection, toolId, units, showPane: showPlugins });
  pluginsRef.current = plugins;

  const onPointer = useCallback((p: ViewportPointer) => {
    // Lane 30: a left press the camera controller took (the Orbit or Pan tool, Alt where the
    // tool gives Alt no meaning, or on macOS Control+click, the Mac's right click) never
    // reaches the tool, nor does its double-click; its moves still do, as during a middle-drag.
    if ((p.type === "down" || p.type === "dblclick") && p.button === 0 && leftButtonNav(activeRef.current, p)) return;
    if (!activeRef.current) {
      if (p.type === "up" && p.button === 0) setMessage({ text: `${toolById(toolIdRef.current).label} is not built yet.`, error: false });
      return;
    }
    driverRef.current?.pointer(p);
  }, []);
  /** #107: the 3D view's right-click menu: where it opened, and what it was on. */
  const [viewMenu, setViewMenu] = useState<{ x: number; y: number; target: ViewMenuTarget; plugins: MenuItem[]; on: { scene: SceneData | null; selection: string; tool: ToolId } } | null>(null);
  const closeViewMenu = useCallback(() => setViewMenu(null), []);
  /** The 3D view's canvas: a press or the wheel there that closes the menu goes no further. */
  const viewCanvas = useCallback(() => document.getElementById("cv"), []);
  /** #107: a right-click in the view (a right press let go without panning; on macOS a
   * Control+click). While a tool is part way through a step it does nothing, so it cannot
   * cancel the step. Otherwise what is under it is read as Select's click reads it; a thing
   * outside the selection is selected first, as Select would, and a thing inside it keeps the
   * selection. Empty space keeps the selection too. */
  const onContextClick = useCallback(
    async (x: number, y: number, e: PointerEvent, presses: number) => {
      // A key or a pointer press that came after the right-click (Esc, a right-drag) while
      // its pick was on its way: the right-click is dropped, so no menu opens after them.
      const overtaken = () => pressesRef.current !== presses;
      const tool = activeRef.current;
      if (!tool || tool.busy() || overtaken()) return;
      // What was selected before this right-click selects anything: a plugin's line is told it.
      const selectedBefore = live.current.selection;
      const resolve = resolverRef.current;
      if (!resolve) return;
      // Select's own pick context, so a model dimension's number and extension lines take
      // the right-click as they take Select's click (#129).
      const r = await resolve(x, y, toolsRef.current!.get("select")!.inferContext(), { shift: false, ctrl: false, alt: false });
      if (!r || overtaken()) return;
      const ev: ToolEvent = { type: "click", x, y, shift: false, ctrl: false, alt: false, ray: r.ray, picked: r.picked, snap: r.snap };
      let hit = contextPick(ev, host);
      if (!hit.entity && hit.outside) {
        // Outside the open group or component: close back to where it is, as Select does.
        const back = await apply({ op: "set_context", node: reachableContext(hit.outside, live.current.scene?.state) });
        if (!back || overtaken()) return;
        hit = contextPick(ev, host);
      }
      const ent = hit.entity;
      if (ent) {
        const sel = live.current.selection;
        const key = entityKey(ent);
        const obj = objectOf(ent);
        const inside = sel.some((s) => entityKey(s) === key || (obj !== null && s.kind === "object" && s.object === obj));
        if (!inside) {
          host.setSelection([ent]);
          host.status(describe(ent, live.current.scene?.state, { mesh: live.current.scene?.mesh ?? null, fmt: (m) => fmtRef.current(m), unit: unitInfo(live.current.units).short }));
        }
      }
      const target: ViewMenuTarget = menuTarget(Boolean(ent), live.current.selection);
      // A running plugin's lines for this right-click, from its manifest (no plugin is called).
      const manager = pluginsRef.current?.manager;
      const lines = manager?.viewLines(clickedFace(r.snap)) ?? [];
      const at = lines.length ? viewClick(r, selectedBefore, live.current.scene?.state ?? null) : null;
      const pluginItems: MenuItem[] = lines.map((l) => ({ label: l.label, onSelect: () => void manager?.runViewLine(l, at!) }));
      // What it opened on: when the model, the selection or the tool changes under it (a key
      // that reached the app, Undo, a file opened), it closes, so no item acts on what is gone.
      setViewMenu({ x: e.clientX, y: e.clientY, target, plugins: pluginItems, on: { scene: live.current.scene, selection: live.current.selection.map(entityKey).join(" "), tool: toolIdRef.current } });
    },
    [apply, host],
  );
  /** Key presses (not a modifier alone) and pointer presses on the window, counted, so a
   * right-click can tell that one came after it while its pick was on its way. */
  const pressesRef = useRef(0);
  useEffect(() => {
    const press = (e: Event) => {
      if (e instanceof KeyboardEvent && ["Shift", "Control", "Alt", "Meta"].includes(e.key)) return;
      pressesRef.current++;
    };
    window.addEventListener("keydown", press, true);
    window.addEventListener("pointerdown", press, true);
    return () => {
      window.removeEventListener("keydown", press, true);
      window.removeEventListener("pointerdown", press, true);
    };
  }, []);
  const onContextClickRef = useRef(onContextClick);
  onContextClickRef.current = onContextClick;
  /** A tool switch requested by a key and not applied yet (see the keydown handler). */
  const pendingToolRef = useRef<ToolId | null>(null);

  const defaultValue = useCallback(
    (id: ToolId, uu: UnitSystem): string => {
      switch (id) {
        case "pushpull":
          return formatLength(DEFAULT_DISTANCE, uu);
        case "rect":
          return `${formatLength(DEFAULT_RECT[0], uu)}, ${formatLength(DEFAULT_RECT[1], uu)}`;
        default:
          return "";
      }
    },
    [],
  );

  afterHistoryRef.current = () => {
    const t = activeRef.current;
    t?.reset();
    t?.modelChanged();
    setToolView(t?.view() ?? EMPTY_VIEW);
    if (!live.current.vcbEditing) setVcb(defaultValue(toolIdRef.current, live.current.units));
  };

  const selectTool = useCallback(
    (id: ToolId) => {
      const prev = activeRef.current;
      prev?.deactivate();
      // Lane 30: Esc in the Orbit or Pan tool goes back to the tool before them.
      if (isNavTool(id) && !isNavTool(toolIdRef.current)) navReturnRef.current = toolIdRef.current;
      toolIdRef.current = id;
      setToolId(id);
      setMessage(null);
      setHover(null);
      // Typing that began for this very tool while its key was on its way ("p" then "6"
      // faster than the switch) stays; anything else gives way to the tool's default.
      if (!(live.current.vcbEditing && live.current.vcbFor === id)) {
        live.current.vcbEditing = false;
        setVcb(defaultValue(id, live.current.units));
      }
      live.current.vcbFor = null;
      const next = toolFor(id);
      activeRef.current = next;
      next?.activate();
      // Paint with nothing chosen: the Materials pane comes forward.
      if (id === "paint" && !activeMatRef.current) setFocusMaterials((n) => n + 1);
      const hint = next?.variantHint();
      if (hint) setMessage({ text: hint, error: false });
      setToolView(next?.view() ?? EMPTY_VIEW);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [defaultValue],
  );
  selectToolRef.current = selectTool;


  /** A swatch image: a library texture (fetched when the Materials pane first shows it) or
   * an image the model holds (sent once by the worker). */
  const swatchFor = useCallback(
    (s: { library?: string; texture?: string | null }): string | null => {
      if (s.library) return swatches[`lib:${s.library}`] ?? null;
      if (!s.texture) return null;
      const digest = live.current.scene?.state.textures?.find((t) => t.path === s.texture)?.digest;
      // A small copy (lane 16): a swatch of the image itself is decoded whole.
      return digest ? (swatches[`thumb:${digest}`] ?? null) : null;
    },
    [swatches],
  );

  /** An image a sheet shows (lane 12): the swatch made from the model's copy. */
  const sheetHref = useCallback(
    (path: string): string | null => {
      const digest = live.current.scene?.state.textures?.find((t) => t.path === path)?.digest;
      return digest ? (swatches[`tex:${digest}`] ?? null) : null;
    },
    [swatches],
  );
  /** The 3D view's camera, as a sheet viewport keeps it (lane 12). */
  const sheetCamera = useCallback(() => {
    const v = engineRef.current?.viewSpec();
    return v ? { eye: v.eye, target: v.target, up: v.up, parallel: v.ortho, fov: v.fov } : null;
  }, []);

  /** Every sheet as one PDF, or printed (lane 12; the Sheet pane writes one sheet). */
  /** What the review file and the build plans are made from: the model's tree, the two plugins'
   * kept settings, the cut list, the nesting and the stock (src/review/packet.ts). Read only. */
  const gatherReview = useCallback(async () => {
    const k = kernelRef.current;
    const graph = live.current.scene?.state.graph;
    if (!k || !graph) return null;
    const doc = pluginsRef.current?.manager.doc;
    const [cutList, nesting, library] = await Promise.all([
      k.cutList({ rounding: cutRounding, visible_only: false }).catch(() => null),
      k.nest({ visible_only: false }).catch(() => null),
      k.stockLibrary().catch(() => null),
    ]);
    return {
      title: docName ? stem(docName) : "Untitled",
      units,
      appVersion: pkg.version,
      now: new Date(),
      nodes: graph.nodes,
      definitions: graph.definitions,
      cabinetStore: doc?.get(CABINET_PLUGIN, "cabinets") ?? null,
      roomStore: doc?.get(ROOM_PLUGIN, "rooms") ?? null,
      projectStore: doc?.get(CABINET_PLUGIN, "project") ?? null,
      cutList,
      nesting,
      library: library ?? nesting?.library ?? null,
      setup: loadSetup(),
      shop: loadShop(),
    };
  }, [docName, units, cutRounding]);
  /** Export > Review file: the kitchen as one .zip for a chat agent to check (src/review). */
  const exportReview = useCallback(async () => {
    try {
      const input = await gatherReview();
      if (!input) return;
      const made = reviewFiles({ ...input, format: (m) => formatLength(m, units).replace(/^~\s*/, "") });
      const res = await saveFile(made.zip, zipFiles(made.files), ZIP_TYPE);
      if (!res) return setMessage({ text: "Nothing saved: cancelled.", error: false });
      setMessage({ text: `Saved ${res.name}: ${made.cabinets} ${made.cabinets === 1 ? "cabinet" : "cabinets"}, the checker and the guide. Hand it to a reviewer.`, error: false });
    } catch (e) {
      setMessage({ text: `Could not save the review file: ${e instanceof Error ? e.message : String(e)}`, error: true });
    }
  }, [gatherReview, units]);
  /** Export > Build plans: the install plan (a page per wall) and the assembly sheets (a page per
   * cabinet) as PDFs, in the job's folder under Plans/ (src/plans). */
  const exportPlans = useCallback(async () => {
    try {
      const input = await gatherReview();
      if (!input) return;
      const job = await saveJob(input.title, input.now, planFiles(input));
      setMessage({ text: job.ok ? `${jobSaySaved(job)} The install plan and the assembly sheets are in Plans.` : jobSaySaved(job), error: !job.ok && !job.cancelled });
    } catch (e) {
      setMessage({ text: `Could not save the build plans: ${e instanceof Error ? e.message : String(e)}`, error: true });
    }
  }, [gatherReview]);
  const exportSheets = useCallback(
    (kind: SheetExportKind) => {
      const k = kernelRef.current;
      if (!k) return;
      void queue.current.then(() =>
        runSheetExport(kind, { kernel: k, sheets: live.current.scene?.sheets ?? [], active: null, docName: docName ? stem(docName) : "Untitled", message: (text, error = false) => setMessage({ text, error }) }),
      );
    },
    [docName],
  );

  /** Make a material from a PNG or JPEG and make it the active one (one undo step). */
  const importImage = useCallback(
    async (file: File) => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const mime = sniffImage(bytes);
      if (!mime) {
        setMessage({ text: `${file.name} is not a PNG or JPEG image.`, error: true });
        return;
      }
      const st = live.current.scene?.state;
      const name = materialNameFor(file.name, (st?.materials ?? []).map((m) => m.name));
      const path = texturePathFor(file.name, mime, (st?.textures ?? []).map((t) => t.path));
      const r = await apply(
        {
          op: "batch",
          ops: [
            { op: "add_texture", path, mime, data: toBase64(bytes) },
            { op: "define_material", name, color: [200, 200, 200, 255], texture: path },
          ],
        },
        () => `Material ${quoted(name)} made from ${file.name}: one foot across. Set its real size in the Materials pane.`,
      );
      if (r) setActiveMat({ from: "model", name });
    },
    [apply, setActiveMat],
  );

  /** Position the texture on the one selected face (the Materials pane's button). */
  const selected = selection.length === 1 && selection[0].kind === "face" ? selection[0] : null;
  const positionSelected = selected
    ? () => {
        selectTool("paint");
        void paintTool.startPositioning(selected.object, selected.face);
      }
    : null;

  // The library, the first time it is wanted (the Materials pane or Paint), so it never
  // holds up the edits of someone who is not painting.
  const wantLibrary = pane === "materials" || toolId === "paint";
  useEffect(() => {
    if (kernelState !== "ready" || libraryRef.current.length || !wantLibrary) return;
    void kernelRef.current
      ?.library()
      .then(setLibrary)
      .catch(() => undefined);
  }, [kernelState, wantLibrary]);

  // Library swatches, fetched while the Materials pane is open (each once).
  useEffect(() => {
    if (pane !== "materials") return;
    const k = kernelRef.current;
    const want = library.filter((e) => e.texture && !swatches[`lib:${e.name}`]);
    if (!k || !want.length) return;
    let stale = false;
    void (async () => {
      const got: Record<string, string> = {};
      for (const e of want) {
        if (stale) return;
        try {
          const png = await k.libraryTexture(e.name);
          got[`lib:${e.name}`] = URL.createObjectURL(new Blob([png as BlobPart], { type: "image/png" }));
        } catch {
          // A missing swatch shows the flat colour.
        }
      }
      if (!stale) setSwatches((s) => ({ ...s, ...got }));
    })();
    return () => {
      stale = true;
    };
  }, [pane, library, swatches]);

  // Materials, images, the style and the sun to the viewport; images the worker just sent
  // become swatches too.
  useEffect(() => {
    const st = scene?.state;
    if (!st) return;
    const blobs = scene?.textures ?? [];
    engineObj?.setLooks({ materials: st.materials, textures: st.textures, style: st.style ?? null, shadows: shadowPreview ?? st.shadows ?? null, blobs });
    // Section planes and their cuts (lane 12), after the style that says how they show.
    engineObj?.setSections(scene?.sections ?? null, st.graph?.sections ?? []);
    const fresh = blobs.filter((b) => !swatches[`tex:${b.digest}`]);
    if (fresh.length) {
      const add: Record<string, string> = {};
      for (const b of fresh) add[`tex:${b.digest}`] = URL.createObjectURL(new Blob([b.bytes as BlobPart], { type: b.mime }));
      setSwatches((s) => ({ ...s, ...add }));
      // The swatches show small copies, made one image at a time (lane 16); where this
      // browser cannot make one, the image itself.
      for (const b of fresh) {
        const full = add[`tex:${b.digest}`];
        void thumbnailUrl(b.bytes, b.mime).then((url) => setSwatches((s) => ({ ...s, [`thumb:${b.digest}`]: url ?? full })));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, shadowPreview, engineObj]);

  // Read-only hooks for tests and captures: what the viewport draws, the texture handles.
  useEffect(() => {
    const w = window as unknown as { __sawhorse?: Record<string, unknown> };
    w.__sawhorse = {
      ...(w.__sawhorse ?? {}),
      looks: () => engineRef.current?.looksState() ?? null,
      // Lane 12: what the viewport shows of the section planes, and the kernel's cuts.
      sections: () => engineRef.current?.sectionsState() ?? null,
      materials: () => live.current.scene?.state.materials ?? [],
      sectionView: () => live.current.scene?.sections ?? null,
      sectionAt: (x: number, y: number) => engineRef.current?.pickSection(x, y) ?? null,
      paint: {
        active: () => activeMatRef.current,
        positioning: () => paintTool.positioningFace(),
        handles: () => paintTool.handleScreen(),
        handlesWorld: () => paintTool.handleWorld(),
        position: (object: number, face: number) => {
          selectTool("paint");
          return paintTool.startPositioning(object, face);
        },
      },
    };
  }, [paintTool, selectTool]);

  /**
   * Run a keyboard action after every pointer event already on its way to the tool and
   * every edit already sent to the kernel: a fast click-then-key (select, then Delete;
   * draw a rectangle, then type a Push/Pull distance) must see their results.
   */
  const afterPointer = useCallback((action: () => void): Promise<void> => {
    const d = driverRef.current;
    if (d?.pending() || editsPending.current > 0) {
      // Clicks first, then the edits they started (a rectangle, then Push on what it drew);
      // later clicks wait for this action in turn.
      if (d) return d.run(async () => {
        await queue.current;
        action();
      });
      return queue.current.then(() => action());
    }
    action();
    return Promise.resolve();
  }, []);

  /** #111: an edit made from outside the active tool that can hide what the tool worked out
   * from the selection (the Outliner's eye, Edit > Hide, a tag, a scene, Close Group): once it has landed,
   * and only when it hid something that was drawn or took something out of the selection, the
   * tool is told, as after Undo and Delete (#85). Showing things, or a scene that only moves
   * the camera, leaves a step half done alone. Not done in `apply` itself, since a tool's own
   * steps go through it and telling the tool there would cancel them. */
  const applyFromOutside = useCallback(
    (op: KernelOp, describe?: (r: EditResult) => string) => {
      // Read when the step runs, not when it is queued: an edit queued before it may still
      // change the model.
      let before: DocState | undefined;
      let selected = 0;
      return run(
        (k) => {
          before = live.current.scene?.state;
          selected = live.current.selection.length;
          return k.apply(op);
        },
        op,
        describe,
      ).then((r) => {
        if (r && (live.current.selection.length < selected || hidSomething(before, r.scene.state))) afterHistoryRef.current();
        return r;
      });
    },
    [run],
  );

  /** Delete / Backspace: erase the selection as one undo step. */
  const eraseSelection = useCallback(() => {
    const sel = live.current.selection;
    if (!sel.length) return;
    const { ops, skipped } = eraseOps(sel, live.current.scene?.state ?? null, live.current.scene?.mesh ?? null);
    if (!ops.length) {
      setMessage({ text: skipped[0] ?? "Nothing to erase.", error: true });
      return;
    }
    const op: KernelOp = ops.length === 1 ? ops[0] : { op: "batch", ops };
    void apply(op, () => `Erased ${ops.length} item${ops.length === 1 ? "" : "s"}${skipped.length ? ` (${skipped.length} skipped: ${skipped[0]})` : ""}.`).then((r) => {
      if (r) {
        live.current.selection = [];
        setSelection([]);
        // #85: the active tool is told, as after Undo (Scale's box and grips go with the
        // solid, and a typed factor no longer starts with an Undo of this Delete).
        afterHistoryRef.current();
      }
    });
  }, [apply]);

  /** Edit > Explode Curve (lane 23): every selected curve's edges plain again, one undo step;
   * the selection keeps everything else. */
  const explodeCurves = useCallback(() => {
    const sel = live.current.selection;
    const ops = explodeOps(sel);
    if (!ops.length) return void setMessage({ text: "Select a circle, an arc, a polygon or a curve to explode.", error: true });
    const n = ops.length;
    void apply(n === 1 ? ops[0] : { op: "batch", ops }, () => `Exploded ${n === 1 ? "the curve" : `${n} curves`}: ${n === 1 ? "its" : "their"} edges are plain edges now.`).then((r) => {
      if (r) {
        const rest = sel.filter((e) => e.kind !== "curve");
        live.current.selection = rest;
        setSelection(rest);
        // #111: told with the curves gone from the selection, as Delete does (#85).
        afterHistoryRef.current();
      }
    });
  }, [apply]);

  // ---- groups, components, tags, scenes (lane 5) ------------------------------------------

  /** Open `parent` (null: the model) first when it is not the editing context: grouping,
   * exploding and deleting act on what is directly in the open context. */
  const inContext = useCallback(
    async (parent: number | null): Promise<boolean> => {
      const ctx = live.current.scene?.state.graph?.context ?? null;
      if (ctx === parent) return true;
      return !!(await apply({ op: "set_context", node: parent }));
    },
    [apply],
  );

  const parentOfItem = useCallback((it: Item): number | null => {
    const g = graphOf(live.current.scene?.state);
    if ("node" in it) return nodeById(g, it.node)?.parent ?? null;
    return objectParent(g, it.object);
  }, []);

  const select = useCallback((es: Entity[]) => {
    live.current.selection = es;
    setSelection(es);
  }, []);

  /** Make Group from the selection (Ctrl+G). */
  const makeGroup = useCallback(
    async (items: Item[]) => {
      if (!items.length) return void setMessage({ text: "Select the solids, groups or components to group first.", error: true });
      if (!(await inContext(parentOfItem(items[0])))) return;
      const r = await apply({ op: "make_group", items }, () => `Grouped ${plural(items.length, "item")}. Double-click the group to edit inside it.`);
      if (r?.outcome.kind === "group_created") {
        select([{ kind: "node", node: r.outcome.group }]);
        // #111: told with the group selected, so Scale's box is the group's, not the solid's.
        afterHistoryRef.current();
      }
    },
    [apply, inContext, parentOfItem, select],
  );

  /** Make Component from the selection: asks for its name first. */
  const makeComponent = useCallback(
    (items: Item[]) => {
      if (!items.length) return void setMessage({ text: "Select the solids, groups or components to make a component of first.", error: true });
      const g = graphOf(live.current.scene?.state);
      const taken = g.definitions.map((d) => d.name);
      // A named group made a component keeps its name (the group itself becomes the instance).
      const only = items.length === 1 && "node" in items[0] ? g.nodes.find((n) => n.id === (items[0] as { node: number }).node) : undefined;
      const fromGroup = only?.kind === "group" && only.name && !taken.includes(only.name) ? only.name : null;
      setNameRequest({
        title: "Make Component",
        label: "Name",
        value: fromGroup ?? nextName("Component", taken),
        ok: "Make Component",
        onOk: (name) =>
          void (async () => {
            if (!(await inContext(parentOfItem(items[0])))) return;
            const r = await apply({ op: "make_component", items, name }, () => `Made component ${quoted(name)}. Copies of it (Move with Ctrl) are instances: edit one, they all change.`);
            if (r?.outcome.kind === "component_created") {
              select([{ kind: "node", node: r.outcome.instance }]);
              // #111: told with the instance selected, as after Make Group.
              afterHistoryRef.current();
            }
          })(),
      });
    },
    [apply, inContext, parentOfItem, select],
  );

  const explode = useCallback(
    async (nodes: number[]) => {
      if (!nodes.length) return void setMessage({ text: "Select a group or component to explode.", error: true });
      if (!(await inContext(parentOfItem({ node: nodes[0] })))) return;
      const ops: KernelOp[] = nodes.map((node) => ({ op: "explode", node }));
      const what = nodes.length === 1 ? "it" : `${nodes.length} groups and components`;
      const r = await apply(ops.length === 1 ? ops[0] : { op: "batch", ops }, (res) => {
        // Where an exploded part's hardware went (the kernel never drops it).
        const outs = res.outcome.kind === "batch" ? res.outcome.outcomes : [res.outcome];
        const notes = outs.flatMap((o) => (o.kind === "exploded" ? (o.notes ?? []) : []));
        return `Exploded ${what}: what was inside is now loose here.${notes.length ? ` ${notes.join("; ")}.` : ""}`;
      });
      if (r) {
        const outs = r.outcome.kind === "batch" ? r.outcome.outcomes : [r.outcome];
        select(outs.flatMap((o) => (o.kind === "exploded" ? [...o.objects.map((object) => ({ kind: "object" as const, object })), ...o.nodes.map((node) => ({ kind: "node" as const, node }))] : [])));
        // #111: told with what was inside selected; the group the tool worked from is gone.
        afterHistoryRef.current();
      }
    },
    [apply, inContext, parentOfItem, select],
  );

  /** File > Export > Section slice: the selected plane's (or the active one's) cut, flat, 1:1
   * in millimetres (lane 12). */
  const exportSection = useCallback(
    async (section: number | null, format: "svg-section" | "dxf-section") => {
      const k = kernelRef.current;
      if (!k) return;
      const g = live.current.scene?.state.graph;
      const picked = section ?? live.current.selection.flatMap((e) => (e.kind === "section" ? [e.section] : []))[0] ?? activeSectionHere(g)?.id ?? null;
      if (picked === null) return void setMessage({ text: "Select a section plane (or activate one) to export its slice.", error: true });
      const name = sectionById(g, picked)?.name ?? "Section";
      const svg = format === "svg-section";
      try {
        await queue.current;
        const bytes = await k.exportFile(format, { section: picked });
        const type = svg ? { description: "SVG", mime: "image/svg+xml", extensions: [".svg"] } : { description: "DXF", mime: "image/vnd.dxf", extensions: [".dxf"] };
        const res = await saveFile(`${docName ? stem(docName) : "Untitled"} ${name}${svg ? ".svg" : ".dxf"}`, bytes, type);
        if (res) setMessage({ text: `Exported ${res.name}: the slice of ${quoted(name)}, 1:1 in millimetres${svg ? ", filled" : ", closed polylines"}.`, error: false });
      } catch (e) {
        setMessage({ text: sliceExportRefused(friendlyError(e instanceof Error ? e.message : String(e)), quoted(name)), error: true });
      }
    },
    [docName],
  );

  /** One section-plane action, opening the plane's group or component first when an edit
   * needs it (lane 12). */
  const sectionAction = useCallback(
    async (action: OutlinerAction, ids: number[]) => {
      const g = live.current.scene?.state.graph;
      const one = ids[0];
      const sec = sectionById(g, one);
      if (!sec) return;
      const name = quoted(sec.name);
      switch (action) {
        case "activate":
        case "deactivate":
          void apply({ op: "set_section_active", section: one, active: action === "activate" }, () => (action === "activate" ? `Section plane ${name} active: it cuts ${sec.parent === null ? "the model" : "its group or component"}.` : `Section plane ${name} switched off.`));
          return;
        case "hide":
        case "show": {
          const ops: KernelOp[] = ids.map((section) => ({ op: "set_section_hidden", section, hidden: action === "hide" }));
          void apply(ops.length === 1 ? ops[0] : { op: "batch", ops }, () => `${action === "hide" ? "Hid" : "Showed"} ${plural(ids.length, "section plane")}${action === "hide" ? " (an active one still cuts)" : ""}.`);
          return;
        }
        case "reverse":
          if (!(await inContext(sec.parent))) return;
          void apply({ op: "flip_section", section: one }, () => `Reversed ${describeSection(g, one)}: it keeps the other side now.`);
          return;
        case "slice":
          void apply({ op: "slice_to_group", section: one }, (r) => (r.outcome.kind === "sliced" ? `Made a group from the slice of ${name}: its faces are ready to push.` : "Made a group from the slice."));
          return;
        case "export-section-svg":
        case "export-section-dxf":
          void exportSection(one, action === "export-section-svg" ? "svg-section" : "dxf-section");
          return;
        case "delete": {
          if (!(await inContext(sec.parent))) return;
          const ops: KernelOp[] = ids.map((section) => ({ op: "delete_section", section }));
          const r = await apply(ops.length === 1 ? ops[0] : { op: "batch", ops }, () => `Deleted ${plural(ids.length, "section plane")}.`);
          if (r) select([]);
          return;
        }
        default:
          return;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [apply, exportSection],
  );

  const outlinerAction = useCallback(
    (action: OutlinerAction, rows: OutlineRow[]) => {
      const entities = rows.flatMap((r) => (r.entity ? [r.entity] : []));
      const sectionIds = entities.flatMap((e) => (e.kind === "section" ? [e.section] : []));
      if (sectionIds.length) {
        void sectionAction(action, sectionIds);
        if (sectionIds.length === entities.length) return;
      }
      const items = itemsOf(entities);
      const nodes = items.flatMap((it) => ("node" in it ? [it.node] : []));
      switch (action) {
        case "edit":
          if (nodes[0] !== undefined) void apply({ op: "set_context", node: nodes[0] }, (r) => `Editing ${describeNode(r.scene.state.graph, nodes[0])}. Esc closes it.`);
          return;
        case "group":
          void makeGroup(items);
          return;
        case "component":
          makeComponent(items);
          return;
        case "unique":
          if (nodes[0] !== undefined) void apply({ op: "make_unique", node: nodes[0] }, () => "Made unique: this copy has its own definition now; editing it changes no other copy.");
          return;
        case "explode":
          void explode(nodes);
          return;
        case "hide":
        case "show":
          void applyFromOutside({ op: "set_hidden", items, hidden: action === "hide" }, () => `${action === "hide" ? "Hid" : "Showed"} ${plural(items.length, "item")}.`);
          return;
        case "lock":
        case "unlock":
          void apply({ op: "set_locked", items, locked: action === "lock" }, () => `${action === "lock" ? "Locked" : "Unlocked"} ${plural(items.length, "item")}.`);
          return;
        case "delete": {
          const parents = new Set(items.map(parentOfItem));
          if (parents.size !== 1) return void setMessage({ text: "Delete things from one group or component at a time.", error: true });
          void (async () => {
            if (!(await inContext(parentOfItem(items[0])))) return;
            const ops: KernelOp[] = items.map((it) => ("node" in it ? { op: "delete_node", node: it.node } : { op: "delete_object", object: it.object }));
            const r = await apply(ops.length === 1 ? ops[0] : { op: "batch", ops }, () => `Deleted ${plural(items.length, "item")}.`);
            if (r) {
              select([]);
              // #111: told with the selection already empty, as Delete does (#85).
              afterHistoryRef.current();
            }
          })();
          return;
        }
      }
    },
    [apply, applyFromOutside, makeGroup, makeComponent, explode, inContext, parentOfItem, select],
  );

  /** #117: rows dragged in the Outliner onto a group (`into`), or out to the model (`null`).
   * The kernel moves only what is directly in the open context, so what holds the rows is
   * opened first, as Make Group and Delete do, and the context the person had open is put
   * back after. Rows from two places are refused before anything is opened (the switch is no
   * undo step). A group the move leaves empty goes, as after any step, and the status line
   * names it, since a section plane in it goes too. */
  const outlinerMove = useCallback(
    async (rows: OutlineRow[], into: number | null) => {
      const items = itemsOf(rows.flatMap((r) => (r.entity ? [r.entity] : [])));
      if (!items.length) return;
      const from = oneParent(items, parentOfItem);
      if (from === undefined) return void setMessage({ text: "Move things from one group or component at a time.", error: true });
      // A drop beside rows in their own group moves nothing.
      if (from === into) return;
      const g0 = graphOf(live.current.scene?.state);
      const ctx = g0.context ?? null;
      const where = into === null ? "the model" : describeNode(g0, into);
      if (!(await inContext(from))) return;
      // What there is once the rows' parent is open: opening it may itself tidy away a group
      // left empty earlier, which this move did not do.
      const groupsBefore = graphOf(live.current.scene?.state)
        .nodes.filter((n) => n.kind === "group")
        .map((n) => ({ id: n.id, label: n.label }));
      const r = await apply({ op: "move_into", items, into }, () => `Moved ${plural(items.length, "item")} into ${where}.`);
      let state = r?.scene.state;
      if (r) {
        select([]);
        // As after Delete (#85, #111): the active tool's gesture and what it worked out go.
        afterHistoryRef.current();
      }
      // Back to what was open, or to the model when that is gone.
      const here = graphOf(state ?? live.current.scene?.state);
      const back = ctx !== null && nodeById(here, ctx) ? ctx : null;
      if ((here.context ?? null) !== back) {
        const b = await apply({ op: "set_context", node: back });
        if (b) state = b.scene.state;
      }
      if (!r || !state) return;
      const g1 = graphOf(state);
      const gone = groupsBefore.filter((n) => !nodeById(g1, n.id));
      if (gone.length)
        setMessage({
          text: `Moved ${plural(items.length, "item")} into ${where}. ${gone.map((n) => quoted(n.label)).join(", ")} ${gone.length === 1 ? "was" : "were"} left empty and removed, with any section plane in ${gone.length === 1 ? "it" : "them"}.`,
          error: false,
        });
    },
    [apply, inContext, parentOfItem, select, setMessage],
  );

  /** A row clicked in the Outliner: select it, opening what holds it when that is not open. */
  const outlinerSelect = useCallback(
    (row: OutlineRow, mode: "replace" | "add" | "toggle") => {
      const e = row.entity;
      if (!e) return;
      const ctx = live.current.scene?.state.graph?.context ?? null;
      if (row.parent === ctx) {
        select(applySelection(live.current.selection, [e], mode));
        setMessage({ text: describe(e, live.current.scene?.state), error: false });
        return;
      }
      void apply({ op: "set_context", node: row.parent }).then((r) => {
        if (!r) return;
        select([e]);
        setMessage({ text: describe(e, r.scene.state), error: false });
      });
    },
    [apply, select],
  );

  const outlinerRename = useCallback(
    (row: OutlineRow, name: string | null) => {
      const e = row.entity;
      if (!e) return;
      if (e.kind === "section") {
        if (name) void apply({ op: "rename_section", section: e.section, name }, () => `Section plane renamed to ${quoted(name)}.`);
        return;
      }
      const g = graphOf(live.current.scene?.state);
      if (e.kind === "node") {
        const n = nodeById(g, e.node);
        // A component is renamed as a whole (every copy shows the new name); a group by itself.
        if (n?.kind === "instance" && n.definition !== null && name) {
          void apply({ op: "rename_definition", definition: n.definition, name }, () => `Renamed the component to ${quoted(name)}.`);
          return;
        }
        void apply({ op: "rename", item: { node: e.node }, name }, () => (name ? `Renamed to ${quoted(name)}.` : "Name cleared."));
        return;
      }
      if (e.kind === "object") void apply({ op: "rename", item: { object: e.object }, name }, () => (name ? `Renamed to ${quoted(name)}.` : "Name cleared."));
    },
    [apply],
  );

  /** The tag just made with New tag, while its name is being typed: naming it reads "created". */
  const createdTagRef = useRef<string | null>(null);
  const createTag = useCallback(async () => {
    const tags = Object.keys(live.current.scene?.state.tags ?? {});
    const name = nextName("Tag", tags);
    const color = hexToRgb(TAG_PALETTE[tags.length % TAG_PALETTE.length]);
    const r = await apply({ op: "create_tag", name, color }, () => `New tag ${quoted(name)}: type its name.`);
    if (r) {
      createdTagRef.current = name;
      setEditingTag(name);
      setFocusTags((n) => n + 1);
    }
  }, [apply]);

  /** The current camera as a scene (with the hidden tags and the open context). */
  const sceneHere = useCallback((name: string): SceneDef | null => {
    const e = engineRef.current;
    const st = live.current.scene?.state;
    if (!e || !st) return null;
    const v = e.viewSpec();
    const dist = Math.hypot(v.eye[0] - v.target[0], v.eye[1] - v.target[1], v.eye[2] - v.target[2]) || 1;
    // A parallel view keeps its zoom as the field of view a perspective camera at that
    // distance would have (what lookAt reads back).
    const fov = v.ortho ? (2 * Math.atan(v.half_height / dist) * 180) / Math.PI : v.fov;
    return {
      name,
      eye: v.eye,
      target: v.target,
      up: v.up,
      fov,
      parallel: v.ortho,
      hidden_tags: Object.entries(st.tags)
        .filter(([, vis]) => !vis)
        .map(([t]) => t),
      context: st.graph?.context ?? null,
      // The style and the sun go with the scene (lane 10), and whether the grid shows, even
      // under the default style (lane 26, issue #6).
      ...sceneLooksOf(st),
      // And which section planes are active and hidden (lane 12).
      ...(st.graph?.sections?.length ? { sections: sceneSectionsOf(st.graph) } : {}),
    };
  }, []);

  const goScene = useCallback(
    (name: string) => {
      const sc = live.current.scene?.state.scenes.find((s) => s.name === name);
      if (!sc) return;
      const p: Projection = sc.parallel ? "parallel" : "perspective";
      engineRef.current?.lookAt(sc.eye, sc.target, sc.up, p, sc.fov ?? 35);
      setProjection(p);
      setCamView(null);
      setActiveScene(name);
      const before = live.current.scene?.state.style;
      void applyFromOutside({ op: "activate_scene", name }, () => sceneNote(name, sc, before));
    },
    [applyFromOutside],
  );

  const addScene = useCallback(() => {
    const taken = (live.current.scene?.state.scenes ?? []).map((s) => s.name);
    const sc = sceneHere(nextName("Scene", taken));
    if (!sc) return;
    void apply({ op: "add_scene", scene: sc }, () => `Saved scene ${quoted(sc.name)}: this view, ${sc.hidden_tags?.length ? `hiding ${sc.hidden_tags.map(quoted).join(", ")}` : "every tag shown"}. Right-click its tab to update it.`).then((r) => r && setActiveScene(sc.name));
  }, [apply, sceneHere]);

  const updateScene = useCallback(
    (name: string) => {
      const sc = sceneHere(name);
      if (sc) void apply({ op: "update_scene", name, scene: sc }, () => `Scene ${quoted(name)} updated to this view.`).then((r) => r && setActiveScene(name));
    },
    [apply, sceneHere],
  );

  const renameScene = useCallback(
    (name: string, next: string) => {
      const sc = live.current.scene?.state.scenes.find((s) => s.name === name);
      if (sc) void apply({ op: "update_scene", name, scene: { ...sc, name: next } }, () => `Scene ${quoted(name)} renamed to ${quoted(next)}.`).then((r) => r && activeScene === name && setActiveScene(next));
    },
    [apply, activeScene],
  );

  const deleteScene = useCallback(
    (name: string) => {
      void apply({ op: "delete_scene", name }, () => `Scene ${quoted(name)} deleted.`).then((r) => r && activeScene === name && setActiveScene(null));
    },
    [apply, activeScene],
  );

  /** Cut list rows picked (a click, Shift for a range, Ctrl to toggle): select their drawn
   * pieces, opening what holds them when they share a closed group or component (as the
   * Outliner does); pieces in several places select what holds each of them in the open
   * context. No rows clears the selection. */
  const selectCutRows = useCallback(
    (rows: CutRow[]) => {
      const state = live.current.scene?.state;
      const g = graphOf(state);
      if (!rows.length) {
        select([]);
        return;
      }
      const pieces: Entity[] = rows.flatMap((row) => row.occurrences.filter((o) => o.visible).map((o): Entity => ("node" in o.item ? { kind: "node", node: o.item.node } : { kind: "object", object: o.item.object })));
      const names = rows.length === 1 ? quoted(rows[0].name) : `${rows.length} parts`;
      if (!pieces.length) return void setMessage({ text: rows.length === 1 ? `Every '${rows[0].name}' is hidden: show it (the Outliner's eye or its tag) to select it.` : `Every piece of those ${rows.length} parts is hidden: show them to select them.`, error: true });
      const parentOf = (e: Entity) => (e.kind === "node" ? (nodeById(g, e.node)?.parent ?? null) : e.kind === "object" ? objectParent(g, e.object) : null);
      const parents = new Set(pieces.map(parentOf));
      const what = `${plural(pieces.length, "piece")} of ${names}`;
      if (parents.size === 1) {
        const p = [...parents][0];
        if (p === g.context) {
          select(pieces);
          setMessage({ text: `Selected ${what}.`, error: false });
          return;
        }
        void apply({ op: "set_context", node: p }).then((r) => {
          if (!r) return;
          select(pieces);
          setMessage({ text: `Selected ${what} (opened ${describeNode(r.scene.state.graph, p as number)} to reach them).`, error: false });
        });
        return;
      }
      const seen = new Set<string>();
      const holders: Entity[] = [];
      for (const e of pieces) {
        const s = scopeEntity(e, state);
        if (s && !seen.has(entityKey(s))) {
          seen.add(entityKey(s));
          holders.push(s);
        }
      }
      select(holders);
      setMessage({ text: `The ${what} are in ${holders.length === 1 ? "one group or component" : `${holders.length} groups or components`}; selected ${holders.length === 1 ? "it" : "those"}.`, error: false });
    },
    [apply, select],
  );

  /** Rows whose drawn pieces are all selected, or held by something selected (a row picked
   * along with rows elsewhere selects the groups or components holding its pieces). */
  /** Whether a cut list piece is selected: itself, or a group or component that holds it. */
  const pieceSelected = useMemo(() => {
    // Lane 16b: nothing to work out while nothing is selected; solids and groups looked up by
    // number (selectionLookup), not a key string per selected entity.
    if (!selection.length) return (_item: Item) => false;
    const sel = selectionLookup(selection);
    const g = graphOf(scene?.state);
    return (item: Item): boolean => {
      const e: Entity = "node" in item ? { kind: "node", node: item.node } : { kind: "object", object: item.object };
      if (sel.has(e)) return true;
      let at = e.kind === "node" ? (nodeById(g, e.node)?.parent ?? null) : e.kind === "object" ? objectParent(g, e.object) : null;
      for (let guard = 0; at !== null && guard < 64; guard++) {
        if (sel.nodes.has(at)) return true;
        at = nodeById(g, at)?.parent ?? null;
      }
      return false;
    };
  }, [selection, scene]);
  const cutSelected = useMemo(() => {
    const out = new Set<string>();
    // Lane 16b: nothing to work out while the cut list is not drawn.
    if (!selection.length || !cutList?.rows.length) return out;
    for (const row of cutList?.rows ?? []) {
      const vis = row.occurrences.filter((o) => o.visible);
      if (vis.length && vis.every((o) => pieceSelected(o.item))) out.add(rowKey(row));
    }
    return out;
  }, [selection, cutList, pieceSelected]);

  const setGrain = useCallback(
    (rows: CutRow[], grain: Grain) => void apply(partOps(rows, (row) => ({ op: "set_grain", part: row.target, grain })), () => `Grain of ${partNames(rows)}: ${GRAIN_WORDS[grain]}.`),
    [apply],
  );
  /** `stock`: the text to set, null to use the material's name, or "keep" for each part's own
   * (marking sheet goods or lumber leaves the stock text alone). */
  const setStock = useCallback(
    (rows: CutRow[], stock: string | null | "keep", sheet: boolean | null) => {
      const own = (row: CutRow) => (stock === "keep" ? (row.stock_set ? row.material : null) : stock);
      const who = partNames(rows);
      const are = rows.length === 1 ? "is" : "are";
      void apply(partOps(rows, (row) => ({ op: "set_stock", part: row.target, stock: own(row), sheet })), () =>
        stock && stock !== "keep"
          ? `${who} ${are} cut from ${stock}${sheet === null ? "" : sheet ? " (sheet goods)" : " (solid lumber)"}.`
          : sheet === null
            ? `${who} ${rows.length === 1 ? "uses its" : "use their"} material's name again.`
            : `${who} counted as ${sheet ? "sheet goods" : "solid lumber"}.`,
      );
    },
    [apply],
  );

  /** Lane 15: count parts, or leave them out of the totals and the nesting (one undo step). */
  const setInclude = useCallback(
    (rows: CutRow[], include: boolean) =>
      void apply(partOps(rows, (row) => ({ op: "set_include", part: row.target, include })), () =>
        include ? `${partNames(rows)} counted in the totals again.` : `${partNames(rows)} left out of the totals and the nesting (still listed; tick it to count it again).`,
      ),
    [apply],
  );
  /** Lane 15: each connected piece of the loose faces in the open context becomes a group, so a part. */
  const groupLoose = useCallback(
    () =>
      void apply({ op: "group_loose", meshes: [] }, (out) => {
        const n = out.outcome.kind === "loose_grouped" ? out.outcome.groups.length : 0;
        return `Loose faces made into ${n} part${n === 1 ? "" : "s"} (one group per connected piece; Ctrl+Z puts them back).`;
      }),
    [apply],
  );

  /** Lane 15 fixes: open the group or instance holding faces outside parts (null: the top level). */
  const openLoosePlace = useCallback(
    (node: number | null) => {
      live.current.selection = [];
      setSelection([]);
      void apply({ op: "set_context", node }, (r) =>
        node === null ? "At the top level. Make parts from loose faces now takes the faces here." : `Editing ${describeNode(r.scene.state.graph, node)}. Make parts from loose faces now takes the faces here; Esc closes it.`,
      );
    },
    [apply],
  );

  // ---- nesting (lane 9) -------------------------------------------------------------------

  const toggleNest = useCallback(() => {
    const next = !nestOpen;
    setNestOpen(next);
    if (!next) {
      setNestHover(null);
      setNestBusy(false);
      nestNow.current.pending = false;
    }
    try {
      localStorage.setItem(NEST_OPEN_KEY, next ? "1" : "0");
    } catch {
      /* per-viewer convenience only */
    }
  }, [nestOpen]);
  const toggleShop = useCallback(() => {
    const next = !shopOpen;
    setShopOpen(next);
    if (!next && !nestOpen) {
      setNestBusy(false);
      nestNow.current.pending = false;
    }
    try {
      localStorage.setItem(SHOP_OPEN_KEY, next ? "1" : "0");
    } catch {
      /* per-viewer convenience only */
    }
  }, [shopOpen, nestOpen]);
  /** The shopping list priced at the shop's prices (null until there is a cut list). */
  const shopPriced = useMemo(() => (cutList && shopShown ? priceList(shoppingList(cutList, nesting, { countLeftOut: shopPrefs.countLeftOut }), shopPrefs) : null), [cutList, nesting, shopPrefs, shopShown]);
  const setNestSettings = useCallback((s: NestSettings) => void apply({ op: "set_nest_settings", settings: s }, () => nestSettingsText(s, nestUnits)), [apply, nestUnits]);
  /** An edit built from the stock library as the kernel has it when the edit's turn comes: the
   * read and the write are one task in the edit queue. The nesting on screen can be a moment
   * old, and a library read before the queue was joined is as old as the edit before it: CNC
   * spacing then the track saw at once kept the old kerf; Kerf then Trim lost the kerf. A
   * library that cannot be read is said in the status line, like any refused edit. */
  const applyFromStock = useCallback(
    (build: (lib: StockLibrary) => KernelOp, describe?: () => string) => run((k) => applyFromLibrary(k, build), STOCK_STEP, describe),
    [run],
  );
  /** Change some nesting settings, the rest as the kernel has them when the change is applied. */
  const patchNestSettings = useCallback(
    (patch: NestSettingsPatch) => {
      let s: NestSettings | null = null;
      return applyFromStock(
        (lib) => ({ op: "set_nest_settings", settings: (s = patchSettings(lib.settings, patch)) }),
        () => (s ? nestSettingsText(s, nestUnits) : ""),
      );
    },
    [applyFromStock, nestUnits],
  );
  // The profile bit chosen in CNC setup, as the spacing line reads it (kept on this device).
  const [shopBit, setShopBit] = useState(() => profileBit());
  useEffect(() => onShop((sh) => setShopBit(profileBit(sh))), []);
  /** "Re-nest for my bit": Kerf up to what the profile bit needs (rounded up to 1/64 in or 0.5 mm)
   * and Trim to at least 1/2 in or 13 mm, as one edit and so one undo step; the nesting follows. */
  const renest = useCallback(() => {
    const bit = profileBit();
    if (!bit) return setCncSetupOpen(true);
    const metric = units === "mm" || units === "cm" || units === "m";
    let s: NestSettings | null = null;
    return applyFromStock(
      (lib) => ({ op: "set_nest_settings", settings: (s = patchSettings(lib.settings, renestPatch(bit.diameter, metric, lib.settings.trim))) }),
      () => (s ? `Parts are ${fineU(s.kerf, nestUnits)} apart now, for your ${fineU(bit.diameter, nestUnits)} bit. Save again.` : ""),
    );
  }, [applyFromStock, units, nestUnits]);
  /** Project setup's Apply: the stock and nesting (one undo step), CNC setup, the caliper
   * check, and the cabinet panel's thicknesses, bit and banding for new cabinets and the project
   * itself for the cabinet plugin (src/cam/project.ts, docs/PROJECT-DEFAULTS.md). */
  const applyProject = useCallback(
    (setup: ProjectSetup) => {
      setProjectOpen(false);
      saveSetup(setup);
      setSavedSetup(loadSetup() ?? setup);
      const shop = applyToShop(loadShop(), setup);
      saveShop(shop);
      const metric = units === "mm" || units === "cm" || units === "m";
      const profile = shopToolById(shop, shop.profileTool)?.diameter ?? null;
      let changed = 0;
      void applyFromStock(
        (lib) => {
          const plan = stockPlan(lib, setup, metric, profile);
          changed = plan.lines.length;
          rememberSheets(plan.measured.map((m) => caliperKey(m.stock, m.thickness)));
          return plan.op;
        },
        () => `Project set up: ${changed ? `${changed} ${changed === 1 ? "sheet" : "sheets"} set to your caliper thickness, ` : ""}nesting, CNC setup and new cabinets follow your answers.`,
      );
      // The project's sheets, base and facing for the cabinet plugin (docs/PROJECT-DEFAULTS.md): in
      // the document's own store, so the .shz carries them (nothing marks a document store
      // changed: the batch above is what makes the document unsaved), and in the app store,
      // where a new document starts from them.
      const project = cabinetProject(setup);
      try {
        pluginsRef.current?.manager.doc.set(CABINET_PLUGIN, "project", project);
      } catch {
        /* over the document store's quota: the plugin reads the app store's copy */
      }
      // The cabinet panel remembers its settings for the next cabinet; it reads them as it starts.
      const draft = cabinetDraft(setup, shop.tools);
      try {
        const store = new AppStore(CABINET_PLUGIN);
        store.set("project", project);
        const sizes = store.get("sizes");
        const all = { ...draft, ...orderedRunner(sizes, metric) };
        if (Object.keys(all).length) store.set("sizes", { ...(sizes && typeof sizes === "object" ? sizes : {}), ...all });
        const m = pluginsRef.current?.manager;
        if (m?.get(CABINET_PLUGIN)?.enabled) void m.reload(CABINET_PLUGIN);
      } catch {
        /* storage blocked: the cabinet panel keeps its own numbers */
      }
      // The same object for the room plugin: heights are the room's too.
      try {
        pluginsRef.current?.manager.doc.set(ROOM_PLUGIN, "project", project);
      } catch {
        /* over the document store's quota: the plugin reads the app store's copy */
      }
      try {
        new AppStore(ROOM_PLUGIN).set("project", project);
        const m = pluginsRef.current?.manager;
        if (m?.get(ROOM_PLUGIN)?.enabled) void m.reload(ROOM_PLUGIN);
      } catch {
        /* storage blocked: the room plugin keeps its own numbers */
      }
    },
    [applyFromStock, units],
  );
  /** Keep the finishes on this device, and give the plugins their part of them. */
  const changeFinishes = useCallback(
    (next: Finishes) => {
      setFinishes(next);
      saveFinishes(next);
      shareFinishes(next);
      const holes = next.pull !== finishes.pull ? pullDraft(next.pull) : {};
      if (!Object.keys(holes).length) return;
      try {
        const store = new AppStore(CABINET_PLUGIN);
        const sizes = store.get("sizes");
        store.set("sizes", { ...(sizes && typeof sizes === "object" ? sizes : {}), ...holes });
        const m = pluginsRef.current?.manager;
        if (m?.get(CABINET_PLUGIN)?.enabled) void m.reload(CABINET_PLUGIN);
      } catch {
        /* storage blocked: the cabinet panel keeps its own hole spacing */
      }
    },
    [finishes.pull],
  );
  useEffect(() => {
    shareFinishes(finishes);
    // Once, at the start: the plugins' stores may never have had them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** Open Finishes, with the pulls the model's cabinets need. */
  const openFinishes = useCallback(async () => {
    setPullsNeeded(null);
    setFinishesOpen(true);
    const list = await kernelRef.current?.cutList({ rounding: cutRounding, visible_only: false }).catch(() => null);
    setPullsNeeded(list ? list.rows.reduce((n, r) => n + (r.bom ?? []).filter((b) => b.item.startsWith("Pull, ")).reduce((k, b) => k + b.qty * r.qty, 0), 0) : null);
  }, [cutRounding]);
  const colorModel = useCallback(() => {
    const s = live.current.scene?.state;
    const ops = finishOps(finishes, s?.materials ?? [], (s?.textures ?? []).map((t) => t.path));
    if (!ops.length) return setMessage({ text: "The model already has these finishes.", error: false });
    void apply({ op: "batch", ops }, () => "The model has your finishes.");
  }, [apply, finishes, setMessage]);
  // The track saw's kerf and trim when it was last turned off in this document.
  const lastSaw = useRef<{ kerf: number; trim: number } | null>(null);
  useEffect(() => {
    lastSaw.current = null;
  }, [docName]);
  /** Mixed: the track saw takes what does not fit the CNC's sheet (or no longer does). */
  const setOverflow = useCallback(
    (on: boolean) => {
      const metric = units === "mm" || units === "cm" || units === "m";
      let added: string[] = [];
      return applyFromStock(
        (lib) => {
          // Off: remember the saw as it is, so on again brings back a kerf and trim typed for it
          // (the document keeps no saw while it is off).
          if (!on && lib.settings.overflow) lastSaw.current = { kerf: lib.settings.overflow.kerf, trim: lib.settings.overflow.trim };
          const made = overflowOps(lib, on, metric, lastSaw.current);
          added = made.added;
          return made.op;
        },
        () => (on ? `${added.length ? `Added ${added.join(", ")}; p` : "P"}arts too large for the CNC's sheet are cut on the track saw from 4 x 8 sheets, in straight cuts.` : "Every part is on the CNC's sheets again; those too large for them are on no stock."),
      );
    },
    [applyFromStock, units],
  );
  const defineStock = useCallback(
    (stock: StockDef, replace: string | null) =>
      void apply({ op: "define_stock", stock, replace }, () => (replace ? `Stock ${quoted(replace)} saved${replace !== stock.name ? ` as ${quoted(stock.name)}` : ""}.` : `Stock ${quoted(stock.name)} added.`)),
    [apply],
  );
  const deleteStock = useCallback((name: string) => void apply({ op: "delete_stock", name }, () => `Stock ${quoted(name)} deleted.`), [apply]);
  const setMaterialStock = useCallback(
    (material: string, stock: string | null) =>
      void apply({ op: "set_material_stock", material, stock }, () => (stock ? `${quoted(material)} parts come from ${quoted(stock)}.` : `${quoted(material)} parts: stock chosen automatically.`)),
    [apply],
  );
  const resetStock = useCallback(() => void apply({ op: "reset_stock_library" }, () => `Stock back to the built-in sheets and boards: ${builtInStockText(nestUnits)}.`), [apply, nestUnits]);
  const hoverPlacement = useCallback((p: Placement | null) => setNestHover(p ? entityOfItem(p.item) : null), []);
  /** A nested piece clicked: select it in the model (as its cut list row would, one piece). */
  const selectPlacement = useCallback(
    (p: Placement) => {
      const row = cutList?.rows.find((r) => r.occurrences.some((o) => sameItem(o.item, p.item)));
      if (row) selectCutRows([{ ...row, occurrences: row.occurrences.filter((o) => sameItem(o.item, p.item)) }]);
      else select([entityOfItem(p.item)]);
    },
    [cutList, selectCutRows, select],
  );
  /** A nested part's grain, set from its diagram: its whole cut list row (every copy). */
  const grainPlacement = useCallback(
    (p: Placement, grain: Grain) => {
      const row = cutList?.rows.find((r) => r.occurrences.some((o) => sameItem(o.item, p.item)));
      if (row) setGrain([row], grain);
    },
    [cutList, setGrain],
  );
  // The part under the pointer in the viewport lights up in its diagram.
  const nestLit = useMemo(() => {
    if (!nesting || !hover || !nestShown) return null;
    const g = graphOf(scene?.state);
    const object = hover.kind === "face" || hover.kind === "object" ? hover.object : null;
    const ancestors = new Set<number>();
    if (hover.kind === "node") ancestors.add(hover.node);
    let at = object !== null ? objectParent(g, object) : hover.kind === "node" ? (nodeById(g, hover.node)?.parent ?? null) : null;
    for (let guard = 0; at !== null && guard < 64; guard++) {
      ancestors.add(at);
      const here: number = at;
      at = nodeById(g, here)?.parent ?? null;
    }
    for (const piece of nesting.pieces)
      for (const q of piece.placements) {
        // #49: a glued part lights all its strips (by the part's tag, "4a" for "4a.2").
        if ("object" in q.item ? q.item.object === object : ancestors.has(q.item.node)) return q.strip ? q.tag.slice(0, q.tag.lastIndexOf(".")) : q.tag;
      }
    return null;
  }, [nesting, hover, nestShown, scene]);
  const nestMaterials = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of cutList?.rows ?? []) if (r.material && !seen.has(r.material.toLowerCase())) seen.set(r.material.toLowerCase(), r.material);
    for (const m of Object.keys(nesting?.library.defaults ?? {})) if (!seen.has(m.toLowerCase())) seen.set(m.toLowerCase(), m);
    return [...seen.values()];
  }, [cutList, nesting]);

  const cutTitle = docName ? stem(docName) : "Untitled";
  const saveCut = useCallback(
    async (make: (l: CutList) => Uint8Array, suffix: string, type: typeof PDF_TYPE, what: string) => {
      const l = cutList;
      if (!l) return;
      try {
        const res = await saveFile(`${cutTitle} ${suffix}`, make(l), type);
        if (res) setMessage({ text: `Saved ${res.name}: ${what}.`, error: false });
      } catch (e) {
        setMessage({ text: `Could not save the cut list: ${e instanceof Error ? e.message : String(e)}`, error: true });
      }
    },
    [cutList, cutTitle],
  );
  const saveShopCsv = useCallback(async () => {
    if (!shopPriced) return;
    // Hardware from the cut list and sheets from the nesting, both of the model as it is now
    // (read from the refs: a click a render has not caught up with is judged as things are).
    const now = nestNow.current;
    const blocked = now.nesting !== nesting ? NEST_REPLACED : shopExportBlock({ nesting, stamp: nesting ? nestStamps.current.get(nesting) : null, cutStamp: cutList ? cutStamps.current.get(cutList) : null, now: stampOf(live.current.scene?.state, cutVisibleOnly), pending: now.pending || editsPending.current > 0, failed: now.failed });
    if (blocked) return void setMessage({ text: blocked, error: true });
    try {
      const res = await saveFile(`${cutTitle} shopping list.csv`, shoppingCsvBytes(shopPriced, shopPrefs), SHOPPING_CSV_TYPE);
      if (res) setMessage({ text: `Saved ${res.name}: the shopping list with your prices${shopPriced.unpriced.length ? ` (${shopPriced.unpriced.length} row${shopPriced.unpriced.length === 1 ? "" : "s"} with no price, left out of the total)` : ""}.`, error: false });
    } catch (e) {
      setMessage({ text: `Could not save the shopping list: ${e instanceof Error ? e.message : String(e)}`, error: true });
    }
  }, [shopPriced, shopPrefs, cutTitle, nesting, cutList, cutVisibleOnly]);
  // A nesting that went wrong (parts on no stock, glued up, or off their material's sheet) is
  // not saved for cutting without asking.
  const [problemRequest, setProblemRequest] = useState<NestProblemRequest | null>(null);
  /** The cuts inside each nested part, measured from the model (null when they cannot be). */
  const measureNesting = useCallback(async (n: Nesting) => {
    const k = kernelRef.current;
    if (!k) return null;
    try {
      return await measureNest(k, graphOf(live.current.scene?.state).objects, n);
    } catch {
      return null;
    }
  }, []);
  /** Why this nesting must not be saved for cutting at this moment, or null: it is no longer
   * the one on screen, the model has changed since it was worked out, a new one is on its way,
   * or the new one failed. Read from the refs, so a click a render has not caught up with is
   * judged as things are. */
  const nestBlocked = useCallback(
    (n: Nesting): string | null => {
      const now = nestNow.current;
      if (now.nesting !== n) return NEST_REPLACED;
      return exportBlock({ nesting: n, stamp: nestStamps.current.get(n), now: stampOf(live.current.scene?.state, cutVisibleOnly), pending: now.pending || editsPending.current > 0, failed: now.failed });
    },
    [cutVisibleOnly],
  );
  // The shopping list's CSV, as the section draws it.
  const shopCsvBlock = useMemo(
    () => (shopShown ? shopExportBlock({ nesting, stamp: nesting ? nestStamps.current.get(nesting) : null, cutStamp: cutList ? cutStamps.current.get(cutList) : null, now: stampOf(scene?.state, cutVisibleOnly), pending: nestBusy, failed: !!nestProblem }) : null),
    [shopShown, nesting, cutList, scene, cutVisibleOnly, nestBusy, nestProblem],
  );
  // The same, as the section draws it: its file buttons are off, and say why, while the
  // diagrams are not of the model as it is.
  const nestExportBlock = useMemo(
    () => (nesting ? exportBlock({ nesting, stamp: nestStamps.current.get(nesting), now: stampOf(scene?.state, cutVisibleOnly), pending: nestBusy, failed: !!nestProblem }) : null),
    [nesting, scene, cutVisibleOnly, nestBusy, nestProblem],
  );
  /** Save the nesting on screen for cutting (`guardedSave`): refused, in the status line, when
   * it is not of the model as it is now; its cuts measured once, for the questions and for the
   * file alike; asked about first when the file would not cut the parts as drawn. */
  const caliperKeys = useRef<string[]>([]);
  const guardNest = useCallback(
    (what: string, kind: "plain" | "dxf" | "cnc", save: (n: Nesting, cuts: NestCuts | undefined) => void) => {
      void guardedSave<NestCuts, NestProblem>(nesting, {
        blocked: nestBlocked,
        // A file with measured cuts: measure them first, so a part whose dados would be left
        // out, or cut for a sheet of another thickness, is asked about before anything is
        // written. The CNC files hold the router's share; the saw's share is measured with it,
        // from the same nesting, for the hand work list.
        measure:
          kind === "plain"
            ? undefined
            : async (n) => ({
                shop: loadShop(),
                cuts: await measureNesting(kind === "cnc" ? routerShare(n) : n),
                saw: kind === "cnc" && n.pieces.some((p) => p.saw) ? { measured: await measureNesting(sawShare(n)) } : null,
              }),
        problems: (n, m) => {
          const share = kind === "cnc" ? routerShare(n) : n;
          // For the router too: a sheet among its files that is not the size it is set to (a
          // material kept on its own stock), which "nest on 4 x 4" did not move.
          const problems = [...nestProblems(n, nestUnits, reasonText), ...(kind === "cnc" ? routerSheetProblems(n, nestUnits) : []), ...(m ? cutProblems(share, m.cuts, nestUnits) : [])];
          if (m) problems.push(...cncToolProblems(share, m.cuts, m.shop, nestUnits, { profiles: kind === "cnc" }));
          // Nothing is saved for parts too close for the profile bit chosen in CNC setup (they
          // cut as one blob in the CAM program), or with none chosen.
          if (kind !== "plain") {
            const bit = profileBit(m?.shop);
            problems.unshift(...leadProblems(n, nestUnits, bit));
            // Then, when nothing else blocks, the sheets' thickness, asked once.
            if (!isBlocking(problems)) {
              const cal = caliperProblems(n, nestUnits);
              caliperKeys.current = cal.keys;
              problems.unshift(...cal.problems);
            }
          }
          return problems;
        },
        ask: (problems, proceed) => {
          const fixes: NonNullable<NestProblemRequest["fixes"]> = [];
          if (problems.some((x) => x.kind === "spacing")) fixes.push({ label: "Re-nest for my bit", run: renest });
          if (problems.some((x) => x.kind === "measure")) {
            fixes.push({
              label: "Yes, cut",
              run: () => {
                rememberSheets(caliperKeys.current);
                proceed();
              },
            });
          }
          // A bit from the library for the layers that have none or one that does not fit.
          const bits = new Map<string, { name: string; kinds: Set<string> }>();
          for (const x of problems) if (x.bit) bits.set(x.bit.id, { name: x.bit.name, kinds: (bits.get(x.bit.id)?.kinds ?? new Set()).add(x.bit.kind) });
          for (const [id, b] of bits) {
            fixes.push({
              label: `Use ${b.name}`,
              title: `Set ${b.name} for ${[...b.kinds].join(", ")} cuts in CNC setup`,
              run: () => {
                const shop = loadShop();
                for (const k of b.kinds) {
                  if (k === "profile") shop.profileTool = id;
                  else if (k in shop.jobs.tools) shop.jobs.tools[k as keyof Shop["jobs"]["tools"]] = id;
                }
                saveShop(shop);
                setMessage({ text: `${b.name} set for ${[...b.kinds].join(", ")} cuts. Save the CNC files again.`, error: false });
              },
            });
          }
          // The sheets as drawn: only when the user says their sheets measure that.
          const drawn = problems.filter((x) => x.sheet);
          if (drawn.length) {
            fixes.push({
              label: "My sheets are as drawn",
              title: "Set each sheet's thickness in Stock to the drawn thickness. Only if you measured them.",
              run: () => {
                let said: number[] = [];
                void applyFromStock(
                  (lib) => {
                    const made = asDrawnOps(lib, drawn);
                    said = made.drawn;
                    return { op: "batch", ops: made.ops };
                  },
                  () => (said.length ? `Sheets set to ${said.map((t) => exactU(t, nestUnits)).join(", ")}, as drawn.` : "No sheet changed."),
                );
              },
            });
          }
          setProblemRequest({ what, problems, onSave: proceed, onStock: () => setStockOpen(true), onCnc: () => { setCncTab("tools"); setCncSetupOpen(true); }, fixes });
        },
        refuse: (why) => setMessage({ text: why, error: true }),
        save,
      });
    },
    [nesting, nestUnits, renest, applyFromStock, measureNesting, nestBlocked],
  );
  const saveNestSvg = useCallback(
    async (piece: StockPiece | null) => {
      const n = nesting;
      if (!n) return;
      const why = nestBlocked(n);
      if (why) return setMessage({ text: why, error: true });
      const pieces = piece ? [piece] : n.pieces;
      let saved = 0;
      try {
        for (const pc of pieces) {
          const res = await saveFile(pieceFileName(cutTitle, pc), new TextEncoder().encode(pieceSvg(n, pc, { title: cutTitle, rounding: nestUnits })), SVG_TYPE);
          if (!res) break;
          saved += 1;
        }
        if (saved) setMessage({ text: `Saved ${saved === 1 ? `the cutting diagram of ${pieceTitle(pieces[0])}` : `${saved} cutting diagrams, one per sheet or board`} as SVG (1:1 in mm).`, error: false });
      } catch (e) {
        setMessage({ text: `Could not save the cutting diagrams: ${e instanceof Error ? e.message : String(e)}`, error: true });
      }
    },
    [nesting, cutTitle, nestUnits, nestBlocked],
  );
  // The track saw's parts with cuts a router would have made, measured whenever the nesting
  // sends anything to the saw (only its sheets are measured).
  const [sawWork, setSawWork] = useState<HandWork[] | null>(null);
  // Said with the list when the saw's parts, or some of them, could not be measured: a short
  // or empty list must not read as "nothing to do by hand".
  const [sawWorkNote, setSawWorkNote] = useState<string | null>(null);
  // What was measured last: the same nesting of the same model is not measured again (each
  // part's faces are read from the kernel).
  const sawKey = useRef("");
  useEffect(() => {
    const n = nesting;
    if (!n || !n.pieces.some((p) => p.saw)) {
      sawKey.current = "";
      setSawWork(null);
      setSawWorkNote(null);
      return;
    }
    const key = `${n.hash}:${live.current.scene?.state.stats.hash ?? ""}:${JSON.stringify(nestUnits)}`;
    if (key === sawKey.current) return;
    let stale = false;
    const saw = sawShare(n);
    void measureNesting(saw).then((m) => {
      if (stale) return;
      sawKey.current = key;
      setSawWork(handWork(saw, m?.features, nestUnits));
      setSawWorkNote(handWorkNote(m));
    });
    return () => {
      stale = true;
    };
  }, [nesting, nestUnits, measureNesting]);
  /** Nothing is saved: say what failed the last check, with the re-nest when it is the spacing. */
  const blockSave = useCallback(
    (what: string, problems: NestProblem[]) => setProblemRequest({ what, problems, onSave: () => {}, onStock: () => setStockOpen(true), onCnc: () => { setCncTab("tools"); setCncSetupOpen(true); }, fixes: problems.some((x) => x.kind === "spacing") ? [{ label: "Re-nest for my bit", run: renest }] : [] }),
    [renest],
  );
  const saveNestDxf = useCallback(
    async (flavour: DxfFlavour, n: Nesting, features: MeasuredNest | null, bit: { diameter: number; name: string } | null) => {
      try {
        const text = nestingDxf(n, flavour, features?.features, { overcut: true });
        // The last check, on each router sheet as its own file (the whole-nesting file stacks
        // the sheets, so it is the same drawing sheet by sheet): nothing is saved if one fails.
        const failed = lastCheck(n, n.pieces.map((_, i) => ({ index: i, text: nestingDxf(n, flavour, features?.features, { piece: i, overcut: true }) })), bit);
        if (failed.length) return blockSave("the DXF", failed);
        const res = await saveFile(`${cutTitle} nesting${flavour === "r12" ? " R12" : ""}.dxf`, new TextEncoder().encode(text), DXF_TYPE);
        if (res) {
          const all = features ? [...features.features.values()] : [];
          const pockets = all.reduce((s, f) => s + f.pockets.length + f.flip.pockets.length, 0);
          const drills = all.reduce((s, f) => s + f.drills.length + f.flip.drills.length, 0);
          const measured = pockets || drills ? ` ${pockets} pocket${pockets === 1 ? "" : "s"} and ${drills} hole${drills === 1 ? "" : "s"}, measured from the parts, on a layer per depth and size.` : "";
          const missed = features?.skipped.length ? ` Cuts were left out on ${features.skipped.join(", ")}: they could not be placed on the part, so it is not cut as drawn.` : "";
          setMessage({ text: `Saved ${res.name}: ${n.pieces.length} ${n.pieces.length === 1 ? "sheet or board" : "sheets and boards"}, a layer each, a polyline per part, in millimetres.${measured}${missed}`, error: false });
        }
      } catch (e) {
        setMessage({ text: `Could not save the DXF: ${e instanceof Error ? e.message : String(e)}`, error: true });
      }
    },
    [cutTitle, blockSave],
  );
  /** The assembly a piece is in: its outermost group or component (a cabinet, a base frame),
   * or null for a part on its own (`assemblyIndex`). Read from the model as it is now. */
  // Indexed once per model state: a cut list by assembly asks this for every piece, and a
  // fresh scan of the nodes and objects each time made it quadratic in the model.
  const ownerIndex = useRef<{ graph: ReturnType<typeof graphOf> | null; of: ReturnType<typeof assemblyIndex> }>({ graph: null, of: () => null });
  const assemblyOf = useCallback((item: Item) => {
    const graph = graphOf(live.current.scene?.state);
    const ix = ownerIndex.current;
    if (ix.graph !== graph) {
      ix.graph = graph;
      ix.of = assemblyIndex(graph);
    }
    return ix.of(item);
  }, []);
  const ownerOfItem = useCallback((item: Item): string | null => assemblyOf(item)?.name ?? null, [assemblyOf]);
  // Two cabinets with one name are two assemblies: told apart by their node.
  const ownerKeyOfItem = useCallback(
    (item: Item): string | null => {
      const a = assemblyOf(item);
      return a ? String(a.id) : null;
    },
    [assemblyOf],
  );
  // Each part's edge banding for the part labels, from the cut list when it is of the model as it
  // is (else none: a line to write on, never another moment's banding).
  const bandingOfPlacement = useCallback(
    (q: Placement): string | null => {
      const fresh = !!cutList && sameStamp(cutStamps.current.get(cutList), stampOf(live.current.scene?.state, cutVisibleOnly));
      return fresh ? bandingByItem(cutList)(q.item) : null;
    },
    [cutList, cutVisibleOnly],
  );
  const saveNestCnc = useCallback(
    async (all: Nesting, prepared: NestCuts) => {
      // The router's sheets only: the track saw's are cut from their diagrams, by hand.
      const n = routerShare(all);
      const features = prepared.cuts;
      try {
        // The cabinet (the outermost named instance) each part is in, for the file names.
        const ownerOf = (q: Placement) => ownerOfItem(q.item);
        // Every file's text and the hand work list are made before the first save dialog, from
        // the one nesting and the one measurement the questions were asked about.
        const sheets = jobSheets(all, features, prepared.shop, nestUnits, cutTitle, ownerOf, bandingOfPlacement);
        const files = n.pieces.map((_, i) => ({ name: sheets[i].file, text: nestingDxf(n, "lwpolyline", features?.features, { piece: i, overcut: true, ...cncDxfOptions(sheets[i]) }) }));
        // The last check, on each file as it would be saved and before any save dialog opens:
        // the independent checker reads it back. One failure and nothing is saved.
        const bit = profileBit(prepared.shop);
        const failed = lastCheck(n, files.map((f, i) => ({ index: i, text: f.text })), bit);
        if (failed.length) return blockSave("the CNC files", failed);
        const sheetsText = jobSheetsText(sheets, cutTitle);
        const sawSheets = all.pieces.filter((p) => p.saw).length;
        const items = prepared.saw ? handWork(sawShare(all), prepared.saw.measured?.features, nestUnits) : [];
        const hand = prepared.saw ? { parts: items.length, saved: false, note: handWorkNote(prepared.saw.measured) } : null;
        // One folder for the job (or one .zip): the sheets in CNC/, the hand work list and the
        // job sheets at its top. Everything above this line has already been checked.
        const enc = (t: string) => new TextEncoder().encode(t);
        const toSave: JobFile[] = files.map((f) => ({ kind: "sheet", name: f.name, bytes: enc(f.text) }));
        if (hand && items.length) toSave.push({ kind: "handWork", name: "", bytes: enc(handWorkText(cutTitle, items, nestUnits)) });
        if (files.length) toSave.push({ kind: "jobSheets", name: "", bytes: enc(sheetsText) });
        const job = toSave.length ? await saveJob(cutTitle, new Date(), toSave) : null;
        const notes = cncNotes(all, features, nestUnits, shopToolById(prepared.shop, prepared.shop.jobs.tools.pocket)?.diameter ?? null);
        if (job && !job.ok) {
          if (job.cancelled) return setMessage({ text: jobSaySaved(job), error: false });
          // A write failed part way: the sheets already in the folder can be cut, so what they
          // get wrong (the notes) is said with the stop, as it is after a whole save.
          const written = job.written.filter((p) => p.startsWith("CNC/")).length;
          const rest = written ? cncSaveMessage({ saved: written, total: files.length, stoppedAt: job.failed, hand, sawSheets, jobSheets: null }, notes) : null;
          return setMessage({ text: [jobSaySaved(job), rest].filter(Boolean).join(" "), error: true });
        }
        if (hand) hand.saved = items.length > 0;
        const jobs = files.length ? { name: "Job sheets.txt", saved: true, sheets: sheets.length } : null;
        // A save the questions were answered for is not an error: what the files get wrong is
        // in the notes, and was asked about before anything was written.
        const text = cncSaveMessage({ saved: files.length, total: files.length, stoppedAt: null, hand, sawSheets, jobSheets: jobs }, notes);
        const said = [job ? jobSaySaved(job) : "", text].filter(Boolean).join(" ");
        if (said) setMessage({ text: said, error: false });
      } catch (e) {
        setMessage({ text: `Could not save the CNC files: ${e instanceof Error ? e.message : String(e)}`, error: true });
      }
    },
    [cutTitle, nestUnits, ownerOfItem, bandingOfPlacement, blockSave],
  );
  /** Carbide Create files: each router sheet as a .c2d with its toolpaths set up (c2dJob.ts), then
   * the run sheet. Every file is made and checked before the first save dialog; one sheet that
   * cannot be set up completely, or fails a check, and nothing is saved. */
  const saveNestC2d = useCallback(
    async (all: Nesting, prepared: NestCuts) => {
      const n = routerShare(all);
      const features = prepared.cuts;
      const what = "the Carbide Create files";
      try {
        const ownerOf = (q: Placement) => ownerOfItem(q.item);
        const sheets = jobSheets(all, features, prepared.shop, nestUnits, cutTitle, ownerOf, bandingOfPlacement);
        if (!sheets.length) return setMessage({ text: "No Carbide Create files: no sheet is cut on the router.", error: false });
        // The same DXF text CNC files would save, through the same last check, then read into each file.
        const dxfs = n.pieces.map((_, i) => nestingDxf(n, "lwpolyline", features?.features, { piece: i, overcut: true, ...cncDxfOptions(sheets[i]) }));
        const failed = lastCheck(n, dxfs.map((text, index) => ({ index, text })), profileBit(prepared.shop));
        if (failed.length) return blockSave(what, failed);
        const options = loadOptions();
        const made = n.pieces.map((_, i) => sheetC2d({ n, index: i, sheet: sheets[i], dxf: dxfs[i], shop: prepared.shop, options }));
        const refused: NestProblem[] = made.flatMap((r, i) => (r.ok ? [] : r.why.map((text) => ({ kind: "sheetcheck" as const, tag: "", name: pieceNumber(n.pieces[i]), text }))));
        if (refused.length) return blockSave(what, refused);
        const runs: RunSheet[] = made.flatMap((r, i) => (r.ok ? [{ piece: n.pieces[i], job: sheets[i], c2d: r.sheet }] : []));
        const runText = runSheetsText(runs, all, nestUnits, cutTitle, ownerOf);
        // One folder for the job (or one .zip): the sheets in CNC/, the run sheet at its top.
        const toSave: JobFile[] = [...runs.map((r): JobFile => ({ kind: "sheet", name: r.c2d.name, bytes: r.c2d.file })), { kind: "runSheet", name: "", bytes: new TextEncoder().encode(runText) }];
        const job = await saveJob(cutTitle, new Date(), toSave);
        if (!job.ok) return setMessage({ text: jobSaySaved(job), error: !job.cancelled });
        const said = [jobSaySaved(job), "Toolpaths are set up: open each file, watch the simulation, save it there, then cut."];
        const sawSheets = all.pieces.filter((p) => p.saw).length;
        if (sawSheets) said.push(`${sawSheets === 1 ? "1 sheet is" : `${sawSheets} sheets are`} for the track saw: CNC files saves their hand work list.`);
        setMessage({ text: said.join(" "), error: false });
      } catch (e) {
        setMessage({ text: `Could not save ${what}: ${e instanceof Error ? e.message : String(e)}`, error: true });
      }
    },
    [cutTitle, nestUnits, ownerOfItem, bandingOfPlacement, blockSave],
  );
  // The router's sheets measured for the Nesting section's job sheets: once per nesting of
  // one model, whichever sheet's job sheet is opened.
  const jobMeasure = useRef<{ key: string; measured: Promise<MeasuredNest | null> } | null>(null);
  // Every router sheet's job sheet, once per nesting, measurement and shop (each sheet's job sheet
  // and its time ask for the same ones).
  const jobCache = useRef<{ key: string; sheets: JobSheet[]; measured: MeasuredNest | null } | null>(null);
  const routerSheets = useCallback(
    async (piece: StockPiece): Promise<{ n: Nesting; sheets: JobSheet[]; measured: MeasuredNest | null; shop: Shop } | null> => {
      const n = nesting;
      if (!n || piece.saw || !n.pieces.includes(piece)) return null;
      const router = routerShare(n);
      const key = `${n.hash}:${live.current.scene?.state.stats.hash ?? ""}`;
      if (jobMeasure.current?.key !== key) jobMeasure.current = { key, measured: measureNesting(router) };
      const measured = await jobMeasure.current.measured;
      const shop = loadShop();
      const full = `${key}:${nestUnits}:${cutTitle}:${JSON.stringify(shop)}`;
      if (jobCache.current?.key !== full || jobCache.current.measured !== measured) jobCache.current = { key: full, measured, sheets: jobSheets(n, measured, shop, nestUnits, cutTitle, (q) => ownerOfItem(q.item), bandingOfPlacement) };
      return { n: router, sheets: jobCache.current.sheets, measured, shop };
    },
    [nesting, nestUnits, cutTitle, ownerOfItem, measureNesting, bandingOfPlacement],
  );
  const jobSheetOf = useCallback(async (piece: StockPiece): Promise<JobSheet | null> => (await routerSheets(piece))?.sheets.find((js) => js.index === piece.index) ?? null, [routerSheets]);
  /** About how long the router cuts a sheet: the toolpaths its Carbide Create file would have. */
  const sheetTimeOf = useCallback(
    async (piece: StockPiece): Promise<{ ok: true; time: SheetTime } | { ok: false; why: string[] } | null> => {
      const r = await routerSheets(piece);
      if (!r) return null;
      const index = r.n.pieces.findIndex((p) => p.index === piece.index);
      const sheet = r.sheets.find((js) => js.index === piece.index);
      if (index < 0 || !sheet) return null;
      const dxf = nestingDxf(r.n, "lwpolyline", r.measured?.features, { piece: index, overcut: true, ...cncDxfOptions(sheet) });
      return sheetTime({ n: r.n, index, sheet, dxf, shop: r.shop, options: loadOptions() });
    },
    [routerSheets],
  );
  const saveNestPdf = useCallback(async (n: Nesting) => {
    try {
      // With the Shopping list open, its list (at the shop's prices) follows the summary.
      // Only from a cut list of the model as it is (the nesting is checked by guardNest).
      const cutFresh = !!cutList && sameStamp(cutStamps.current.get(cutList), stampOf(live.current.scene?.state, cutVisibleOnly));
      const shop = cutList && shopShown && cutFresh ? { priced: priceList(shoppingList(cutList, n, { countLeftOut: shopPrefs.countLeftOut }), shopPrefs), prefs: shopPrefs, locale: LOCALE } : undefined;
      // Each router sheet's job sheet and the part labels, from the router's sheets measured
      // as CNC files measures them (outlines only when they cannot be).
      const router = routerShare(n);
      const measured = router.pieces.length ? await measureNesting(router) : null;
      const cam = loadShop();
      const sheets = jobSheets(n, measured, cam, nestUnits, cutTitle, (q) => ownerOfItem(q.item), bandingOfPlacement);
      const res = await saveFile(`${cutTitle} nesting.pdf`, nestingPdf(n, cutTitle, nestUnits, shop, { sheets, prefs: cam.jobs }), PDF_TYPE);
      if (res) setMessage({ text: `Saved ${res.name}: what to buy${shop ? ", the shopping list with your prices" : ""}, then a page per sheet or board with its diagram and cut sequence${sheets.length ? ", each router sheet's job sheet, and its part labels at the end" : ""}.`, error: false });
    } catch (e) {
      setMessage({ text: `Could not save the nesting booklet: ${e instanceof Error ? e.message : String(e)}`, error: true });
    }
  }, [cutTitle, nestUnits, cutList, shopShown, shopPrefs, cutVisibleOnly, measureNesting, ownerOfItem, bandingOfPlacement]);

  const printCut = useCallback(() => {
    const body = document.body;
    const done = () => {
      body.classList.remove("print-cutlist");
      window.removeEventListener("afterprint", done);
      setPrinting(false);
    };
    // The report is drawn for printing only (lane 16: it lists every row, and a model of
    // 100,000 loose solids is 100,000 rows to keep in the page while the pane is open).
    flushSync(() => setPrinting(true));
    body.classList.add("print-cutlist");
    window.addEventListener("afterprint", done);
    setMessage({ text: "Printing the cut list (the report only, not the window).", error: false });
    window.print();
  }, []);

  const selectAll = useCallback(() => {
    const m = live.current.scene?.mesh;
    const state = live.current.scene?.state;
    if (!m) return;
    // Everything the open context offers: its solids, the groups and components directly
    // in it (as units), and its sketch regions. Lane 16b: the solids come from the mesh's
    // index, each solid's scope is worked out once per parent (every solid in a group shares
    // it), and solids and groups are kept once by number, not by a string key each.
    const g = graphOf(state);
    const ix = meshIndex(m);
    const all: Entity[] = [];
    const objects = new Set<number>();
    const nodes = new Set<number>();
    const scopeOf = new Map<number | null, Entity | null>();
    for (const o of ix.objects) {
      const parent = objectParent(g, o);
      let s = scopeOf.get(parent);
      if (s === undefined) scopeOf.set(parent, (s = scopeEntity({ kind: "object", object: o }, state)));
      if (s?.kind === "object" && !objects.has(o)) {
        objects.add(o);
        all.push({ kind: "object", object: o });
      } else if (s?.kind === "node" && !nodes.has(s.node)) {
        nodes.add(s.node);
        all.push(s);
      }
    }
    const regions = new Set<string>();
    for (const [sketch, parts] of ix.regionParts) {
      for (const i of parts) {
        const e = scopeEntity({ kind: "region", sketch, region: m.parts[i].index }, state);
        if (e && !regions.has(entityKey(e))) {
          regions.add(entityKey(e));
          all.push(e);
        }
      }
    }
    live.current.selection = all;
    setSelection(all);
    setMessage({ text: `Selected ${all.length} item${all.length === 1 ? "" : "s"}.`, error: false });
  }, []);

  const commit = useCallback(
    (text: string) => {
      live.current.vcbEditing = false;
      vcbRef.current?.blur();
      // After any click or tool switch still on its way (click a face, press P, type, Enter):
      // the value goes to whichever tool is active by then.
      void afterPointer(() => {
        const t = activeRef.current;
        if (t?.valueLabel()) t.onValue(text);
        else {
          const def = toolById(toolIdRef.current);
          if (def.vcb) setMessage({ text: `${def.label} is not built yet.`, error: false });
        }
      });
    },
    [tool, afterPointer],
  );

  // Global shortcuts: undo / redo (also while the Value Control Box has focus), tool keys,
  // Esc, Delete, Shift+Z, and "just type" into the VCB like SketchUp.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // macOS: any other key while Control is down (Control+Z, a plugin's shortcut) makes it a
      // chord, not a tap; first, since those keys return early below.
      if (e.key !== "Control") ctrlTapRef.current = false;
      const inVcb = e.target === vcbRef.current;
      // Focus rules: the Value Control Box only owns the keyboard while something is being
      // typed into it; Ctrl+Z / Ctrl+Y always step the document, even mid-entry.
      const textEntry = keyBelongsToControl(e.target, e.key) && !(inVcb && !live.current.vcbEditing);
      const mod = e.ctrlKey || e.metaKey;
      // Sheets mode (lane 12) has its own keys (src/sheets/SheetsWorkspace.tsx); only undo,
      // redo and the file shortcuts are the app's there.
      const sheetsMode = modeRef.current === "sheets";
      // A plugin's shortcut (always with Ctrl, Alt or Meta; built-in keys win, see usePlugins).
      if (!sheetsMode && !textEntry && !inVcb && pluginsRef.current?.shortcut(e)) return;
      // Undo, redo and the file shortcuts are the app's wherever focus is (a pane's select,
      // checkbox or button too), unless a text field is being edited (it has its own undo).
      if (mod && !e.altKey && (!isEditableText(e.target) || inVcb)) {
        const k = e.key.toLowerCase();
        if (k === "z" && !e.shiftKey) {
          e.preventDefault();
          void undo();
          return;
        }
        if (k === "y" || (k === "z" && e.shiftKey)) {
          e.preventDefault();
          void redo();
          return;
        }
        if (k === "s") {
          e.preventDefault();
          void save(e.shiftKey);
          return;
        }
        if (k === "o" && !e.shiftKey) {
          e.preventDefault();
          void openDialog();
          return;
        }
        if (k === "i" && !e.shiftKey) {
          e.preventDefault();
          void importDialog();
          return;
        }
        if (sheetsMode) return;
        if (k === "a" && !inVcb) {
          e.preventDefault();
          void afterPointer(selectAll);
          return;
        }
        if (k === "g" && !inVcb) {
          e.preventDefault();
          void afterPointer(() => {
            const sel = live.current.selection;
            if (e.shiftKey) void explode(sel.flatMap((x) => (x.kind === "node" ? [x.node] : [])));
            else void makeGroup(itemsOf(sel));
          });
          return;
        }
      }
      if (sheetsMode) return;
      // Lane 30: any other key while Alt is down makes it a chord, not a tap.
      if (e.key !== "Alt") altTapRef.current = false;
      if (e.key === "Shift" && !textEntry) activeRef.current?.onShift(true);
      if (e.key === "Alt" && !e.repeat && !textEntry) {
        // Alt must not focus the browser's menu bar. Its tap (Move's autofold, Section
        // Plane's reverse) is the release, and only when nothing came between (lane 30):
        // Alt held for an Alt+drag orbit is not a tap (onKeyUp, onPress).
        e.preventDefault();
        altTapRef.current = true;
        return;
      }
      if (e.key === "Control" && !e.repeat && !textEntry) {
        // A tap of Ctrl alone (Move / Rotate copy, Scale about the centre), after any click
        // or tool key still on its way: the tap belongs to the tool that is active by then
        // ("s" then Ctrl scales about the centre). On macOS the tap is the release, as Alt's
        // is (onKeyUp, onPress): Control held for a Control+drag pan is not a tap.
        if (isMac()) {
          ctrlTapRef.current = true;
          return;
        }
        void afterPointer(() => activeRef.current?.onModifier("ctrl"));
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Tab while something is being drawn goes to its length, what is there selected: type over
      // it, then Enter. With nothing being drawn Tab moves between controls as everywhere.
      if (e.key === "Tab" && !e.shiftKey && (!textEntry || inVcb) && activeRef.current?.busy() && activeRef.current.valueLabel()) {
        e.preventDefault();
        if (!live.current.vcbEditing) vcbRef.current?.select();
        return;
      }
      if (textEntry) return;
      if (inVcb && (e.key === "Enter" || e.key === "Escape")) return; // the box's own keys
      if (e.key === "Escape") {
        setMessage(null);
        // Lane 30: Esc in the Orbit or Pan tool goes back to the tool before it (Select when
        // that was a plugin's tool and its plugin has stopped since).
        if (isNavTool(toolIdRef.current)) {
          const back = navReturnRef.current;
          void afterPointer(() => selectTool(isNavTool(back) || !toolFor(back) ? "select" : back));
          return;
        }
        // Esc ends what the clicks before it started: wait for those clicks.
        void afterPointer(() => {
          if (activeRef.current?.cancel()) return;
          if (live.current.selection.length) {
            live.current.selection = [];
            setSelection([]);
            return;
          }
          if ((live.current.scene?.state.graph?.context ?? null) !== null) {
            void apply({ op: "leave_context" }, (r) => `Closed it. Editing ${contextTrail(r.scene.state.graph)}.`);
            return;
          }
          setTarget(null);
        });
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        void afterPointer(eraseSelection);
        return;
      }
      if (e.shiftKey && (e.key === "Z" || e.key === "z")) {
        e.preventDefault();
        zoomExtents();
        return;
      }
      if (e.key.startsWith("Arrow")) {
        // Locks act on the gesture the clicks before them started: wait for those clicks.
        e.preventDefault();
        void afterPointer(() => {
          if (activeRef.current?.onKey(e)) driverRef.current?.refresh();
        });
        return;
      }
      if (activeRef.current?.onKey(e)) {
        e.preventDefault();
        driverRef.current?.refresh();
        return;
      }
      // A tool key may still be on its way (it waits for clicks and edits in flight): typing
      // right after it belongs to that tool, so "r" then "24,16" never loses the "2".
      const typingFor = pendingToolRef.current ? toolFor(pendingToolRef.current) : activeRef.current;
      if (typingFor?.valueLabel() && startsValueEntry(e.key)) {
        e.preventDefault();
        live.current.vcbEditing = true;
        live.current.vcbFor = pendingToolRef.current;
        setVcb(e.key);
        // The box may still be read-only (a tool without values was active a moment ago and
        // React has not re-rendered yet): open it now so the next keys land in it.
        const input = vcbRef.current;
        if (input) {
          input.readOnly = false;
          input.value = e.key;
          input.focus();
        }
        return;
      }
      const t = toolForKey(e.key);
      if (t) {
        e.preventDefault();
        if (t.id !== toolIdRef.current) pendingToolRef.current = t.id;
        void afterPointer(() => {
          if (pendingToolRef.current === t.id) pendingToolRef.current = null;
          // The active tool's key again switches its variant (Rect / Rotated Rect, ...).
          if (t.id === toolIdRef.current && activeRef.current) {
            const hint = activeRef.current.cycleVariant();
            if (hint) {
              setMessage({ text: hint, error: false });
              setToolView(activeRef.current.view());
              return;
            }
          }
          selectTool(t.id);
        });
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Shift") activeRef.current?.onShift(false);
      if (e.key === "Alt") {
        e.preventDefault();
        if (!altTapRef.current) return;
        altTapRef.current = false;
        void afterPointer(() => activeRef.current?.onModifier("alt"));
      }
      if (e.key === "Control" && ctrlTapRef.current) {
        ctrlTapRef.current = false;
        void afterPointer(() => activeRef.current?.onModifier("ctrl"));
      }
    };
    // A press of any button while Alt is down (Alt+drag, Alt+click) is not an Alt tap, nor,
    // on macOS, one while Control is down (Control+drag, Control+click) a Control tap.
    const onPress = () => {
      altTapRef.current = false;
      ctrlTapRef.current = false;
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("blur", onPress);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("blur", onPress);
    };
  }, [selectTool, undo, redo, zoomExtents, eraseSelection, selectAll, afterPointer, save, openDialog, importDialog, makeGroup, explode]);

  // Lane 24 (issue #13): the unit chip opens a picker (it used to cycle), the status line
  // names the units on an empty document, and Edit > Units lists the same choices.
  const chooseUnits = useCallback((next: UnitSystem) => {
    setUnits(next);
    saveUnits(next);
    live.current.units = next;
    setVcb(defaultValue(toolIdRef.current, next));
  }, []);
  const [unitPickerOpen, setUnitPickerOpen] = useState(0);

  const st = scene?.state;
  // #115: the question a start-up file waits for, over the model area.
  const startupNotice = noticeMessage(startupWaiting, message, offerMessage);
  // #107: the view's menu closes when what it was opened on changes under it.
  useEffect(() => {
    if (viewMenu && (viewMenu.on.scene !== scene || viewMenu.on.selection !== selection.map(entityKey).join(" ") || viewMenu.on.tool !== toolId)) setViewMenu(null);
  }, [viewMenu, scene, selection, toolId]);
  const hud: { text: string; tone?: "ok" | "err" }[] = [];
  if (kernelState === "ready" && st) {
    const s = st.stats;
    hud.push(
      s.objects > 0
        ? {
            text: `${s.objects} solid${s.objects === 1 ? "" : "s"} · ${s.faces} faces · genus ${s.genus} · ${formatVolume(s.volume_m3, units)} · ${s.watertight ? "watertight" : "open"}`,
            tone: s.watertight ? "ok" : "err",
          }
        : { text: `Sketch: ${s.regions} region${s.regions === 1 ? "" : "s"} · draw with Rect (R)` },
    );
    if (st.meshes?.length) hud.push({ text: `${plural(st.meshes.length, "mesh")} not solid (imported)`, tone: "err" });
    if (selection.length) hud.push({ text: `Selection: ${selection.length}` });
    else if (target && toolId === "pushpull") hud.push({ text: `Selected: ${describeTarget(target)}` });
  } else if (kernelState === "loading") {
    hud.push({ text: "Kernel loading…" });
  } else {
    hud.push({ text: kernelNote ?? `Kernel error: ${message?.text ?? "unavailable"}`, tone: "err" });
  }
  hud.push({ text: `Units: ${u.label}` });
  hud.push({ text: `Edit: ${contextTrail(graphOf(st))} · undo ${st?.undo_depth ?? 0} · redo ${st?.redo_depth ?? 0}` });

  // Lane 16b: the view mesh's lookups (meshIndex) are built in idle time after each edit, so
  // the first selection of a large model finds them ready instead of building them then.
  useEffect(() => {
    const m = scene?.mesh;
    if (!m) return;
    const w = window as Window & { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(() => meshIndex(m), { timeout: 5000 });
      return () => w.cancelIdleCallback?.(id);
    }
    const t = window.setTimeout(() => meshIndex(m), 250);
    return () => window.clearTimeout(t);
  }, [scene]);

  // Push targets show as a selection while the Push tool is active.
  const highlightEntities = useMemo<Entity[]>(() => {
    if (selection.length || toolId !== "pushpull" || !target) return selection;
    return [target.kind === "face" ? { kind: "face", object: target.object, face: target.face } : { kind: "region", sketch: target.sketch, region: target.region }];
  }, [selection, toolId, target]);
  // A part hovered in a nesting diagram lights up in the model.
  // The selection's highlight is worked out when the selection or the model changes; the
  // pointer moving only adds what is under it (lane 16).
  const selectedHighlight = useMemo(() => selectionHighlight(highlightEntities, scene?.mesh ?? null, scene?.state.graph ?? null), [highlightEntities, scene]);
  const highlight = useMemo(() => withHover(selectedHighlight, highlightEntities, nestHover ?? hover, scene?.mesh ?? null, scene?.state.graph ?? null), [selectedHighlight, highlightEntities, nestHover, hover, scene]);
  // Lane 43 (#7): the selection's highlight as the view last got it, with the mesh it names.
  const litRef = useRef<{ h: typeof selectedHighlight; mesh: MeshData | null } | null>(null);
  useEffect(() => {
    litRef.current = { h: selectedHighlight, mesh: scene?.mesh ?? null };
  }, [selectedHighlight, scene]);
  // Lane 43 (#7): a read-only hook for tests: what is selected (each entity, its kind and ids)
  // and what the view lights as selected (the regions, faces and imported meshes by id, and
  // how many edge segments and points). With the Push/Pull tool and nothing selected, the lit
  // part is its target. A copy each call: changing it changes nothing in the page.
  useEffect(() => {
    const w = window as unknown as { __sawhorse?: Record<string, unknown> };
    w.__sawhorse = {
      ...(w.__sawhorse ?? {}),
      selected: () => {
        const lit = litRef.current;
        const parts = lit?.mesh?.parts ?? [];
        const seen = new Set<string>();
        const regions: [number, number][] = [];
        const faces: [number, number][] = [];
        const meshes: number[] = [];
        for (const i of lit?.h.selectedParts ?? []) {
          const p = parts[i];
          if (!p || seen.has(`${p.kind}:${p.owner}:${p.index}`)) continue;
          seen.add(`${p.kind}:${p.owner}:${p.index}`);
          if (p.kind === "region") regions.push([p.owner, p.index]);
          else if (p.kind === "face") faces.push([p.owner, p.index]);
          else if (!meshes.includes(p.owner)) meshes.push(p.owner);
        }
        const out = { entities: live.current.selection, lit: { regions, faces, meshes, edges: lit?.h.selectedEdges.length ?? 0, points: lit?.h.selectedPoints.length ?? 0 } };
        return JSON.parse(JSON.stringify(out)) as typeof out;
      },
    };
  }, []);

  // Guides and dimensions draw under the tool's own overlay.
  const annotations = useMemo(() => annotationView(st ?? null, fmt, selection), [st, fmt, selection]);
  // The open group or component: a dashed box around what is in it (SketchUp-like).
  const contextBox = useMemo(() => contextBoxOverlay(st ?? null), [st]);
  // Grain arrows on every drawn piece while the Cut list pane is open.
  const grain = useMemo(() => (cutOpen ? grainOverlay(cutList) : []), [cutOpen, cutList]);
  const overlay = useMemo(() => [...contextBox, ...grain, ...annotations.overlay, ...toolView.overlay], [contextBox, grain, annotations, toolView.overlay]);
  const labels = useMemo(() => [...annotations.labels, ...toolView.labels], [annotations, toolView.labels]);

  /** Switch one of the style's section settings (one undo step). */
  const setSectionStyle = useCallback(
    (next: Partial<FullStyle>) => {
      const s = fullStyle(live.current.scene?.state.style);
      const style = compactStyle({ ...s, preset: null, ...next });
      const what =
        next.section_planes !== undefined
          ? `Section planes ${next.section_planes ? "shown" : "hidden"}`
          : next.section_cuts !== undefined
            ? `Section cuts ${next.section_cuts ? "on" : "off"}`
            : `Section fill ${next.section_fill ? "on" : "off"}`;
      void apply({ op: "set_style", style }, () => `${what}.`);
    },
    [apply],
  );

  /** Lane 21 (issue #4): show or hide the ground grid (View > Grid, the Styles pane). It is
   * the style's `grid`, so it saves with the document and with each scene; one undo step.
   * The preset stays: the grid is a view switch, not part of a look. */
  const setGrid = useCallback(
    (on: boolean) => {
      const s = fullStyle(live.current.scene?.state.style);
      if (s.grid === on) return;
      void apply({ op: "set_style", style: compactStyle({ ...s, grid: on }) }, () => `Grid ${on ? "shown" : "hidden"}.`);
    },
    [apply],
  );

  // What the selection stands for, once per selection (the menus asked six times a draw).
  const selItems = useMemo(() => itemsOf(selection), [selection]);
  const menus = useMemo<Record<string, MenuItem[]>>(
    () => ({
      File: [
        { label: "New", onSelect: () => void newDocument() },
        { label: "Open…", keys: "Ctrl+O", onSelect: () => void openDialog() },
        // Next to Open, where #44 looked for it (and where macOS and Windows apps keep it).
        { label: "Close", title: "Close this model and start an empty one (asks first if there are unsaved changes)", onSelect: () => void newDocument("close") },
        { label: "Save", keys: "Ctrl+S", onSelect: () => void save(false) },
        { label: "Save As…", keys: "Ctrl+Shift+S", onSelect: () => void save(true) },
        "-",
        { label: "Import…", keys: "Ctrl+I", title: "SketchUp, STL, 3MF, glTF, OBJ, DXF or SVG, as one undo step", onSelect: () => void importDialog() },
        {
          label: "Import units",
          items: IMPORT_UNITS.map((x) => ({
            label: `${x.label} (STL, OBJ, unitless DXF)`,
            checked: importUnits === x.id,
            onSelect: () => {
              setImportUnits(x.id);
              try {
                localStorage.setItem(IMPORT_UNITS_KEY, x.id);
              } catch {
                /* per-viewer convenience only */
              }
            },
          })),
        },
        {
          label: "Export",
          items: [
            ...EXPORTS.map((c) => ({ label: c.label, title: c.hint, onSelect: () => void exportAs(c) })),
            "-" as const,
            { label: "Section slice (SVG)…", disabled: !st?.graph?.sections?.length, title: "The selected (or active) section plane's cut, filled, 1:1 in millimetres", onSelect: () => void exportSection(null, "svg-section") },
            { label: "Section slice (DXF)…", disabled: !st?.graph?.sections?.length, title: "The selected (or active) section plane's cut as closed polylines, 1:1 in millimetres", onSelect: () => void exportSection(null, "dxf-section") },
            "-" as const,
            { label: "Sheets (PDF)…", disabled: !scene?.sheets?.length, title: "Every drawing sheet, a page each, vector, at its paper size", onSelect: () => exportSheets("pdf-all") },
            "-" as const,
            { label: "Build plans (PDF)…", title: "An install plan, a page per wall, and an assembly sheet per cabinet, in the job's folder under Plans", onSelect: () => void exportPlans() },
            { label: "Review file (.zip)…", title: "The room, every cabinet and the fit check as one file for a reviewer, with a checker script", onSelect: () => void exportReview() },
          ],
        },
        { label: "Print Sheets…", disabled: !scene?.sheets?.length, title: "Every drawing sheet through the system print dialog, at 100%", onSelect: () => exportSheets("print-all") },
        // The desktop app only, last after a separator: a page cannot close its browser tab.
        // The same path as the window's X: the shell raises a close request and asks over
        // unsaved changes.
        ...(closeShell
          ? [
              "-" as const,
              {
                label: quitLabel(),
                title: "Close Sawpeoko (asks first if there are unsaved changes)",
                onSelect: () => void closeShell.say("exit").catch((e) => setMessage({ text: `Could not close the window: ${e instanceof Error ? e.message : String(e)}`, error: true })),
              },
            ]
          : []),
      ],
      Edit: [
        { label: `Undo${stepName(st?.undo_depth, st?.stats.hash) ? ` ${stepName(st?.undo_depth, st?.stats.hash)}` : ""}`, keys: "Ctrl+Z", disabled: !st?.can_undo, onSelect: () => void undo() },
        { label: "Redo", keys: "Ctrl+Y", disabled: !st?.can_redo, onSelect: () => void redo() },
        "-",
        { label: "Select All", keys: "Ctrl+A", onSelect: selectAll },
        ...(selection.length === 1 && selection[0].kind === "section"
          ? (() => {
              const id = (selection[0] as { section: number }).section;
              const sec = sectionById(st?.graph, id);
              return [
                "-" as const,
                { label: sec?.active ? "Deactivate Cut" : "Activate Cut", onSelect: () => void sectionAction(sec?.active ? "deactivate" : "activate", [id]) },
                { label: "Reverse Section Plane", onSelect: () => void sectionAction("reverse", [id]) },
                { label: "Create Group from Slice", onSelect: () => void sectionAction("slice", [id]) },
                "-" as const,
              ];
            })()
          : []),
        { label: "Select None", keys: "Esc", onSelect: () => setSelection([]) },
        { label: "Delete", keys: "Delete", disabled: !selection.length, onSelect: eraseSelection },
        { label: "Delete Guides", disabled: !st?.guides?.length, onSelect: () => void apply({ op: "delete_guides" }, () => "Guides deleted.") },
        "-",
        { label: "Make Group", keys: "Ctrl+G", disabled: !selItems.length, onSelect: () => void makeGroup(selItems) },
        { label: "Make Component…", disabled: !selItems.length, onSelect: () => makeComponent(selItems) },
        {
          label: "Make Unique",
          disabled: !(selection.length === 1 && selection[0].kind === "node" && (st?.graph?.nodes.find((n) => n.id === (selection[0] as { node: number }).node)?.kind ?? "") === "instance"),
          onSelect: () => selection[0]?.kind === "node" && void apply({ op: "make_unique", node: selection[0].node }, () => "Made unique: this copy has its own definition now."),
        },
        { label: "Explode", keys: "Ctrl+Shift+G", disabled: !selection.some((x) => x.kind === "node"), onSelect: () => void explode(selection.flatMap((x) => (x.kind === "node" ? [x.node] : []))) },
        {
          label: "Explode Curve",
          title: "The selected circles, arcs, polygons and curves become plain edges, each segment its own again; one undo step",
          disabled: !selection.some((x) => x.kind === "curve"),
          onSelect: explodeCurves,
        },
        {
          label: "Clear Paint",
          title: "Take the paint off what the selection holds, so the group's (or the solid's container's) paint shows; one undo step",
          disabled: !selItems.length,
          onSelect: () =>
            void apply({ op: "clear_paint", items: selItems }, (r) =>
              r.outcome.kind === "paint_cleared" ? `Paint cleared from ${plural(r.outcome.cleared_faces, "face")} and ${plural(r.outcome.cleared_items, "item")}: what holds them shows now.` : "Paint cleared.",
            ),
        },
        { label: "Hide", disabled: !selItems.length, onSelect: () => void applyFromOutside({ op: "set_hidden", items: selItems, hidden: true }, () => `Hid ${plural(selItems.length, "item")} (the Outliner's eye shows them again).`) },
        { label: "Lock", disabled: !selItems.length, onSelect: () => void apply({ op: "set_locked", items: selItems, locked: true }, () => `Locked ${plural(selItems.length, "item")}.`) },
        {
          // #107: what a double-click on a group or component does, so the view's right-click
          // menu holds only menu bar commands. Disabled on a locked one, as the Outliner's Edit
          // inside is.
          label: "Edit Group / Component",
          disabled: !(selection.length === 1 && selection[0].kind === "node" && st?.graph?.nodes.find((n) => n.id === (selection[0] as { node: number }).node)?.locked === false),
          onSelect: () => selection[0]?.kind === "node" && host.enterGroup(selection[0].node),
        },
        {
          label: "Close Group / Component",
          keys: "Esc",
          disabled: (st?.graph?.context ?? null) === null,
          // #111: closing takes what was selected inside out of the selection.
          onSelect: () => void applyFromOutside({ op: "leave_context" }, (r) => `Closed it. Editing ${contextTrail(r.scene.state.graph)}.`),
        },
        {
          label: "Delete Imported Meshes",
          title: "Imported geometry that is not a solid",
          disabled: !st?.meshes?.length,
          onSelect: () => {
            const ops: KernelOp[] = (st?.meshes ?? []).map((m) => ({ op: "delete_mesh", mesh: m.id }));
            void apply(ops.length === 1 ? ops[0] : { op: "batch", ops }, () => `Deleted ${plural(ops.length, "imported mesh")}.`);
          },
        },
        "-",
        // Lane 64 (#94): the front piece of set-aside work that can be restored.
        {
          label: "Restore Unsaved Work",
          disabled: !offers.some((o) => o.state === "ok"),
          onSelect: () => {
            const a = offersRef.current.find((o) => o.state === "ok");
            if (a) restore(a);
          },
        },
        "-",
        {
          label: "Units",
          items: [
            ...UNIT_CHOICES.map((id) => ({
              label: unitInfo(id).name.replace(/^./, (c) => c.toUpperCase()),
              checked: units === id,
              title: `Lengths are typed and shown in ${unitInfo(id).name}`,
              onSelect: () => chooseUnits(id),
            })),
            "-" as const,
            { label: "Choose…", title: "The unit picker beside the Value Control Box", onSelect: () => setUnitPickerOpen((n) => n + 1) },
          ],
        },
        { label: "Settings…", title: "The render service (renders are off until one is set and answering)", onSelect: () => setSettingsOpen(true) },
      ],
      View: [
        // Lane 12: the model or its drawing sheets.
        { label: "Model", checked: mode === "model", onSelect: () => setMode("model") },
        { label: "Sheets", checked: mode === "sheets", title: "Drawing sheets: scaled views of the model on paper", onSelect: () => setMode("sheets") },
        "-",
        { label: "Zoom Extents", keys: "Shift+Z", onSelect: zoomExtents },
        "-",
        { label: "Perspective", checked: projection === "perspective", onSelect: () => setProjection((p) => (p === "perspective" ? "parallel" : "perspective")) },
        { label: "Grid", checked: gridShown(st?.style), title: "Show or hide the ground grid (saved with the document and with each scene)", onSelect: () => setGrid(!gridShown(st?.style)) },
        "-",
        ...VIEWS.map((v) => ({ label: `${v.label} view`, onSelect: () => setView(v.id) })),
        "-",
        // Lane 30 (#36): the left button orbits or pans, for a trackpad without a middle button.
        { label: "Orbit", keys: "O", checked: toolId === "orbit", title: "Drag with the left button to orbit (Alt+drag orbits in most tools)", onSelect: () => selectTool("orbit") },
        { label: "Pan", keys: "H", checked: toolId === "pan", title: "Drag with the left button to pan", onSelect: () => selectTool("pan") },
        "-",
        { label: "Add Scene", title: "Save this view (camera, hidden tags, open group) as a scene tab", onSelect: addScene },
        "-",
        // Lane 12: the style's section switches, here as in SketchUp's View menu.
        { label: "Section Planes", checked: fullStyle(st?.style).section_planes, onSelect: () => setSectionStyle({ section_planes: !fullStyle(st?.style).section_planes }) },
        { label: "Section Cuts", checked: fullStyle(st?.style).section_cuts, onSelect: () => setSectionStyle({ section_cuts: !fullStyle(st?.style).section_cuts }) },
        { label: "Section Fill", checked: fullStyle(st?.style).section_fill, disabled: !fullStyle(st?.style).section_cuts, onSelect: () => setSectionStyle({ section_fill: !fullStyle(st?.style).section_fill }) },
        ...(st?.scenes?.length
          ? [
              "-" as const,
              ...st.scenes.map((sc) => ({
                label: `Scene: ${sc.name}`,
                checked: activeScene === sc.name,
                onSelect: () => goScene(sc.name),
              })),
            ]
          : []),
      ],
      Plugins: plugins.menu,
      Tools: [{ label: "Section Plane", title: "Cut the model with a plane (no default key)", checked: toolId === "section", onSelect: () => selectTool("section") }],
      // The owner's shop tools in one place; each calls what the same entry elsewhere calls.
      Shop: [
        { label: "Project setup…", title: "Your machine, sheets and bits", onSelect: () => setProjectOpen(true) },
        { label: "Stock…", title: "The sheets and boards parts are cut from", onSelect: () => setStockOpen(true) },
        { label: "CNC setup…", title: "The CNC's bits, feeds and depths", onSelect: () => setCncSetupOpen(true) },
        { label: "Finishes…", title: "Cabinet color, countertop and pulls, with prices", onSelect: () => void openFinishes() },
        "-",
        { label: "Build plans (PDF)…", title: "An install plan, a page per wall, and an assembly sheet per cabinet, in the job's folder under Plans", onSelect: () => void exportPlans() },
        { label: "Review file (.zip)…", title: "The room, every cabinet and the fit check as one file for a reviewer, with a checker script", onSelect: () => void exportReview() },
      ],
      // Lane 67 (#97): the way to the guide, the changelog and the source, in every build; the
      // desktop app opens them in the system's browser (src/lib/help.ts).
      Help: helpLinks(isTauri()).map((h) =>
        h === "-" ? h : { label: h.label, title: h.title, onSelect: () => openLink(h.url, (text) => setMessage({ text, error: true })) },
      ),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [st?.can_undo, st?.can_redo, st?.guides?.length, st?.meshes, st?.scenes, st?.graph, st?.style, toolId, apply, applyFromOutside, undo, redo, zoomExtents, projection, setView, selectAll, eraseSelection, selection, selItems, offers, restore, newDocument, openDialog, save, importDialog, importUnits, exportAs, exportSection, sectionAction, makeGroup, makeComponent, explode, explodeCurves, addScene, goScene, activeScene, plugins.menu, mode, setMode, scene?.sheets, exportSheets, setGrid, units, chooseUnits, closeShell, setMessage, exportPlans, exportReview, openFinishes, host],
  );

  const valueLabel = active?.valueLabel() ?? null;

  // Render credits (lane 8): the chip and the Render pane share one connection and balance.
  // Lane 15: both appear only when a render service is set (Settings) and answers.
  const gate = useRenderGate();
  const renderOn = gate.status === "ready";
  const credits = useCredits(undefined, { baseUrl: gate.url, enabled: renderOn });
  const [renderFocus, setRenderFocus] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const capture = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine) throw new NothingToRenderError("The 3D view is not available (WebGL2 is off in this browser), so there is nothing to render from.");
    return renderPasses(engine.captureSource());
  }, []);
  const cs = credits.state;
  const chipTitle =
    cs.connection === "connected"
      ? `Render credits on this device (${cs.balance?.devices ?? 1} of ${cs.balance?.max_devices ?? 2} devices). ${cs.storage ? storageNote(cs.storage) : ""}`
      : cs.connection === "unlinked"
        ? "These credits were moved to another device with a claim code."
        : (cs.problem ?? "Render service not connected.");

  return (
    <div
      className={`app${dragging ? " dropping" : ""}${mode === "sheets" ? " sheets-mode" : ""}`}
      id="app"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        if (!dragging) setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setDragging(false);
        void takeBrowserFiles([...e.dataTransfer.files]);
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        hidden
        data-testid="file-input"
        accept={ALL_EXTENSIONS.join(",")}
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = "";
          void takeBrowserFiles(files);
        }}
      />
      {dragging ? <div className="drop-hint">Drop a .shz to open it, or a SketchUp, STL, 3MF, glTF, OBJ, DXF or SVG file to import it</div> : null}
      {isWebDemo() ? <DemoBanner /> : null}
      {report ? <Deferred what="The import report" fail={(text) => { setReport(null); setMessage({ text, error: true }); }}><ImportReport report={report} onClose={() => setReport(null)} /></Deferred> : null}
      {nameRequest ? <NameDialog req={nameRequest} onClose={() => setNameRequest(null)} /> : null}
      {problemRequest ? <Deferred what="The problem dialog" fail={(text) => { setProblemRequest(null); setMessage({ text, error: true }); }}><NestProblemDialog req={problemRequest} onClose={() => setProblemRequest(null)} /></Deferred> : null}
      {unsavedPrompt ? <UnsavedDialog prompt={unsavedPrompt} /> : null}
      {settingsOpen ? <Deferred what="Settings" fail={(text) => { setSettingsOpen(false); setMessage({ text, error: true }); }}><SettingsDialog url={gate.url} status={gate.status} onUrl={gate.setUrl} onRecheck={gate.recheck} onClose={() => setSettingsOpen(false)} /></Deferred> : null}
      {plugins.dialogs}
      <CutListReport list={printing ? cutList : null} title={cutTitle} />
      {cncSetupOpen ? (
        <Deferred what="CNC setup" fail={(text) => { setCncSetupOpen(false); setMessage({ text, error: true }); }}>
          <CncSetupDialog units={units} tab={cncTab} onClose={() => { setCncSetupOpen(false); setCncTab(undefined); }} stocks={nesting ? [...new Set(nesting.pieces.filter((p) => !p.saw).map((p) => p.stock))] : []} />
        </Deferred>
      ) : null}
      {finishesOpen ? (
        <Deferred what="Finishes" fail={(text) => { setFinishesOpen(false); setMessage({ text, error: true }); }}>
          <FinishesDialog value={finishes} pulls={pullsNeeded} onChange={changeFinishes} onModel={colorModel} onLink={(url) => openLink(url, (text) => setMessage({ text, error: true }))} onClose={() => setFinishesOpen(false)} />
        </Deferred>
      ) : null}
      {projectOpen ? (
        <Deferred what="Project setup" fail={(text) => { setProjectOpen(false); setMessage({ text, error: true }); }}>
          <ProjectSetupDialog
            units={units}
            rounding={nestUnits}
            nesting={nesting}
            tools={withProjectBits(loadShop().tools)}
            initial={loadSetup() ?? shopSetup()}
            onApply={applyProject}
            onClose={() => setProjectOpen(false)}
          />
        </Deferred>
      ) : null}
      {stockOpen && nesting ? (
        <Deferred what="Stock" fail={(text) => { setStockOpen(false); setMessage({ text, error: true }); }}>
          <StockDialog
            library={nesting.library}
            materials={nestMaterials}
            rounding={nestUnits}
            units={units}
            onDefine={defineStock}
            onDelete={deleteStock}
            onDefault={setMaterialStock}
            onReset={resetStock}
            onSheetSize={(sheetSize) => void patchNestSettings({ sheetSize })}
            onSheetSet={(size) => {
              let added: string[] = [];
              let kept: string[] = [];
              let set = size;
              void applyFromStock(
                (lib) => {
                  // In a metric document the sheets are metric (1220 x 1220 at 18, 12 and 6 mm).
                  const made = sheetSetOps(lib, size.width, size.length, units === "mm" || units === "cm" || units === "m");
                  added = made.added;
                  set = made.size;
                  kept = ownStockMaterials(lib, made.size);
                  return made.op;
                },
                () =>
                  `${added.length ? `Added ${added.join(", ")}; ` : "The sheets were already in the library; "}sheet goods nest on ${lenU(Math.min(set.width, set.length), nestUnits)} x ${lenU(Math.max(set.width, set.length), nestUnits)}.${
                    kept.length ? ` ${kept.join(", ")} ${kept.length === 1 ? "keeps its" : "keep their"} own stock, which is another size: change ${kept.length === 1 ? "it" : "them"} under Stock for each material to nest ${kept.length === 1 ? "it" : "them"} on these sheets.` : ""
                  }`,
              );
            }}
            onClose={() => setStockOpen(false)}
          />
        </Deferred>
      ) : null}
      <TopBar
        view={camView}
        onView={setView}
        credits={cs.connection === "connected" ? cs.credits : null}
        showCredits={renderOn}
        creditsState={cs.connection}
        creditsTitle={chipTitle}
        onCredits={() => setRenderFocus((n) => n + 1)}
        menus={menus}
        setup={savedSetup}
        metric={units === "mm" || units === "cm" || units === "m"}
        onSetup={() => setProjectOpen(true)}
      />
      <ToolRail active={toolId} onSelect={selectTool} plugins={plugins.toolDefs} />
      <SceneTabs
        scenes={st?.scenes ?? []}
        active={activeScene}
        onGo={goScene}
        onAdd={addScene}
        onUpdate={updateScene}
        onRename={renameScene}
        onDelete={deleteScene}
        lead={<ModeSwitch mode={mode} onMode={setMode} sheets={scene?.sheets?.length ?? 0} />}
      />
      {mode === "sheets" ? (
        // The sheets workspace is downloaded the first time it opens. Until then its places are
        // kept (the same tab bar, tool rail, side panel and sheet area), so nothing moves when it arrives.
        <Deferred
          what="The drawing sheets"
          fail={(text) => {
            setMode("model");
            setMessage({ text, error: true });
          }}
          fallback={
            <>
              <nav className="scenes sheet-tabs" aria-label="Sheets">
                <ModeSwitch mode={mode} onMode={setMode} sheets={scene?.sheets?.length ?? 0} />
              </nav>
              <aside className="rail sheet-rail" aria-label="Sheet tools" />
              <aside className="side sheet-side" aria-label="Sheet panels" aria-busy="true" />
              <section className="vp sheet-area" aria-label="Sheet" aria-busy="true">
                <div className="sheet-empty">
                  <p>Loading the drawing sheets…</p>
                </div>
              </section>
            </>
          }
        >
          <SheetsWorkspace
            lead={<ModeSwitch mode={mode} onMode={setMode} sheets={scene?.sheets?.length ?? 0} />}
            sheets={scene?.sheets ?? []}
            scenes={st?.scenes ?? []}
            stateKey={`${st?.stats.hash ?? ""}:${kernelState}`}
            kernel={() => kernelRef.current}
            apply={apply}
            message={(text, error = false) => setMessage({ text, error })}
            href={sheetHref}
            texturePaths={(st?.textures ?? []).map((t) => t.path)}
            camera={sheetCamera}
            metric={units === "mm" || units === "cm" || units === "m"}
            docName={docName ? stem(docName) : "Untitled"}
          />
        </Deferred>
      ) : null}
      <Viewport
        mesh={scene?.mesh ?? null}
        units={units}
        view={view}
        viewSeq={viewSeq}
        projection={projection}
        fitSeq={fitSeq}
        hud={hud}
        kernel={kernelState}
        info={st ? { hash: st.stats.hash, watertight: st.stats.watertight, objects: st.stats.objects, canUndo: st.can_undo, canRedo: st.can_redo, volume: st.stats.volume_m3 } : undefined}
        highlight={highlight}
        overlay={overlay}
        marker={toolView.marker}
        labels={labels}
        box={toolView.box}
        cursor={toolView.cursor}
        busy={busy !== null}
        selectionCount={selection.length}
        hoverKind={hover?.kind}
        onPointer={onPointer}
        onCamera={(v, p) => {
          setCamView(v);
          setProjection(p);
        }}
        onEngine={(e) => {
          engineRef.current = e;
          // Lane 30: the Orbit and Pan tools, and Alt+drag where the tool gives Alt no meaning.
          e?.setLeftButton((mods) => leftButtonNav(activeRef.current, mods));
          // #107: a right-click (no pan) opens the view's menu, once the clicks already on
          // their way to the tool have landed, so a tool they made busy ignores it.
          e?.setContextClick((x, y, ev) => {
            const presses = pressesRef.current;
            void afterPointer(() => void onContextClickRef.current(x, y, ev, presses));
          });
          setEngineObj(e);
        }}
      />
      {/* #115: over the model area (or the sheet area, in Sheets mode, which hides the 3D view). */}
      {startupNotice ? (
        <div className="startup-layer">
          <StartupNotice message={startupNotice} />
        </div>
      ) : null}
      {viewMenu ? <ViewMenu x={viewMenu.x} y={viewMenu.y} items={viewMenuItems(viewMenu.target, menus, (st?.graph?.context ?? null) !== null, viewMenu.plugins)} onClose={closeViewMenu} view={viewCanvas} /> : null}
      <SidePanel
        credits={credits}
        renderOn={renderOn}
        capture={capture}
        focusRender={renderFocus}
        focusTags={focusTags}
        onPane={setPane}
        plugins={plugins.pane}
        focusPlugins={focusPlugins}
        cutlist={{
          list: cutList,
          problem: cutProblem ?? (kernelState === "missing" || kernelState === "error" ? "The cut list is worked out by the kernel, which is not loaded." : null),
          rounding: cutPick,
          follows: followRounding(units),
          onRounding: setRounding,
          pinned: cutPinned,
          onPin: pinRounding,
          visibleOnly: cutVisibleOnly,
          onVisibleOnly: setCutVisibleOnly,
          byAssembly: cutByAssembly,
          onByAssembly: setCutByAssembly,
          ownerOf: ownerOfItem,
          ownerKeyOf: ownerKeyOfItem,
          pieceSelected,
          selected: cutSelected,
          onSelectRows: selectCutRows,
          onGrain: setGrain,
          onStock: setStock,
          onInclude: setInclude,
          onGroupLoose: groupLoose,
          onOpenPlace: openLoosePlace,
          onCsv: () => void saveCut(csvBytes, "cut list.csv", CSV_TYPE, "the cut list as a spreadsheet"),
          onPdf: () => void saveCut((l) => reportPdf(l, cutTitle), "cut list.pdf", PDF_TYPE, "the cut list report"),
          onPrint: printCut,
          onLabels: () => void saveCut((l) => labelsPdf(l, cutTitle), "labels.pdf", PDF_TYPE, `${plural(cutList?.rows.length ?? 0, "label")} on Avery 5160-size sheets`),
          nestOpen,
          onNest: toggleNest,
          // #56: the glue-up notes only from a nesting of the model as it is now and of the
          // same parts as the list.
          nested: nestShown && !nestProblem && nestScene === scene && nesting?.visible_only === cutList?.visible_only ? nesting : null,
          nesting: nestShown ? (
            <NestingSection
              nesting={nesting}
              problem={nestProblem ?? (kernelState === "missing" || kernelState === "error" ? "Nesting is worked out by the kernel, which is not loaded." : null)}
              busy={nestBusy}
              rounding={nestUnits}
              units={units}
              stored={scene?.state.nest_settings ?? null}
              onSettings={(s, patch) => (patch ? void patchNestSettings(patch) : setNestSettings(s))}
              onStock={() => setStockOpen(true)}
              onCncSetup={() => setCncSetupOpen(true)}
              onProjectSetup={() => setProjectOpen(true)}
              onPlans={() => void exportPlans()}
              bit={shopBit}
              onRenest={() => void renest()}
              onHover={hoverPlacement}
              onSelect={selectPlacement}
              onGrain={grainPlacement}
              onSvg={(piece) => void saveNestSvg(piece)}
              onDxf={(f) => guardNest("the DXF", "dxf", (n, m) => void saveNestDxf(f, n, m?.cuts ?? null, profileBit(m?.shop)))}
              onCnc={() => guardNest("the CNC files", "cnc", (n, m) => void saveNestCnc(n, m ?? { cuts: null, saw: null, shop: loadShop() }))}
              onC2d={() => guardNest("the Carbide Create files", "cnc", (n, m) => void saveNestC2d(n, m ?? { cuts: null, saw: null, shop: loadShop() }))}
              onPdf={() => guardNest("the PDF", "plain", (n) => void saveNestPdf(n))}
              lit={nestLit}
              onOverflow={(on) => void setOverflow(on)}
              handWork={sawWork}
              handWorkNote={sawWorkNote}
              blocked={nestExportBlock}
              jobSheetOf={jobSheetOf}
              sheetTimeOf={sheetTimeOf}
            />
          ) : null,
          shopOpen,
          onShop: toggleShop,
          shopping: shopShown ? (
            <ShoppingSection
              list={cutList}
              nesting={nesting}
              busy={nestBusy}
              problem={nestProblem ?? (kernelState === "missing" || kernelState === "error" ? "The sheets and boards come from the nesting, which the kernel works out; it is not loaded." : null)}
              stale={!!nesting && !!shopCsvBlock}
              csvBlocked={shopCsvBlock}
              prefs={shopPrefs}
              onPrefs={setShopPrefs}
              onCsv={() => void saveShopCsv()}
              locale={LOCALE}
            />
          ) : null,
        }}
        focusMaterials={focusMaterials}
        materials={{
          state: st ?? null,
          library,
          swatch: swatchFor,
          active: activeMat,
          onActive: (a) => {
            setActiveMat(a);
            if (a) {
              selectTool("paint");
              setMessage({ text: `Paint with ${a.name}: click a face. Alt+click picks a material up.`, error: false });
            }
          },
          onDefine: (def) => void apply({ op: "define_material", ...def }, () => `Material ${quoted(def.name)} changed.`),
          onRename: (name, to) =>
            void apply({ op: "rename_material", name, to }, () => `Material ${quoted(name)} renamed to ${quoted(to)}.`).then((r) => {
              if (r && activeMatRef.current?.name === name) setActiveMat({ from: "model", name: to });
            }),
          onDelete: (name) =>
            void apply({ op: "delete_material", name }, () => `Material ${quoted(name)} deleted: what was painted with it shows what is around it now.`).then((r) => {
              if (r && activeMatRef.current?.name === name) setActiveMat(null);
            }),
          onImport: (file) => void importImage(file),
          onPosition: positionSelected,
          units,
        }}
        styles={{
          style: st?.style ?? null,
          shadows: st?.shadows ?? null,
          onStyle: (style) => void apply({ op: "set_style", style }, () => `Style: ${style?.preset ?? "custom"}.`),
          onShadows: (shadows) => void apply({ op: "set_shadows", shadows }, () => (shadows.on ? "Shadows on." : "Shadows off.")),
          onPreviewShadows: setShadowPreview,
          onGrid: setGrid,
          softenTarget: softenTargetOf(selection),
          onSoften: (angle, soft, smooth) => {
            const t = softenTargetOf(live.current.selection);
            if (!t) return;
            void apply({ op: "soften_edges", objects: t.objects, angle, soft, smooth }, (r) => {
              const n = r.outcome.kind === "edges_set" ? r.outcome.changed : 0;
              const what = soft && smooth ? "softened and smoothed" : soft ? "softened" : smooth ? "smoothed" : "made hard";
              return `${t.label}: ${n} edge${n === 1 ? "" : "s"} changed (faces turning by at most ${angle}° ${what}, the rest hard).`;
            });
          },
        }}
        outliner={{ state: st ?? null, selection, onSelect: outlinerSelect, onAction: outlinerAction, onRename: outlinerRename, start: { setup: savedSetup, metric: units === "mm" || units === "cm" || units === "m", onProjectSetup: () => setProjectOpen(true), onPlans: () => void exportPlans(), onReview: () => void exportReview() }, onMove: outlinerMove }}
        tags={{
          state: st ?? null,
          canTag: selItems.length > 0,
          onCreate: () => void createTag(),
          onVisible: (tag, visible) => void applyFromOutside({ op: "set_tag_visible", tag, visible }, () => `Tag ${quoted(tag)} ${visible ? "shown" : "hidden"}.`),
          onColor: (tag, color) => void apply({ op: "set_tag_color", tag, color: hexToRgb(color) }),
          onRename: (tag, name) => {
            const created = createdTagRef.current === tag;
            createdTagRef.current = null;
            void apply({ op: "rename_tag", tag, name }, () => (created ? `Tag ${quoted(name)} created.` : `Tag ${quoted(tag)} renamed to ${quoted(name)}.`));
          },
          onDelete: (tag) => void apply({ op: "delete_tag", tag }, () => `Tag ${quoted(tag)} deleted: what was on it is untagged now.`),
          onAssign: (tag) => {
            const items = itemsOf(live.current.selection);
            // #111: a hidden tag hides what is put on it.
            void applyFromOutside({ op: "tag_items", items, tag }, () => `${plural(items.length, "item")} on ${tag ? `tag ${quoted(tag)}` : "Untagged"}.`);
          },
          editing: editingTag,
          onEdited: () => {
            setEditingTag(null);
            // Naming a new tag reads "created" only straight after New tag (onRename runs right
            // after this, synchronously); later renames read "renamed".
            setTimeout(() => (createdTagRef.current = null), 0);
          },
        }}
      />
      <ValueBar
        ref={vcbRef}
        tool={valueLabel ? { ...tool, vcb: valueLabel } : tool}
        value={vcb}
        onChange={(v) => {
          live.current.vcbEditing = true;
          setVcb(v);
        }}
        onCommit={commit}
        onCancel={() => {
          live.current.vcbEditing = false;
          setVcb(defaultValue(toolId, units));
          setMessage(null);
          activeRef.current?.cancel();
          vcbRef.current?.blur();
        }}
        units={units}
        onUnits={chooseUnits}
        message={message}
        setAside={offers.length && !message?.offer ? { count: offers.length, onShow: () => showOffer() } : null}
        empty={kernelState === "ready" && !!st && st.stats.objects === 0 && st.stats.edges === 0 && !st.meshes?.length}
        firstRunHint={isWebDemo()}
        openPicker={unitPickerOpen}
        busy={busy}
      />
    </div>
  );
}


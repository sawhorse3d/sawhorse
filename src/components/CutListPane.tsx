// The Cut list pane (lane 7), laid out as the approved mock: a table of parts (Part, Qty,
// T, W, L, Material), two summary tiles (board feet; 4 x 8 sheets), the CSV / PDF / Labels
// buttons, and a note. Added around the mock's table: the rounding and "visible only"
// controls, Print, a grain mark beside the size the grain runs along, and notes under a
// part's name (shaped, handed, hidden, sheet). A click on a row selects its pieces in the
// model (Shift picks a range of rows, Ctrl toggles one); right-click sets the grain or the
// stock of the row, or of every picked row at once. The Nesting button opens the Nesting
// section under the list (lane 9: cutting diagrams; `NestingSection.tsx`).
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import type { CutList, CutRow, Grain, Item, Nesting, Rounding } from "../kernel/types";
import { glueNote } from "../nesting/format";
import { FoldedNote } from "./FoldedNote";
import { JumpBar, useJumps } from "./JumpBar";
import { anyBanded, BOARD_FEET_NOTE, formatSteps, geometryNote, listStyle, materialText, nominalText, rowNotes, ROUNDINGS, scopeNote, sizeUnit, summary, UNCOUNTED_NOTES, type RoundingChoice } from "../cutlist/format";
import { nameRuns, sizeChars, sizePieces } from "../cutlist/wrap";

export interface CutListPaneProps {
  list: CutList | null;
  /** Why there is no list (the kernel is not ready, or it refused). */
  problem?: string | null;
  /** The Round to choice ("follow": follow the display units). */
  rounding: RoundingChoice;
  /** What "Follow units" comes to under the current units (shown in its label). */
  follows?: Rounding;
  onRounding: (r: RoundingChoice) => void;
  /** The choice is kept for next time (otherwise it lasts for this session). */
  pinned?: boolean;
  onPin?: (pinned: boolean) => void;
  visibleOnly: boolean;
  onVisibleOnly: (v: boolean) => void;
  /** Row keys whose pieces are all selected (the picked rows). */
  selected: Set<string>;
  /** Pick these rows (select their pieces); none clears the selection. */
  onSelectRows: (rows: CutRow[]) => void;
  /** Set the grain of these parts (one undo step). */
  onGrain: (rows: CutRow[], grain: Grain) => void;
  /** Set the stock of these parts (one undo step): text, null for the material's name, or
   * "keep" for each part's own; `sheet` null means decide from the name and thickness. */
  onStock: (rows: CutRow[], stock: string | null | "keep", sheet: boolean | null) => void;
  /** Lane 15: count these parts, or drop them from the totals and the nesting (one undo step). */
  onInclude?: (rows: CutRow[], include: boolean) => void;
  /** Lane 15: make each piece of the loose faces in the open context a part (Group loose faces). */
  onGroupLoose?: () => void;
  /** Lane 15 fixes: open the group or instance that holds faces outside parts (null: the top
   * level), so Make parts from loose faces can act on them there. */
  onOpenPlace?: (node: number | null) => void;
  onCsv: () => void;
  onPdf: () => void;
  onPrint: () => void;
  onLabels: () => void;
  /** The Nesting section is open (lane 9). */
  nestOpen?: boolean;
  onNest?: () => void;
  /** The Nesting section itself, drawn under the cut list while open. */
  nesting?: ReactNode;
  /** The Shopping list section is open. */
  shopOpen?: boolean;
  onShop?: () => void;
  /** The Shopping list section itself, drawn under the cut list (after Nesting) while open. */
  shopping?: ReactNode;
  /** #56: the nesting worked out for this list, while its section is open: a glued row's
   * notes say what it is glued from. The exports don't carry the note. */
  nested?: Nesting | null;
  /** Lane 20: the panel is in its wide mode (more room for names, notes and reasons). */
  wide?: boolean;
  /** Lane 20: switch the panel's wide mode (the Wide button); none hides the button. */
  onWide?: (wide: boolean) => void;
  /** Lane 20b: the panel's width as set (px), so the table's layout follows a drag, a key or
   * Wide before the browser paints (the width itself is measured). */
  panelWidth?: number;
  /** Rows under a heading per assembly (a cabinet, a base frame): the outermost named group or
   * component each piece is in ({@link ownerOf}). */
  byAssembly?: boolean;
  onByAssembly?: (on: boolean) => void;
  /** The assembly a piece is in (its outermost named group or component), or null. */
  ownerOf?: (item: Item) => string | null;
  /** That assembly's identity, when names are not enough: two cabinets both named "Base 1"
   * are two headings. Without it, assemblies are told apart by name. */
  ownerKeyOf?: (item: Item) => string | null;
  /** Whether a piece is selected in the model (itself, or something that holds it). By
   * assembly, a row is lit when its own pieces are: the same part under another cabinet is
   * another row. Without it, rows are lit by `selected` (the whole part). */
  pieceSelected?: (item: Item) => boolean;
}

type Entry = { kind: "head"; owner: string | null; gk: string; pieces: number } | { kind: "row"; row: CutRow; gk: string };

/** The entries up to the `n`th row (headings ride along with their rows). */
function upTo(entries: Entry[], n: number): Entry[] {
  let rows = 0;
  const out: Entry[] = [];
  for (const e of entries) {
    if (e.kind === "row" && rows++ >= n) break;
    out.push(e);
  }
  // A heading with no row after it is left out.
  while (out.length && out[out.length - 1].kind === "head") out.pop();
  return out;
}

/**
 * The rows by assembly: each piece goes under the assembly it is in, in the order assemblies
 * first appear; a part with pieces in two assemblies is a row under each, its quantity,
 * hidden count, board feet and area those pieces' share. Pieces in no assembly come last.
 * `keyOf` tells assemblies apart (default: by name), so two cabinets with one name are two
 * headings. With Visible only, a part with no drawn piece in an assembly has no row there
 * (as the flat list has none for a part with no drawn piece at all).
 */
export function groupRows(rows: CutRow[], ownerOf: (item: Item) => string | null, visibleOnly: boolean, keyOf: (item: Item) => string | null = ownerOf): { owner: string | null; key: string | null; rows: CutRow[] }[] {
  const order: (string | null)[] = [];
  const by = new Map<string | null, { owner: string | null; rows: CutRow[] }>();
  for (const row of rows) {
    const split = new Map<string | null, { owner: string | null; occ: CutRow["occurrences"] }>();
    for (const o of row.occurrences) {
      const owner = ownerOf(o.item);
      // A piece in no assembly has no key, whatever `keyOf` says.
      const key = owner === null ? null : keyOf(o.item);
      const part = split.get(key) ?? { owner, occ: [] };
      part.occ.push(o);
      split.set(key, part);
    }
    // A part with no pieces listed (dropped, or none drawn) stays under no assembly.
    if (!split.size) split.set(null, { owner: null, occ: [] });
    for (const [key, { owner, occ }] of split) {
      const total = occ.length;
      const hidden = occ.filter((o) => !o.visible).length;
      const qty = split.size === 1 ? row.qty : visibleOnly ? total - hidden : total;
      // Nothing of it is drawn in this assembly: no row here.
      if (split.size > 1 && visibleOnly && qty === 0) continue;
      if (!by.has(key)) {
        by.set(key, { owner, rows: [] });
        order.push(key);
      }
      const share = row.qty > 0 ? qty / row.qty : 0;
      by.get(key)!.rows.push(split.size === 1 ? row : { ...row, occurrences: occ, qty, total, hidden, handed: occ.filter((o) => o.handed).length, board_feet: row.board_feet * share, area_m2: row.area_m2 * share });
    }
  }
  const named = order.filter((o) => o !== null);
  return [...named, ...(order.includes(null) ? [null] : [])].map((key) => ({ owner: by.get(key)!.owner, key, rows: by.get(key)!.rows }));
}

/** A stable key for a row (its part and its size). */
export function rowKey(row: CutRow): string {
  return `${JSON.stringify(row.key)}:${row.steps.join("x")}`;
}

interface Menu {
  x: number;
  y: number;
  /** The rows it acts on: the right-clicked row, or every picked row when it is one of them. */
  rows: CutRow[];
}

/** "Side", or "3 parts". */
function partsLabel(rows: CutRow[]): string {
  return rows.length === 1 ? rows[0].name : `${rows.length} parts`;
}

/** The same value for every row, or undefined. */
function common<T>(rows: CutRow[], f: (r: CutRow) => T): T | undefined {
  return rows.length && rows.every((r) => f(r) === f(rows[0])) ? f(rows[0]) : undefined;
}

/** The rows a click picks: plain replaces, Ctrl toggles one, Shift picks the range from the
 * anchor (Ctrl+Shift adds the range). In list order: `rows` are the rows as they are drawn,
 * and `keyOf` names each (by assembly, the same part under two cabinets is two rows). */
export function pickRows(rows: CutRow[], selected: Set<string>, clicked: CutRow, anchor: string | null, mods: { shift: boolean; toggle: boolean }, keyOf: (row: CutRow) => string = rowKey): CutRow[] {
  const keys = rows.map(keyOf);
  const k = keyOf(clicked);
  const at = keys.indexOf(k);
  const from = anchor === null ? -1 : keys.indexOf(anchor);
  let next: Set<string>;
  if (mods.shift && from >= 0 && at >= 0) {
    const range = keys.slice(Math.min(from, at), Math.max(from, at) + 1);
    next = new Set(mods.toggle ? [...selected, ...range] : range);
  } else if (mods.toggle) {
    next = new Set(selected);
    if (next.has(k)) next.delete(k);
    else next.add(k);
  } else next = new Set([k]);
  return rows.filter((r) => next.has(keyOf(r)));
}

/** Widest a size column grows (characters) before a longer size wraps between its whole
 * number and its fraction ("113" over "31/32"). Sixteenths up to 99 in fit on one line in
 * every column ("22 13/16", "99 15/16": 8; lengths to "999 15/16"), and metres of mm
 * ("2438.5"). A column is never narrower than the widest unit of a size in it, so no unit
 * is ever cut. */
const SIZE_CAP: [number, number, number] = [8, 8, 9];
/** A numeric cell's side padding (6 + 3 px) plus a pixel, and the grain mark beside a size (px). */
const PAD = 10;
const MARK = 11;

/** Lane 20b: the Part column is never narrower than this (px) with the sizes beside it;
 * where it would be, each part takes two lines (its name, then its sizes). */
export const PART_MIN = 120;
/** Lane 20b: a panel narrower than this (px) shows each part on two lines. */
export const STACK_BELOW = 440;

/** Fixed column widths for the pane: Qty and the sizes as wide as their longest value in
 * this list (in `ch`, the table's monospace digits), a size column capped at `SIZE_CAP` but
 * never narrower than the widest unit of a size ("13/16"), Qty at least "QTY" wide; Part and
 * Material share what is left. So the table never scrolls sideways and no value is cut, at
 * any rounding, units or grain. */
export function columnWidths(list: CutList, style: ReturnType<typeof listStyle>): string[] {
  const r = list.rounding;
  const qty = Math.max(3, ...list.rows.map((x) => String(x.qty).length));
  const sizes = [0, 1, 2].map((k) => Math.max(1, ...list.rows.map((x) => sizeChars(formatSteps(x.steps[k], r, style), SIZE_CAP[k]))));
  const mark = (k: number) => (k === 1 && list.rows.some((x) => x.grain === "width")) || (k === 2 && list.rows.some((x) => x.grain === "length")) ? MARK : 0;
  return [`calc(${qty}ch + ${PAD}px)`, ...sizes.map((n, k) => `calc(${n}ch + ${PAD + mark(k)}px)`)];
}

/** The Material column's width (px) in a table `table` px wide whose number columns take
 * `numbers` px: a third of what they leave, at least 28 px, and never so much that the Part
 * column (the rest) falls under `PART_MIN`. (A `calc()` with a percentage would say this in
 * CSS, but a fixed-layout table treats such a column width as auto.) */
export function materialWidth(table: number, numbers: number): number {
  const rest = table - numbers;
  return Math.max(28, Math.min(Math.floor(rest / 3), rest - PART_MIN));
}

/** Lane 20b: each part on two lines (name, then sizes) in a panel `panel` px wide: under
 * `STACK_BELOW`, or when the Part column would be under `PART_MIN` beside the sizes. */
export function stacked(panel: number, table: number, numbers: number): boolean {
  return panel < STACK_BELOW || table - numbers - materialWidth(table, numbers) < PART_MIN;
}

/** Elements of `root` whose content is wider than their box (cut off, or spilling out). */
export function overflowing(root: Element): Element[] {
  const out: Element[] = [];
  for (const el of Array.from(root.querySelectorAll("*"))) if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 0.5) out.push(el);
  return out;
}

/** A name or a material, wrapping between words and at the joints of `nameBreaks` (a
 * `<wbr>`), a token of 30 or more characters anywhere as the last resort (`.long`). */
function Wrapped({ text }: { text: string }) {
  return (
    <>
      {nameRuns(text).map((run, i) => {
        const pieces = run.pieces.map((x, k) => (
          <Fragment key={k}>
            {k ? <wbr /> : null}
            {x}
          </Fragment>
        ));
        return run.long ? (
          <span key={i} className="long">
            {pieces}
          </span>
        ) : (
          <Fragment key={i}>{pieces}</Fragment>
        );
      })}
    </>
  );
}

/** A size: its whole number and its fraction each kept on one line ("22", "13/16"), the
 * grain mark kept with the last. */
function Size({ text, mark }: { text: string; mark: ReactNode }) {
  const units = sizePieces(text);
  return (
    <span className="v">
      {units.map((u, k) => (
        <Fragment key={k}>
          {k ? " " : null}
          <span className="u">
            {u}
            {k === units.length - 1 ? mark : null}
          </span>
        </Fragment>
      ))}
    </span>
  );
}

/** A part's notes, " · " between them; a line breaks between notes (the dot stays with the
 * note before it) or between the words of one. */
function Notes({ notes }: { notes: string[] }) {
  return (
    <small>
      {notes.map((x, k) => (
        <Fragment key={k}>
          {k ? " " : null}
          <span className="nt">{x}</span>
          {k < notes.length - 1 ? <span className="sep"> ·</span> : null}
        </Fragment>
      ))}
    </small>
  );
}

/** Rows the pane draws at first, and how many more each "Show more" adds (lane 16). */
export const CUT_ROWS_SHOWN = 500;

const GRAIN_CHOICES: { grain: Grain; label: string }[] = [
  { grain: "length", label: "Along the length" },
  { grain: "width", label: "Across the width" },
  { grain: "none", label: "No grain (free to turn)" },
];

export function CutListPane(p: CutListPaneProps) {
  const { list } = p;
  const [menu, setMenu] = useState<Menu | null>(null);
  const [stockFor, setStockFor] = useState<CutRow[] | null>(null);
  /** Where a Shift-click range starts: the last row clicked without Shift. */
  const [anchor, setAnchor] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) return;
      setMenu(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [menu]);

  const r: Rounding = list?.rounding ?? (p.rounding === "follow" ? (p.follows ?? "sixteenth") : p.rounding);
  const style = list ? listStyle(list) : "fraction";
  const s = list ? summary(list) : null;
  const empty = !!list && list.rows.length === 0;
  const openMenu = (e: ReactMouseEvent, row: CutRow) => {
    e.preventDefault();
    const k = drawnKey(row);
    // The menu acts on parts (their grain, their stock): a part picked under two assemblies is
    // one part.
    const parts = new Set<string>();
    const picked = lit.has(k) && lit.size > 1 ? drawn.filter((x) => lit.has(drawnKey(x)) && !parts.has(rowKey(x)) && parts.add(rowKey(x))) : [row];
    setMenu({ x: e.clientX, y: e.clientY, rows: picked });
  };
  const clickRow = (e: ReactMouseEvent, row: CutRow) => {
    if (!list) return;
    const toggle = e.ctrlKey || e.metaKey;
    // Over the rows as they are drawn: by assembly, a row is one assembly's pieces of a part,
    // and a Shift range runs down the list as it is on screen.
    p.onSelectRows(pickRows(drawn, lit, row, anchor, { shift: e.shiftKey, toggle }, drawnKey));
    if (!e.shiftKey) setAnchor(drawnKey(row));
  };
  const menuKeys = new Set(menu?.rows.map(rowKey) ?? []);
  // Lane 16: a long list draws its first rows, and more on request; the totals, the
  // exports, Print and selecting rows in the model always cover every row. (Every row is
  // drawn as part of the page, and a model of 100,000 loose solids is 100,000 rows.)
  const [shown, setShown] = useState(CUT_ROWS_SHOWN);
  // By assembly: a heading per cabinet or base frame, each part's pieces under the one they are in.
  const groups = useMemo(() => (p.byAssembly && p.ownerOf && list ? groupRows(list.rows, p.ownerOf, list.visible_only, p.ownerKeyOf) : null), [p.byAssembly, p.ownerOf, p.ownerKeyOf, list]);
  // The rows as they are drawn, each with its own key: by assembly, a part's row under one
  // cabinet is not its row under another.
  const { drawn, drawnKeys } = useMemo(() => {
    const drawnKeys = new Map<CutRow, string>();
    if (!groups) return { drawn: list?.rows ?? [], drawnKeys };
    const drawn: CutRow[] = [];
    groups.forEach((g, i) => {
      for (const row of g.rows) {
        drawn.push(row);
        drawnKeys.set(row, `${i}:${g.key ?? ""}|${rowKey(row)}`);
      }
    });
    return { drawn, drawnKeys };
  }, [groups, list]);
  const drawnKey = (row: CutRow) => drawnKeys.get(row) ?? rowKey(row);
  // The rows lit: by assembly, those whose own drawn pieces are all selected.
  const pieceSelected = p.pieceSelected;
  const lit = useMemo(() => {
    if (!groups || !pieceSelected) {
      if (!groups) return p.selected;
      return new Set(drawn.filter((row) => p.selected.has(rowKey(row))).map((row) => drawnKeys.get(row)!));
    }
    const out = new Set<string>();
    for (const row of drawn) {
      const vis = row.occurrences.filter((o) => o.visible);
      if (vis.length && vis.every((o) => pieceSelected(o.item))) out.add(drawnKeys.get(row)!);
    }
    return out;
  }, [groups, drawn, drawnKeys, pieceSelected, p.selected]);
  const rowCount = groups ? groups.reduce((n, g) => n + g.rows.length, 0) : (list?.rows.length ?? 0);
  const widths = useMemo(() => (list ? columnWidths(list, style) : []), [list, style]);
  // Lane 20b: how the table is laid out, from the panel's width as laid out (and again
  // whenever the panel is widened or narrowed, or the fonts arrive). One line per part when
  // the panel is 440 px or wider, the Part column at least 120 px beside the sizes and every
  // cell fits; otherwise two lines per part (the name across the table, then the sizes).
  // `mat`: the Material column's width (px) on one line; until it is measured, Part and
  // Material share equally. Measured before the browser paints, so neither layout flashes.
  const rootRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const [fit, setFit] = useState<{ stack: boolean; mat: number | null }>({ stack: false, mat: null });
  const fitRef = useRef(fit);
  fitRef.current = fit;
  // The width and contents where one line did not fit: two lines there, until either changes.
  const forced = useRef<string | null>(null);
  const contentKey = `${widths.join(",")}|${rowCount}|${shown}|${list?.rows.map((x) => x.name.length).join(",") ?? ""}`;
  const keyRef = useRef(contentKey);
  keyRef.current = contentKey;
  const measure = useCallback(() => {
    const t = tableRef.current;
    const root = rootRef.current;
    if (!t || !root) return;
    const host = (root.closest("aside") as HTMLElement | null) ?? root;
    const panel = Math.round(host.getBoundingClientRect().width);
    if (panel <= 0) return;
    const cur = fitRef.current;
    const set = (next: { stack: boolean; mat: number | null }) => {
      if (next.stack === cur.stack && next.mat === cur.mat) return;
      fitRef.current = next;
      setFit(next);
    };
    const key = `${panel}|${keyRef.current}`;
    if (panel < STACK_BELOW || forced.current === key) return set({ stack: true, mat: null });
    // Lay it out on one line first (measured again once it is), then check that it fits.
    if (cur.stack) return set({ stack: false, mat: null });
    const ths = t.querySelectorAll("thead th");
    if (ths.length < 6 || t.clientWidth <= 0) return;
    let numbers = 0;
    for (let k = 1; k <= 4; k++) numbers += (ths[k] as HTMLElement).offsetWidth;
    if (stacked(panel, t.clientWidth, numbers)) {
      forced.current = key;
      return set({ stack: true, mat: null });
    }
    const mat = materialWidth(t.clientWidth, numbers);
    if (mat !== cur.mat) return set({ stack: false, mat });
    if (overflowing(t).length) {
      forced.current = key;
      set({ stack: true, mat: null });
    }
  }, []);
  useLayoutEffect(measure, [measure, fit, list, widths, shown, empty, p.panelWidth]);
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    // A frame later, so a layout change it makes is not part of the same observation.
    let frame = 0;
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const ro = new ResizeObserver(later);
    ro.observe(root);
    const host = root.closest("aside");
    if (host) ro.observe(host);
    if (tableRef.current) ro.observe(tableRef.current);
    let live = true;
    void (typeof document !== "undefined" ? document.fonts?.ready : undefined)?.then(() => live && later());
    return () => {
      live = false;
      cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, [measure, list === null, empty]);
  const tableStyle = { "--cut-q": widths[0], "--cut-t": widths[1], "--cut-w": widths[2], "--cut-l": widths[3] } as CSSProperties;

  /** One part's row (and its reason line), keyed within its group. */
  const renderRow = (row: CutRow, gk: string) => {
    const k = rowKey(row);
    // Lane 20: the reason a part counts nowhere is written in full on a line of
    // its own under the row, the table's whole width (not only in a tooltip);
    // the row's own notes say "not counted".
    const why = row.uncounted ? UNCOUNTED_NOTES[row.uncounted] : null;
    const notes = rowNotes(row).map((x) => (x === why ? "not counted" : x));
    if (row.sheet) notes.unshift("sheet");
    // #56: what a glued row is glued from, in the list's own row numbers (a row split by
    // assembly counts its own pieces only).
    const glued = list ? glueNote(row, list.rows.findIndex((x) => rowKey(x) === k), p.nested) : null;
    if (glued) notes.push(glued);
    const sel = lit.has(drawnKey(row));
    const mark = (axis: 1 | 2) => (row.grain === (axis === 2 ? "length" : "width") ? <i className="grain" title={`Grain runs along ${axis === 2 ? "the length" : "the width"}`} aria-label="grain" /> : null);
    const rowClass = `${sel ? "sel" : ""}${row.hidden === row.total && row.total ? " dim" : ""}${row.included === false || row.uncounted ? " out" : ""}${menuKeys.has(k) ? " menu" : ""}`;
    return (
      <Fragment key={gk + k}>
        <tr
          role="row"
          data-row={k}
          data-part={row.name}
          aria-selected={sel}
          data-not-solid={row.not_solid ? "true" : undefined}
          data-uncounted={row.uncounted}
          className={`${rowClass}${why ? " has-why" : ""}`}
          onMouseDown={(e) => e.shiftKey && e.preventDefault()}
          onClick={(e) => clickRow(e, row)}
          onContextMenu={(e) => openMenu(e, row)}
          title="Click to select its pieces in the model (Shift: a range of rows, Ctrl: one more). Right-click to set the grain or the stock of the picked rows."
        >
          <td role="cell" className="part" title={notes.length ? `${row.name} (${[why, ...notes.filter((x) => x !== "not counted")].filter(Boolean).join(", ")})` : row.name}>
            {p.onInclude ? (
              <input
                type="checkbox"
                className="inc"
                checked={row.included !== false}
                aria-label={`Include ${row.name}`}
                title={row.included === false ? "Left out of the totals and the nesting. Tick to count it again." : "Counted. Untick to leave it out of the totals and the nesting (it stays listed)."}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => p.onInclude?.([row], e.currentTarget.checked)}
              />
            ) : null}
            <span className="name">
              <Wrapped text={row.name} />
            </span>
            {notes.length ? <Notes notes={notes} /> : null}
          </td>
          <td role="cell" className="n">
            {row.qty}
          </td>
          {[0, 1, 2].map((k) => {
            const t = formatSteps(row.steps[k], r, style);
            const m = k ? mark(k as 1 | 2) : null;
            return (
              <td
                key={k}
                role="cell"
                className={m ? "n mk" : "n"}
                data-nominal={k === 0 && nominalText(row) ? row.nominal : undefined}
                title={k === 0 && nominalText(row) ? `${t} ${sizeUnit(r)} finished; board feet on ${nominalText(row)}` : t.length > SIZE_CAP[k] ? `${t} ${sizeUnit(r)}` : undefined}
              >
                <Size text={t} mark={m} />
              </td>
            );
          })}
          <td role="cell" className={`mat${row.stock_set ? " set" : ""}`} title={row.material ?? "No material or stock set"}>
            <Wrapped text={materialText(row)} />
          </td>
        </tr>
        {why ? (
          <tr
            role="row"
            className={`why ${rowClass}`}
            data-why-for={row.name}
            aria-selected={sel}
            onMouseDown={(e) => e.shiftKey && e.preventDefault()}
            onClick={(e) => clickRow(e, row)}
            onContextMenu={(e) => openMenu(e, row)}
          >
            <td role="cell" colSpan={6}>
              <small className="why">{why}</small>
            </td>
          </tr>
        ) : null}
      </Fragment>
    );
  };

  // A heading counts the pieces that count: not those of a part left out of the totals.
  const counted = (x: CutRow) => (x.included === false || x.uncounted ? 0 : x.qty);
  const entries: Entry[] = groups ? groups.flatMap((g, i) => [{ kind: "head" as const, owner: g.owner, gk: `${i}:${g.key ?? ""}|`, pieces: g.rows.reduce((n, x) => n + counted(x), 0) }, ...g.rows.map((row) => ({ kind: "row" as const, row, gk: `${i}:${g.key ?? ""}|` }))]) : (list?.rows ?? []).map((row) => ({ kind: "row" as const, row, gk: "" }));
  const visible = upTo(entries, shown);

  // The tab's jump bar: Parts, Nesting, Shopping list. A section that is closed is opened, then
  // brought up once it is drawn; Nesting › and Shopping list › bring up what they open too.
  const { bar, place, go, here } = useJumps(["parts", ...(p.nesting ? ["nesting"] : []), ...(p.shopping ? ["shopping"] : [])]);
  const pendingJump = useRef<"nesting" | "shopping" | null>(null);
  useEffect(() => {
    const k = pendingJump.current;
    if (k && (k === "nesting" ? p.nesting : p.shopping)) {
      pendingJump.current = null;
      go(k);
    }
  }, [p.nesting, p.shopping, go]);
  const nestDisabled = !p.onNest || (!p.nestOpen && (!list || empty));
  const shopDisabled = !p.shopOpen && (!list || empty);
  const toggleNest = () => {
    pendingJump.current = p.nestOpen ? null : "nesting";
    p.onNest?.();
  };
  const toggleShop = () => {
    pendingJump.current = p.shopOpen ? null : "shopping";
    p.onShop?.();
  };
  const jump = (k: string) => {
    if (k === "nesting" && !p.nesting) toggleNest();
    else if (k === "shopping" && !p.shopping) toggleShop();
    else go(k);
  };

  return (
    <div className="cutlist" data-testid="cutlist" ref={rootRef}>
      <JumpBar
        bar={bar}
        go={jump}
        here={here}
        jumps={[{ key: "parts", title: "Parts" }, { key: "nesting", title: "Nesting", disabled: nestDisabled }, ...(p.onShop ? [{ key: "shopping", title: "Shopping list", disabled: shopDisabled }] : [])]}
      />
      <div className="cut-parts" data-jump="parts" ref={place("parts")}>
        <div className="cut-controls">
          <label title="How finished sizes are rounded">
            <span>Round to</span>
            <select aria-label="Round sizes to" value={p.rounding} onChange={(e) => p.onRounding(e.currentTarget.value as RoundingChoice)}>
              {ROUNDINGS.map((x) => (
                <option key={x.id} value={x.id} title={x.title}>
                  {x.id === "follow" && p.follows ? `${x.label} (${ROUNDINGS.find((y) => y.id === p.follows)?.label})` : x.label}
                </option>
              ))}
            </select>
          </label>
          {p.onPin ? (
            <button
              type="button"
              className={`pin${p.pinned ? " on" : ""}`}
              aria-pressed={!!p.pinned}
              disabled={p.rounding === "follow" && !p.pinned}
              onClick={() => p.onPin?.(!p.pinned)}
              title={p.pinned ? "Kept for next time. Click to keep it for this session only." : "Keep this rounding next time (otherwise it lasts for this session)"}
            >
              Pin
            </button>
          ) : null}
          <label className="check" title="Leave out hidden items, hidden tags and hidden groups">
            <input type="checkbox" checked={p.visibleOnly} onChange={(e) => p.onVisibleOnly(e.currentTarget.checked)} />
            <span>Visible only</span>
          </label>
          {p.onByAssembly ? (
            <label className="check" title="A heading for each cabinet and ladder base, with its parts under it">
              <input type="checkbox" checked={!!p.byAssembly} onChange={(e) => p.onByAssembly?.(e.currentTarget.checked)} data-field="byAssembly" />
              <span>By assembly</span>
            </label>
          ) : null}
          {p.onWide ? (
            <button
              type="button"
              className={`pin wide${p.wide ? " on" : ""}`}
              aria-pressed={!!p.wide}
              onClick={() => p.onWide?.(!p.wide)}
              title={p.wide ? "Back to the narrow panel (or drag the panel's left edge)" : "Widen the panel for long part names and notes (or drag the panel's left edge)"}
            >
              Wide
            </button>
          ) : null}
        </div>
        {p.problem ? <p className="note err">{p.problem}</p> : null}
        {list && geometryNote(list) ? (
          <p className="note geom" data-testid="cutlist-geometry">
            <span>{geometryNote(list)}.</span>
            {list.totals.loose_here > 0 && p.onGroupLoose ? (
              <button type="button" className="link" onClick={p.onGroupLoose} title="Put each connected piece of the loose faces here into a group of its own, so each becomes a part (one undo step; nothing moves)">
                Make parts from loose faces
              </button>
            ) : null}
            {list.totals.loose_here === 0 && list.totals.loose_places?.length && p.onOpenPlace ? (
              <button
                type="button"
                className="link"
                onClick={() => p.onOpenPlace?.(list.totals.loose_places[0].node)}
                title={`The faces outside parts are in ${list.totals.loose_places.map((x) => `${x.node === null ? "the top level" : x.name} (${x.faces})`).join(", ")}. Open it, then Make parts from loose faces there.`}
              >
                {list.totals.loose_places[0].node === null ? "Go to the top level" : `Open ${list.totals.loose_places[0].name}`}
              </button>
            ) : null}
          </p>
        ) : null}
        {!list ? (
          p.problem ? null : <p className="note">Working out the cut list…</p>
        ) : empty ? (
          <p className="placeholder" data-testid="cutlist-empty">
            {list.visible_only && list.totals.hidden
              ? "Everything is hidden. Untick Visible only to list the hidden parts too."
              : list.totals.loose_faces
                ? `No parts yet: the model's ${list.totals.loose_faces} face${list.totals.loose_faces === 1 ? " is" : "s are"} loose, outside any group or component, and only a solid, a group or a component is a part. Make parts from loose faces puts each connected piece into a group of its own; to list each board on its own, select a board's faces and Make Group.`
                : "No parts yet. Every solid is a part; make the parts you repeat components (select, then Make Component) and each becomes one row with its quantity."}
          </p>
        ) : (
          <>
            <div className="tablewrap">
              <table aria-label="Cut list" role="table" className={fit.stack ? "fit stack" : "fit"} data-layout={fit.stack ? "two-line" : "one-line"} ref={tableRef} style={tableStyle}>
                <colgroup>
                  <col className="c-part" />
                  {widths.map((w, k) => (
                    <col key={k} style={{ width: w }} />
                  ))}
                  <col className="c-mat" style={fit.mat === null ? undefined : { width: `${fit.mat}px` }} />
                </colgroup>
                {/* Explicit roles: the two-line layout lays rows out as flex boxes, and the table
                    stays a table to a screen reader whatever its CSS display. */}
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader" className="part">
                      Part
                    </th>
                    <th role="columnheader" className="n">
                      Qty
                    </th>
                    <th role="columnheader" className="n">
                      T
                    </th>
                    <th role="columnheader" className="n">
                      W
                    </th>
                    <th role="columnheader" className="n">
                      L
                    </th>
                    <th role="columnheader" className="mat">
                      Material
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {visible.map((e) =>
                    e.kind === "head" ? (
                      <tr key={`group:${e.gk}`} role="row" className="group" data-group={e.owner ?? ""}>
                        <td role="cell" colSpan={6}>
                          <b>{e.owner ?? "Not in an assembly"}</b> <small>· {e.pieces} {e.pieces === 1 ? "piece" : "pieces"}</small>
                        </td>
                      </tr>
                    ) : (
                      renderRow(e.row, e.gk)
                    ),
                  )}
                </tbody>
              </table>
              {rowCount > shown ? (
                <p className="note more" data-testid="cutlist-more">
                  {`${rowCount - shown} more rows not drawn here (the totals, CSV, PDF and Print include them). `}
                  <button type="button" className="link" onClick={() => setShown((n) => n + CUT_ROWS_SHOWN)}>
                    {`Show ${Math.min(CUT_ROWS_SHOWN, rowCount - shown)} more`}
                  </button>
                </p>
              ) : null}
            </div>
            <div className="sum">
              <div data-testid="tile-board-feet" title={BOARD_FEET_NOTE}>
                <b>{s!.boardFeet}</b>
                <span>{s!.boardFeetLabel}</span>
              </div>
              <div data-testid="tile-sheets">
                <b>{s!.sheets}</b>
                <span>{s!.sheetsLabel}</span>
              </div>
            </div>
          </>
        )}
        <div className="btnrow">
          <button type="button" className="btn" disabled={!list || empty} onClick={p.onCsv} title="Save the cut list as a spreadsheet (CSV)">
            CSV
          </button>
          <button type="button" className="btn" disabled={!list || empty} onClick={p.onPdf} title="Save the cut list report as a PDF">
            PDF
          </button>
          <button type="button" className="btn" disabled={!list || empty} onClick={p.onPrint} title="Print the cut list report">
            Print
          </button>
          <button type="button" className="btn" disabled={!list || empty} onClick={p.onLabels} title="Save a sheet of part labels (Avery 5160 size) as a PDF">
            Labels
          </button>
          <button
            type="button"
            className="btn"
            aria-pressed={!!p.nestOpen}
            disabled={nestDisabled}
            onClick={toggleNest}
            title="Lay the parts out on sheets and boards: cutting diagrams, the cut order, SVG, DXF and a PDF booklet"
          >
            {p.nestOpen ? "Nesting ‹" : "Nesting ›"}
          </button>
          {p.onShop ? (
            <button
              type="button"
              className="btn"
              aria-pressed={!!p.shopOpen}
              disabled={shopDisabled}
              onClick={toggleShop}
              title="What to buy: the sheets and boards the nesting uses, and the hardware the parts carry, with your prices and overage"
            >
              {p.shopOpen ? "Shopping list ‹" : "Shopping list ›"}
            </button>
          ) : null}
        </div>
        <FoldedNote testid="cutlist-note" text={scopeNote(r, anyBanded(list), "Cabinets panel")} after={`Sizes in ${sizeUnit(r)}.`} />
      </div>
      {p.nesting ? (
        <div data-jump="nesting" ref={place("nesting")}>
          {p.nesting}
        </div>
      ) : null}
      {p.shopping ? (
        <div data-jump="shopping" ref={place("shopping")}>
          {p.shopping}
        </div>
      ) : null}
      {menu ? (
        <div className="ctxmenu" ref={menuRef} role="menu" aria-label={`Cut list: ${partsLabel(menu.rows)}`} style={{ left: menu.x, top: menu.y }}>
          <div className="ctxtitle" title={menu.rows.map((r) => r.name).join(", ")}>
            {menu.rows.length === 1 ? menu.rows[0].name : `${menu.rows.length} parts: ${menu.rows.map((r) => r.name).join(", ")}`}
          </div>
          {GRAIN_CHOICES.map((g) => {
            const on = menu.rows.every((r) => r.grain === g.grain);
            return (
              <button
                key={g.grain}
                type="button"
                role="menuitemradio"
                aria-checked={on}
                onClick={() => {
                  setMenu(null);
                  p.onGrain(menu.rows, g.grain);
                }}
              >
                {g.label}
                {on ? <kbd>✓</kbd> : null}
              </button>
            );
          })}
          <hr />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(null);
              setStockFor(menu.rows);
            }}
          >
            Stock / material…
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(null);
              p.onStock(menu.rows, "keep", !menu.rows.every((r) => r.sheet));
            }}
          >
            {menu.rows.every((r) => r.sheet) ? "Mark as solid lumber" : "Mark as sheet goods"}
          </button>
          {p.onInclude ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenu(null);
                p.onInclude?.(menu.rows, menu.rows.some((r) => r.included === false));
              }}
            >
              {menu.rows.some((r) => r.included === false) ? "Count in the totals" : "Leave out of the totals"}
            </button>
          ) : null}
          <button
            type="button"
            role="menuitem"
            disabled={!menu.rows.some((r) => r.stock_set || r.sheet_set)}
            onClick={() => {
              setMenu(null);
              p.onStock(menu.rows, null, null);
            }}
          >
            Use the material's name
          </button>
        </div>
      ) : null}
      {stockFor ? (
        <StockDialog
          rows={stockFor}
          material={common(stockFor, (r) => r.material) ?? null}
          kind={common(stockFor, (r) => (r.sheet_set ? (r.sheet ? "sheet" : "lumber") : "auto")) ?? "auto"}
          onClose={() => setStockFor(null)}
          onOk={(stock, sheet) => p.onStock(stockFor, stock, sheet)}
        />
      ) : null}
    </div>
  );
}

function StockDialog({ rows, material, kind: initial, onClose, onOk }: { rows: CutRow[]; material: string | null; kind: "auto" | "lumber" | "sheet"; onClose: () => void; onOk: (stock: string | null, sheet: boolean | null) => void }) {
  const [v, setV] = useState(material ?? "");
  const [kind, setKind] = useState<"auto" | "lumber" | "sheet">(initial);
  const ok = () => {
    onClose();
    const text = v.trim();
    onOk(text ? text : null, kind === "auto" ? null : kind === "sheet");
  };
  const who = partsLabel(rows);
  return (
    <section className="name-dialog" role="dialog" aria-label={`Stock for ${who}`}>
      <header>
        <b>Stock for {who}</b>
        {rows.length > 1 ? <small title={rows.map((r) => r.name).join(", ")}>{rows.map((r) => r.name).join(", ")}</small> : null}
      </header>
      <label>
        <span>Species or sheet stock (shown in the Material column)</span>
        <input
          autoFocus
          value={v}
          maxLength={64}
          placeholder="White oak, 1/4 birch ply…"
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setV(e.currentTarget.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") ok();
            if (e.key === "Escape") onClose();
          }}
        />
      </label>
      <label>
        <span>Counted as</span>
        <select aria-label="Counted as" value={kind} onChange={(e) => setKind(e.currentTarget.value as "auto" | "lumber" | "sheet")}>
          <option value="auto">Decide from the name and thickness</option>
          <option value="lumber">Solid lumber (board feet)</option>
          <option value="sheet">Sheet goods (4×8 sheets)</option>
        </select>
      </label>
      <div className="btnrow">
        <button type="button" className="btn primary" onClick={ok}>
          Set stock
        </button>
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
      </div>
    </section>
  );
}

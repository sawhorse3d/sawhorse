// The Nesting section of the Cut list pane (lane 9): the cut list's parts laid out on real
// stock by the kernel. Saw (table-saw guillotine or the tightest maxrects layout), kerf and
// trim, a Stock… button for the library; three tiles (sheets, boards, yield); anything no
// stock takes, with why; then one diagram per sheet or board, drawn to scale, each part
// labelled with its tag and, as room allows, its length and its name (hover: all of it, and
// the part lights up in the model; click: select it), the cuts in order underneath; and the
// SVG, DXF and PDF exports. Sheets or boards that come out the same share one diagram (#238),
// and a part of it stands for one on each of them.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { NestAlgorithm, Nesting, NestSettings, Placement, StockPiece } from "../kernel/types";
import { parseLength, type UnitSystem } from "../lib/units";
import { uiScale } from "../lib/a11y";
import { drawings, partTag, type Drawing } from "../nesting/alike";
import { diagram } from "../nesting/diagram";
import { ALGORITHMS, cutText, dims, drawingCount, drawingNumber, drawingYield, fineU, glueText, JOINT_LOSS_DEFAULT, type Units, nestNote, nestSummary, placedSize, reasonText, stripText, tagsText } from "../nesting/format";
import { monoWidth, partLines, partText, placeLabel } from "../nesting/labels";

export interface NestingSectionProps {
  nesting: Nesting | null;
  /** Why there is no nesting (the kernel refused, or is not loaded). */
  problem?: string | null;
  /** Working it out again (the diagrams are of the last result). */
  busy?: boolean;
  rounding: Units;
  /** How typed kerf and trim are read (a bare number is in these units). */
  units: UnitSystem;
  /** #100: the settings stored now (the app's state after every change, Undo and Redo
   * included). The fields show these and a change is laid over them; `nesting.settings` is
   * the last nesting worked out, 200 ms behind. Absent: the nesting's are used. */
  stored?: NestSettings | null;
  onSettings: (s: NestSettings) => void;
  onStock: () => void;
  /** The pointer is over a part's rectangle (null: over none): the parts it stands for, one
   * on each sheet or board the diagram is of. */
  onHover: (ps: Placement[] | null) => void;
  onSelect: (ps: Placement[]) => void;
  /** Save SVG drawings, one each (null: of every piece); without it there are no file buttons. */
  onSvg?: (pieces: StockPiece[] | null) => void;
  onDxf?: (flavour: "lwpolyline" | "r12") => void;
  onPdf?: () => void;
  /** The tag of the part lit up from the model side (its rectangle shows it). */
  lit?: string | null;
}

/**
 * Kerf or trim typed in a field: committed on Enter, on leaving the field, or after a pause.
 * #57: with `onClear` the field may be empty (`value` null, `placeholder` shown), and
 * clearing it calls `onClear`.
 */
function LengthField({
  label,
  value,
  units,
  rounding,
  max,
  onCommit,
  onClear,
  placeholder,
  hint,
}: {
  label: string;
  value: number | null;
  units: UnitSystem;
  rounding: Units;
  max: number;
  onCommit: (m: number) => void;
  onClear?: () => void;
  placeholder?: string;
  /** What the field's tip says before "(type a length: …)". */
  hint?: string;
}) {
  const shown = value === null ? "" : fineU(value, rounding);
  const [text, setText] = useState(shown);
  const [err, setErr] = useState<string | null>(null);
  // #98: while the person is typing in the focused field, a new reading of the stored value
  // (the pause's own commit, a nesting refresh, Undo) does not replace their text. It waits
  // for Enter, leaving the field or Escape, which end the typing.
  const typing = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const before = useRef(shown);
  useEffect(() => {
    const was = before.current;
    before.current = shown;
    // Still being typed: a key since the last commit, the field still focused (focus can go
    // without a blur event reaching it), and text other than the reading it was typed over.
    // Otherwise nothing of the person's is lost, and the field follows the stored value.
    if (typing.current && document.activeElement === input.current && text !== was) return;
    typing.current = false;
    setText(shown);
    // #101: the field now shows the reading, so an error that belonged to the text before
    // goes with it. A refused length still being typed returned above, mark and all.
    setErr(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);
  // Lane 30 (from the #33 review): a commit reads the value and the settings as they are
  // now, not as they were when the pause timer was set. The timer used to keep its render's:
  // Enter, then the pause, committed the same length twice, and a change from outside while
  // a typed length waited (a plugin, Redo) was undone in the other field when it fired.
  const now = useRef({ value, shown, units, rounding, max, label, onCommit, onClear });
  now.current = { value, shown, units, rounding, max, label, onCommit, onClear };
  const timer = useRef<number | null>(null);
  const stopTimer = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  const commit = (t: string, paused = false) => {
    // Enter or leaving the field commits now; the pause has nothing left to do.
    stopTimer();
    const c = now.current;
    // #98: Enter ends the typing once the length is taken. A refused one is still the
    // person's text, kept with its reason; leaving the field ends the typing (onBlur).
    const taken = () => {
      if (!paused) typing.current = false;
    };
    if (t.trim() === c.shown) {
      taken();
      return setErr(null);
    }
    if (c.onClear && t.trim() === "") {
      taken();
      setErr(null);
      if (c.value !== null) c.onClear();
      return;
    }
    const r = parseLength(t, c.units);
    if (!r.ok) return setErr(r.error);
    if (r.metres < 0 || r.metres > c.max) return setErr(`${c.label}: 0 to ${fineU(c.max, c.rounding)}.`);
    taken();
    setErr(null);
    if (c.value === null || Math.abs(r.metres - c.value) > 1e-9) c.onCommit(r.metres);
    // #93: a commit reads the same when a typed length rounds to the text already shown.
    // `shown` does not change, so the effect below does not reset the field; do it here so
    // the unit the value is displayed with comes back after Enter or leaving the field.
    // Only then: a length that reads differently keeps the typed text until the new value
    // arrives (the effect shows it), instead of the old reading in between. And not on the
    // pause, which would swap the text under the caret while nothing visible has changed.
    if (!paused && fineU(r.metres, c.rounding) === c.shown) setText(c.shown);
  };
  // A short pause after typing re-nests too. #57: not an emptied optional field, which is
  // more often on its way to another length than cleared; Enter or leaving it clears it.
  useEffect(() => {
    if (text === shown || (onClear && text.trim() === "")) return;
    timer.current = window.setTimeout(() => {
      timer.current = null;
      commit(text, true);
    }, 700);
    return stopTimer;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  return (
    <label className={err ? "err" : undefined} title={err ?? `${hint ?? label} (type a length: 1/8, 3/32, 3mm)`}>
      <span>{label}</span>
      <input
        ref={input}
        aria-label={label}
        value={text}
        placeholder={placeholder}
        size={5}
        onChange={(e) => {
          typing.current = document.activeElement === e.currentTarget;
          setText(e.currentTarget.value);
        }}
        onBlur={(e) => {
          typing.current = false;
          commit(e.currentTarget.value);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") commit(e.currentTarget.value);
          if (e.key === "Escape") {
            typing.current = false;
            setText(shown);
            setErr(null);
          }
        }}
      />
    </label>
  );
}

const KERF_MAX = 0.5 * 0.0254;
const TRIM_MAX = 4 * 0.0254;
const JOINT_LOSS_MAX = 0.5 * 0.0254;
// 12 in as 0.3048 m, as the kernel has it: 12 * 0.0254 rounds a hair under, so 304.8 mm
// and 1' would be refused.
const MIN_STRIP_MAX = 0.3048;

/** A diagram is no taller than this (px). */
const DIAGRAM_MAX = 260;
/** The smallest text besides the labels (px, at interface size 100 %). */
const TEXT_MIN = 9;

/** How wide the diagrams are drawn (px) and the interface size, measured before the browser
 * paints and again when either changes; until there is a width, the usual panel's. */
function useDrawn(ref: { current: HTMLElement | null }, on: boolean): { width: number; ui: number } {
  const [drawn, setDrawn] = useState({ width: 330, ui: 1 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!on || !el) return;
    const measure = () => {
      const width = el.clientWidth;
      const ui = uiScale();
      if (width > 0) setDrawn((d) => (d.width === width && d.ui === ui ? d : { width, ui }));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    // (The interface size changes the height of the text here, if not the width.)
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, on]);
  return drawn;
}

function PieceDiagram({ of, rounding, drawn, lit, onHover, onSelect }: { of: Drawing; rounding: Units; drawn: { width: number; ui: number }; lit?: string | null; onHover: (ps: Placement[] | null) => void; onSelect: (ps: Placement[]) => void }) {
  const piece = of.piece;
  const d = useMemo(() => diagram(piece), [piece]);
  const [over, setOver] = useState<string | null>(null);
  const S = 1000; // millimetres: friendlier numbers in the viewBox
  // The diagram is drawn the pane's width, so a tag about 10 px tall is 1/25 of the
  // stock's length (then smaller where a part is too small for it).
  const font = d.width * S * 0.04;
  /** One pixel on the screen, in the viewBox's units. */
  const px = Math.max((d.width * S) / drawn.width, (d.height * S) / DIAGRAM_MAX);
  /** The smallest text beside a label `fs` large: 9 px (times the interface size, where the
   * label is that large itself). */
  const least = (fs: number) => Math.max(TEXT_MIN * px, Math.min(fs, font * 0.85, TEXT_MIN * drawn.ui * px));
  return (
    <svg
      className="nest-diagram"
      style={{ maxHeight: DIAGRAM_MAX }}
      viewBox={`0 0 ${d.width * S} ${d.height * S}`}
      role="img"
      aria-label={`${drawingNumber(of)}: ${drawingCount(of)}, ${drawingYield(of, rounding)}`}
      onMouseLeave={() => {
        setOver(null);
        onHover(null);
      }}
    >
      <rect className="stock" x={0} y={0} width={d.width * S} height={d.height * S} />
      {d.usable ? <rect className="trim" x={d.usable.x * S} y={d.usable.y * S} width={d.usable.w * S} height={d.usable.h * S} /> : null}
      {d.parts.map((q, i) => {
        const all = of.parts[i];
        // #49: the model's part lights every strip of its glue-up ("4a" lights "4a.1", "4a.2").
        const on = over === q.p.tag || (!!lit && all.some((o) => o.tag === lit || partTag(o) === lit));
        const size = (text: string) => Math.max(0, Math.min(font, (q.w * S * 0.9) / (text.length * 0.62), q.h * S * 0.8));
        const label = placeLabel(all.map((o) => o.tag), size, least(font));
        const fs = size(label);
        // The rest is as large as the label at most.
        const lines =
          fs > font * 0.18
            ? partLines(q.w * S, q.h * S, partText(piece, q.p, rounding, label), {
                label: fs,
                max: font * 0.85,
                min: least(fs),
                pad: 3 * px,
                width: monoWidth,
              })
            : [];
        return (
          <g
            key={q.p.tag}
            className={`part${on ? " on" : ""}`}
            data-tag={q.p.tag}
            data-tags={all.map((o) => o.tag).join(" ")}
            onMouseEnter={() => {
              setOver(q.p.tag);
              onHover(all);
            }}
            onClick={() => onSelect(all)}
          >
            <title>{`${tagsText(all)} ${q.p.name}${stripText(q.p)}: ${dims(...placedSize(q.p), rounding)}${q.p.turned ? " (turned)" : ""}. Click to select ${all.length > 1 ? "them" : "it"} in the model.`}</title>
            <rect x={q.x * S} y={q.y * S} width={q.w * S} height={q.h * S} />
            {lines.map((l, i) => (
              <text key={i} x={(q.x + q.w / 2) * S} y={q.y * S + l.y}>
                {l.words.map((t, k) => (
                  <tspan key={t.role} data-text={t.role} fontSize={t.size} dx={k ? l.gap : undefined}>
                    {t.text}
                  </tspan>
                ))}
              </text>
            ))}
          </g>
        );
      })}
      {d.cuts.map((c) => (
        <line key={c.c.n} className={`cut${c.c.trim ? " trimcut" : ""}`} x1={c.x1 * S} y1={c.y1 * S} x2={c.x2 * S} y2={c.y2 * S} />
      ))}
    </svg>
  );
}

export function NestingSection(p: NestingSectionProps) {
  const n = p.nesting;
  const r = p.rounding;
  const s = n ? nestSummary(n, r) : null;
  // #100: shown, and changed, as stored now; the controls still wait for a first nesting.
  const settings = n ? (p.stored ?? n.settings) : undefined;
  const body = useRef<HTMLDivElement>(null);
  const drawn = useDrawn(body, !!n);
  const pieces = n?.pieces;
  const diagrams = useMemo(() => drawings(pieces ?? []), [pieces]);
  const set = (patch: Partial<NestSettings>) => settings && p.onSettings({ ...settings, ...patch });
  return (
    <section className="nesting" aria-label="Nesting" data-testid="nesting">
      <header className="nest-head">
        <h4>Nesting</h4>
        <button type="button" className="btn" onClick={p.onStock} disabled={!n} title="The sheets and boards parts are cut from, and which stock each material uses">
          Stock…
        </button>
      </header>
      {settings ? (
        <div className="cut-controls nest-controls">
          <label title={ALGORITHMS.find((a) => a.id === settings.algorithm)?.title}>
            <span>Saw</span>
            <select aria-label="Nesting algorithm" value={settings.algorithm} onChange={(e) => set({ algorithm: e.currentTarget.value as NestAlgorithm })}>
              {ALGORITHMS.map((a) => (
                <option key={a.id} value={a.id} title={a.title}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <LengthField label="Kerf" value={settings.kerf} units={p.units} rounding={r} max={KERF_MAX} onCommit={(kerf) => set({ kerf })} />
          <LengthField label="Trim" value={settings.trim} units={p.units} rounding={r} max={TRIM_MAX} onCommit={(trim) => set({ trim })} />
          <LengthField label="Joint loss" value={settings.jointLoss ?? JOINT_LOSS_DEFAULT} units={p.units} rounding={r} max={JOINT_LOSS_MAX} onCommit={(jointLoss) => set({ jointLoss })} />
          <LengthField
            label="Minimum strip"
            value={settings.minStrip ?? null}
            units={p.units}
            rounding={r}
            max={MIN_STRIP_MAX}
            placeholder="auto"
            hint="Minimum strip: a glue-up's last strip narrower than this is evened out with the one before it, never past half the board. Empty: 1 1/2 in, or a quarter of the board if less"
            onCommit={(minStrip) => set({ minStrip })}
            onClear={() => {
              if (!settings) return;
              const { minStrip: _gone, ...rest } = settings;
              p.onSettings(rest);
            }}
          />
        </div>
      ) : null}
      {p.problem ? <p className="note err">{p.problem}</p> : null}
      {!n ? (
        p.problem ? null : <p className="note">Nesting the parts…</p>
      ) : (
        <div ref={body} className={p.busy ? "nest-body busy" : "nest-body"} aria-busy={p.busy}>
          <div className="sum nest-sum">
            <div data-testid="tile-nest-sheets">
              <b>{s!.sheets}</b>
              <span>{s!.sheetsLabel}</span>
            </div>
            <div data-testid="tile-nest-boards">
              <b>{s!.boards}</b>
              <span>{s!.boardsLabel}</span>
            </div>
            <div data-testid="tile-nest-yield" className="wide">
              <b>{s!.yieldText}</b>
              <span>{s!.yieldLabel}</span>
            </div>
          </div>
          {n.unplaced.length ? (
            <div className="nest-unplaced" role="alert" data-testid="nest-unplaced">
              <b>
                {n.unplaced.length} part{n.unplaced.length === 1 ? "" : "s"} on no stock
              </b>
              <ul>
                {n.unplaced.map((u) => (
                  <li key={u.tag}>
                    <span className="tag">{u.tag}</span> {u.name}: {reasonText(u)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {n.glue_ups?.length ? (
            <div className="nest-glued" data-testid="nest-glued">
              <b>
                {n.glue_ups.length} part{n.glue_ups.length === 1 ? "" : "s"} glued up for width
              </b>
              <ul>
                {n.glue_ups.map((g) => (
                  <li key={g.tag}>{glueText(g, r)}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {n.pieces.length === 0 && !n.unplaced.length ? <p className="placeholder">No parts to nest yet: the cut list is empty.</p> : null}
          {diagrams.map((d) => {
            const piece = d.piece;
            return (
              <figure key={piece.index} className="nest-piece" data-piece={piece.index} data-pieces={d.pieces.map((q) => q.index).join(" ")} data-kind={piece.kind}>
                <figcaption>
                  <b>{drawingNumber(d)}</b> {d.pieces.length > 1 ? "· " : null}
                  <span className="stock">{piece.stock}</span>
                  {piece.material ? <span className="mat"> · {piece.material}</span> : null}
                  <small>
                    {drawingYield(d, r)}
                    {piece.guillotine ? "" : " · not all straight cuts"}
                  </small>
                </figcaption>
                <PieceDiagram of={d} rounding={r} drawn={drawn} lit={p.lit} onHover={p.onHover} onSelect={p.onSelect} />
                <details>
                  <summary>
                    {piece.cuts.length} cut{piece.cuts.length === 1 ? "" : "s"}, {drawingCount(d)}
                    {p.onSvg ? (
                      <button
                        type="button"
                        className="linkish"
                        onClick={(e) => {
                          e.preventDefault();
                          p.onSvg?.(d.pieces);
                        }}
                        title={d.pieces.length > 1 ? `Save the cutting diagrams of these ${d.pieces.length} pieces as SVG drawings (one file each, 1:1 in mm)` : "Save this piece's cutting diagram as an SVG drawing (1:1 in mm)"}
                      >
                        SVG
                      </button>
                    ) : null}
                  </summary>
                  <ol className="nest-cuts" style={{ "--no": String(piece.cuts.length).length } as CSSProperties}>
                    {piece.cuts.map((c) => (
                      <li key={c.n} value={c.n}>
                        {cutText(c, r)}
                      </li>
                    ))}
                  </ol>
                  <ul className="nest-parts">
                    {piece.placements.map((q, i) => (
                      <li key={q.tag}>
                        <span className="tag">{tagsText(d.parts[i])}</span> {q.name}
                        {stripText(q)} <span className="size">{dims(...placedSize(q), r)}</span>
                        {q.turned ? " (turned)" : ""}
                      </li>
                    ))}
                  </ul>
                </details>
              </figure>
            );
          })}
        </div>
      )}
      {p.onSvg && p.onDxf && p.onPdf ? (
        <div className="btnrow">
          <button type="button" className="btn" disabled={!n || !n.pieces.length} onClick={() => p.onSvg?.(null)} title="Save every piece's cutting diagram as an SVG drawing (one file each, 1:1 in mm)">
            SVG
          </button>
          <button type="button" className="btn" disabled={!n || !n.pieces.length} onClick={() => p.onDxf?.("lwpolyline")} title="Save the layouts as a DXF for CNC and laser: a polyline per part, a layer per sheet or board (mm)">
            DXF
          </button>
          <button type="button" className="btn" disabled={!n || !n.pieces.length} onClick={() => p.onDxf?.("r12")} title="The same DXF in strict R12 form (POLYLINE) for older CAM programs">
            DXF R12
          </button>
          <button type="button" className="btn" disabled={!n} onClick={() => p.onPdf?.()} title="Save a PDF booklet: what to buy, then a page per sheet or board (one for those cut the same) with its diagram and cut sequence">
            PDF
          </button>
        </div>
      ) : null}
      {n ? (
        // #100: the footer names the settings of the nesting drawn. While it is worked out
        // again it is dimmed with the diagrams, since the fields above already show the
        // settings stored now (Undo and Redo change them before the nesting catches up).
        <p className={p.busy ? "note nest-note busy" : "note nest-note"} data-testid="nest-note" aria-busy={p.busy}>
          {nestNote(n, r)}
        </p>
      ) : null}
    </section>
  );
}

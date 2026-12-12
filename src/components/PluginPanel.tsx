// A plugin's panel, drawn by the app from the plugin's declarative fields (src/plugins/panel.ts
// checked them): text, number (lengths in the document's units), select, checkbox, button,
// table, note, image. No plugin markup reaches the page.
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FieldValue, PanelField } from "../plugins/panel";
import { formatLength, formatLengthExact, parseLength, type UnitSystem } from "../lib/units";

export interface PluginPanelProps {
  /** For ids: pane-unique prefix. */
  panelKey: string;
  fields: PanelField[];
  units: UnitSystem;
  onChange: (id: string, value: FieldValue) => void;
  /** A button pressed. When it returns a promise (the plugin's handling of the press), the
   * button ignores clicks until it settles. */
  onAction: (id: string) => void | Promise<unknown>;
}

/**
 * A field's text, which follows `shown` (its value, written out) except where that would spoil typing: what is
 * half typed in the field stays, and text selected to be typed over is still selected after it changes.
 */
function useTyped(shown: string) {
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(shown);
  /** The value the text last followed: text that differs from it was typed. */
  const followed = useRef(shown);
  const reselect = useRef(false);
  // In one step with the panel's redraw: a click between the two would select the old text, to be lost with it.
  useLayoutEffect(() => {
    const el = input.current;
    const was = followed.current;
    followed.current = shown;
    if (shown === was) return;
    const here = !!el && document.activeElement === el;
    if (here && el.value !== was) return;
    reselect.current = here && el.value !== "" && el.selectionStart === 0 && el.selectionEnd === el.value.length;
    setText(shown);
  }, [shown]);
  useLayoutEffect(() => {
    if (reselect.current) input.current?.select();
    reselect.current = false;
  }, [text]);
  return { input, text, setText };
}

/**
 * A number field: lengths are typed and shown in the document's units, committed on Enter or
 * blur. Enter that commits also hands the keyboard back to the model (the field loses focus),
 * so the next tool key ("r", "p") picks a tool instead of typing into the field; a value that
 * cannot be read keeps the focus, with its error, to be fixed.
 */
function NumberField({ f, units, onChange, domId }: { f: Extract<PanelField, { type: "number" }>; units: UnitSystem; onChange: (v: number | null) => void; domId: string }) {
  // Exact: a length the document's precision would round (23/32 in at 1/16) shows in full,
  // so committing the field untouched never changes it.
  const show = (v: number | null) => (v === null ? "" : f.unit === "length" ? formatLengthExact(v, units) : String(v));
  const shown = show(f.value);
  const { input, text, setText } = useTyped(shown);
  const [error, setError] = useState<string | null>(null);
  /** Set while Enter's own commit blurs the field, so the blur does not commit again. */
  const committed = useRef(false);
  useEffect(() => setError(null), [f.value, units, f.unit]);
  /** Commit the typed text; false when it cannot be read (the error shows). */
  const commit = (): boolean => {
    const fail = (why: string) => (setError(why), false);
    const t = text.trim();
    // Left as shown (or emptied): nothing to commit, so nothing is rounded on the way back.
    if (t === "" || t === show(f.value)) return (setText(show(f.value)), true);
    let v: number;
    if (f.unit === "length") {
      const r = parseLength(t, units);
      if (!r.ok) return fail(r.error);
      v = r.metres;
    } else {
      v = Number(t);
      if (!Number.isFinite(v)) return fail(`"${t}" is not a number`);
      if (f.unit === "count") v = Math.round(v);
    }
    if (f.min !== undefined && v < f.min) return fail(`At least ${f.unit === "length" ? formatLength(f.min, units) : f.min}.`);
    if (f.max !== undefined && v > f.max) return fail(`At most ${f.unit === "length" ? formatLength(f.max, units) : f.max}.`);
    setError(null);
    if (v !== f.value) onChange(v);
    else setText(show(v));
    return true;
  };
  return (
    <label className="pf-field" htmlFor={domId}>
      <span>{f.label}</span>
      <input
        ref={input}
        id={domId}
        type="text"
        inputMode="decimal"
        data-field={f.id}
        value={text}
        disabled={f.disabled}
        aria-invalid={!!error}
        onChange={(e) => setText(e.currentTarget.value)}
        onBlur={() => {
          if (committed.current) committed.current = false;
          else commit();
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter" && commit()) {
            committed.current = true;
            e.currentTarget.blur();
          }
          if (e.key === "Escape") {
            // Back to the value it had, and no error left to vanish under the next click.
            setText(show(f.value));
            setError(null);
          }
        }}
      />
      {error ? <em className="pf-error">{error}</em> : null}
    </label>
  );
}

function TextField({ f, onChange, domId }: { f: Extract<PanelField, { type: "text" }>; onChange: (v: string) => void; domId: string }) {
  const { input, text, setText } = useTyped(f.value);
  const committed = useRef(false);
  const commit = () => text !== f.value && onChange(text);
  return (
    <label className="pf-field" htmlFor={domId}>
      <span>{f.label}</span>
      <input
        ref={input}
        id={domId}
        type="text"
        data-field={f.id}
        value={text}
        placeholder={f.placeholder}
        disabled={f.disabled}
        maxLength={2000}
        onChange={(e) => setText(e.currentTarget.value)}
        onBlur={() => {
          if (committed.current) committed.current = false;
          else commit();
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          // Enter commits and hands the keyboard back to the model, as in a number field.
          if (e.key === "Enter") {
            commit();
            committed.current = true;
            e.currentTarget.blur();
          }
        }}
      />
    </label>
  );
}

/** The longest a button ignores clicks while its last press is being handled. */
export const BUSY_MS = 10_000;

function PluginPanelView({ panelKey, fields, units, onChange, onAction }: PluginPanelProps) {
  const domId = (id: string) => `pp-${panelKey.replace(/[^A-Za-z0-9_-]/g, "_")}-${id}`;
  // A button's press still being handled: another click on it is ignored, as is the second
  // click of a double-click (a plugin's "Generate" double-clicked made two of everything).
  const busy = useRef(new Set<string>());
  const press = (e: React.MouseEvent, id: string) => {
    if (e.detail > 1 || busy.current.has(id)) return;
    const r = onAction(id);
    if (r && typeof r.then === "function") {
      busy.current.add(id);
      // Until the press is handled, or BUSY_MS at most: a handler that never settles must not
      // leave its button dead until the page is reloaded.
      const timer = setTimeout(() => busy.current.delete(id), BUSY_MS);
      const done = () => {
        clearTimeout(timer);
        busy.current.delete(id);
      };
      r.then(done, done);
    }
  };
  const buttons: Extract<PanelField, { type: "button" }>[] = [];
  const out: React.ReactNode[] = [];
  const flush = (k: string) => {
    if (!buttons.length) return;
    const row = buttons.splice(0);
    out.push(
      <div className="btnrow" key={`b-${k}`}>
        {row.map((b) => (
          <button key={b.id} type="button" className={`btn${b.primary ? " primary" : ""}`} data-action={b.id} disabled={b.disabled} onClick={(e) => press(e, b.id)}>
            {b.label}
          </button>
        ))}
      </div>,
    );
  };
  fields.forEach((f, i) => {
    const k = f.id ?? `${f.type}-${i}`;
    if (f.type === "button") {
      buttons.push(f);
      return;
    }
    flush(k);
    switch (f.type) {
      case "number":
        out.push(<NumberField key={k} f={f} units={units} domId={domId(f.id)} onChange={(v) => onChange(f.id, v)} />);
        return;
      case "text":
        out.push(<TextField key={k} f={f} domId={domId(f.id)} onChange={(v) => onChange(f.id, v)} />);
        return;
      case "select":
        out.push(
          <label className="pf-field" key={k} htmlFor={domId(f.id)}>
            <span>{f.label}</span>
            <select id={domId(f.id)} data-field={f.id} value={f.value} disabled={f.disabled} onChange={(e) => onChange(f.id, e.currentTarget.value)}>
              {f.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>,
        );
        return;
      case "section":
        out.push(
          <button
            type="button"
            key={k}
            className={`pf-section${f.value ? " open" : ""}`}
            data-section={f.id}
            aria-expanded={f.value}
            disabled={f.disabled}
            onClick={() => onChange(f.id, !f.value)}
          >
            {/* One line when folded: the label, its summary cut to fit (whole on hover), the arrow. */}
            <span className="pf-section-head" title={f.summary && !f.value ? f.summary : undefined}>
              <span className="pf-section-label">{f.label}</span>
              {f.summary ? <span className="pf-section-summary">{f.summary}</span> : null}
              <span className="pf-chevron" aria-hidden="true">
                {f.value ? "\u25BE" : "\u25B8"}
              </span>
            </span>
          </button>,
        );
        return;
      case "checkbox":
        out.push(
          <label className="pf-check" key={k}>
            <input type="checkbox" data-field={f.id} checked={f.value} disabled={f.disabled} onChange={(e) => onChange(f.id, e.currentTarget.checked)} />
            <span>{f.label}</span>
          </label>,
        );
        return;
      case "table":
        out.push(
          <div className="pf-table-wrap" key={k}>
            <table className="pf-table" data-table={f.id}>
              <thead>
                <tr>
                  {f.columns.map((c, ci) => (
                    <th key={ci} style={{ textAlign: f.align?.[ci] ?? "left" }}>
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {f.rows.map((r, ri) => (
                  <tr key={ri}>
                    {r.map((cell, ci) => (
                      <td key={ci} style={{ textAlign: f.align?.[ci] ?? "left" }} title={cell.length > 18 ? cell : undefined}>
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>,
        );
        return;
      case "note":
        out.push(
          f.more ? (
            <div className="pf-notebox" key={k}>
              <p className={`pf-note ${f.tone}`} data-note={f.id}>
                {f.text}
              </p>
              <details className="pf-why">
                <summary>Why?</summary>
                <p className={`pf-note ${f.tone}`}>{f.more}</p>
              </details>
            </div>
          ) : (
            <p className={`pf-note ${f.tone}`} key={k} data-note={f.id}>
              {f.text}
            </p>
          ),
        );
        return;
      case "image":
        out.push(<img className="pf-image" key={k} src={f.src} alt={f.alt} style={f.width ? { width: Math.min(f.width, 276) } : undefined} />);
        return;
    }
  });
  flush("end");
  return <div className="plugin-panel">{out}</div>;
}

/**
 * Lane 16: a panel redraws only when its own fields (or the units) change, not on every
 * change anywhere in the plugin system (another plugin's request used to redraw every
 * table cell of every panel). The callbacks name the panel by its key, so the first ones
 * stay right.
 */
export const PluginPanel = memo(PluginPanelView, (a, b) => a.panelKey === b.panelKey && a.fields === b.fields && a.units === b.units);

import { forwardRef, useCallback, useEffect, useState, type CSSProperties } from "react";
import { setAsideNote } from "../lib/autosave";
import { answerOnce } from "./answerOnce";
import { FLAT_SIZES, SOLID_SIZES, valueUnitKind, type ToolDef } from "../lib/tools";
import { unitInfo, type UnitSystem } from "../lib/units";
import { UnitPicker } from "./UnitPicker";
import { dismissUnitsHint, UnitsHint, unitsHintDismissed } from "./UnitsHint";

export interface ValueBarProps {
  tool: ToolDef;
  value: string;
  onChange: (v: string) => void;
  onCommit: (v: string) => void;
  onCancel: () => void;
  units: UnitSystem;
  /** The unit picker's choice (lane 24; the chip used to cycle). */
  onUnits: (u: UnitSystem) => void;
  /** Overrides the tool hint, e.g. to report a parse error or a kernel result. */
  message: StatusMessage | null;
  /** Lane 64 (#94): unsaved work set aside whose offer is not on the line now: a reminder
   * after the message, and the click that shows the offer again. */
  setAside?: { count: number; onShow: () => void } | null;
  /** True while nothing is drawn: the status line then names the units and offers the picker. */
  empty?: boolean;
  /** Lane 24: the browser demo's first-run hint about units (never in the desktop app). */
  firstRunHint?: boolean;
  /** Lane 24: Edit > Units opens the same picker; a change of this number opens it. */
  openPicker?: number;
  /** #144: whole seconds the kernel has been working on what it was last asked, once that
   * passes about a second (null: it is not, or not yet). The status line then says only
   * that something is running, in place of the last step's words, which come back when it
   * answers. A message with buttons (an import's Cancel, an offer) is left as it is. */
  busy?: number | null;
}

/** A status-line message; `actions` render as buttons after the text ("Restore unsaved work?"). */
export interface StatusMessage {
  text: string;
  error: boolean;
  actions?: { label: string; run: () => void }[];
  /** Lane 64: this is the "Restore unsaved work?" offer (no reminder of it is shown beside it). */
  offer?: boolean;
  /** #115: after Restore, the start-up file that waited, with its Open button: shown over the
   * model area too (src/components/StartupNotice.tsx). */
  startup?: boolean;
}

/** The Value Control Box: type mid-gesture, press Enter. */
export const ValueBar = forwardRef<HTMLInputElement, ValueBarProps>(function ValueBar(
  { tool, value, onChange, onCommit, onCancel, units, onUnits, message, setAside = null, empty = false, firstRunHint = false, openPicker = 0, busy = null },
  ref,
) {
  const info = unitInfo(units);
  // Lane 23b: a factor or a count has no unit, an angle is in degrees (lib/tools.ts).
  const kind = valueUnitKind(tool.vcb);
  // #78: two or three sizes need more room than one value, and are read whole.
  const sizes = tool.vcb === SOLID_SIZES || tool.vcb === FLAT_SIZES;
  const [picking, setPicking] = useState(false);
  const [hint, setHint] = useState(() => firstRunHint && !unitsHintDismissed());
  const dismiss = useCallback(() => {
    setHint(false);
    dismissUnitsHint();
  }, []);
  const open = useCallback(() => {
    setPicking(true);
    // Opening the picker is finding the units: the hint has done its job.
    setHint((h) => {
      if (h) dismissUnitsHint();
      return false;
    });
  }, []);
  const close = useCallback(() => setPicking(false), []);
  useEffect(() => {
    if (openPicker > 0) open();
  }, [openPicker, open]);
  const pick = (u: UnitSystem) => {
    setPicking(false);
    onUnits(u);
  };
  // The status line names the units while the document is empty: a first look at the app
  // finds them where the eye lands (lane 24, issue #13), and the sentence is the click.
  const unitsLine = empty && !message;
  const working = busy !== null && !message?.actions?.length;
  const err = !working && !!message?.error;
  return (
    <footer className="vcb">
      <div className={err ? "hint err" : "hint"} id="hint" role="status" aria-live="polite" data-busy={working ? "true" : undefined}>
        {/* #144: the status line is a live region (role="status"). The seconds are aria-hidden,
            so they are not in its accessible text, which stays "Working…" while the count
            changes: a reader is not given a new text every second. */}
        <b>{err ? "Can't do that." : `${tool.label}.`}</b>{" "}
        {working ? (
          <>
            Working… <span aria-hidden="true">{busy} s</span>
          </>
        ) : message ? (
          message.text
        ) : (
          tool.hint
        )}
        {message?.actions?.map((a) => (
          // #145: one answer per click or key press, as on the notice over the model.
          <button key={a.label} type="button" className="hint-action" onClick={answerOnce(a.run)}>
            {a.label}
          </button>
        ))}
        {setAside && setAside.count > 0 ? (
          <button type="button" className="hint-action hint-offers" data-testid="hint-offers" title="Show the offer to restore or discard it" onClick={setAside.onShow}>
            {setAsideNote(setAside.count)}
          </button>
        ) : null}
        {unitsLine ? (
          <button type="button" className="hint-action hint-units" data-testid="hint-units" title="Choose the units lengths are typed and shown in" onClick={open}>
            Units: {info.name}. Click to change.
          </button>
        ) : null}
      </div>
      {/* Always visible, as rendered in the approved mock (its `hidden` toggle never applied
          because .vcb label sets display:flex). Tools without a typed value show it read-only. */}
      <div className="vcb-box">
      <label id="vcbLabel" className={sizes ? "sizes" : tool.vcb ? undefined : "idle"}>
        <span id="vcbName">{tool.vcb ?? "Measurements"}</span>{" "}
        <input
          id="vcb"
          ref={ref}
          value={value}
          readOnly={!tool.vcb}
          aria-label="Value"
          aria-describedby="vcbName"
          style={{ "--chars": value.length } as CSSProperties}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            // #78: read-only, it keeps no key: Enter and Esc are the app's (src/App.tsx).
            if (!tool.vcb && e.currentTarget.readOnly) return;
            if (e.key === "Enter") {
              e.preventDefault();
              onCommit(value);
            } else if (e.key === "Escape") {
              e.preventDefault();
              onCancel();
            }
          }}
        />{" "}
        {kind === "length" ? (
          <button
            type="button"
            className="units"
            title={`Units: ${info.name}. Click to change.`}
            aria-label={`Units: ${info.name}. Click to change.`}
            aria-haspopup="menu"
            aria-expanded={picking}
            onClick={(e) => {
              e.preventDefault();
              if (picking) close();
              else open();
            }}
          >
            {info.short}
          </button>
        ) : kind === "angle" ? (
          <span className="units unitless" data-testid="vcb-unit" title="Degrees">
            °
          </span>
        ) : (
          <span className="units unitless" data-testid="vcb-unit" title="A factor or a count: no unit" />
        )}
      </label>
      {/* Outside the label: a click on them must not land in the input. */}
      {picking ? <UnitPicker units={units} onPick={pick} onClose={close} /> : null}
      {hint && !picking ? <UnitsHint onDismiss={dismiss} /> : null}
      </div>
    </footer>
  );
});

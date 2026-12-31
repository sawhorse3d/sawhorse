// Settings (lane 15, Edit > Settings…): the render service's address. Renders are off until
// one is set and answers its health check; one line says which it is.
//
// #205: the interface scale and a high-contrast palette, for older users and for people who
// do not see sharply. Both are per-device and kept in localStorage via src/lib/a11y.ts; the
// stylesheets read the attributes they set on <html>.
import { useRef, useState } from "react";
import { checkServiceUrl, gateLine, type GateStatus } from "../credits/gate";
import {
  applyA11y,
  CONTRASTS,
  loadContrast,
  loadUiScale,
  saveContrast,
  saveUiScale,
  UI_SCALES,
  type Contrast,
  type UiScale,
} from "../lib/a11y";
import { useDialogFit } from "./inWindow";

export interface SettingsDialogProps {
  url: string | null;
  status: GateStatus;
  onUrl: (url: string | null) => void;
  onRecheck: () => void;
  onClose: () => void;
}

export function SettingsDialog({ url, status, onUrl, onRecheck, onClose }: SettingsDialogProps) {
  const ref = useDialogFit(useRef<HTMLElement>(null));
  const [text, setText] = useState(url ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [scale, setScale] = useState<UiScale>(() => loadUiScale());
  const [contrast, setContrast] = useState<Contrast>(() => loadContrast());

  const chooseScale = (v: UiScale) => {
    setScale(v);
    saveUiScale(v);
    applyA11y(v, contrast);
  };

  const chooseContrast = (v: Contrast) => {
    setContrast(v);
    saveContrast(v);
    applyA11y(scale, v);
  };

  // Save (at the foot of the dialog) commits everything on screen: the render address and,
  // as a belt-and-braces, the display settings already applied on each click.
  const save = () => {
    applyA11y(scale, contrast);
    saveUiScale(scale);
    saveContrast(contrast);
    const r = checkServiceUrl(text);
    if (!r.ok) {
      setErr(r.error);
      return;
    }
    setErr(null);
    setText(r.url);
    onUrl(r.url || null);
  };
  return (
    <section
      ref={ref}
      className="name-dialog settings-dialog"
      role="dialog"
      aria-label="Settings"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onClose();
      }}
    >
      <header>
        <b>Settings</b>
      </header>
      <h5>Display</h5>
      <div className="a11y-row" role="group" aria-label="Interface size">
        <span>Interface size</span>
        <div className="a11y-seg">
          {UI_SCALES.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={scale === s}
              title={`Draw the buttons, icons and labels at ${s}%`}
              onClick={() => chooseScale(s)}
            >
              {s}%
            </button>
          ))}
        </div>
      </div>
      <div className="a11y-row" role="group" aria-label="Contrast">
        <span>Contrast</span>
        <div className="a11y-seg">
          {CONTRASTS.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={contrast === c}
              title={c === "high" ? "Darker text and stronger lines, for low vision" : "The standard colours"}
              onClick={() => chooseContrast(c)}
            >
              {c === "high" ? "High" : "Normal"}
            </button>
          ))}
        </div>
      </div>
      <p className="note">Interface size and contrast are saved on this device only and do not change the model.</p>

      <h5>Renders</h5>
      <label>
        <span>Render service</span>
        <input
          aria-label="Render service address"
          value={text}
          size={34}
          placeholder="https://render.example.com"
          onChange={(e) => setText(e.currentTarget.value)}
          onKeyDown={(e) => e.key === "Enter" && save()}
        />
      </label>
      {err ? <p className="note err">{err}</p> : null}
      <p className="note" data-testid="render-gate" data-status={status}>
        {gateLine(status, url)}
      </p>
      <p className="note">Saved on this device only. A render sends the current view (depth, edges and a clay image) and your prompt to that service; nothing else leaves the app.</p>
      <div className="btnrow">
        <button type="button" className="btn primary" onClick={save}>
          Save
        </button>
        <button type="button" className="btn" disabled={!url} onClick={onRecheck} title="Ask the service again">
          Check again
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setText("");
            setErr(null);
            onUrl(null);
          }}
        >
          Clear
        </button>
        <button type="button" className="btn" onClick={onClose}>
          Done
        </button>
      </div>
    </section>
  );
}

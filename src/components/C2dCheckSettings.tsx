// "Check settings" under the Carbide Create check: what the file cannot say (how the parts are
// held, how far a cut goes through, whether the sheet chips). The settings are the caller's
// (src/c2d/options.ts); this only shows them and says each change. Closed until opened.
import { useId, useState } from "react";
import { clampThrough, HOLDS, THROUGH_MAX, THROUGH_MIN, type CheckOptions, type Hold } from "../c2d/options";

const HOLD_LABEL: Record<Hold, string> = { unsaid: "Not said", tabs: "Tabs", skin: "Onion skin", other: "Tape, screws or vacuum" };

export function C2dCheckSettings({ options, onChange }: { options: CheckOptions; onChange: (o: CheckOptions) => void }) {
  const id = useId();
  // What is typed in the mm box; a half-typed number is kept as typed until the box is left.
  const [typed, setTyped] = useState(String(options.through));
  const through = (text: string) => {
    setTyped(text);
    const n = Number(text);
    if (text.trim() !== "" && Number.isFinite(n)) onChange({ ...options, through: clampThrough(n) });
  };
  return (
    <details className="c2d-settings">
      <summary>Check settings</summary>
      <div className="c2d-row">
        <label htmlFor={`${id}-hold`}>Parts held by</label>
        <select id={`${id}-hold`} data-testid="c2d-hold" value={options.hold} onChange={(e) => onChange({ ...options, hold: e.currentTarget.value as Hold })}>
          {HOLDS.map((h) => (
            <option key={h} value={h}>
              {HOLD_LABEL[h]}
            </option>
          ))}
        </select>
      </div>
      <div className="c2d-row">
        <label htmlFor={`${id}-through`}>Cut through by</label>
        <span className="c2d-mm">
          <input
            id={`${id}-through`}
            type="number"
            data-testid="c2d-through"
            min={THROUGH_MIN}
            max={THROUGH_MAX}
            step={0.1}
            value={typed}
            onChange={(e) => through(e.currentTarget.value)}
            onBlur={() => setTyped(String(options.through))}
          />
          mm
        </span>
      </div>
      <label className="c2d-chips">
        <input type="checkbox" data-testid="c2d-chips" checked={options.chips} onChange={(e) => onChange({ ...options, chips: e.currentTarget.checked })} />
        <span>Sheet chips easily (melamine, laminate)</span>
      </label>
    </details>
  );
}

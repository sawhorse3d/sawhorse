// Project setup: the few questions that used to be answered in four places, asked once at the
// start of a project, in order. Nothing is changed until Apply; then one Apply sets the stock
// library and nesting (one undo step), CNC setup and the cabinet panel (src/cam/project.ts).
import { useMemo, useState } from "react";
import type { Nesting } from "../kernel/types";
import { ROLES, defaultBits, drawnCheck, setupProblem, stockPlan, type Head, type ProjectSetup, PROJECT_BITS } from "../cam/project";
import type { Tool } from "../cam/tools";
import { exactU, type Units } from "../nesting/format";
import type { UnitSystem } from "../lib/units";
import { LenInput, NumInput } from "./CncSetupDialog";

export interface ProjectSetupDialogProps {
  units: UnitSystem;
  rounding: Units;
  nesting: Nesting | null;
  /** CNC setup's bits, with the project bits added. */
  tools: Tool[];
  initial: ProjectSetup;
  onApply: (s: ProjectSetup) => void;
  onClose: () => void;
}

type Step = "hardware" | "head" | "stock" | "check" | "bits";

const IN = 0.0254;
const isMetric = (u: UnitSystem) => u === "mm" || u === "cm" || u === "m";

/** A thickness as the calipers read it: 0.752 in, 19.10 mm. */
const caliper = (m: number, metric: boolean) => (metric ? `${(m * 1000).toFixed(2)} mm` : `${(m / IN).toFixed(3)} in`);

export function ProjectSetupDialog(p: ProjectSetupDialogProps) {
  const [s, setS] = useState<ProjectSetup>(p.initial);
  const [step, setStep] = useState<Step>("hardware");
  const metric = isMetric(p.units);
  const set = (patch: Partial<ProjectSetup>) => setS((x) => ({ ...x, ...patch }));
  const steps: [Step, string][] = [
    ["hardware", "1 · Hardware"],
    ...(s.cnc ? ([["head", "2 · Router"]] as [Step, string][]) : []),
    ["stock", `${s.cnc ? 3 : 2} · Stock`],
    ["check", `${s.cnc ? 4 : 3} · Check`],
    ...(s.cnc ? ([["bits", "5 · Bits"]] as [Step, string][]) : []),
  ];
  const at = Math.max(0, steps.findIndex(([id]) => id === step));
  const last = at === steps.length - 1;
  const problem = setupProblem(s, p.tools);
  const toolOf = (id: string | null) => p.tools.find((t) => t.id === id) ?? null;
  const plan = useMemo(() => (p.nesting && s.thickness.carcass !== null ? stockPlan(p.nesting.library, s, metric, toolOf(s.profile)?.diameter ?? null) : null), [p.nesting, s, metric]); // eslint-disable-line react-hooks/exhaustive-deps
  const drawn = useMemo(() => drawnCheck(p.nesting, s), [p.nesting, s]);

  const setHead = (head: Head) => {
    const d = defaultBits(head);
    const other = new Set(PROJECT_BITS.filter((b) => b.head !== "both" && b.head !== head).map((b) => b.id));
    const pick = (id: string | null, fallback: string | null) => (id === null || other.has(id) ? fallback : id);
    set({ head, owned: [...new Set([...s.owned.filter((id) => !other.has(id)), ...d.owned])], profile: pick(s.profile, d.profile), pocket: pick(s.pocket, d.pocket), narrow: pick(s.narrow, d.narrow), hole: pick(s.hole, d.hole) });
  };
  const setThickness = (role: (typeof ROLES)[number]["id"], v: number | null) => set({ thickness: { ...s.thickness, [role]: v } });
  const owned = p.tools.filter((t) => s.owned.includes(t.id) && t.diameter !== null);
  const bitPick = (label: string, key: "profile" | "pocket" | "narrow" | "hole", optional: boolean) => (
    <label>
      <span>{label}</span>
      <select aria-label={label} data-field={`bit-${key}`} value={s[key] ?? ""} onChange={(e) => set({ [key]: e.currentTarget.value || null })}>
        {optional || s[key] === null ? <option value="">{optional ? "None" : "Pick a bit"}</option> : null}
        {owned.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <section
      className="name-dialog stock-dialog cam-dialog project-dialog"
      role="dialog"
      aria-label="Project setup"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") p.onClose();
      }}
    >
      <header>
        <b>Project setup</b>
        <small> what you're cutting on and with, once</small>
      </header>
      <div className="tabs cam-tabs" role="tablist" aria-label="Project setup">
        {steps.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={step === id} data-tab={id} onClick={() => setStep(id)}>
            {label}
          </button>
        ))}
      </div>

      {step === "hardware" ? (
        <div role="tabpanel" aria-label="Hardware" className="cam-panel">
          <label className="check">
            <input type="checkbox" checked={s.cnc} onChange={(e) => set({ cnc: e.currentTarget.checked })} data-field="cnc" />
            <span>CNC: Shapeoko 5 Pro 4×4</span>
          </label>
          <label className="check">
            <input type="checkbox" checked={s.tableSaw} onChange={(e) => set({ tableSaw: e.currentTarget.checked })} data-field="table-saw" />
            <span>Table saw</span>
          </label>
          {s.cnc && s.tableSaw ? (
            <label className="check" style={{ marginLeft: 20 }}>
              <input type="checkbox" checked={s.finishOnSaw} onChange={(e) => set({ finishOnSaw: e.currentTarget.checked })} data-field="finish-saw" />
              <span>CNC does dados and holes, the saw cuts the outlines</span>
            </label>
          ) : null}
          <label className="check">
            <input type="checkbox" checked={s.trackSaw} onChange={(e) => set({ trackSaw: e.currentTarget.checked })} data-field="track-saw" />
            <span>Track saw: parts too big for the bed, from 4×8</span>
          </label>
        </div>
      ) : null}

      {step === "head" ? (
        <div role="tabpanel" aria-label="Router" className="cam-panel">
          <label className="check">
            <input type="radio" name="head" checked={s.head === "router"} onChange={() => setHead("router")} data-field="head-router" />
            <span>Carbide Compact Router</span>
          </label>
          <label className="check">
            <input type="radio" name="head" checked={s.head === "spindle"} onChange={() => setHead("spindle")} data-field="head-spindle" />
            <span>VFD spindle</span>
          </label>
          {s.head === "spindle" ? <NumInput label="Spindle RPM" value={s.spindleRpm} onCommit={(v) => set({ spindleRpm: v })} placeholder="unknown" field="spindle-rpm" integer /> : null}
        </div>
      ) : null}

      {step === "stock" ? (
        <div role="tabpanel" aria-label="Stock" className="cam-panel">
          <div className="cam-form">
            <LenInput label="Sheet width" value={s.sheet.width} units={p.units} onCommit={(v) => v !== null && set({ sheet: { ...s.sheet, width: v } })} field="sheet-width" />
            <LenInput label="Sheet length" value={s.sheet.length} units={p.units} onCommit={(v) => v !== null && set({ sheet: { ...s.sheet, length: v } })} field="sheet-length" />
          </div>
          <h5>Measured with calipers</h5>
          <div className="cam-form">
            {ROLES.map((r) => (
              <LenInput key={r.id} label={r.label} value={s.thickness[r.id]} units={p.units} onCommit={(v) => setThickness(r.id, v)} placeholder={r.id === "carcass" ? (metric ? "e.g. 19.1 mm" : "e.g. 0.752") : "not used"} field={`t-${r.id}`} />
            ))}
          </div>
          <p className="note">Dados, grooves and cabinet parts are cut to these numbers. Leave a sheet empty if this project doesn't use it.</p>
        </div>
      ) : null}

      {step === "check" ? (
        <div role="tabpanel" aria-label="Check" className="cam-panel">
          {plan ? (
            <>
              <h5>Sheets</h5>
              <ul className="project-list" aria-label="Sheet changes">
                {plan.lines.length ? (
                  plan.lines.map((l) => (
                    <li key={l.name}>
                      {l.name}: {l.from === null ? "added at " : `${caliper(l.from, metric)} → `}
                      <b>{caliper(l.to, metric)}</b>
                    </li>
                  ))
                ) : (
                  <li>Already at these thicknesses.</li>
                )}
              </ul>
            </>
          ) : (
            <p className="note">Type the carcass thickness under Stock first.</p>
          )}
          {drawn.length ? (
            <>
              <h5>Parts in the model</h5>
              <ul className="project-list" aria-label="Parts by thickness">
                {drawn.map((d) => (
                  <li key={d.drawn} className={d.status === "ok" ? undefined : "err"} data-status={d.status}>
                    {d.status === "ok" ? "✓ " : "⚠ "}
                    {exactU(d.drawn, p.rounding)}: {d.parts.length} {d.parts.length === 1 ? "part" : "parts"}
                    {d.status === "off" && d.sheet !== null ? <small> drawn at {caliper(d.drawn, metric)}, your sheet is {caliper(d.sheet, metric)}: rebuild these cabinets (Cabinet panel › 4 · Materials) before cutting.</small> : null}
                    {d.status === "none" ? <small> no measured sheet this thick.</small> : null}
                    <small className="note"> {d.parts.slice(0, 6).join(", ")}{d.parts.length > 6 ? "…" : ""}</small>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
      ) : null}

      {step === "bits" ? (
        <div role="tabpanel" aria-label="Bits" className="cam-panel">
          <h5>In hand</h5>
          {p.tools.map((t) => {
            const pb = PROJECT_BITS.find((b) => b.id === t.id);
            return (
              <label key={t.id} className="check">
                <input type="checkbox" checked={s.owned.includes(t.id)} disabled={t.diameter === null} onChange={(e) => set({ owned: e.currentTarget.checked ? [...s.owned, t.id] : s.owned.filter((x) => x !== t.id) })} data-field={`own-${t.id}`} />
                <span>
                  {t.name}
                  {pb?.head === "spindle" ? <small> (spindle)</small> : null}
                </span>
              </label>
            );
          })}
          <h5>Which bit for what</h5>
          {bitPick("Outlines", "profile", false)}
          {bitPick("Dados", "pocket", true)}
          {bitPick("Dados it can't cut", "narrow", true)}
          {bitPick("Holes", "hole", true)}
        </div>
      ) : null}

      {last && problem ? <p className="note err" data-problem="">{problem}</p> : null}
      <div className="btnrow">
        {at > 0 ? (
          <button type="button" className="btn" onClick={() => setStep(steps[at - 1][0])}>
            Back
          </button>
        ) : null}
        {last ? (
          <button type="button" className="btn primary" disabled={!!problem} title={problem ?? "Set the stock, nesting, CNC setup and cabinet panel to these answers"} onClick={() => p.onApply(s)} data-action="project-apply">
            Apply
          </button>
        ) : (
          <button type="button" className="btn primary" onClick={() => setStep(steps[at + 1][0])} data-action="project-next">
            Next
          </button>
        )}
        <button type="button" className="btn" onClick={p.onClose}>
          Cancel
        </button>
      </div>
    </section>
  );
}

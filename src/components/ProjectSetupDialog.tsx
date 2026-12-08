// Project setup: the few questions that used to be answered in four places, asked once at the
// start of a project, in order. Nothing is changed until Apply; then one Apply sets the stock
// library and nesting (one undo step), CNC setup and the cabinet panel (src/cam/project.ts).
import { Fragment, useMemo, useState } from "react";
import type { Nesting } from "../kernel/types";
import { FACING_NAME, MORE_CARCASS, NAME_MAX, ROLES, SAVED_PULLS_MAX, defaultBits, drawnCheck, heightGrid, heightsOf, setupProblem, startHeights, startPulls, stockPlan, type DoorPull, type DrawerPull, type Head, type ProjectHeights, type ProjectPulls, type ProjectSetup, PROJECT_BITS } from "../cam/project";
import { KNOWN_PULLS, knownPull } from "../cam/pulls";
import type { Tool } from "../cam/tools";
import { exactU, lenU, type Units } from "../nesting/format";
import type { UnitSystem } from "../lib/units";
import { FINISH_SAW_HELP } from "../nesting/sawFinish";
import { LenInput, NumInput, fieldText } from "./CncSetupDialog";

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

type Step = "hardware" | "head" | "stock" | "bits" | "cabinets" | "check";

const IN = 0.0254;
const isMetric = (u: UnitSystem) => u === "mm" || u === "cm" || u === "m";

/** A thickness as the calipers read it: 0.752 in, 19.10 mm. */
const caliper = (m: number, metric: boolean) => (metric ? `${(m * 1000).toFixed(2)} mm` : `${(m / IN).toFixed(3)} in`);

const HEIGHT_FIELDS: { key: Exclude<keyof ProjectHeights, "ladderStock">; label: string; field: string; ladder?: boolean }[] = [
  { key: "ceiling", label: "Ceiling", field: "h-ceiling" },
  { key: "ceilingGap", label: "Below the ceiling", field: "h-gap" },
  { key: "counter", label: "Counter height", field: "h-counter" },
  { key: "counterThickness", label: "Countertop", field: "h-slab" },
  { key: "ladder", label: "Ladder height", field: "h-ladder", ladder: true },
  { key: "upperBottom", label: "Uppers start at", field: "h-uppers" },
];

/** The No grain box beside a carcass sheet (its parts may turn on it). */
function NoGrain({ checked, onChange, field }: { checked: boolean; onChange: (v: boolean) => void; field: string }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.currentTarget.checked)} data-field={field} />
      <span>No grain</span>
    </label>
  );
}

/** A known pull's option value, so a saved pull's name never matches it. */
const KNOWN_PREFIX = "known:";

/** The three kinds of door, each with the words for its nearer hole's end (src/cam/project.ts DoorPull). */
const DOOR_KINDS: { key: "base" | "wall" | "tall"; label: string; end: string }[] = [
  { key: "base", label: "Base doors", end: "top" },
  { key: "wall", label: "Upper doors", end: "bottom" },
  { key: "tall", label: "Tall doors", end: "bottom" },
];

/** The pulls as the Cabinets step shows them: the hole, each kind of door, drawers, and saved pulls
 * that a rule takes its spacing from. A length that is not typed is not set. */
function PullsFields({ p, units, onChange }: { p: ProjectPulls; units: UnitSystem; onChange: (p: ProjectPulls) => void }) {
  const [name, setName] = useState("");
  const [spacing, setSpacing] = useState<number | null>(null);
  const door = (key: "base" | "wall" | "tall", patch: Partial<DoorPull>) => onChange({ ...p, [key]: { ...p[key], ...patch } });
  const drawer = (patch: Partial<DrawerPull>) => onChange({ ...p, drawer: { ...p.drawer, ...patch } });
  /** Which known pull each rule took, by the rule's label; its note shows while the rule still has its spacing. */
  const [picked, setPicked] = useState<Record<string, string>>({});
  /** A select that takes a rule's spacing from a saved pull or a known one (a known pull also sets the project's pull hole when it has one). */
  const fromSaved = (label: string, current: number, withSpacing: (spacing: number) => ProjectPulls) => {
    const k = knownPull(picked[label] ?? "");
    return (
      <>
        <select aria-label={`${label}: saved pull`} value="" onChange={(e) => {
          const v = e.currentTarget.value;
          const known = v.startsWith(KNOWN_PREFIX) ? knownPull(v.slice(KNOWN_PREFIX.length)) : undefined;
          if (known) {
            const next = withSpacing(known.spacing);
            onChange(known.hole === undefined ? next : { ...next, hole: known.hole });
            setPicked((m) => ({ ...m, [label]: known.id }));
            return;
          }
          const x = p.saved.find((q) => q.name === v);
          if (x) onChange(withSpacing(x.spacing));
        }}>
          <option value="">Use a saved pull</option>
          {p.saved.map((q) => (
            <option key={q.name} value={q.name}>
              {q.name}
            </option>
          ))}
          <optgroup label="Known pulls">
            {KNOWN_PULLS.map((q) => (
              <option key={q.id} value={KNOWN_PREFIX + q.id}>
                {q.name}
              </option>
            ))}
          </optgroup>
        </select>
        {k && Math.abs(current - k.spacing) < 1e-9 ? <p className="note" data-pull-note={k.id}>{k.note}</p> : null}
      </>
    );
  };
  const save = () => {
    const n = name.trim();
    if (!n || spacing === null || p.saved.length >= SAVED_PULLS_MAX || p.saved.some((k) => k.name === n)) return;
    onChange({ ...p, saved: [...p.saved, { name: n, spacing }] });
    setName("");
    setSpacing(null);
  };
  return (
    <>
      <div className="cam-form">
        <LenInput label="Pull hole" value={p.hole} units={units} onCommit={(v) => v !== null && onChange({ ...p, hole: v })} field="pull-hole" />
      </div>
      {DOOR_KINDS.map(({ key, label, end }) => (
        <Fragment key={key}>
          <p className="note">{label}</p>
          <div className="cam-form" data-pulls={key}>
            <label>
              <span>{`${label}: pull`}</span>
              <select aria-label={`${label}: pull`} data-field={`pull-${key}-type`} value={p[key].type} onChange={(e) => door(key, { type: e.currentTarget.value as DoorPull["type"] })}>
                <option value="vertical">Vertical</option>
                <option value="horizontal">Horizontal</option>
                <option value="none">None</option>
              </select>
            </label>
            <LenInput label={`${label}: hole spacing`} value={p[key].spacing} units={units} onCommit={(v) => v !== null && door(key, { spacing: v })} field={`pull-${key}-spacing`} />
            {fromSaved(`${label}: hole spacing`, p[key].spacing, (x) => ({ ...p, [key]: { ...p[key], spacing: x } }))}
            <LenInput label={`${label}: nearer hole from the ${end}`} value={p[key].end} units={units} onCommit={(v) => v !== null && door(key, { end: v })} field={`pull-${key}-end`} />
            <LenInput label={`${label}: from the edge`} value={p[key].edge} units={units} onCommit={(v) => v !== null && door(key, { edge: v })} field={`pull-${key}-edge`} />
          </div>
        </Fragment>
      ))}
      <p className="note">Drawers</p>
      <div className="cam-form" data-pulls="drawer">
        <label>
          <span>Drawers: pull</span>
          <select aria-label="Drawers: pull" data-field="pull-drawer-type" value={p.drawer.type} onChange={(e) => drawer({ type: e.currentTarget.value as DrawerPull["type"] })}>
            <option value="center">Centred</option>
            <option value="top">Near the top</option>
            <option value="none">None</option>
          </select>
        </label>
        <LenInput label="Drawers: hole spacing" value={p.drawer.spacing} units={units} onCommit={(v) => v !== null && drawer({ spacing: v })} field="pull-drawer-spacing" />
        {fromSaved("Drawers: hole spacing", p.drawer.spacing, (x) => ({ ...p, drawer: { ...p.drawer, spacing: x } }))}
        {p.drawer.type === "top" ? <LenInput label="Drawers: from the top" value={p.drawer.fromTop} units={units} onCommit={(v) => v !== null && drawer({ fromTop: v })} field="pull-drawer-from-top" /> : null}
        <LenInput label="Drawers: two pulls from" value={p.drawer.twoAt > 0 ? p.drawer.twoAt : null} units={units} placeholder="never" onCommit={(v) => drawer({ twoAt: v ?? 0 })} field="pull-drawer-two" />
      </div>
      <p className="note">Saved pulls</p>
      {p.saved.length ? (
        <ul className="project-list" aria-label="Saved pulls">
          {p.saved.map((k) => (
            <li key={k.name}>
              {k.name}: <b>{fieldText(k.spacing, isMetric(units))}</b>
              <button type="button" className="btn" aria-label={`Remove ${k.name}`} onClick={() => onChange({ ...p, saved: p.saved.filter((x) => x.name !== k.name) })}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {p.saved.length < SAVED_PULLS_MAX ? (
        <div className="cam-form">
          <label>
            <span>Saved pull name</span>
            <input aria-label="Saved pull name" value={name} maxLength={NAME_MAX} style={{ width: 150 }} onChange={(e) => setName(e.currentTarget.value)} />
          </label>
          <LenInput label="Saved pull spacing" value={spacing} units={units} onCommit={(v) => setSpacing(v)} field="pull-saved-spacing" />
          <button type="button" className="btn" disabled={!name.trim() || spacing === null} onClick={save} data-action="pull-save">
            Save pull
          </button>
        </div>
      ) : null}
    </>
  );
}

export function ProjectSetupDialog(p: ProjectSetupDialogProps) {
  const [s, setS] = useState<ProjectSetup>(p.initial);
  const [step, setStep] = useState<Step>("hardware");
  const metric = isMetric(p.units);
  const set = (patch: Partial<ProjectSetup>) => setS((x) => ({ ...x, ...patch }));
  // The numbers run in order, with the CNC steps (Router, Bits) or without.
  const order: [Step, string][] = [
    ["hardware", "Hardware"],
    ...(s.cnc ? ([["head", "Router"]] as [Step, string][]) : []),
    ["stock", "Stock"],
    ...(s.cnc ? ([["bits", "Bits"]] as [Step, string][]) : []),
    ["cabinets", "Cabinets"],
    ["check", "Check"],
  ];
  const steps: [Step, string][] = order.map(([id, name], i) => [id, `${i + 1} · ${name}`]);
  const at = Math.max(0, steps.findIndex(([id]) => id === step));
  const last = at === steps.length - 1;
  const problem = setupProblem(s, p.tools);
  const toolOf = (id: string | null) => p.tools.find((t) => t.id === id) ?? null;
  const plan = useMemo(() => (p.nesting && s.thickness.carcass !== null ? stockPlan(p.nesting.library, s, metric, toolOf(s.profile)?.diameter ?? null) : null), [p.nesting, s, metric]); // eslint-disable-line react-hooks/exhaustive-deps
  // With more than one carcass sheet, the ones already right are listed too.
  const unchanged = plan && s.moreCarcass.length ? plan.measured.filter((m) => !plan.lines.some((l) => l.name === m.stock)) : [];
  // "Base boxes 31 5/16 in, uppers 39 in, tall 89 1/2 in", from the one place the arithmetic lives.
  const readout = s.heights ? (() => { const r = heightsOf(s.heights, s.base, heightGrid(metric)); return `${s.base === "frame" ? "Base boxes" : "Base cabinets"} ${lenU(r.baseBox, p.rounding)}${s.base === "frame" ? "" : " with the kick"}, uppers ${lenU(r.upperHeight, p.rounding)}, tall ${lenU(r.tallBox, p.rounding)}`; })() : null;
  const setHeight = (patch: Partial<ProjectHeights>) => s.heights && set({ heights: { ...s.heights, ...patch } });
  const drawn = useMemo(() => drawnCheck(p.nesting, s), [p.nesting, s]);

  const setHead = (head: Head) => {
    const d = defaultBits(head);
    const other = new Set(PROJECT_BITS.filter((b) => b.head !== "both" && b.head !== head).map((b) => b.id));
    const pick = (id: string | null, fallback: string | null) => (id === null || other.has(id) ? fallback : id);
    set({ head, owned: [...new Set([...s.owned.filter((id) => !other.has(id)), ...d.owned])], profile: pick(s.profile, d.profile), pocket: pick(s.pocket, d.pocket), narrow: pick(s.narrow, d.narrow), hole: pick(s.hole, d.hole) });
  };
  const setThickness = (role: (typeof ROLES)[number]["id"], v: number | null) => set({ thickness: { ...s.thickness, [role]: v } });
  const setMore = (i: number, patch: Partial<ProjectSetup["moreCarcass"][number]>) => set({ moreCarcass: s.moreCarcass.map((m, j) => (j === i ? { ...m, ...patch } : m)) });
  const nameField = (label: string, value: string, onChange: (v: string) => void, placeholder: string, field: string) => (
    <label>
      <span>Name</span>
      <input aria-label={label} data-field={field} value={value} placeholder={placeholder} maxLength={NAME_MAX} style={{ width: 150 }} onChange={(e) => onChange(e.currentTarget.value)} />
    </label>
  );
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
            <>
              <label className="check" style={{ marginLeft: 20 }}>
                <input type="checkbox" checked={s.finishOnSaw} onChange={(e) => set({ finishOnSaw: e.currentTarget.checked })} data-field="finish-saw" />
                <span>Finish on the saw</span>
              </label>
              <p className="note" style={{ marginLeft: 20 }}>{FINISH_SAW_HELP}</p>
            </>
          ) : null}
          <label className="check">
            <input type="checkbox" checked={s.trackSaw} onChange={(e) => set({ trackSaw: e.currentTarget.checked })} data-field="track-saw" />
            <span>Track saw: parts too big for the bed, from 4×8</span>
          </label>
          <label className="check">
            <input type="checkbox" checked={s.shopSizes} onChange={(e) => set({ shopSizes: e.currentTarget.checked })} data-field="shop-sizes" />
            <span>{metric ? "Sizes to the whole mm" : "Sizes to 1/32 in"}</span>
          </label>
          <details className="note">
            <summary>Why?</summary>
            Every part you measure or set a saw to is a whole {metric ? "millimetre" : "1/32 in"}, never 22.9566 in. Parts are rounded down, so a joint only gets looser, by at most half a step a side. New cabinets take it; Rows and base frames offers it to the ones made before.
          </details>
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
              <Fragment key={r.id}>
                <LenInput label={r.label} value={s.thickness[r.id]} units={p.units} onCommit={(v) => setThickness(r.id, v)} placeholder={r.id === "carcass" ? (metric ? "e.g. 19.1 mm" : "e.g. 0.752") : "not used"} field={`t-${r.id}`} />
                {r.id === "carcass" ? nameField("Carcass name", s.carcassName, (v) => set({ carcassName: v }), "optional", "carcass-name") : null}
                {r.id === "carcass" ? <NoGrain checked={s.carcassNoGrain} onChange={(v) => set({ carcassNoGrain: v })} field="carcass-no-grain" /> : null}
              </Fragment>
            ))}
          </div>
          {s.moreCarcass.map((m, i) => (
            <div className="cam-form" key={i} data-row={`carcass-${i + 2}`}>
              <LenInput label={`Carcass ${i + 2}`} value={m.thickness} units={p.units} onCommit={(v) => setMore(i, { thickness: v })} placeholder={metric ? "e.g. 18 mm" : "e.g. 0.709"} field={`t-carcass-${i + 2}`} />
              {nameField(`Carcass ${i + 2} name`, m.name, (v) => setMore(i, { name: v }), "required", `carcass-name-${i + 2}`)}
              <NoGrain checked={m.noGrain === true} onChange={(v) => setMore(i, { noGrain: v })} field={`carcass-no-grain-${i + 2}`} />
              <button type="button" className="btn" aria-label={`Remove carcass ${i + 2}`} onClick={() => set({ moreCarcass: s.moreCarcass.filter((_, j) => j !== i) })} data-action={`carcass-remove-${i + 2}`}>
                Remove
              </button>
            </div>
          ))}
          {s.moreCarcass.length < MORE_CARCASS ? (
            <div className="btnrow">
              <button type="button" className="btn" onClick={() => set({ moreCarcass: [...s.moreCarcass, { name: "", thickness: null }] })} data-action="carcass-add">
                Add a carcass sheet
              </button>
            </div>
          ) : null}
          <p className="note">Dados, grooves and cabinet parts are cut to these numbers. Leave a sheet empty if this project doesn't use it.</p>
          <details>
            <summary>Why?</summary>
            <p className="note">A laminate has no grain, so a part cut from a sheet with no grain may turn 90 degrees on it, and fewer sheets are needed. Plain birch plywood has grain: leave its box off.</p>
          </details>
        </div>
      ) : null}

      {step === "cabinets" ? (
        <div role="tabpanel" aria-label="Cabinets" className="cam-panel">
          <h5>Base</h5>
          <label className="check">
            <input type="radio" name="base" checked={s.base === "toekick"} onChange={() => set({ base: "toekick" })} data-field="base-toekick" />
            <span>Toe kick in each cabinet</span>
          </label>
          <label className="check">
            <input type="radio" name="base" checked={s.base === "frame"} onChange={() => set({ base: "frame" })} data-field="base-frame" />
            <span>Ladder base, no toe kicks</span>
          </label>
          <label className="check">
            <input type="checkbox" checked={!!s.heights} onChange={(e) => set({ heights: e.currentTarget.checked ? (s.heights ?? startHeights(metric)) : null })} data-field="heights-on" />
            <span>Set the heights</span>
          </label>
          {s.heights ? (
            <>
              <div className="cam-form">
                {HEIGHT_FIELDS.filter((f) => !f.ladder || s.base === "frame").map((f) => (
                  <Fragment key={f.key}>
                    <LenInput label={f.label} value={s.heights![f.key]} units={p.units} onCommit={(v) => v !== null && setHeight({ [f.key]: v })} field={f.field} />
                    {f.key === "ladder" ? (
                      <label>
                        <span>Ladder stock</span>
                        <select aria-label="Ladder stock" data-field="h-ladder-stock" value={s.heights!.ladderStock} onChange={(e) => setHeight({ ladderStock: e.currentTarget.value === "plywood" ? "plywood" : "lumber" })}>
                          <option value="lumber">2x4 lumber</option>
                          <option value="plywood">Plywood strips</option>
                        </select>
                      </label>
                    ) : null}
                  </Fragment>
                ))}
              </div>
              <p className="note" data-readout="cabinets">{readout}</p>
            </>
          ) : null}
          <h5>Pulls</h5>
          <label className="check">
            <input type="checkbox" checked={!!s.pulls} onChange={(e) => set({ pulls: e.currentTarget.checked ? (s.pulls ?? startPulls(metric)) : null })} data-field="pulls-on" />
            <span>Set the pulls</span>
          </label>
          {s.pulls ? <PullsFields p={s.pulls} units={p.units} onChange={(pulls) => set({ pulls })} /> : null}
          <h5>Edges</h5>
          <label className="check">
            <input type="radio" name="edges" checked={!s.facing} onChange={() => set({ facing: null })} data-field="facing-none" />
            <span>As each cabinet says</span>
          </label>
          <label className="check">
            <input type="radio" name="edges" checked={!!s.facing} onChange={() => set({ facing: s.facing ?? { thickness: null, name: FACING_NAME } })} data-field="facing-on" />
            <span>Laminate facing</span>
          </label>
          {s.facing ? (
            <div className="cam-form">
              <LenInput label="Facing thickness" value={s.facing.thickness} units={p.units} onCommit={(v) => set({ facing: { ...s.facing!, thickness: v } })} placeholder={metric ? "e.g. 0.9 mm" : "measure it"} field="facing-thickness" />
              {nameField("Facing name", s.facing.name, (v) => set({ facing: { ...s.facing!, name: v } }), FACING_NAME, "facing-name")}
            </div>
          ) : null}
          <p className="note">Each new cabinet starts from these.</p>
        </div>
      ) : null}

      {step === "check" ? (
        <div role="tabpanel" aria-label="Check" className="cam-panel">
          {plan ? (
            <>
              <h5>Sheets</h5>
              <ul className="project-list" aria-label="Sheet changes">
                {plan.lines.map((l) => (
                  <li key={l.name}>
                    {l.name}
                    {l.was ? <small> (was {l.was})</small> : null}: {l.from === null ? "added at " : l.from === l.to ? "" : `${caliper(l.from, metric)} → `}
                    <b>{caliper(l.to, metric)}</b>
                    {l.grain ? ", no grain" : null}
                  </li>
                ))}
                {unchanged.map((m) => (
                  <li key={m.stock}>
                    {m.stock}: <b>{caliper(m.thickness, metric)}</b>
                  </li>
                ))}
                {plan.lines.length + unchanged.length === 0 ? <li>Already at these thicknesses.</li> : null}
              </ul>
            </>
          ) : (
            <p className="note">Type the carcass thickness under Stock first.</p>
          )}
          {readout ? <p className="note" data-readout="check">{readout}</p> : null}
          {s.base === "frame" || s.facing || s.pulls ? (
            <>
              <h5>Cabinets</h5>
              <ul className="project-list" aria-label="Cabinet defaults">
                {s.base === "frame" ? <li>Ladder base, no toe kicks</li> : null}
                {s.pulls ? <li>Pulls: base, wall and tall doors and drawers, as set under Cabinets</li> : null}
                {s.facing ? <li>{s.facing.thickness === null ? "Laminate facing: measure it" : `${s.facing.name.trim() || FACING_NAME} facing, ${caliper(s.facing.thickness, metric)}`}</li> : null}
              </ul>
            </>
          ) : null}
          {drawn.length ? (
            <>
              <h5>Parts in the model</h5>
              <ul className="project-list" aria-label="Parts by thickness">
                {drawn.map((d) => (
                  <li key={d.drawn} className={d.status === "ok" ? undefined : "err"} data-status={d.status}>
                    {d.status === "ok" ? "✓ " : "⚠ "}
                    {exactU(d.drawn, p.rounding)}: {d.parts.length} {d.parts.length === 1 ? "part" : "parts"}
                    {d.status === "off" && d.sheet !== null ? <small> drawn at {caliper(d.drawn, metric)}, your sheet is {caliper(d.sheet, metric)}: rebuild these cabinets (Cabinets panel › 4 · Materials) before cutting.</small> : null}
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
          <h5>Which bit cuts what</h5>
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

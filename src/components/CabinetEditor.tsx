// The generator still owns the values, validation, and actions. Keep its field
// components mounted when moving between the editor and the other Kitchen pages.
import { memo, useLayoutEffect, useRef } from "react";
import type { PanelField } from "../plugins/panel";
import { PluginPanel, type PluginPanelProps } from "./PluginPanel";
import "./cabinetEditor.css";

const names: Record<string, string> = {
  secSize: "Size", secLayout: "Layout", secFronts: "Fronts",
  secMaterials: "Materials", secBuild: "Construction", secHardware: "Hardware",
  secCnc: "CNC", secCuts: "Cuts & holes", secTests: "Test cuts",
  secBand: "Banding", secTrim: "Ends & fillers",
};
const actions = new Set(["newCabinet", "generate", "replace", "status", "summary"]);

function CabinetEditor(props: PluginPanelProps) {
  const sections: Extract<PanelField, { type: "section" }>[] = [];
  const body: PanelField[] = [];
  const footer: PanelField[] = [];
  const fridge: PanelField[] = [];
  const basics: PanelField[] = [];
  for (const field of props.fields) {
    if (field.type === "section") sections.push(field);
    else if (field.id && actions.has(field.id)) footer.push(field);
    else if (field.id === "overFridge" || field.id === "overDepth") fridge.push(field);
    else if (!sections.length) basics.push(field);
    else body.push(field);
  }
  const active = sections.find((s) => s.value);
  const scroll = useRef<HTMLDivElement>(null);
  const name = basics.find((f) => f.id === "name");
  const editing = footer.some((f) => f.id === "newCabinet");
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [active?.id, editing]);
  return (
    <div className="kitchen-body cabinet-editor">
      <div className="cabinet-sections" role="group" aria-label="Cabinet settings">
        <button type="button" aria-pressed={!active} onClick={() => {
          if (active) props.onChange(active.id, false);
          else scroll.current?.scrollTo(0, 0);
        }}>Overview</button>
        {sections.map((s) => (
          <button type="button" key={s.id} data-section={s.id} disabled={s.disabled}
            aria-expanded={s.value} aria-label={s.label} title={[s.label, s.summary].filter(Boolean).join(" · ")}
            onClick={() => props.onChange(s.id, !s.value)}>
            {names[s.id] ?? s.label}
            <span className="pf-section-summary">{s.summary}</span>
          </button>
        ))}
      </div>
      <div className="cabinet-fields" ref={scroll}>
        {active && (
          <>
            <h4>{active.label}</h4>
            <PluginPanel {...props} fields={body} />
          </>
        )}
        <PluginPanel {...props} fields={basics} />
        {!active && (
          <div className="cabinet-review">
            {sections.filter((s) => ["secSize", "secLayout", "secMaterials"].includes(s.id)).map((s) => (
              <button type="button" key={s.id} disabled={s.disabled} onClick={() => props.onChange(s.id, true)}>
                <b>{names[s.id]}</b> <span>{s.summary}</span><span aria-hidden="true">›</span>
              </button>
            ))}
          </div>
        )}
        {fridge.length > 0 && (
          <details className="cabinet-fridge">
            <summary>Above a refrigerator</summary>
            <PluginPanel {...props} fields={fridge} />
          </details>
        )}
      </div>
      <div className="cabinet-footer">
        {name?.type === "text" && <strong>{editing ? "Editing" : "New"} · {name.value}</strong>}
        <PluginPanel {...props} fields={footer} />
      </div>
    </div>
  );
}

export default memo(CabinetEditor, (a, b) => a.fields === b.fields && a.units === b.units && a.panelKey === b.panelKey);

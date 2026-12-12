import { useState } from "react";
import type { PanelField } from "../plugins/panel";
import type { PluginPanelProps } from "./PluginPanel";
import "./RunBuilder.css";

type Button = Extract<PanelField, { type: "button" }>;

// Keep the measurements and every build decision in the bundled Room plugin.
// This view only arranges its validated actions and highlights the suggested one.
export default function RunBuilder({ fields, onAction, enable }: Pick<PluginPanelProps, "fields" | "onAction"> & { enable?: () => void }) {
  const [busy, setBusy] = useState(false);
  const buttons = fields.filter((f): f is Button => f.type === "button");
  const modes = buttons.filter(b => b.id.startsWith("fillRun_mode_"));
  const selected = modes.find(b => b.primary);
  const choices = buttons.filter(b => !modes.includes(b));
  const best = choices.find(b => b.primary);
  const leave = choices.find(b => b.id === "fillRun_0");
  const others = choices.filter(b => b !== best && b !== leave);
  const heading = fields[0];
  const depth = fields.find(f => f.id === "fillDepth");
  if (heading?.type !== "note") return null;
  const button = (b: Button, mode = false) => (
    <button type="button" key={b.id} className={b === best ? "btn primary" : "btn"} data-action={b.id}
      aria-pressed={mode ? !!b.primary : undefined} disabled={busy || b.disabled}
      onClick={async e => {
        if (busy || e.detail > 1) return;
        setBusy(true);
        try { await onAction(b.id); } finally { setBusy(false); }
      }}>
      {b === best && leave ? `Build ${b.label}${selected?.id === "fillRun_mode_both" ? " per row" : ""}` : b.label}
    </button>
  );
  return (
    <section className="run-builder" aria-label="Build cabinets" aria-busy={busy}>
      <strong data-note={heading.id}>{heading.text}</strong>
      {heading.more && <details><summary>Why?</summary>{heading.more}</details>}
      {enable ? <button type="button" className="btn primary" onClick={enable}>Enable Cabinet generator…</button> : <>
        {!!modes.length && <div className="run-modes" role="group" aria-label="Rows to build">{modes.map(b => button(b, true))}</div>}
        {depth?.type === "note" && depth.text && <div data-note="fillDepth">{depth.text}</div>}
        {best && button(best)}
        {best && leave && others.length > 0 && <small>Other ways to split this run</small>}
        {others.length > 0 && <div className="run-options">{others.map(b => button(b))}</div>}
      </>}
      {leave && button(leave)}
    </section>
  );
}

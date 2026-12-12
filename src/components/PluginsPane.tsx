// The Plugins pane (lane 11): the running plugins' panels as collapsible sections under each
// plugin's name, then every plugin the app knows (bundled samples, installed, loaded) with
// its state, permissions and last error, and Enable / Disable, Reload, Open folder
// (desktop), Uninstall and the developer console (the plugin's log lines).
import { lazy, useEffect, useMemo, useRef, useState } from "react";
import { pluginsItems } from "../../packages/plugin-api/src/asks.ts";
import { PERMISSION_TEXT, type Permission } from "../../packages/plugin-api/src/manifest.ts";
import { CABINET_PLUGIN, ROOM_PLUGIN } from "../cam/project";
import type { PanelState, PluginEntry, PluginManager, PluginStatus } from "../plugins/manager";
import type { UnitSystem } from "../lib/units";
import { JumpBar, useJumps } from "./JumpBar";
import { PluginPanel, type PluginPanelProps } from "./PluginPanel";
import { Deferred } from "./Deferred";
import { TOOL_GLYPHS } from "./glyphs";
import type { ToolId } from "../lib/tools";
import type { PanelField } from "../plugins/panel";

const CabinetEditor = lazy(() => import("./CabinetEditor"));
const RunBuilder = lazy(() => import("./RunBuilder"));
export const DRAW_RUN = `plugin:${ROOM_PLUGIN}/run`;
const PLACE = `plugin:${ROOM_PLUGIN}/place`;

export interface PluginsPaneProps {
  manager: PluginManager;
  /** Bumped when anything in the manager changes. */
  version: number;
  units: UnitSystem;
  desktop: boolean;
  canLoadFolder: boolean;
  onEnable: (id: string) => void;
  toolId?: ToolId;
  onTool?: (id: ToolId) => void;
  onInstall: (session: boolean) => void;
  onLoadFolder: () => void;
  onStatus: (text: string, kind: "info" | "warning" | "error") => void;
  /** Bumped to show plugin management from the menu or after an install. */
  focusManage?: number;
  /** A new request for each click, including a second visit to the same tool. */
  request?: { destination: "room" | "cabinet" };
  /** The tab is shown: the list is brought up once it can be scrolled to. */
  shown?: boolean;
}

const STATUS_WORDS: Record<PluginStatus, string> = {
  disabled: "Off",
  invalid: "Cannot load",
  starting: "Starting",
  running: "Running",
  unresponsive: "Not responding",
  crashed: "Crashed",
  stopped: "Stopped",
  failed: "Did not start",
};

/** Lane 16: an error is shown cut to 600 characters (its text can quote what a plugin sent). */
const clipText = (t: string) => (t.length > 600 ? `${t.slice(0, 600)}…` : t);

const SOURCE_WORDS: Record<PluginEntry["source"], string> = { bundled: "sample", installed: "installed", unpacked: "folder", session: "this session" };

function Row({ e, props }: { e: PluginEntry; props: PluginsPaneProps }) {
  const { manager } = props;
  const [consoleOpen, setConsoleOpen] = useState(false);
  const m = e.pkg?.manifest;
  const act = (what: string, run: () => Promise<unknown> | void) => {
    try {
      const r = run();
      if (r) void r.catch((err: unknown) => props.onStatus(`${e.name}: could not ${what}: ${err instanceof Error ? err.message : String(err)}`, "error"));
    } catch (err) {
      props.onStatus(`${e.name}: could not ${what}: ${err instanceof Error ? err.message : String(err)}`, "error");
    }
  };
  const alive = e.status === "running" || e.status === "starting" || e.status === "unresponsive";
  return (
    <li className="plugin-row" data-plugin={e.id} data-status={e.status}>
      <div className="plugin-head">
        <b>{e.name}</b>
        {e.version ? <small>{e.version}</small> : null}
        <span className={`plugin-state s-${e.status}`} data-state={e.status}>
          {STATUS_WORDS[e.status]}
        </span>
      </div>
      <div className="plugin-meta">
        {SOURCE_WORDS[e.source]}
        {m ? ` · ${m.author} · ${m.license}` : ""}
      </div>
      {m ? (
        // What it does and may do, folded: the Enable dialog shows both in full before it starts.
        <details className="plugin-about">
          <summary>About</summary>
          {m.description ? <p className="plugin-desc">{m.description}</p> : null}
          <ul className="plugin-chips" aria-label="Permissions">
            {m.permissions.length ? (
              m.permissions.map((p) => (
                <li key={p} title={`${PERMISSION_TEXT[p as Permission].title}: ${PERMISSION_TEXT[p as Permission].detail}${p === "net" ? ` (${m.net.join(", ")})` : p === "plugins" ? ` (${pluginsItems(m).join("; ")})` : ""}`}>
                  {p}
                </li>
              ))
            ) : (
              <li>no permissions</li>
            )}
          </ul>
        </details>
      ) : null}
      {e.errors.length ? (
        <ul className="plugin-errors">
          {e.errors.slice(0, 6).map((x, i) => (
            <li key={i}>{clipText(x)}</li>
          ))}
        </ul>
      ) : e.lastError ? (
        <p className="plugin-error" data-last-error>
          {clipText(e.lastError)}
        </p>
      ) : null}
      <div className="btnrow">
        {e.pkg ? (
          e.enabled ? (
            <button type="button" className="btn" data-do="disable" onClick={() => act("disable", () => manager.disable(e.id))}>
              Disable
            </button>
          ) : (
            <button type="button" className="btn" data-do="enable" onClick={() => props.onEnable(e.id)}>
              Enable…
            </button>
          )
        ) : null}
        {e.enabled ? (
          <button type="button" className="btn" data-do="reload" title={e.source === "unpacked" ? "Read the folder again and restart" : "Restart the plugin"} onClick={() => act("reload", () => manager.reload(e.id))}>
            Reload
          </button>
        ) : null}
        {alive ? (
          <button type="button" className="btn" data-do="stop" onClick={() => act("stop", () => manager.stopNow(e.id))}>
            Stop
          </button>
        ) : null}
        {props.desktop && e.location ? (
          <button type="button" className="btn" data-do="folder" onClick={() => act("open its folder", () => manager.openFolder(e.id))}>
            Open folder
          </button>
        ) : null}
        {e.source !== "bundled" ? (
          <button type="button" className="btn" data-do="uninstall" onClick={() => act("uninstall", () => manager.uninstall(e.id))}>
            {e.source === "installed" ? "Uninstall" : "Remove"}
          </button>
        ) : null}
        <button type="button" className="btn" data-do="console" aria-expanded={consoleOpen} onClick={() => setConsoleOpen((o) => !o)}>
          Console{e.logs.length ? ` (${e.logs.length})` : ""}
        </button>
      </div>
      {consoleOpen ? (
        <pre className="plugin-console" aria-label={`${e.name} console`}>
          {e.logs.length ? e.logs.slice(-200).map((l) => `${new Date(l.at).toLocaleTimeString()} ${l.level.padEnd(5)} ${l.text}`).join("\n") : "(nothing logged yet: console.log in the plugin writes here)"}
        </pre>
      ) : null}
    </li>
  );
}

/** The plugin list's place in the jump bar. */
export const MANAGE = "manage";

const tasks = {
  room: { plugin: ROOM_PLUGIN, key: `${ROOM_PLUGIN}/room`, title: "Room layout", hint: "Draw walls, openings and cabinet runs." },
  cabinet: { plugin: CABINET_PLUGIN, key: `${CABINET_PLUGIN}/cabinet`, title: "Cabinet", hint: "Choose a cabinet, set its size and build a row." },
};

type Section = { key: string; title: string } & (
  | { panel: PanelState }
  | { setup: PluginEntry; hint: string }
);

// Reserve the two shop tools' places before they start. A replacement plugin must
// introduce itself through the plugin list and its own permissions dialog.
function sections(panels: Map<string, PanelState>, entries: PluginEntry[]) {
  const result: Section[] = [];
  const rest = new Map(panels);
  for (const task of Object.values(tasks)) {
    const panel = rest.get(task.key);
    if (panel) {
      result.push({ key: panel.key, title: panel.title, panel });
      rest.delete(panel.key);
    } else {
      const setup = entries.find((e) => e.id === task.plugin && e.source === "bundled" && e.pkg);
      if (setup && (setup.status === "disabled" || setup.status === "starting")) result.push({ ...task, setup });
    }
  }
  for (const panel of rest.values()) result.push({ key: panel.key, title: panel.title, panel });
  return result;
}

// The Room tool owns these controls. Use its live fields and handlers so adding
// and moving an appliance still goes through the same validation and undo step.
function applianceFields(fields: PanelField[]) {
  const start = fields.findIndex((f) => f.type === "section" && f.id === "appliances" && f.value);
  if (start < 0) return fields;
  const end = fields.findIndex((f, i) => i > start && f.type === "section");
  return fields.slice(start + 1, end < 0 ? undefined : end);
}

export function PluginsPane(props: PluginsPaneProps) {
  const { manager, units, version } = props;
  const { entries, panels } = useMemo(() => {
    const entries = manager.list();
    return { entries, panels: sections(manager.panels, entries) };
  }, [manager, version]);
  const loading = manager.samplesPending();
  const { bar, place, go, here } = useJumps([...panels.map((p) => p.key), MANAGE], true);
  const bundled = (id: string) => entries.find((e) => e.id === id && e.source === "bundled");
  const layout = bundled(ROOM_PLUGIN);
  const room = layout && manager.panels.get(tasks.room.key);
  const cabinet = bundled(CABINET_PLUGIN) && manager.panels.get(tasks.cabinet.key);
  const [appliances, setAppliances] = useState(false);
  const appliance = room?.fields.find((f) => f.type === "section" && f.id === "appliances");
  const showAppliances = appliances && appliance?.type === "section" && appliance.value;
  const jump = (key: string) => {
    setAppliances(false);
    go(key);
  };
  const showPicker = () => {
    if (appliance?.type !== "section" || appliance.disabled) return;
    if (props.toolId !== "select") props.onTool?.("select");
    setAppliances(true);
    if (!appliance.value) void manager.panelEvent(tasks.room.key, "change", "appliances", true);
    go(tasks.room.key);
  };
  const { focusManage = 0, shown = true } = props;
  const run = room?.fields[0];
  const offer = run?.type === "note" && (run.id === "fillRun" || run.id === "fillNext") ? run.text : null;
  const roomBody = useRef<HTMLDivElement>(null);
  // Reveal each new measurement once. Redraws and visits to Cabinet keep their scroll position.
  const lastOffer = useRef<string | null>(null);
  useEffect(() => {
    if (!shown || lastOffer.current === offer) return;
    lastOffer.current = offer;
    if (!offer || (props.toolId !== DRAW_RUN && here !== tasks.room.key)) return;
    setAppliances(false);
    go(tasks.room.key, false);
    if (roomBody.current) roomBody.current.scrollTop = 0;
  }, [offer, shown, here, go, props.toolId]);
  const retry = room?.fields.some(f => f.id === "fillRun_retry");
  useEffect(() => {
    if (retry && cabinet) void manager.panelEvent(tasks.room.key, "action", "fillRun_retry");
  }, [manager, retry, !!cabinet]);
  const managed = useRef(focusManage);
  const firstVisit = useRef(true);
  const visited = useRef<PluginsPaneProps["request"]>();
  const { request } = props;
  const target = request && tasks[request.destination].key;
  const ready = target && panels.some((p) => p.key === target);
  // On the first visit, wait for the bundled tools above the plugin list to
  // arrive before scrolling. An ordinary tab switch keeps the scroll position.
  const waiting = loading || (!entries.length && !panels.length);
  useEffect(() => {
    if (!shown || waiting) return;
    const initial = firstVisit.current;
    firstVisit.current = false;
    if (focusManage !== managed.current) {
      managed.current = focusManage;
      visited.current = request;
      go(MANAGE);
    } else if (request && request !== visited.current) {
      visited.current = request;
      setAppliances(false);
      go(ready && target ? target : MANAGE);
    } else if (initial && entries.length && panels.length) {
      // A browser can stay snapped to the plugin list when the tools load before it.
      go((panels.find((p) => "panel" in p) ?? panels[0]).key, false);
    }
  }, [focusManage, shown, waiting, request, target, ready, go, panels, entries.length]);
  return (
    <div className="plugins">
      {panels.length ? (
        <JumpBar bar={bar} go={jump} here={here} jumps={[...panels.map((p) => ({ key: p.key, title: p.title })), { key: MANAGE, title: "Plugins" }]}>
          {cabinet && layout?.pkg && layout.status === "disabled" && (
            <div className="kitchen-tools">
              <button type="button" onClick={() => props.onEnable(ROOM_PLUGIN)}>Enable placement and appliances…</button>
            </div>
          )}
          {props.onTool && room && manager.tools.has(PLACE) && (
            <div className="kitchen-tools" role="group" aria-label="Cabinet tools">
              {cabinet && (
                <button type="button" title="Select a cabinet to edit it" aria-pressed={props.toolId === "select" && here === tasks.cabinet.key}
                  onClick={() => { props.onTool?.("select"); jump(tasks.cabinet.key); }}>
                  <svg viewBox="0 0 24 24" aria-hidden="true">{TOOL_GLYPHS.select}</svg>Edit
                </button>
              )}
              {manager.tools.has(DRAW_RUN) && (
                <button type="button" title="Measure along a wall and build cabinets" aria-pressed={props.toolId === DRAW_RUN}
                  onClick={() => { jump(tasks.room.key); props.onTool?.(DRAW_RUN); }}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 4h20v16H2zM2 8h20M9 8v12m6-12v12" /></svg>Run
                </button>
              )}
              <button type="button" title="Place the selected cabinet or pick one in the model" aria-pressed={props.toolId === PLACE} onClick={() => props.onTool?.(PLACE)}>
                <svg viewBox="0 0 24 24" aria-hidden="true">{TOOL_GLYPHS.move}</svg>Place
              </button>
              {appliance?.type === "section" && (
                <button type="button" disabled={appliance.disabled} aria-pressed={here === tasks.room.key && !!showAppliances} onClick={showPicker}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 2h14v20H5zM5 10h14M8 6v2m0 5v3" /></svg>Appliances
                </button>
              )}
            </div>
          )}
        </JumpBar>
      ) : (
        <h3>Plugins</h3>
      )}
      <div className="kitchen-pages">
        {panels.map((p) => {
          const picker = p.key === tasks.room.key && showAppliances;
          const editor: PluginPanelProps | null = "panel" in p ? {
            panelKey: p.key, fields: picker ? applianceFields(p.panel.fields) : p.panel.fields, units,
            onChange: (id, v) => void manager.panelEvent(p.key, "change", id, v),
            onAction: (id) => manager.panelEvent(p.key, "action", id),
          } : null;
          const split = p.key === room?.key && offer && !picker ? editor?.fields.findIndex(f => f.id === "status") ?? 0 : 0;
          const pluginName = "panel" in p ? p.panel.pluginName : p.setup.name;
          return (
            <details className="plugin-section" key={p.key} open data-panel={"panel" in p ? p.key : undefined} data-jump={p.key} ref={place(p.key)}>
              <summary>
                <b>{picker ? "Appliances" : p.title}</b> {pluginName !== p.title ? <small>{pluginName}</small> : null}
              </summary>
              {"setup" in p ? (
                <div className="kitchen-setup">
                  <span>{p.hint}</span>
                  <button type="button" className="btn primary" disabled={p.setup.enabled} onClick={() => props.onEnable(p.setup.id)}>
                    {p.setup.enabled ? "Starting…" : `Enable ${p.title}…`}
                  </button>
                </div>
              ) : editor && p.key === cabinet?.key ? (
                <Deferred what="Cabinet editor" fallback={<p className="note">Loading cabinet settings…</p>} fail={(text) => props.onStatus(text, "error")}>
                  <CabinetEditor {...editor} />
                </Deferred>
              ) : editor && (
                <div className="kitchen-body" key={picker ? "appliances" : "panel"} ref={p.key === room?.key ? roomBody : undefined}>
                  {split > 0 && (
                    <Deferred what="Run builder" fallback={<p className="note">Checking cabinet widths…</p>} fail={text => props.onStatus(text, "error")}>
                      <RunBuilder fields={editor.fields.slice(0, split)} onAction={editor.onAction}
                        enable={bundled(CABINET_PLUGIN)?.status === "disabled" ? () => props.onEnable(CABINET_PLUGIN) : undefined} />
                    </Deferred>
                  )}
                  <PluginPanel {...editor} fields={split > 0 ? editor.fields.slice(split) : editor.fields} />
                </div>
              )}
            </details>
          );
        })}
        <div className="plugin-manage" data-jump={MANAGE} tabIndex={-1} ref={place(MANAGE)}>
          <h4>Manage plugins</h4>
          {loading ? <p className="note">Loading the sample plugins…</p> : null}
          <ul className="plugin-list">
            {entries.map((e) => (
              <Row key={e.id} e={e} props={props} />
            ))}
          </ul>
          <div className="btnrow">
            <button type="button" className="btn" data-do="install" onClick={() => props.onInstall(false)}>
              Install from .zip…
            </button>
            {props.canLoadFolder ? (
              <button type="button" className="btn" data-do="load-folder" onClick={props.onLoadFolder}>
                Load unpacked folder…
              </button>
            ) : (
              <button type="button" className="btn" data-do="load-session" onClick={() => props.onInstall(true)}>
                Load from .zip for this session…
              </button>
            )}
          </div>
          <p className="note">Plugins run in their own sandboxes and can do only what they asked for when you enabled them.</p>
        </div>
      </div>
    </div>
  );
}

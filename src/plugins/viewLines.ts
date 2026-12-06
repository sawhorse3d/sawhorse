// A plugin's lines in the 3D view's right-click menu (ADR-0016).
//
// A plugin declares them in its manifest (`contributes.menus`, `where: "view"`); the app works
// them out when the menu opens, from the manifests it already holds: no call to a plugin. A
// line's text is the command's title and the plugin's name, the way a plugin's tool hint
// marks it ("Pins (Shelf pin holes): ..."), so a plugin cannot pass a line off as the app's.
// The command is then told what was clicked and what was selected before (`viewClick`), made
// by the same function that makes a plugin tool's event.
import type { Manifest } from "../../packages/plugin-api/src/manifest.ts";
import type { Data } from "../../packages/plugin-api/src/rpc.ts";
import type { DocState, Entity, Picked } from "../kernel/types";
import type { Snap, ToolEvent } from "../tools/tool";
import { isFaceHit, pointOfEvent, selectionOf } from "./model";

/** One line for the menu. `key` is the command's key in the manager. */
export interface ViewLine {
  key: string;
  plugin: string;
  label: string;
}

/** What the manager knows of a command a plugin has registered. */
export interface RegisteredCommand {
  title: string;
  pluginName: string;
}

/** Whether a right-click landed on a face of a solid: the snap's surface, as a plugin tool's
 * `snap.surface.at.kind === "face"` is decided. */
export function clickedFace(snap: Pick<Snap, "surface"> | null | undefined): boolean {
  return isFaceHit(snap?.surface);
}

/**
 * The lines to add for a right-click: for each running plugin (`running`, with `model.read`,
 * which a view line needs), its view lines in manifest order that match what was clicked and
 * whose command it has registered. Plugins in name order, like the Plugins menu.
 */
export function viewLinesOf(running: Manifest[], commands: ReadonlyMap<string, RegisteredCommand>, onFace: boolean): ViewLine[] {
  const out: ViewLine[] = [];
  for (const m of [...running].sort((a, b) => a.name.localeCompare(b.name))) {
    if (!m.permissions.includes("model.read")) continue;
    for (const line of m.contributes.menus) {
      if (line.where !== "view" || (line.on === "face" && !onFace)) continue;
      const key = `${m.id}/${line.command}`;
      const c = commands.get(key);
      if (c) out.push({ key, plugin: c.pluginName, label: `${c.title} (${c.pluginName})` });
    }
  }
  return out;
}

/** What a command chosen from the view's menu is called with: the right-click as a tool's
 * click event carries it (ray, snap, picked) and the selection as it was before the right-click. */
export function viewClick(e: { ray: ToolEvent["ray"]; snap: Snap | null; picked: Picked | null }, before: Entity[], state: DocState | null): Data {
  return { ...pointOfEvent(e, state), selection: selectionOf(before, state) } as unknown as Data;
}

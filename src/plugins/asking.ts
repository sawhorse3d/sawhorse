// One plugin asking another (plugin.ask / plugin.answer): the app's side. The asking plugin's
// request arrives here after the host has checked it holds the "plugins" permission; this
// module checks everything else, in order, and refuses with one line each time: the shape,
// that the manifest lists the pair, that the other plugin is running, declares the request
// and has registered an answer, and only then calls it. The app adds nothing to the data or
// the answer, and the answering plugin works under its own permissions, not the asker's.
import { CONTRIBUTION_ID, ID_PATTERN } from "../../packages/plugin-api/src/manifest.ts";
import type { Data } from "../../packages/plugin-api/src/rpc.ts";
import { clip, PluginRefusal, type PluginHost } from "./host";

/** The requests each running plugin has registered an answer for (plugin.answer), by plugin id. */
export class Answers {
  private by = new Map<string, Set<string>>();
  add(plugin: string, request: string): void {
    const set = this.by.get(plugin) ?? new Set<string>();
    set.add(request);
    this.by.set(plugin, set);
  }
  has(plugin: string, request: string): boolean {
    return this.by.get(plugin)?.has(request) ?? false;
  }
  /** The plugin stopped: its answers go (as its commands do). */
  drop(plugin: string): void {
    this.by.delete(plugin);
  }
}

/**
 * Run an ask from `asker`. `find` gives the running host of a plugin id. Resolves to the
 * answer; throws a PluginRefusal whose code the asker's `PluginApiError` carries:
 * "invalid", "permission", "not_found", "refused", "stopped" or the wire's ("too_large").
 */
export async function ask(asker: PluginHost, params: Record<string, unknown>, find: (id: string) => PluginHost | undefined, answers: Answers): Promise<Data> {
  const { plugin, request } = params;
  if (typeof plugin !== "string" || plugin.length > 100 || !ID_PATTERN.test(plugin)) throw new PluginRefusal("plugin.ask needs the id of the plugin to ask, like \"com.sawhorse3d.cabinet-generator\"", "invalid");
  if (typeof request !== "string" || !CONTRIBUTION_ID.test(request)) throw new PluginRefusal("plugin.ask needs the id of the request, like \"make-on-run\"", "invalid");
  // The pair must be one the person saw: listed in this plugin's manifest under "asks".
  if (!asker.pkg.manifest.asks.some((a) => a.plugin === plugin && a.request === request)) {
    asker.log("warn", `refused plugins.ask: plugin.json does not list "${plugin}: ${request}" under "asks"`);
    throw new PluginRefusal(`${asker.name} may not ask ${plugin} for "${request}": plugin.json does not list it under "asks"`, "permission");
  }
  const target = find(plugin);
  if (!target || !target.alive) throw new PluginRefusal(`${plugin} is not running, so it cannot be asked for "${request}": enable it in the Plugins pane`, "not_found");
  const offered = target.pkg.manifest.contributes.requests.find((r) => r.id === request);
  if (!offered) throw new PluginRefusal(`${target.name} does not declare a request "${request}" under contributes.requests`, "not_found");
  if (!answers.has(target.id, request)) throw new PluginRefusal(`${target.name} has not registered an answer for "${request}" yet`, "not_found");
  try {
    // The answering plugin runs it as a callback of its own: its time is its own, and only the
    // app's work on the messages is charged to the asker (host.ts, charge).
    return await target.call("request", [request, (params.data ?? null) as Data, { id: asker.id, name: asker.name }], `${asker.name} asks: ${offered.title}`);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (e instanceof PluginRefusal) {
      // Stopped while it answered, or the data could not be sent to it (the wire's own codes).
      if (e.code === "stopped") throw new PluginRefusal(`${target.name} stopped while it was answering "${request}"`, "stopped");
      throw new PluginRefusal(clip(`${target.name}: ${message}`), e.code);
    }
    // Anything else is the handler's own error, as it threw it.
    throw new PluginRefusal(clip(`${target.name}: ${message}`), "refused");
  }
}

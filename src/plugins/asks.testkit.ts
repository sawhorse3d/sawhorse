// Shared by the tests of plugins asking plugins: a PluginManager over fake workers, and a way to
// run several plugins in it (each with its own fake channel). Not a test itself.
import { vi } from "vitest";
import type { HostMessage } from "../../packages/plugin-api/src/rpc.ts";
import type { DocState, SceneData } from "../kernel/types";
import { fakeChannel, type FakeChannel } from "./fakeChannel";
import { PluginManager, type AppBridge } from "./manager";

export const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

export const CABINET = "com.sawhorse3d.cabinet-generator";
export const ROOM = "com.sawhorse3d.room-layout";
export const MAKE = { id: "make-on-run", title: "Make cabinets on a run" };

export function manifest(over: Record<string, unknown> = {}): string {
  return JSON.stringify({ id: "org.example.test", name: "Test", version: "1.0.0", api: 1, description: "", author: "Sawhorse", license: "MIT", permissions: [], ...over });
}

export const files = (over: Record<string, unknown> = {}) => ({ "plugin.json": manifest(over), "main.js": 'import { ui } from "sawhorse";\nexport {};' });

/** A plugin that answers `make-on-run`, and one that asks it. */
export const answererFiles = (over: Record<string, unknown> = {}) => files({ id: CABINET, name: "Cabinet generator", permissions: ["plugins"], contributes: { requests: [MAKE] }, ...over });
export const askerFiles = (over: Record<string, unknown> = {}) => files({ id: ROOM, name: "Room layout", permissions: ["plugins"], asks: [{ plugin: CABINET, request: MAKE.id }], ...over });

export function setup(hostOptions: Record<string, number> = {}) {
  const channels = new Map<string, FakeChannel>();
  const statuses: { text: string; kind: string }[] = [];
  const state = { objects: [], solids: [], stats: { hash: "h" } } as unknown as DocState;
  const bridge = {
    scene: () => ({ state, mesh: {} }) as unknown as SceneData,
    kernel: () => null,
    settled: () => Promise.resolve(),
    units: () => "frac-in" as const,
    docName: () => "Bench.shz",
    selection: () => [],
    select: vi.fn(),
    applyBatch: vi.fn(async (_name: string, ops: unknown[]) => ops.map(() => ({ kind: "renamed" as const }))),
    status: (text: string, kind: string) => statuses.push({ text, kind }),
    dialog: vi.fn(async () => "typed"),
    saveFile: vi.fn(async (name: string) => ({ name })),
    pickFile: vi.fn(async () => null),
    activateTool: vi.fn(),
    activeTool: () => "select",
    fetch: vi.fn(async () => new Response("", { status: 200 })),
  } satisfies AppBridge;
  const m = new PluginManager(bridge, null, {
    channel: (name: string) => {
      const c = fakeChannel();
      channels.set(name.replace(/^plugin /, ""), c);
      return c;
    },
    hostOptions: { pingMs: 100, budgetMs: 1000, killMs: 3000, callBudgetMs: 500, ...hostOptions },
  });
  /** Send a request as plugin `id`; resolves to the host's answer once it has come. */
  const req = async (id: string, method: string, params: unknown = null, rid = Math.floor(Math.random() * 1e9)) => {
    const c = channels.get(id)!;
    c.fromPlugin({ t: "req", id: rid, method, params: params as never });
    await flush();
    return c.answer(rid) as Extract<HostMessage, { t: "res" }> | undefined;
  };
  /** Start a plugin from its files (a session plugin, enabled). */
  const run = async (f: Record<string, string>) => {
    const e = await m.loadSession(f);
    await m.enable(e.id);
    await flush();
    return e.id;
  };
  /** The `request` calls the host made on plugin `id` (what an answering plugin is asked). */
  const requestsTo = (id: string) => channels.get(id)!.posted.filter((p): p is Extract<HostMessage, { t: "call" }> => p.t === "call" && p.fn === "request");
  return { m, bridge, channels, statuses, req, run, requestsTo };
}

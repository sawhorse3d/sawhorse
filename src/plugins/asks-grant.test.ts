// A grant records the asks the person saw (plugins asking plugins): what an old grant still
// covers, what turns a plugin off, what trims, and what the enable dialog lists.
import { beforeEach, describe, expect, it } from "vitest";
import { askKey } from "../../packages/plugin-api/src/asks.ts";
import { validateManifest, type Manifest } from "../../packages/plugin-api/src/manifest.ts";
import { permissionLines } from "./manager";
import { grantCovers, loadGrants, trimGrant } from "./store";
import { answererFiles, askerFiles, CABINET, MAKE, ROOM, setup } from "./asks.testkit";

beforeEach(() => localStorage.clear());

const ask = { plugin: CABINET, request: "make-on-run" };
const other = { plugin: "org.example.other", request: "ping" };

describe("grantCovers and trimGrant with asks", () => {
  it("a grant from before has no asks field: it covers a plugin with none, and no more", () => {
    const old = { version: "1", permissions: ["plugins" as const] };
    expect(grantCovers(old, ["plugins"], [], [])).toBe(true);
    expect(grantCovers(old, ["plugins"], [], [ask])).toBe(false);
    // The same for a grant with no permissions list at all, and for junk in the field.
    expect(grantCovers({ version: "1", permissions: ["plugins"], asks: "x" as never }, ["plugins"], [], [ask])).toBe(false);
    expect(grantCovers({ version: "1", permissions: ["plugins"], asks: [5 as never, null as never] }, ["plugins"], [], [ask])).toBe(false);
  });

  it("covers the asks it holds, and each one is needed", () => {
    const g = { version: "1", permissions: ["plugins" as const], asks: [askKey(ask)] };
    expect(grantCovers(g, ["plugins"], [], [ask])).toBe(true);
    expect(grantCovers(g, ["plugins"], [], [ask, other])).toBe(false);
    expect(grantCovers(g, ["plugins"], [], [])).toBe(true);
    // The permission is needed as well: an ask held without it covers nothing.
    expect(grantCovers({ version: "1", permissions: [], asks: [askKey(ask)] }, ["plugins"], [], [ask])).toBe(false);
  });

  it("trims to the asks still listed, and leaves a grant with no asks field as it was", () => {
    const g = { version: "1", permissions: ["plugins" as const], asks: [askKey(ask), askKey(other)] };
    expect(trimGrant(g, ["plugins"], [], [ask])).toEqual({ version: "1", permissions: ["plugins"], asks: [askKey(ask)] });
    expect(trimGrant(g, ["plugins"], [], [])).toEqual({ version: "1", permissions: ["plugins"], asks: [] });
    expect(trimGrant(g, ["plugins"], [], [ask, other])).toBe(g);
    const old = { version: "1", permissions: ["plugins" as const] };
    expect(trimGrant(old, ["plugins"], [], [ask])).toBe(old);
  });
});

describe("the manager's grants", () => {
  it("enabling records the asks the dialog listed (and nothing for a plugin that asks none)", async () => {
    const t = setup();
    const e = await t.m.add(askerFiles(), "bundled");
    await t.m.enable(e.id);
    expect(loadGrants()[ROOM]).toMatchObject({ permissions: ["plugins"], asks: [askKey(ask)] });
    const a = await t.m.add(answererFiles(), "bundled");
    await t.m.enable(a.id);
    // An answering plugin needs no record beyond the permission.
    expect(loadGrants()[CABINET]).toMatchObject({ permissions: ["plugins"] });
    expect(loadGrants()[CABINET]).not.toHaveProperty("asks");
    t.m.dispose();
  });

  it("a grant saved before asks existed still covers a plugin that has none", async () => {
    localStorage.setItem("sawhorse.plugins.enabled", JSON.stringify({ "org.example.test": { version: "1.0.0", permissions: ["ui"], source: "bundled" } }));
    const t = setup();
    const e = await t.m.add({ "plugin.json": JSON.stringify({ id: "org.example.test", name: "Test", version: "1.0.0", api: 1, description: "", author: "Sawhorse", license: "MIT", permissions: ["ui"] }), "main.js": "export {};" }, "bundled");
    expect(e.enabled).toBe(true);
    expect(e.lastError).toBeNull();
    // Reading the old grant added no field to it.
    expect(loadGrants()["org.example.test"]).toEqual({ version: "1.0.0", permissions: ["ui"], source: "bundled" });
    t.m.dispose();
  });

  it("files that list an ask the grant does not hold are off, with the message naming it", async () => {
    const t = setup();
    const first = await t.m.add(askerFiles({ asks: [ask] }), "bundled");
    await t.m.enable(first.id);
    const more = await t.m.add(askerFiles({ asks: [ask, other] }), "bundled");
    expect(more.enabled).toBe(false);
    expect(more.lastError).toBe("This version asks for more (Ask org.example.other: ping): enable it again to allow that.");
    // Enabling again records both.
    await t.m.enable(more.id);
    expect(loadGrants()[ROOM].asks).toEqual([askKey(ask), askKey(other)]);
    t.m.dispose();
  });

  it("a plugin with no asks before that adds one is off, whether it had the permission (as an answerer) or not", async () => {
    const t = setup();
    const first = await t.m.add(answererFiles({ id: ROOM, name: "Room layout" }), "bundled");
    await t.m.enable(first.id);
    const asks = await t.m.add(askerFiles({ contributes: { requests: [MAKE] } }), "bundled");
    expect(asks.enabled).toBe(false);
    expect(asks.lastError).toContain("Ask com.sawhorse3d.cabinet-generator: make-on-run");
    // No grant at all for the permission: the permission itself is what is new.
    const none = await t.m.add(files0(), "bundled");
    await t.m.enable(none.id);
    const grows = await t.m.add(askerFiles({ id: "org.example.zero", name: "Zero" }), "bundled");
    expect(grows.enabled).toBe(false);
    expect(grows.lastError).toContain("plugins");
    t.m.dispose();
  });

  it("a plugin whose files list fewer asks has its grant trimmed, and listing the dropped one again needs the person", async () => {
    const t = setup();
    const first = await t.m.add(askerFiles({ asks: [ask, other] }), "bundled");
    await t.m.enable(first.id);
    const fewer = await t.m.add(askerFiles({ asks: [ask] }), "bundled");
    expect(fewer.enabled).toBe(true);
    expect(loadGrants()[ROOM].asks).toEqual([askKey(ask)]);
    const back = await t.m.add(askerFiles({ asks: [ask, other] }), "bundled");
    expect(back.enabled).toBe(false);
    // Dropping every ask (and the permission with them) trims the permission too.
    const none = await t.m.add(askerFiles({ permissions: [], asks: [] }), "bundled");
    expect(none.enabled).toBe(true);
    expect(loadGrants()[ROOM]).toMatchObject({ permissions: [], asks: [] });
    t.m.dispose();
  });

  it("a request added to a plugin that already holds the permission needs no new grant", async () => {
    const t = setup();
    const first = await t.m.add(answererFiles(), "bundled");
    await t.m.enable(first.id);
    const more = await t.m.add(answererFiles({ contributes: { requests: [MAKE, { id: "other", title: "Other" }] } }), "bundled");
    expect(more.enabled).toBe(true);
    t.m.dispose();
  });
});

describe("the enable dialog", () => {
  const read = (over: Record<string, unknown>): Manifest => {
    const r = validateManifest({ id: "org.example.test", name: "Test", version: "1.0.0", api: 1, description: "", author: "Sawhorse", license: "MIT", permissions: ["plugins"], ...over });
    if (!r.ok) throw new Error(r.errors.join("; "));
    return r.manifest;
  };

  it("lists each ask as Ask <plugin id>: <request id> and each request as Answer: <title>, under the permission", () => {
    const lines = permissionLines(read({ asks: [ask, other], contributes: { requests: [MAKE, { id: "b", title: "Second" }] } }));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ permission: "plugins", title: "Work with other plugins", detail: "ask the plugins listed here to do what they offer, and answer plugins that ask it; what it tells them is up to it" });
    expect(lines[0].items).toEqual(["Ask com.sawhorse3d.cabinet-generator: make-on-run", "Ask org.example.other: ping", "Answer: Make cabinets on a run", "Answer: Second"]);
  });

  it("gives no items to any other permission", () => {
    const lines = permissionLines(read({ permissions: ["ui", "plugins"], asks: [ask] }));
    expect(lines.find((l) => l.permission === "ui")).not.toHaveProperty("items");
  });
});

const files0 = () => ({ "plugin.json": JSON.stringify({ id: "org.example.zero", name: "Zero", version: "1.0.0", api: 1, description: "", author: "Sawhorse", license: "MIT", permissions: [] }), "main.js": "export {};" });

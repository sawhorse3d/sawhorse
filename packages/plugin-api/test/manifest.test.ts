import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import schemaJson from "../manifest.schema.json";
import { describeNetEntry, isPublicSuffix, originAllowed, parseManifest, PERMISSIONS, PERMISSION_TEXT, reservedName, validateManifest } from "../src/manifest.ts";

const good = {
  id: "org.example.cabinet-generator",
  name: "Cabinet generator",
  version: "1.2.0",
  api: 1,
  description: "Frameless cabinets.",
  author: "Sawhorse",
  license: "MIT",
  permissions: ["model.read", "model.write", "ui"],
  contributes: {
    commands: [{ id: "generate", title: "Generate cabinet" }],
    panels: [{ id: "cabinet", title: "Cabinet" }],
    tools: [{ id: "pins", title: "Pins", vcb: "Count, pitch", icon: "M4 4 L20 20 Z" }],
    menus: [{ command: "generate" }],
    shortcuts: [{ command: "generate", key: "Alt+Shift+C" }],
  },
  entry: "main.js",
};

const errorsOf = (m: unknown) => {
  const r = validateManifest(m);
  return r.ok ? [] : r.errors;
};

describe("validateManifest", () => {
  it("accepts a complete manifest and fills defaults", () => {
    const r = validateManifest(good);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.manifest.entry).toBe("main.js");
    expect(r.manifest.net).toEqual([]);
    const { entry: _e, contributes: _c, ...minimal } = good;
    const m = validateManifest({ ...minimal, permissions: [] });
    expect(m.ok && m.manifest.entry).toBe("main.js");
    expect(m.ok && m.manifest.contributes).toEqual({ commands: [], panels: [], tools: [], menus: [], shortcuts: [], requests: [] });
    expect(m.ok && m.manifest.asks).toEqual([]);
  });

  it.each([
    [{ id: "Cabinet" }, 'must be reverse-DNS'],
    [{ id: "nodots" }, "must be reverse-DNS"],
    [{ version: "1.0" }, "semantic version"],
    [{ api: 2 }, "api must be 1"],
    [{ name: "" }, "name must be 1 to 64 characters"],
    [{ license: 5 }, "license must be a string"],
    [{ permissions: ["model.read", "root"] }, "permissions[1] must be one of"],
    [{ permissions: ["ui", "ui"] }, "lists one permission twice"],
    [{ permissions: undefined }, "permissions must be listed"],
    [{ entry: "../evil.js" }, "inside the plugin folder"],
    [{ entry: "/abs.js" }, "inside the plugin folder"],
    [{ entry: "main.ts" }, ".js or .mjs"],
    [{ extra: 1 }, 'unknown field "extra"'],
    [{ homepage: "http://x.org" }, "https://"],
  ])("refuses %o", (patch, message) => {
    const m: Record<string, unknown> = { ...good, ...patch };
    for (const [k, v] of Object.entries(patch)) if (v === undefined) delete m[k];
    expect(errorsOf(m).join("\n")).toContain(message);
  });

  it("checks contributions against each other and against the ui permission", () => {
    const c = (contributes: unknown, permissions = ["ui"]) => errorsOf({ ...good, permissions, contributes }).join("\n");
    expect(c({ menus: [{ command: "nope" }] })).toContain('names a command "nope"');
    expect(c({ commands: [{ id: "a", title: "A" }], shortcuts: [{ command: "a", key: "C" }] })).toContain("modifiers and one key");
    expect(c({ commands: [{ id: "a", title: "A" }], shortcuts: [{ command: "a", key: "Shift+C" }] })).toContain("needs Ctrl, Alt or Meta");
    expect(c({ commands: [{ id: "a", title: "A" }], shortcuts: [{ key: "Alt+A" }] })).toContain('exactly one of "command" or "tool"');
    expect(c({ commands: [{ id: "a", title: "A" }, { id: "a", title: "B" }] })).toContain('"a" is declared twice');
    expect(c({ tools: [{ id: "t", title: "T", icon: "<script>" }] })).toContain("SVG path data");
    expect(c({ commands: [{ id: "Bad Id", title: "A" }] })).toContain("lower-case letters");
    expect(c({ commands: [{ id: "a", title: "A" }] }, ["model.read"])).toContain('"permissions" must include "ui"');
  });

  it("ties net hosts to the net permission", () => {
    expect(errorsOf({ ...good, permissions: ["net"], contributes: {} }).join()).toContain("needs \"net\": a list of the hosts");
    expect(errorsOf({ ...good, net: ["api.example.com"] }).join()).toContain('does not ask for "net"');
    expect(errorsOf({ ...good, permissions: ["ui", "net"], net: ["https://api.example.com/x"] }).join()).toContain("no path");
    expect(errorsOf({ ...good, permissions: ["ui", "net"], net: ["api.example.com", "*.example.org", "https://api.example.com:8443", "http://localhost:3000", "localhost"] })).toEqual([]);
  });

  it("refuses net entries that are not one origin (lane 17, F3)", () => {
    const net = (entry: string) => errorsOf({ ...good, permissions: ["ui", "net"], net: [entry] }).join("\n");
    expect(net("api.example.com:8443")).toContain("a port needs the scheme too");
    expect(net("http://api.example.com")).toContain("https only");
    expect(net("*.localhost")).toContain("not a host");
    expect(net("https://api.example.com:99999")).toContain("not a port");
    expect(net("ftp://api.example.com")).toContain("must be a host");
    expect(net("API.example.com")).toContain("lower case");
    expect(errorsOf({ ...good, permissions: ["ui", "net"], net: ["a.example.com", "a.example.com"] }).join()).toContain("one entry twice");
  });

  it("refuses wildcards on public suffixes: every tenant of a host would be reachable (lane 17, F3)", () => {
    const net = (entry: string) => errorsOf({ ...good, permissions: ["ui", "net"], net: [entry] }).join("\n");
    for (const s of ["vercel.app", "github.io", "netlify.app", "pages.dev", "herokuapp.com", "co.uk", "com.au", "workers.dev", "web.app"]) {
      expect(net(`*.${s}`), s).toContain("public suffix");
      expect(net(`https://*.${s}:8443`), s).toContain("public suffix");
      // A host of one's own under it is fine, and so are its own subdomains.
      expect(net(`my-app.${s}`), s).toBe("");
      expect(net(`*.my-app.${s}`), s).toBe("");
    }
    // Every plain top-level domain is one too.
    for (const tld of ["com", "org", "dev", "app", "io", "uk"]) expect(isPublicSuffix(tld)).toBe(true);
    expect(isPublicSuffix("example.com")).toBe(false);
    expect(isPublicSuffix("CO.UK.")).toBe(true);
  });

  it("describes each entry as what it reaches", () => {
    expect(describeNetEntry("api.example.com")).toBe("https://api.example.com");
    expect(describeNetEntry("*.example.org")).toBe("https://*.example.org (any subdomain of example.org)");
    expect(describeNetEntry("https://api.example.com:8443")).toBe("https://api.example.com:8443");
    expect(describeNetEntry("https://api.example.com:443")).toBe("https://api.example.com");
    expect(describeNetEntry("http://localhost:3000")).toBe("http://localhost:3000");
    expect(describeNetEntry("localhost")).toBe("any port on localhost (http or https)");
  });

  it("refuses the app's own name, so a plugin's dialogs cannot say \"from Sawhorse\" (lane 17, F6)", () => {
    const named = (name: string) => errorsOf({ ...good, name }).join("\n");
    // A full-width S, a zero-width space inside, a Cyrillic a, a Cyrillic o, and a space.
    for (const name of ["Sawhorse", "sawhorse", "  SAWHORSE  ", "Sawhorse Updates", "Sawhorse: Save failed", "Sawhorse-Pro", "Sawhorse3D", "\uff33awhorse", "Saw\u200bhorse", "S\u0430whorse", "Sawh\u043erse", "Saw horse"]) {
      expect(named(name), JSON.stringify(name)).toContain("is reserved");
      expect(reservedName(name), JSON.stringify(name)).toBe(true);
    }
    for (const name of ["Sawhorses for kids", "My Sawhorse tools", "Cabinet generator", "Horse saw"]) expect(named(name), name).toBe("");
  });

  it("reports bad JSON", () => {
    const r = parseManifest("{ nope");
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors[0]).toContain("not valid JSON");
  });
});

describe("originAllowed (lane 17, F3: the whole origin, not the host)", () => {
  it("matches exact hosts and subdomain wildcards only, over https on the default port", () => {
    const net = ["api.example.com", "*.example.org"];
    expect(originAllowed(net, "https://api.example.com/v1")).toBe(true);
    expect(originAllowed(net, "https://API.EXAMPLE.COM./v1")).toBe(true);
    expect(originAllowed(net, "https://api.example.com:443/")).toBe(true);
    expect(originAllowed(net, "https://evil.api.example.com/")).toBe(false);
    expect(originAllowed(net, "https://a.example.org/")).toBe(true);
    expect(originAllowed(net, "https://example.org/")).toBe(false);
    expect(originAllowed(net, "https://badexample.org/")).toBe(false);
    // The port and the scheme count.
    expect(originAllowed(net, "https://api.example.com:8443/")).toBe(false);
    expect(originAllowed(net, "https://a.example.org:8080/")).toBe(false);
    expect(originAllowed(net, "http://api.example.com/")).toBe(false);
    expect(originAllowed(net, "https://user:pw@api.example.com/")).toBe(false);
    expect(originAllowed(net, "not a url")).toBe(false);
  });

  it("an origin entry is that scheme, host and port; plain localhost is any port of it", () => {
    expect(originAllowed(["https://api.example.com:8443"], "https://api.example.com:8443/x")).toBe(true);
    expect(originAllowed(["https://api.example.com:8443"], "https://api.example.com/x")).toBe(false);
    expect(originAllowed(["http://localhost:3000"], "http://localhost:3000/x")).toBe(true);
    expect(originAllowed(["http://localhost:3000"], "http://localhost:3001/x")).toBe(false);
    expect(originAllowed(["http://localhost:3000"], "https://localhost:3000/x")).toBe(false);
    expect(originAllowed(["http://localhost"], "http://localhost/x")).toBe(true);
    expect(originAllowed(["http://localhost"], "http://localhost:8080/x")).toBe(false);
    expect(originAllowed(["localhost"], "http://localhost:5432/x")).toBe(true);
    expect(originAllowed(["localhost"], "https://localhost/x")).toBe(true);
    expect(originAllowed(["localhost"], "http://127.0.0.1:5432/x")).toBe(false);
    expect(originAllowed(["localhost"], "http://localhost.example.com/")).toBe(false);
  });
});

describe("manifest.schema.json", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const schema = schemaJson as any;
  it("lists the same fields, permissions and patterns as the validator", () => {
    expect(Object.keys(schema.properties).sort()).toEqual(["$schema", "api", "asks", "author", "contributes", "description", "entry", "homepage", "id", "license", "name", "net", "permissions", "version"]);
    expect(schema.properties.permissions.items.enum).toEqual([...PERMISSIONS]);
    expect(Object.keys(schema.properties.contributes.properties).sort()).toEqual(["commands", "menus", "panels", "requests", "shortcuts", "tools"]);
    // The schema's patterns accept what the validator accepts.
    expect(new RegExp(schema.properties.id.pattern).test(good.id)).toBe(true);
    expect(new RegExp(schema.properties.version.pattern).test("1.2.0-beta.1")).toBe(true);
    expect(new RegExp(schema.properties.entry.pattern).test("lib/main.mjs")).toBe(true);
    expect(new RegExp(schema.properties.entry.pattern).test("../x.js")).toBe(false);
    // The net entries the validator takes, the schema takes; what the pattern alone can
    // refuse, it refuses.
    const net = new RegExp(schema.properties.net.items.pattern);
    for (const ok of ["api.example.com", "*.example.org", "https://api.example.com:8443", "https://*.example.org", "http://localhost:3000", "https://localhost", "localhost"]) {
      expect(net.test(ok), ok).toBe(true);
      expect(errorsOf({ ...good, permissions: ["ui", "net"], net: [ok] }), ok).toEqual([]);
    }
    for (const bad of ["http://api.example.com", "api.example.com:8443", "*.localhost", "https://api.example.com/x", "ftp://a.example.com"]) {
      expect(net.test(bad), bad).toBe(false);
      expect(errorsOf({ ...good, permissions: ["ui", "net"], net: [bad] }).length, bad).toBeGreaterThan(0);
    }
    // The ask and request shapes: what the pattern and the limits can say, the schema says.
    expect(schema.properties.asks.maxItems).toBe(16);
    expect(schema.properties.contributes.properties.requests.maxItems).toBe(16);
    const askPlugin = new RegExp(schema.properties.asks.items.properties.plugin.pattern);
    expect(askPlugin.test(otherId)).toBe(true);
    expect(askPlugin.test("Org.Example")).toBe(false);
    expect(new RegExp(schema.$defs.cid.pattern).test("make-on-run")).toBe(true);
    expect(schema.properties.asks.items.additionalProperties).toBe(false);
    expect(schema.properties.contributes.properties.requests.items.properties.title.maxLength).toBe(64);
  });
});

const otherId = "com.sawhorse3d.cabinet-generator";
const plug = (extra: Record<string, unknown>, permissions = ["plugins"]) => ({ ...good, permissions, contributes: {}, ...extra });
const ask = { plugin: otherId, request: "make-on-run" };

describe("plugins: asks and requests", () => {
  it("says what the permission is in the dialog's words", () => {
    expect(PERMISSION_TEXT.plugins).toEqual({ title: "Work with other plugins", detail: "ask the plugins listed here to do what they offer, and answer plugins that ask it; what it tells them is up to it" });
  });

  it("accepts an asking plugin and an answering plugin, and reads them as written", () => {
    const asker = validateManifest(plug({ asks: [ask] }));
    expect(asker.ok && asker.manifest.asks).toEqual([ask]);
    const answerer = validateManifest(plug({ contributes: { requests: [{ id: "make-on-run", title: "Make cabinets on a run" }] } }));
    expect(answerer.ok && answerer.manifest.contributes.requests).toEqual([{ id: "make-on-run", title: "Make cabinets on a run" }]);
    // Requests do not need "ui": the answering plugin above has no window at all.
    expect(answerer.ok && answerer.manifest.permissions).toEqual(["plugins"]);
    // Both at once, with ui and a command beside.
    expect(errorsOf(plug({ asks: [ask], contributes: { requests: [{ id: "a", title: "A" }], commands: [{ id: "c", title: "C" }] } }, ["plugins", "ui"]))).toEqual([]);
  });

  it("reads a manifest without them exactly as before, plus the two empty lists", () => {
    const dir = join(process.cwd(), "plugins");
    const names = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory());
    expect(names.length).toBeGreaterThanOrEqual(4);
    for (const d of names) {
      const raw = JSON.parse(readFileSync(join(dir, d.name, "plugin.json"), "utf8"));
      const r = validateManifest(raw);
      expect(r.ok, d.name).toBe(true);
      if (!r.ok) continue;
      // What the validator filled in before this change, written out from the file itself.
      const before = { id: raw.id, name: raw.name, version: raw.version, api: 1, description: raw.description, author: raw.author, license: raw.license, permissions: raw.permissions, net: raw.net ?? [], contributes: { commands: [], panels: [], tools: [], menus: [], shortcuts: [], ...raw.contributes }, entry: raw.entry ?? "main.js", ...(raw.homepage ? { homepage: raw.homepage } : {}) };
      expect(r.manifest, d.name).toEqual({ ...before, asks: [], contributes: { ...before.contributes, requests: [] } });
    }
  });

  it.each([
    ["no permission for asks", { ...good, permissions: ["ui"], asks: [ask] }, '"asks" lists requests but "permissions" does not ask for "plugins"'],
    ["no permission for requests", { ...good, permissions: ["ui"], contributes: { requests: [{ id: "a", title: "A" }] } }, 'contributes.requests answers other plugins but "permissions" does not ask for "plugins"'],
    ["the permission with nothing listed", plug({}), '"plugins" permission is asked for but nothing is listed'],
    ["the permission with two empty lists", plug({ asks: [], contributes: { requests: [] } }), '"plugins" permission is asked for but nothing is listed'],
    ["a plugin asking itself", plug({ asks: [{ plugin: good.id, request: "x" }] }), "a plugin may not ask itself"],
    ["a pair twice", plug({ asks: [ask, { ...ask }] }), `asks lists "${otherId}: make-on-run" twice`],
    ["a plugin id that is not one", plug({ asks: [{ plugin: "Cabinet", request: "x" }] }), "must be another plugin's id"],
    ["a plugin id too long", plug({ asks: [{ plugin: `a.${"b".repeat(120)}`, request: "x" }] }), "must be another plugin's id"],
    ["a plugin id that is a number", plug({ asks: [{ plugin: 5, request: "x" }] }), "must be another plugin's id"],
    ["a request id that is not one", plug({ asks: [{ plugin: otherId, request: "Make On Run" }] }), "asks[0].request must be lower-case letters"],
    ["a missing request id", plug({ asks: [{ plugin: otherId }] }), "asks[0].request must be lower-case letters"],
    ["an extra field in an ask", plug({ asks: [{ ...ask, any: true }] }), 'asks[0] has an unknown field "any"'],
    ["an ask that is not an object", plug({ asks: ["x"] }), "asks[0] must be an object"],
    ["asks that is not a list", plug({ asks: ask }), "asks must be a list"],
    ["17 asks", plug({ asks: Array.from({ length: 17 }, (_, i) => ({ plugin: otherId, request: `r${i}` })) }), "asks may hold at most 16 entries"],
    ["17 requests", plug({ contributes: { requests: Array.from({ length: 17 }, (_, i) => ({ id: `r${i}`, title: "R" })) } }), "contributes.requests may hold at most 16 entries"],
    ["a request id twice", plug({ contributes: { requests: [{ id: "a", title: "A" }, { id: "a", title: "B" }] } }), 'contributes.requests: "a" is declared twice'],
    ["a request with a bad id", plug({ contributes: { requests: [{ id: "A b", title: "A" }] } }), "contributes.requests[0].id must be lower-case letters"],
    ["a request with no title", plug({ contributes: { requests: [{ id: "a", title: "" }] } }), "contributes.requests[0].title must be 1 to 64 characters"],
    ["a request title of 65 characters", plug({ contributes: { requests: [{ id: "a", title: "x".repeat(65) }] } }), "contributes.requests[0].title must be 1 to 64 characters"],
    ["an extra field in a request", plug({ contributes: { requests: [{ id: "a", title: "A", icon: "x" }] } }), 'contributes.requests[0] has an unknown field "icon"'],
  ])("refuses %s", (_what, manifest, message) => {
    expect(errorsOf(manifest).join("\n")).toContain(message);
  });

  it("takes 16 asks and 16 requests, and a title of 64 characters", () => {
    const asks = Array.from({ length: 16 }, (_, i) => ({ plugin: otherId, request: `r${i}` }));
    const requests = Array.from({ length: 16 }, (_, i) => ({ id: `r${i}`, title: "x".repeat(64) }));
    expect(errorsOf(plug({ asks, contributes: { requests } }))).toEqual([]);
  });

  it("is the same asks for the same plugin under different requests, and the same request of different plugins", () => {
    expect(errorsOf(plug({ asks: [ask, { plugin: otherId, request: "other" }, { plugin: "org.example.other", request: "make-on-run" }] }))).toEqual([]);
  });

  it("does not let a request stand in for ui", () => {
    // A command still needs ui, with or without requests beside it.
    expect(errorsOf(plug({ contributes: { commands: [{ id: "a", title: "A" }], requests: [{ id: "r", title: "R" }] } })).join()).toContain('"permissions" must include "ui"');
  });
});

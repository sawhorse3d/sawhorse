import { expect, test, type Page } from "@playwright/test";
import { ready } from "./helpers";

// One plugin asking another, in the real worker sandbox (plugin.ask, plugin.answer): the
// answer comes back across two real workers, a handler's error is refused with its message,
// and the pairs a manifest does not list are refused. The app's side over fake workers is
// src/plugins/asks.test.ts.

type Hook = {
  plugins: {
    list(): { id: string; status: string; logs: string[] }[];
    loadSession(files: Record<string, string>): Promise<string>;
    enable(id: string): Promise<void>;
  };
};

const ANSWERER = "org.example.answerer";
const ASKER = "org.example.asker";

const plugin = (id: string, main: string, extra: Record<string, unknown>) => ({
  "plugin.json": JSON.stringify({ id, name: id.split(".").pop(), version: "1.0.0", api: 1, description: "test", author: "Sawhorse", license: "MIT", permissions: ["plugins"], ...extra }),
  "main.js": main,
});

const load = async (page: Page, files: Record<string, string>) => {
  const id = await page.evaluate((f) => (window as unknown as { __sawhorse: Hook }).__sawhorse.plugins.loadSession(f), files);
  await page.evaluate((i) => (window as unknown as { __sawhorse: Hook }).__sawhorse.plugins.enable(i), id);
  return id;
};

const logs = (page: Page, id: string) => page.evaluate((i) => (window as unknown as { __sawhorse: Hook }).__sawhorse.plugins.list().find((e) => e.id === i)!.logs, id);

const ANSWER = `
import { plugin } from "sawhorse";
await plugin.answer("make-on-run", async (data, from) => {
  if (data && data.boom) throw new Error("no room on that run");
  return { made: data.count, from, echo: data.bytes ? Array.from(data.bytes) : null };
});
// Declared but never answered: asking for it is "not_found".
`;

const ASK = `
import { plugin } from "sawhorse";
const say = (k, v) => console.log(k + "=" + JSON.stringify(v));
const attempt = async (k, f) => { try { say(k, { ok: true, value: await f() }); } catch (e) { say(k, { ok: false, name: e.name, code: e.code, message: e.message }); } };
await attempt("ok", () => plugin.ask("${ANSWERER}", "make-on-run", { count: 2, from: { id: "forged" }, bytes: new Uint8Array([1, 2]) }));
await attempt("boom", () => plugin.ask("${ANSWERER}", "make-on-run", { boom: true }));
await attempt("unanswered", () => plugin.ask("${ANSWERER}", "unanswered", null));
await attempt("unlisted", () => plugin.ask("${ANSWERER}", "other", null));
await attempt("nobody", () => plugin.ask("org.example.nobody", "x", null));
console.log("done");
`;

test("a plugin asks another across two real workers: the answer, the app's word for who asked, and each refusal", async ({ page }) => {
  await ready(page);
  const a = await load(page, plugin(ANSWERER, ANSWER, { contributes: { requests: [{ id: "make-on-run", title: "Make cabinets on a run" }, { id: "unanswered", title: "Never registered" }] } }));
  const b = await load(page, plugin(ASKER, ASK, { asks: [{ plugin: ANSWERER, request: "make-on-run" }, { plugin: ANSWERER, request: "unanswered" }, { plugin: "org.example.nobody", request: "x" }] }));
  await expect.poll(async () => (await logs(page, b)).some((l) => l.includes("done")), { timeout: 15_000 }).toBe(true);
  const read = async (k: string) => JSON.parse((await logs(page, b)).find((l) => l.includes(`${k}=`))!.split(`${k}=`)[1]);
  // The answer, with who asked as the app knows it (the data's own claim is only data).
  const ok = await read("ok");
  expect(ok).toEqual({ ok: true, value: { made: 2, from: { id: ASKER, name: "asker" }, echo: [1, 2] } });
  // A handler's error: refused, with the answering plugin's name first.
  expect(await read("boom")).toMatchObject({ ok: false, name: "PluginApiError", code: "refused", message: "answerer: no room on that run" });
  expect(await read("unanswered")).toMatchObject({ ok: false, code: "not_found", message: expect.stringContaining("has not registered an answer") });
  expect(await read("unlisted")).toMatchObject({ ok: false, code: "permission" });
  expect(await read("nobody")).toMatchObject({ ok: false, code: "not_found", message: expect.stringContaining("is not running") });
  const state = await page.evaluate(() => (window as unknown as { __sawhorse: Hook }).__sawhorse.plugins.list().map((e) => [e.id, e.status]));
  expect(Object.fromEntries(state)).toMatchObject({ [a]: "running", [b]: "running" });
});

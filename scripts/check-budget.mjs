// The download's budget: what a browser fetches to start the app (scripts and styles, gzipped) and the
// kernel, against perf-budget.json. `--write` sets it to what dist/ is now, plus 2%.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const FILE = new URL("../perf-budget.json", import.meta.url);
const dir = process.argv.find((a) => a.startsWith("--dir="))?.slice(6) ?? "dist";
const kb = { code: 0, kernel: 0 };
for (const f of readdirSync(`${dir}/assets`)) {
  const kind = /\.(js|css)$/.test(f) ? "code" : f.endsWith(".wasm") ? "kernel" : null;
  if (kind) kb[kind] += gzipSync(readFileSync(`${dir}/assets/${f}`)).length / 1024;
}
if (process.argv.includes("--write")) writeFileSync(FILE, `${JSON.stringify({ code: Math.ceil(kb.code * 1.02), kernel: Math.ceil(kb.kernel * 1.02) }, null, 2)}\n`);
const budget = JSON.parse(readFileSync(FILE, "utf8"));
let over = false;
for (const k of Object.keys(kb)) {
  console.log(`${k}: ${Math.round(kb[k])} KB of ${budget[k]} KB`);
  over ||= kb[k] > budget[k];
}
if (over) {
  console.error("Over the download budget (AGENTS.md, Performance).");
  process.exit(1);
}

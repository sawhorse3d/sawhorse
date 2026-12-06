// The download's budget: what a browser fetches to start the app (scripts and styles, gzipped) and the
// kernel, against perf-budget.json. `--write` sets it to what dist/ is now, plus 2%.
//
// "start" is the entry script and stylesheet that dist/index.html names, plus every file they import
// statically (followed through the built files). Dynamically imported chunks (import()) and workers
// (new URL(..., import.meta.url)) are fetched later, when the feature is used, so they are not counted;
// they are listed under "all" for information.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const FILE = new URL("../perf-budget.json", import.meta.url);
const dir = process.argv.find((a) => a.startsWith("--dir="))?.slice(6) ?? "dist";
const gz = (path) => gzipSync(readFileSync(path)).length / 1024;

// The start-up set: entry references in index.html, then static imports in each of those files.
const html = readFileSync(`${dir}/index.html`, "utf8");
const refs = [...html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="\.\/(assets\/[^"]+\.(?:js|css))"[^>]*>/g)]
  .filter((m) => /\bmodule\b|\brel="(?:stylesheet|modulepreload)"/.test(m[0]))
  .map((m) => m[1]);
const start = new Set();
const queue = [...refs];
// Rolldown writes a chunk's static imports as the statements at its top (`import{a}from"./x.js";`). A dynamic
// import() is an expression inside the code, so it is never matched; text inside a string or a comment
// (the bundle carries some source as text) is not at the top, so it is not matched either.
const LEADING = /^\s*(?:\/\*[\s\S]*?\*\/\s*)*import\s*(?:[^"'`;]*?\bfrom\s*)?["'](\.\/[^"'`]+\.js)["'];?/;
function staticImports(src) {
  const found = [];
  for (let rest = src, m; (m = LEADING.exec(rest)); rest = rest.slice(m[0].length)) found.push(m[1]);
  return found;
}
while (queue.length) {
  const file = queue.pop();
  if (start.has(file)) continue;
  if (!existsSync(`${dir}/${file}`)) throw new Error(`${file} is named in index.html but is not in ${dir}`);
  start.add(file);
  if (file.endsWith(".js")) for (const ref of staticImports(readFileSync(`${dir}/${file}`, "utf8"))) queue.push(`assets/${ref.slice(2)}`);
}

const kb = { code: 0, kernel: 0 };
for (const file of start) if (file.endsWith(".js") || file.endsWith(".css")) kb.code += gz(`${dir}/${file}`);
const all = { code: 0 };
for (const f of readdirSync(`${dir}/assets`)) {
  if (/\.(js|css)$/.test(f)) all.code += gz(`${dir}/assets/${f}`);
  else if (f.endsWith(".wasm")) kb.kernel += gz(`${dir}/assets/${f}`);
}
if (process.argv.includes("--write")) writeFileSync(FILE, `${JSON.stringify({ code: Math.ceil(kb.code * 1.02), kernel: Math.ceil(kb.kernel * 1.02) }, null, 2)}\n`);
const budget = JSON.parse(readFileSync(FILE, "utf8"));
let over = false;
for (const k of Object.keys(kb)) {
  console.log(`${k}: ${Math.round(kb[k])} KB of ${budget[k]} KB`);
  over ||= kb[k] > budget[k];
}
console.log(`all js+css (info, includes lazy chunks and workers): ${Math.round(all.code)} KB`);
if (process.argv.includes("--verbose")) for (const f of [...start].sort()) console.log(`  start: ${f}`);
if (over) {
  console.error("Over the download budget (AGENTS.md, Performance).");
  process.exit(1);
}

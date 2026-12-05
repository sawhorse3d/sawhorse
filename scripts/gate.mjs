// The repository's rules, in one place: the git hooks (.githooks/) and GitHub (pr-rules.yml) both run
// this, so what passes here passes there. AGENTS.md says why each rule is there.
//   node scripts/gate.mjs pre-commit | commit-msg <file> | pre-push < refs | pr-file <PR.md> | pr (in CI)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";

export const PROTECTED = ["main", "dev"];
/** Changed lines in one commit before it must say why it is large (docs, locks and drawn data do not count). */
export const LARGE = 600;
const MAX_FILE = 1024 * 1024;
const TYPES = "feat|fix|perf|refactor|docs|test|build|ci|chore|revert";
const UNCOUNTED = /^(docs\/|CHANGELOG\.md$|package-lock\.json$|.*Cargo\.lock$|src\/finishes\/marble\.ts$)/;
const SECRETS = [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\bgh[pousr]_[A-Za-z0-9]{36,}/, /\bgithub_pat_[A-Za-z0-9_]{50,}/, /\bsk-ant-[A-Za-z0-9-]{20,}/, /\bAKIA[0-9A-Z]{16}\b/, /\bsk_live_[A-Za-z0-9]{20,}/];
export const SECTIONS = ["What changes", "Why", "Checked", "Breaking changes", "Risk and rollback", "Not verified"];

/** @param {string} b */
export const featureBranch = (b) => /^feature\/[a-z0-9]+(-[a-z0-9]+)*$/.test(b);

/** What is wrong with a commit message. @param {string} msg @param {number} [lines] changed lines it carries @returns {string[]} */
export function messageProblems(msg, lines = 0) {
  const text = msg.split("\n").filter((l) => !l.startsWith("#")).join("\n").trim();
  const subject = text.split("\n")[0] ?? "";
  if (/^(Merge|Revert) /.test(subject)) return [];
  const out = [];
  if (!new RegExp(`^(${TYPES})(\\([a-z0-9-]+\\))?!?: \\S`).test(subject)) out.push(`The first line reads "type(area): what a person now gets" (${TYPES.replaceAll("|", ", ")}).`);
  if (subject.length > 120) out.push(`The first line is ${subject.length} characters: 120 at most.`);
  if (/^[a-z]+(\([a-z0-9-]+\))?!:/.test(subject) !== /^BREAKING CHANGE: \S/m.test(text)) out.push('A breaking change has both "!" before the colon and a "BREAKING CHANGE: ..." line saying what breaks and how to move over.');
  if (lines > LARGE && !/^Large-change: \S/m.test(text)) out.push(`${lines} changed lines: split it, or add a "Large-change: why it cannot be smaller" line.`);
  return out;
}

/** What is wrong with a pull request's text. @param {string} body @returns {string[]} */
export function prProblems(body) {
  const clean = body.replace(/<!--[\s\S]*?-->/g, "");
  const out = [];
  for (const s of SECTIONS) {
    const at = clean.match(new RegExp(`^## ${s}[ \\t]*\\r?\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, "m"));
    if (!at) out.push(`No "## ${s}" section.`);
    else if (!at[1].trim()) out.push(`"## ${s}" is empty: write it, or "None" with the reason.`);
  }
  if (/\b(TODO|TBD|FIXME)\b/.test(clean)) out.push("It still has a TODO.");
  return out;
}

/** Whether a branch may go into another. @param {string} head @param {string} base @returns {string[]} */
export function routeProblems(head, base) {
  if (base === "main") return head === "dev" ? [] : [`Only dev goes into main, not ${head}.`];
  if (base === "dev") return featureBranch(head) ? [] : [`Only feature/<short-name> goes into dev, not ${head}.`];
  return [`Pull requests go into dev (or dev into main), not ${base}.`];
}

/** Code that a person notices needs a changelog line. @param {string[]} files */
export const needsChangelog = (files) => files.some((f) => /^(src|plugins|crates|src-tauri|packages)\//.test(f) && !/\.(test|spec)\.|\/tests?\//.test(f)) && !files.includes("CHANGELOG.md");

/** @param {string} text */
export const hasSecret = (text) => SECRETS.some((r) => r.test(text));

const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 28 }).trim();
/** Upstream Sawhorse's main, as pr-rules.yml fetches it from its public repository before the
 * check. Its commits keep upstream's own rules: a merge from upstream brings them as they are. */
export const UPSTREAM_REF = "refs/upstream/main";

/**
 * The commits of a pull request whose messages these rules check: every one from `from` to `to`
 * but merges and those already in upstream Sawhorse's history (`upstream`, when the ref is
 * there; without it every commit is checked). @param {string} from @param {string} to
 * @param {{ upstream?: string; cwd?: string }} [o] @returns {string[]}
 */
export function checkedCommits(from, to, o = {}) {
  const run = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 28, cwd: o.cwd }).trim();
  const upstream = o.upstream ?? UPSTREAM_REF;
  let known = false;
  try {
    run("rev-parse", "--verify", "--quiet", `${upstream}^{commit}`);
    known = true;
  } catch {
    /* not fetched: every commit is checked */
  }
  return run("rev-list", "--no-merges", to, `^${from}`, ...(known ? [`^${upstream}`] : [])).split("\n").filter(Boolean);
}
const lines = (s) => s.split("\n").filter(Boolean);
/** @param {string[]} numstat */
const counted = (numstat) => numstat.map((l) => l.split("\t")).filter(([, , f]) => !UNCOUNTED.test(f)).reduce((n, [a, d]) => n + (Number(a) || 0) + (Number(d) || 0), 0);
function finish(problems) {
  if (!problems.length) return;
  console.error(`\nRefused (AGENTS.md):\n${problems.map((p) => `  - ${p}`).join("\n")}\n`);
  process.exit(1);
}
const run = (cmd, ...a) => {
  console.log(`> ${cmd} ${a.join(" ")}`);
  execFileSync(cmd, a, { stdio: "inherit" });
};

function preCommit() {
  const out = [];
  const branch = git("branch", "--show-current");
  if (PROTECTED.includes(branch)) out.push(`No commits on ${branch}: npm run feature -- new <short-name>.`);
  const files = lines(git("diff", "--cached", "--name-only", "--diff-filter=ACMR"));
  for (const f of files) if (existsSync(f) && statSync(f).size > MAX_FILE) out.push(`${f} is over 1 MB.`);
  const added = lines(git("diff", "--cached", "-U0", "--no-color")).filter((l) => l.startsWith("+") && !l.startsWith("+++"));
  if (added.some((l) => /^\+(<{7}|>{7}) /.test(l))) out.push("A merge conflict marker is staged.");
  if (hasSecret(added.join("\n"))) out.push("Something staged looks like a key or a token.");
  finish(out);
}

function commitMsg(file) {
  const merging = existsSync(git("rev-parse", "--git-path", "MERGE_HEAD"));
  finish(merging ? [] : messageProblems(readFileSync(file, "utf8"), counted(lines(git("diff", "--cached", "--numstat")))));
}

function prePush() {
  const refs = lines(readFileSync(0, "utf8")).map((l) => l.split(" "));
  const pushed = refs.filter(([, sha]) => !/^0+$/.test(sha));
  const out = [];
  for (const [, , remote] of refs) {
    const b = remote.replace("refs/heads/", "");
    if (PROTECTED.includes(b)) out.push(`No pushes to ${b}: open a pull request.`);
    else if (remote.startsWith("refs/heads/") && pushed.some((r) => r[2] === remote) && !featureBranch(b)) out.push(`${b}: branches are named feature/<short-name>.`);
  }
  if (!pushed.length) return finish(out);
  if (!existsSync("PR.md")) out.push("No PR.md: copy .github/pull_request_template.md and fill it in.");
  else out.push(...prProblems(readFileSync("PR.md", "utf8")).map((p) => `PR.md: ${p}`));
  finish(out);
  run("npm", "run", "--silent", "typecheck");
  run("npm", "run", "--silent", "plugin:check");
  run("npx", "vitest", "run", "--reporter=dot");
}

function pullRequest() {
  const { PR_HEAD: head = "", PR_BASE: base = "", PR_BODY: body = "", PR_BASE_SHA: from = "", PR_HEAD_SHA: to = "" } = process.env;
  const out = [...routeProblems(head, base), ...prProblems(body)];
  // What goes into main was checked on its way into dev.
  if (base === "dev") {
    const span = `${from}...${to}`;
    if (needsChangelog(lines(git("diff", "--name-only", span)))) out.push("Code changed and CHANGELOG.md did not.");
    for (const sha of checkedCommits(from, to))
      out.push(...messageProblems(git("log", "-1", "--format=%B", sha), counted(lines(git("show", "--numstat", "--format=", sha)))).map((p) => `${sha.slice(0, 7)}: ${p}`));
    if (hasSecret(git("diff", "-U0", span))) out.push("The change holds what looks like a key or a token.");
  }
  finish(out);
  console.log("The pull request keeps the rules.");
}

if (process.argv[1]?.endsWith("gate.mjs")) {
  const [what, arg] = process.argv.slice(2);
  if (what === "pre-commit") preCommit();
  else if (what === "commit-msg") commitMsg(arg);
  else if (what === "pre-push") prePush();
  else if (what === "pr-file") finish(prProblems(readFileSync(arg, "utf8")));
  else if (what === "pr") pullRequest();
  else finish([`gate.mjs does not know "${what}".`]);
}

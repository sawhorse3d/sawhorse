import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error a plain script, with no types of its own
import { checkedCommits, featureBranch, hasSecret, messageProblems, needsChangelog, prProblems, routeProblems, SECTIONS } from "../../scripts/gate.mjs";

const body = (over: Record<string, string> = {}) => (SECTIONS as string[]).map((s) => `## ${s}\n${over[s] ?? "None"}\n`).join("\n");

describe("the repository's rules", () => {
  it("a commit says its type and what a person gets, shortly", () => {
    for (const ok of ["feat(room): walls can be sketched first", "fix: the counter stands at 36 in", "Merge branch 'x'"]) expect(messageProblems(ok), ok).toEqual([]);
    for (const bad of ["wip", "Feat: x", "feat(room) walls", "feat: ", `fix: ${"x".repeat(120)}`]) expect(messageProblems(bad).length, bad).toBeGreaterThan(0);
  });
  it("a large commit says why, and a breaking one says how to move over", () => {
    expect(messageProblems("feat: x", 601)).toHaveLength(1);
    expect(messageProblems("feat: x\n\nLarge-change: a table drawn by a script", 601)).toEqual([]);
    expect(messageProblems("feat!: x")).toHaveLength(1);
    expect(messageProblems("feat: x\n\nBREAKING CHANGE: y")).toHaveLength(1);
    expect(messageProblems("feat!: x\n\nBREAKING CHANGE: open and save the file once")).toEqual([]);
  });
  it("a pull request has every section filled in; a template comment is not an answer", () => {
    expect(prProblems(body())).toEqual([]);
    expect(prProblems(body().replaceAll("\n", "\r\n"))).toEqual([]);
    expect(prProblems(body({ Why: "<!-- why -->" }))).toEqual(['"## Why" is empty: write it, or "None" with the reason.']);
    expect(prProblems(body({ [SECTIONS.at(-1)]: "" }))).toHaveLength(1);
    expect(prProblems(body({ Why: "TODO" }))).toHaveLength(1);
    expect(prProblems("")).toHaveLength(SECTIONS.length);
  });
  it("feature branches go into dev, and only dev into main", () => {
    expect(routeProblems("feature/lazy-susan", "dev")).toEqual([]);
    expect(routeProblems("dev", "main")).toEqual([]);
    for (const [h, b] of [["feature/x", "main"], ["shop/x", "dev"], ["main", "dev"], ["feature/x", "other"]]) expect(routeProblems(h, b), `${h} > ${b}`).toHaveLength(1);
    expect(["feature/a-b2", "feature/A", "feature/a--b", "feature/"].map(featureBranch)).toEqual([true, false, false, false]);
  });
  it("code needs a changelog line; tests and docs do not", () => {
    expect(needsChangelog(["src/App.tsx"])).toBe(true);
    expect(needsChangelog(["src/App.tsx", "CHANGELOG.md"])).toBe(false);
    expect(needsChangelog(["src/App.test.tsx", "docs/x.md", "e2e/x.spec.ts"])).toBe(false);
  });
  it("finds a key", () => {
    expect(hasSecret(`x = "${"gh" + "p_"}${"a".repeat(36)}"`)).toBe(true);
    expect(hasSecret("ghp_ is how a token starts")).toBe(false);
  });
  it("a merge from upstream is checked for the fork's own commits, not upstream's", () => {
    // A git hook (pre-push runs these tests) sets GIT_DIR and friends: left in place, every git
    // call below would act on the real repository instead of this throwaway one.
    const inherited = Object.keys(process.env).filter((k) => k.startsWith("GIT_"));
    const saved = Object.fromEntries(inherited.map((k) => [k, process.env[k]]));
    for (const k of inherited) delete process.env[k];
    const dir = mkdtempSync(path.join(tmpdir(), "gate-"));
    const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...a], { cwd: dir, encoding: "utf8" }).trim();
    const commit = (msg: string, file: string) => {
      writeFileSync(path.join(dir, file), msg);
      git("add", file);
      git("commit", "-q", "-m", msg);
      return git("rev-parse", "HEAD");
    };
    try {
      git("init", "-q", "-b", "dev");
      const base = commit("feat: a start", "a.txt");
      git("checkout", "-q", "-b", "up");
      const theirs = commit("release: upstream's own words", "b.txt");
      git("checkout", "-q", "-b", "feature/x", "dev");
      const ours = commit("wip", "c.txt");
      git("merge", "-q", "--no-edit", "up");
      const head = git("rev-parse", "HEAD");
      expect(checkedCommits(base, head, { cwd: dir, upstream: "refs/heads/up" })).toEqual([ours]);
      // Upstream not fetched: nothing is taken on trust, every commit is checked.
      expect(checkedCommits(base, head, { cwd: dir, upstream: "refs/upstream/main" }).sort()).toEqual([ours, theirs].sort());
    } finally {
      rmSync(dir, { recursive: true, force: true });
      Object.assign(process.env, saved);
    }
  });
});

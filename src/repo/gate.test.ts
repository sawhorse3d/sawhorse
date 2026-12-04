import { describe, expect, it } from "vitest";
// @ts-expect-error a plain script, with no types of its own
import { featureBranch, hasSecret, messageProblems, needsChangelog, prProblems, routeProblems, SECTIONS } from "../../scripts/gate.mjs";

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
});

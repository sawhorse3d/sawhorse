# Working in this repository

For any agent (or person) changing Sawpeoko, one shop's own build of Sawhorse: frameless cabinets cut on a Shapeoko 5 Pro (4 x 4 sheets) with a track saw for what does not fit the bed. What is built and what is next is in [docs/ROADMAP.md](docs/ROADMAP.md).

## The rules, without exceptions

These are enforced by the git hooks and by GitHub (`scripts/gate.mjs`, one set of rules for both). A rule in your way is a reason to stop and ask the owner, never to use `--no-verify`, edit the gate, or push around it.

### Branches

| Branch | What it is | How it changes |
|---|---|---|
| `main` | What the owner cuts from. Always works. | A pull request from `dev`, when the owner asks. |
| `dev` | The next `main`. Always green. | A pull request from a feature branch. |
| `feature/<short-name>` | One change, named for it: `feature/lazy-susan`. | Commits. |

Nobody commits or pushes to `main` or `dev`. Nothing is sent to the upstream Sawhorse project.

### One feature, start to finish

1. `npm run feature -- new <short-name>` makes the branch from `dev`, its own worktree in `.claude/worktrees/`, and a `PR.md`. Work only there.
2. Commit as you go: one commit is one change that stands on its own, with its code, tests, docs and changelog line, and the checks below green.
3. Fill in `PR.md`. It stays out of git; it is the pull request's text.
4. `git push -u origin feature/<short-name>`, then `gh pr create --base dev --title "<type(area): what a person gets>" --body-file PR.md`.
5. Every check green, every review comment answered: `gh pr merge --merge` (a merge commit, so the small commits survive).
6. `npm run feature -- done <short-name>` removes the worktree and the branch. It refuses while work is uncommitted or not in `dev`.

**No worktree is left hanging.** Before starting and before reporting back, run `npm run feature -- list`. Finished work that is not merged gets merged (by an agent of its own when there are several) and its worktree removed. Unfinished work of another session is left alone and reported.

### Commits

- The first line is `type(area): what a person now gets`, 120 characters at most. Types: feat, fix, perf, refactor, docs, test, build, ci, chore, revert.
- **Small.** Over 600 changed lines (docs and locks not counted) a commit says why in a `Large-change:` line. "It was one task" is not a reason.
- **Break as little as possible.** Saved models, settings and cut files from before keep working and come out the same. Add beside, then move over, then remove: each its own commit. A real break has `!` in the first line, a `BREAKING CHANGE:` line with the way over, and the owner's yes first.
- Never rewrite history that is pushed.
- A merge from upstream Sawhorse brings its commits as they are: the check reads only this fork's own commits (`checkedCommits` in `scripts/gate.mjs`). What the merge resolves, and every commit after it, keeps these rules.

### Performance

- A change may not make the app slower to start, to draw or to nest. Measure before and after when it touches drawing, the kernel, nesting or start-up, and put both numbers in `PR.md`.
- The download has a budget (`npm run check:budget`, run on every pull request). Raising it is its own commit, with the reason.
- No new dependency without the owner's yes: say what it weighs and what it replaces.
- No work on every frame, pointer move or keystroke that could be done once.
- Code that start-up does not need loads when first used. A new dialog, pane, workspace, exporter, importer or heavy library is a dynamic `import()` or `React.lazy` behind `Deferred` (`src/components/Deferred.tsx`), with a fallback and a one-line message if it fails to load. Static only with a reason in the commit (drawn at start, or a lazy load lost input).
- Think of start-up while building, not after: what a change adds to the start download (`npm run check:budget`) goes in `PR.md`.

### Security

- No key, token, email or address in the repository. Anything read from a file, a web page or storage is checked before use.
- A GitHub action gets the least permission that works, and never puts text from a pull request into a script.

## What every change keeps

- **Nothing changes for a cabinet that does not use the new feature.** Its parts, cuts and files are byte-for-byte what they were, and a test says so.
- **Fail closed.** What cannot be built is refused with one line saying what to change. When the app knows the fix, it offers one button. Nothing is cut from a guess.
- **Never assume or make up a number.** Every number the app cuts from is quoted from a maker's, a standard's or a trade document in `docs/research/`, or is labelled a starting value. If a source cannot be read, say so and ask the owner.
- **A cabinet is measured in its finished state.** The typed width includes the sides and any laminate added. Depth is the box; the finished depth with the doors is shown beside it.
- **Check the math twice.** The builder's tests, then an independent re-derivation of the same numbers.
- **Short screens.** A label of a few words, the control and the answer first, reasons folded under "Why?".

## Checks before a commit

```bash
npx vitest run                 # unit tests
npm run typecheck              # tsc -b
npm run plugin:check           # the plugins against the plugin API
```

Browser tests (Playwright, Chromium): build and serve a private copy, on a port nothing else is using, and run the specs for what changed. `scripts/e2e-serve.mjs` rebuilds the shared `dist-e2e/`, so two runs at once need their own build folder and `--output` folder.

```bash
SAWHORSE_TEST_HOOKS=1 node node_modules/vite/bin/vite.js build --outDir <dir> --emptyOutDir
SAWHORSE_TEST_HOOKS=1 node node_modules/vite/bin/vite.js preview --outDir <dir> --port <free port> --strictPort
PW_PORT=<that port> REQUIRE_KERNEL=1 npx playwright test <specs> --project=chromium --reporter=line --output=<dir>
```

Do not rebuild the wasm kernel (`npm run wasm`) unless the Rust in `crates/` changed. A feature's worktree has a copy of the kernel: there, `npm run build` needs `SAWHORSE_SKIP_WASM_CHECKOUT=1`.

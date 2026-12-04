# Working in this repository

For any agent (or person) changing this fork. The fork is one shop's own build of Sawhorse: frameless cabinets cut on a Shapeoko 5 Pro (4 x 4 sheets) with a track saw for what does not fit the bed. What is built and what is next is in [docs/ROADMAP.md](docs/ROADMAP.md).

## Branches and commits

- **Never work on `main`.** Start a feature branch before the first change (`shop/<what-it-is>`), and stay on it.
- **Commit atomically, as you go.** One commit is one change that stands on its own: its code, its tests and its docs together, with the checks below green. Do not let work pile up uncommitted across features.
- **Commit messages** follow the history: `feat(area): what a person now gets`, `fix(area): what was wrong and is now so`. Say what could not be verified.
- **Do not push, merge to `main` or open a pull request unless the owner asks.** This fork is not sent upstream.
- A changelog entry under `## [Unreleased]` in `CHANGELOG.md` goes in the same commit as the change it describes.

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

Do not rebuild the wasm kernel (`npm run wasm`) unless the Rust in `crates/` changed.

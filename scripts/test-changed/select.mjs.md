# select.mjs — test:changed selection logic (pure)

- Purpose: maps the set of changed repo paths to the commit-gate
  decision: run the full cascade, or run a specific set of packages (whose
  dependents the shell then adds via pnpm's workspace graph).
- Public API: `selectPackages({ trackedChanges, untracked, packageDirs }) →
  { mode: 'all', reason } | { mode: 'packages', packages, rootChecks?,
  rootFiles?, docsOnly? }`: `packages` is sorted and deduped; `reason` is
  the first path that forces the cascade; the three optional lists appear
  only when non-empty (see "Narrowed changes" below). `docOnlyDirs(docsOnly)`
  maps doc-only files to their package dirs; `describeRun(selection, ref)` is
  the one line the shell prints.
  `isPackageDocMarkdown(path)` (a normalized path inside a package) is the
  doc-markdown rule itself, exported so the Tour Viewer's e2e plan
  (`playwright-tests/e2e-plan.js`) skips exactly the markdown this gate skips.
- The CLI uses the merge base of `HEAD` with the first
  of `origin2/main`, `origin/main`, `main` that shares history. A push to
  the topic branch cannot move this base. The diff covers the net change
  through the working tree, including staged and unstaged edits. Untracked
  files are added separately. The import graph and related tests use the
  same ref. With no common base the CLI exits 2, including on a dry run.
  Use `--ref <base>` to choose a base (`--ref HEAD` for local edits alone)
  or `--all` to bypass selection.
  Limit: in a clone without a remote main line, work committed directly on
  the local `main` has `HEAD` itself as its merge base, so a clean tree
  selects no package and only the repo-config tests run. Give `--ref` there.
- Invariants & assumptions (load-bearing guard rails):
  - Any path outside a known package dir ⇒ `mode: 'all'` (root configs are
    outside pnpm's dependency graph), except the narrowed root classes in
    the table below.
  - Untracked paths are supplied separately by the shell (`git diff` never
    lists them) and count exactly like tracked changes.
  - Generated `docs/test-timings.md` (root or one package level deep) is
    ignored. Those files are gitignored now, but a branch that still tracks
    them, or the commit that stopped tracking them, would otherwise pin their
    package as "changed".
  - Paths are slash-normalized; empty strings are ignored; never invents a
    package name not present in `packageDirs`.
- Examples: `selectPackages({ trackedChanges: ['GpsPlusSlamJs_RecorderApp/src/a.ts'],
  untracked: [], packageDirs })` → `{ mode: 'packages', packages:
  ['GpsPlusSlamJs_RecorderApp'] }`.
- Tests: `select.test.mjs` (one case per guard rail),
  `select.property.test.mjs` (never invents packages; any non-package path
  forces 'all'; order-insensitive). Run in the root repo-config gate. They
  start no process, so a new case goes here rather than into
  `test-changed.test.mjs`, whose every case starts several and gets slow on a
  busy machine.

## `gateCommands(names, { skipBrowserEnv, rootChecks, docOnlyNames, ref, relatedUnitEnv, dependentTrimEnv, dependents })`

The command SPLIT, kept pure so the dependent browser-skip rule is testable. Emits, in order:

1. `FRAMEWORK_BUILD_IF_STALE`, whenever any package gate or root check
   runs: the framework's `dist` is built unless it is already newer than
   every input (`scripts/build-workspace-package-if-stale.mjs`). The demo
   apps build it first in their own gates, but the repo-config tests and
   `check:deadcode` read `dist` before any package gate runs. Not narrowed to selections containing a framework
   consumer: a fresh dist costs one mtime walk, and the selections it could
   skip are rare. FIRST, before the repo-config tests, because one of them
   (`framework-dts-portability.test.js`) reads `dist` when present;
2. `pnpm run test:repo-config`, always: cheap, and it guards the config
   this logic itself reads;
   - then each doc-only package's `format` stage and each root check
     (`check:deadcode`), see "Narrowed changes" below;
3. the changed packages’ **full** gates (`--filter <name>`), e2e included,
   first so a break in what was actually edited fails fast. With `ref`,
   this command's env carries `GATE_CHANGED_REF=<ref>`
   (`CHANGED_REF_ENV`, `scripts/e2e/project-runs.mjs`): a stage that can
   narrow itself to the changed area reads it (today only the Tour Viewer's
   e2e, see `scripts/e2e/run-projects.mjs.md`). Without `ref` (and on the
   full cascade, and on CI) no such env is set, so every spec runs;
4. their dependents **minus themselves**
   (`--filter "...<name>" --filter "!<name>"`) with `skipBrowserEnv` set.

`relatedUnitEnv` is passed by the per-commit fast gate only (the caller's
skip switch is set). With a `ref`, the changed packages' command then also
carries `<relatedUnitEnv>=<ref>`, so their vitest unit stages run only the
tests related to the change
([related-unit.mjs](related-unit.mjs.md)); the dependents' command carries it
EMPTY, so an inherited value can never narrow a dependent's suite. Without
the option (the milestone run) neither command carries it.

`dependentTrimEnv`, also passed by the fast gate only, is set to `'1'` in the
dependents' command, which then skip the checks that read only their own
files (`DEPENDENT_TRIM_STAGES` in
[projects.mjs](../test-timing/projects.mjs.md)), and cleared in the changed
packages' command, which always run every static check.

`selectPackages` cannot compute the dependent set — it maps paths to
top-level directories and nothing more — so the closure comes from pnpm’s
workspace graph at execution time. What is asserted here is therefore the
emitted commands and their environment, which is where the guarantee either
holds or silently does not.

`dependents`, passed by the fast gate only, is the list of package names the
cross-package graph reaches ([impact-graph.mjs](impact-graph.mjs.md)). With
it, the dependents' command is `--filter <name>` per chosen package (the
changed ones dropped) instead of pnpm's `...<name>` closure, and carries
`<relatedUnitEnv>=<ref>` and the trim switch, so each runs only the tests
the change reaches. An empty list emits no dependents' command: a test-only
change or one no other package imports runs no dependent.

An empty dependent set is a safe no-op: pnpm prints "No projects matched the
filters" and exits 0 (verified), which is what a package with no dependents
gets.

## `cascadeCommands({ tierBase })` and `cascadeTierBase`

The full-cascade fallback (`--all`, or a change outside the package dirs):
the same framework build first, then `pnpm test`. The cascade runs
`check:deadcode` (knip resolves workspace packages through their `dist`)
before any package stage builds the framework.

`tierBase` reaches every package's browser tier as `E2E_TIER_BASE`, so a
spec the branch changed still runs whole on the widest run; without it the
cascade ran only the `@pr` tests. It is not `GATE_CHANGED_REF`, which would
also cut each package's run to the changed area. `cascadeTierBase` picks
it: an `E2E_TIER_BASE` already set (CI), else the run's `--ref`, else the
merge-base with the first of `MAIN_LINES` that has one (`firstMergeBase`).
An explicit `--all` can run without a common base.
The log then reports that the tier has no diff base.

## The served-by edges

`SERVED_BY` maps a package whose only browser check is another package's
browser suite to that package; a change in the first selects the second as
a changed package, in full.

- The design system SERVES the globe package through its routes but does
  not depend on it, so pnpm's graph never selects it. A change in
  `GpsPlusSlamJs_Globe` therefore also selects
  `GpsPlusSlamJs_DesignSystem`, in full: its globe lab smoke is the globe's
  only browser check. The framework and OsmDemo are served too but are
  deliberately NOT listed because that would put the design system's ~11 min
  e2e on every framework commit.
- The Tour Viewer DEPENDS on `GpsPlusSlamJs_EditorKit`, so pnpm selects it
  on a kit change, but only as a dependent, without its browser stages.
  Its editor e2e is the kit's only browser check, so a kit change
  selects `GpsPlusSlamJs_TourViewer` in full.

An edge whose second package is not a workspace package adds nothing.
Tested in `select.test.mjs` ("the served-by edge").

`SERVED_BY` is exported for the CI selector
([../ci/affected.mjs](../ci/affected.mjs.md)), which starts from this
selection, adds the served edges this gate leaves out and the reverse
dependency closure, applies its own overlay for the paths that change a CI
run itself, and maps the result to CI's jobs
([../ci/jobs.mjs](../ci/jobs.mjs.md)). This gate's own rules stay as they
are.

## Narrowed changes: what a change can skip

A path whose every reader is known needs those readers, not the whole
cascade. Replayed over the about 1,770 non-merge commits of the two months
to 2026-10-22 (each commit's own file list, today's package list), the
full cascade falls from 156 commits to 66, and 49 commits drop a package
gate for doc-only markdown. Most of what remains is the lockfile (25),
the gate tooling (21) and `package.json` (9).

- `tests/repo-config/**`
  - runs: build, repo-config, `check:deadcode`;
  - read by: the root vitest run, and knip's root workspace.
- `knip.json`
  - runs: build, repo-config, `check:deadcode`;
  - read by: knip.
- any root `*.md` (README, `docs/`, script sidecars)
  - runs: repo-config;
  - read by: the repo-config guards (sidecars, doc comments, CLA, ports doc).
- `.github/**`, `.vscode/**`
  - runs: repo-config;
  - read by: CI and the editor; locally only the `cla-config` guard.
- package doc markdown: a sidecar `name.ext.md`, a `README.md` or
  `CHANGELOG.md`, or any `.md` under a `docs/` dir, never under `assets/`,
  `public/`, `fixtures/` or `testdata/`
  - runs: repo-config and that package's `format` stage;
  - read by: its `format` stage and the repo-config guards.
- anything else outside a package
  - runs: the full cascade (unknown readers, or the gate tooling itself).

- "build" is `FRAMEWORK_BUILD_IF_STALE`, which runs FIRST whenever anything
  beyond repo-config and a format stage runs: the repo-config guard
  `framework-dts-portability.test.js` reads the framework's `dist` when
  present, so it must not read a stale one.
- A doc file in a package whose code also changed is formatted by that
  package's full gate and is not listed as doc-only. A doc-only package
  pulls in no dependents and no served-by edge.
- Untracked (new) files count exactly like tracked ones, here too.
- **The markdown that IS input keeps its package gate**, by not matching
  the doc pattern (each pinned in `select.test.mjs`):
  - `GpsPlusSlamJs_DesignSystem/hud-design-brief.md`, read by
    `check-tokens.mjs`;
  - `GpsPlusSlamJs_DesignSystem/labs/terrain/fixtures/PROVENANCE.md`, read
    by `terrain-fixtures.test.mjs`;
  - `GpsPlusSlamJs_Globe/assets/*.md`, summed by the 13 MB asset budget in
    `globe-sources.test.ts`;
  - `GpsPlusSlamJs_DesignSystem/assets/README.md`, listed by
    `build-lookdev.test.mjs`;
  - anything under a `fixtures/` or `testdata/` dir, which is test input
    (the terrain fixtures budget sums every file under its `fixtures/`, a
    README there included; `GpsPlusSlamJs_Osm/src/testdata/` holds READMEs);
  - and anything under a `public/` dir, which is shipped as it is.
- **Stays on the full cascade:** `pnpm-lock.yaml`, `package.json`,
  `pnpm-workspace.yaml`, `patches/**`, `.nvmrc` (shared inputs);
  `scripts/test-timing/**` and `scripts/test-changed/**` (they RUN every
  gate, so a change can break a package gate in a way only running it
  shows); `scripts/e2e/**` (imported by the Playwright configs);
  `vitest.config.js`, `scripts/build-*.mjs`, `wrangler.toml`,
  `.gitattributes`, `.gitignore`; and any unknown path.
- **What it gives up.** The table rests on a search for readers, which is a
  snapshot: a future stage that reads a sidecar or a root markdown file as
  input would be skipped silently, so whoever adds one updates this table.
  The full cascade also used to run knip incidentally on every root-file
  commit; knip's view of a PACKAGE change stays with the session-end
  `check:deadcode`, as for any package commit. And a random-seed property in
  a package the change cannot reach no longer runs on that commit: its
  discovery runs are the package's own commits, the milestone browser run
  and CI's full cascade on every PR.
- `gateCommands(names, { skipBrowserEnv, rootChecks, docOnlyNames, ref })`
  emits, in order: the build (as above), `pnpm run test:repo-config`, the
  doc-only packages' `run --if-present format`, each root check, the changed
  packages' full gates (with `GATE_CHANGED_REF` when `ref` is given), their
  dependents without browser stages.
- `cleanMergeRefusal({ refGiven, selection, headIsMerge, headOnMain })`
  is why the run refuses to start, or null: a committed merge off main with no
  uncommitted changes and no `--ref`. See `test-changed.mjs.md`.
- `chooseBase({ explicitRef, runAll, dryRun, mergeBase, headAndParents,
  selectionVsHead })` is the run's diff base, or the message and exit code it
  stops with before it queues: no main line (2), or the refusal above (2, on a
  dry run 0). The readers are callbacks, so git is asked only for what is
  needed.
- `describeRun` prints ONE line naming what was seen and everything that
  runs, e.g. `test-changed: vs HEAD - changed GpsPlusSlamJs_TourViewer; root
  files (1): tests/repo-config/x.test.js => runs: the framework build if
  stale, test:repo-config, check:deadcode, the full gate of
  GpsPlusSlamJs_TourViewer, then its dependents without browser stages`.

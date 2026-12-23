# test-changed.mjs — dependency-aware COMMIT gate (CLI shell)

- Purpose: `pnpm run test:changed` — runs the gates of changed packages PLUS
  every package that depends on them, instead of the full 8-package cascade.
  **This IS the commit gate since 2026-08-15 (DEC-G1).** It was
  iteration-only before that, and this line used to read "the full
  `pnpm test` cascade remains the commit gate". The cascade now runs once
  per session before the PR (DEC-G3) and on every PR in CI.

  What it gives up, stated so a weaker gate cannot pass for a stronger
  one: a change that breaks only a **dependent's** rendering is not caught
  here. Dependents run with `GATE_SKIP_BROWSER_STAGES` set, so they pay
  for their builds, static checks and unit tests but not for a browser.

  **The browser stages run a tier** ([`tier.mjs`](../e2e/tier.mjs.md)):
  by default (`E2E_TIER` unset or `pr`) the tests tagged `@pr` plus
  every spec file changed against `--ref`, whole; `E2E_TIER=full` runs
  every test. This holds for the milestone browser run
  (`test:changed --ref <milestone base>`) and for a package's own
  `pnpm test`; CI runs the same tier on every PR and the full set nightly
  (on `main`), on dispatch and on a `full-ci` label. A
  green browser run therefore says nothing about an untagged test of an
  unchanged spec. Tier runs record no timing row.

  Scope is `location-based-webxr` only — the primary repo’s projects have
  no equivalent and keep their own full gate.
- Public API (CLI): `pnpm run test:changed [--all] [--ref <git-ref>]
  [--dry-run]`. `--all` = full-cascade escape hatch (mandatory after
  changing the link-overridden sibling library, which this repo's git cannot
  see). `--ref` overrides the main-line merge base described in
  [select.mjs](select.mjs.md). Without either base the CLI exits 2 before
  queuing, even on a dry run, unless given `--all`. Each commit's run
  covers everything the branch changed since main, so it grows with the
  branch; `--ref HEAD` before committing checks the uncommitted edits alone.
  `--dry-run` prints the decision only. Exit code = the underlying gate's exit code, or 2 for a
  refused run (a missing base, a clean merge off main, or the library
  link with no webxr change). A 124 is a
  stage the watchdog killed for silence, and is named as one beside its
  STALLED banner ([stall-watch.mjs](../test-timing/stall-watch.mjs.md)); a
  75 is a queue timeout. Neither is a red test.
- Invariants & assumptions:
  - Selection logic is pure and lives in `select.mjs` (see its sidecar for
    the guard rails); this shell only gathers `git diff --name-only <ref>` +
    `git status --porcelain` untracked entries (`changed-paths.mjs`, shared
    with the Tour Viewer's e2e area selection so both see the same set) and
    executes the decision.
  - The changed packages' full gates get the ref as `GATE_CHANGED_REF`, which
    the Tour Viewer's e2e stage (`scripts/e2e/run-projects.mjs`) reads to
    skip the specs of an area the change cannot reach, and the browser tier
    reads to run every changed spec file whole. The full cascade and CI set
    no such ref, so no package is cut to the changed area; the cascade gives
    the tier its base as `E2E_TIER_BASE` instead (`cascadeTierBase` in
    select.mjs: the `--ref`, else the merge-base with the first of `origin2/main`, `origin/main`, `main` that has one), as CI
    does with the pull request's base, so a changed spec runs whole there
    too.
  - In the per-commit fast gate (`GATE_SKIP_BROWSER_STAGES` set by the
    caller) the changed packages' unit stages run only the tests related to
    the change (`relatedUnitEnv`, [related-unit.mjs](related-unit.mjs.md)),
    each saying so in one `related-unit:` line, and the dependents skip
    the checks that read only their own files (`dependentTrimEnv`, named in
    each dependent's skip line); the green banner says so too.
    Their format stages check only the changed files
    ([changed-files-stage.mjs](changed-files-stage.mjs.md)); lint runs
    whole everywhere, the dependents included.
    The dependents are the packages the cross-package graph reaches
    ([graph-dependents.mjs](graph-dependents.mjs.md), one `the import graph
    reaches ...` line), not pnpm's whole closure, and each runs only the
    unit tests the change reaches (or its full suite when a graph fallback
    says so). The graph is built once per run: its reached set goes to a
    temporary cache file named in `GATE_IMPACT_FILE`, which every unit stage
    reads instead of rebuilding the graph. The milestone run (no skip switch), a package's own
    `pnpm test` and CI run every stage.
  - Selected packages run as `pnpm --filter "...<name>" test` — the `...`
    prefix adds all dependents (the safety closure) from pnpm's workspace
    graph - with `--workspace-concurrency=1` (parallel gates would race e2e
    ports).
  - The machine slot ([machine-slot.mjs](../test-timing/machine-slot.mjs.md))
    is taken once for the WHOLE run (not on `--dry-run`); every gate it
    spawns inherits the token and re-enters, so no other session slips in
    between the repo-config tests and the last dependent. With
    `GATE_SKIP_BROWSER_STAGES=1` (the per-commit gate) it queues as `fast`,
    ahead of browser runs that queued after it or less than an hour before.
  - Whenever a package gate or a root check runs (and before the full
    cascade too), the framework's `dist` is built if stale FIRST
    (`FRAMEWORK_BUILD_IF_STALE` in `select.mjs`), so neither a repo-config
    guard nor a dependent reads a stale `dist`.
  - Root repo-config tests run in every package-mode run (seconds-cheap,
    guard the root config the selection itself depends on), then the
    doc-only `format` stages, then the root checks (`check:deadcode`),
    then the package gates. The order is pure and tested in
    `select.test.mjs`; this shell runs the commands fail-fast in order.
  - **A narrowed change runs only what can read it** (`select.mjs.md`,
    "Narrowed changes"): a root guard or `knip.json` adds
    `check:deadcode`, root markdown and `.github`/`.vscode` add nothing
    beyond repo-config, and a package whose only change is doc markdown runs
    its `format` stage. The run prints ONE line (`describeRun`) naming what
    it saw and everything it runs, so a run that covers less than the full
    gate says so.
  - It writes its watchdog limit (`watchLine`, e.g. `stage watchdog: 20
    min (...)`) right after taking the slot, dry run included, for the waiter
    on its log ([wait-gate.mjs](../test-timing/wait-gate.mjs.md)); pinned by
    `test-changed.test.mjs`. With stdout a terminal no stage is watched, and
    the line says the watch is off. After a stalled package gate it prints a
    one-line STALLED verdict whose reason (`STALL_SUMMARY`) names the limit
    by its source, never as a number of minutes.
  - **A clean merge off main needs an explicit base.** The merge guard
    alone compares the working tree with `HEAD`. With nothing uncommitted
    it asks for `--ref <main>` to check the branch against main,
    `--ref HEAD~1` to check what the merge brought in, or `--all` for
    the cascade. Neither change set necessarily contains the other.
    This refusal exits 2 before taking the slot, or 0 on a dry run.
    A merge with further edits uses the ordinary main-line merge base, so
    that run does not check what the merge brought in.
  - Warns when `pnpm-workspace.yaml` contains a `gps-plus-slam-js: link:`
    override — library changes are invisible to selection then.
  - Package dirs are parsed from `pnpm-workspace.yaml` (plain `- Name` list,
    no globs) and filtered to dirs actually containing a `package.json`.
- Examples: edit only recorder files → runs repo-config + the recorder gate
  (~3.5 min instead of ~11 min); edit a framework file → framework + all six
  consumer gates; edit root `package.json` → full cascade; edit a
  repo-config guard and a Tour Viewer file → the build, repo-config,
  `check:deadcode` and the Tour Viewer gate with its dependents; edit only
  a Globe sidecar → repo-config and the Globe's `format`.
- Tests: decision logic in `select.test.mjs` / `select.property.test.mjs`,
  with the diff base, every reason to stop and its exit code (`chooseBase`).
  `test-changed.test.mjs` runs a copy of the script in a throwaway
  repository, built once with every branch its cases need, for the shell
  around the decisions: the refusal's exit 2 before the queue, a named base,
  `--all` with the watch line, a pushed branch, the Globe shader pin after a
  framework commit, a merge on main, no slot on a dry run, and that a dry run
  runs nothing. Each case costs several processes, seconds on a busy machine,
  so one that checks no wiring belongs in `select.test.mjs`. Not covered: a
  failing `git` read (so neither a repository without a main line), a dry run
  on a clean merge, the library-link refusal, and the real run's command order
  (`select.test.mjs` holds the order and both refusals).

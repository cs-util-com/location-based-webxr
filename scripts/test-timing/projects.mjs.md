# projects.mjs — per-package stage config (single source of truth)

> **Adapted from the GpsPlusSlamJs pilot's `stages.mjs`** — see `README.md`
> in this directory. The pilot configures one project; this workspace has one
> `ProjectConfig` per package plus one for the root chain.

- Purpose: canonical definition of every instrumented test gate — stage
  order (a library's build before every stage that reads it), full-suite shell commands, and which JSON reporter (vitest /
  playwright / none) yields exact test counts per stage.
- Public API:
  - `PROJECTS: readonly ProjectConfig[]` — `{ name, dir, chainNames, stages }`
    per package; `dir` is workspace-relative (`'.'` = root project).
  - `TOTAL_STAGE` — name of the synthetic full-gate row (`'total'`).
  - `getProject(dirName)` / `resolveProject(cwd, workspaceRoot)` — config
    lookup; `resolveProject` keys on cwd basename (root by path equality) and
    returns `undefined` for unknown dirs (callers fail loudly).
  - `getStage(project, name)`, `stageOrder(project)`.
  - `gateStages(project, { skipBrowser, dependentTrim })` - the stages a gate
    run executes. `skipBrowser` drops the browser stages (dependent mode);
    `dependentTrim` also drops `DEPENDENT_TRIM_STAGES` (`format`,
    `lint:css`, `check:dup`, `check:boundaries`) unless the stage is marked
    `readsUpstreamSources`. `dependentTrimMode(env)` is true only with
    `GATE_SKIP_BROWSER_STAGES` and `GATE_DEPENDENT_TRIM`
    (`DEPENDENT_TRIM_ENV`) both set, which `gateCommands` does for the
    dependents of the per-commit gate only.
    - Why each trimmed stage cannot change a dependent's verdict (checked
      2026-11-05): Prettier, stylelint and jscpd are given the package's own
      paths; every app's depcruise config is `includeOnly: "src"`, except
      the Tour Viewer's, which also includes the editor kit's source, so its
      stage carries `readsUpstreamSources` and stays (pinned against the
      config text). `check:cycles` stays: dpdm follows imports into the
      framework's dist (189 of the Recorder's 289 files). Builds, lint,
      typecheck and unit tests stay.
  - `gateBaseCommand(stage, env)` - the stage's `fastGateCommand` in the
    per-commit gate (`GATE_SKIP_BROWSER_STAGES` set), else its `command`.
    Only the framework's `test:unit` has one: it drops `--coverage`, which
    cost 29 % of that stage (106.4 / 103.9 s against 74.2 / 74.8 s, two quiet
    runs each at 4 workers) against a 15 % bar set before measuring. CI, a
    `test:changed` run without the skip switch, and every recorded run keep
    coverage. The Recorder keeps it in every mode but the related-only run
    below: its coverage thresholds gate, and a slice of the suite cannot meet
    them.
    - In the fast gate of a changed package or a dependent the import graph
      chose (`GATE_UNIT_RELATED_REF`, `UNIT_RELATED_ENV`, set as well;
      never on the runner) a vitest `test:unit` stage becomes
      `node ../scripts/test-changed/related-unit.mjs <command>`
      (`RELATED_UNIT_SCRIPT`), which runs only the tests related to the
      change ([related-unit.mjs](../test-changed/related-unit.mjs.md)), and
      a `format` stage becomes
      `node ../scripts/test-changed/changed-files-stage.mjs <command>`
      (`CHANGED_FILES_SCRIPT`), which checks only the changed files
      ([changed-files-stage.mjs](../test-changed/changed-files-stage.mjs.md)).
      `lint` stays whole: its typed rules read across files and its
      `--max-warnings` budgets are package-wide.
      A run without the ref, a `test:changed` run without the skip switch,
      and a package's own gate keep the command. Pinned by
      `projects.test.mjs`.
    - On the GitHub runner (`onGithubRunner` from `stage-args.mjs`, i.e.
      `GITHUB_ACTIONS` set, never plain `CI`) a Prettier stage's `--write`
      becomes `--check`, same globs and options: `--write` rewrote the
      checkout and exited 0, so CI had never checked formatting. Local gates
      (`CI=1`) keep writing.
      Pinned by `projects.test.mjs`, "format stages check on the GitHub
      runner and write everywhere else".
  - ESLint concurrency: the framework's and the Tour Viewer's `lint` stages
    run with `--concurrency auto` (ESLint 10 multithreaded linting).
    Measured 2026-11-05 on the 8-core gate machine, three interleaved runs
    per mode, no ESLint cache (the stages use none; typed rules make it
    unsafe), first run = cold file cache: framework off 42.0 / 33.8 / 33.3 s,
    auto 29.2 / 28.5 / 26.2 s, 4 threads 28.9 / 29.8 / 27.7 s, 2 threads
    29.1 / 28.7 / 28.8 s; Tour Viewer off 46.6 / 46.3 / 46.2 s, auto 34.0 /
    33.7 / 33.7 s, 4 threads 36.2 / 35.5 / 35.3 s, 2 threads 37.9 / 37.9 /
    37.9 s. The other packages were not measured and keep one thread. A
    machine already saturated by a parallel gate gains less.
- Invariants & assumptions:
  - Stage `name` === the package.json script name === the md row label; the
    package.json script must invoke `timed-stage.mjs <name>` (enforced by
    `projects.test.mjs` and, at runtime, `chain-guard.mjs`).
  - Commands are the FULL-SUITE form; forwarded args mark a run filtered
    (never recorded). `filteredRunArgs` are inserted only on filtered runs.
  - Every Prettier format command uses `--cache --cache-strategy content`
    (content-hashed, so a cached run formats exactly what an uncached one
    would). ESLint's cache is not used: it
    is unsafe with typed rules. Both are pinned in `projects.test.mjs`.
  - `nestedGate: true` marks a root cascade row that spawns a whole package
    gate (`packageGateStage`); the stage watchdog skips it and watches the
    leaves, so a stall names the leaf. `stallMinutes` is a stage's own
    silence limit (none today; `GATE_STALL_MIN` wins). See
    [stall-watch.mjs](stall-watch.mjs.md). `projects.test.mjs` pins that
    exactly the package-gate rows carry the flag.
  - Commands run with cwd = the package dir and the package + workspace-root
    `node_modules/.bin` on PATH.
  - knip cannot see binaries referenced only here — keep root `knip.json`
    `ignoreDependencies` in sync when moving a command in.
- Examples: `getStage(getProject('GpsPlusSlamJs_AppFramework'), 'lint')`
  → `{ name: 'lint', command: 'eslint . …', counts: null }`.
- Tests: `projects.test.mjs` (config invariants + package.json wiring
  cross-check; runs in the root repo-config gate).

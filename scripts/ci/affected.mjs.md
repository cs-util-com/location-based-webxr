# affected.mjs - what a CI run tests

- Purpose: maps the paths a CI run's change touched to the CI jobs and
  scripts the change needs: the changed packages, every package that depends
  on them, every package that serves them, and the matrix entries of
  [jobs.mjs](jobs.mjs.md) that hold their root stages. It decides the run's
  scope (`affected` or `all`) and builds the `test` job's matrix: the
  `select` job of `.github/workflows/ci.yml` prints the selection on every
  run and hands that matrix on.
- Public API:
  - `affected({ changed, packages, stageOf, jobs })` -> `Affected`:
    - `mode`: `'all'` (the whole set) or `'packages'`;
    - `reason`: the first path that forced the whole set, else `null`;
    - `changed`: package dirs with a changed file that is not doc markdown;
    - `docsOnly`: package dirs whose only change is doc markdown and that
      nothing else selects;
    - `readers`: packages outside the closure whose unit tests read one in
      it (`CI_READ_BY`), run by their root stage only;
    - `rootFiles`: the narrowed root paths;
    - `packages`: the closure (every package on the whole set);
    - `jobs`: `deadcode` first, then the matrix entries in matrix order, each
      with the scripts it would run.
  - `ciForcesWholeSet(path)`: true for `.github/workflows/**`,
    `.github/actions/**` and every path under `scripts/`.
  - `packageStages(projects, packages)`: package dir -> its root cascade
    stage (the one that runs `pnpm --filter <name> test`).
  - `CI_SERVED_BY`, `SERVED_EXEMPT`: the CI served edges, and the served
    folders deliberately left out (none), each with its reason. A list names
    several servers: the start page serves the framework's error reports from
    its source and depends on no package of the workspace. The recorder
    serves the Tour Viewer: its browser test of a scan's whole way opens both.
  - `CI_READ_BY`: the CI read edges, a package whose files another
    package's unit tests read by relative path, mapped to those readers
    (RecorderApp and PhysicsDemo, both read by TourViewer's unit tests). A
    reader runs by its root stage only (no browser lanes, no dependents) and
    is listed in the result's `readers`; the reader's stage sits only in
    matrix entries that skip browser stages, which
    `tests/repo-config/ci-affected.test.js` holds.
  - `scopeFromEnv(env)`: `ciScope` from the select step's variables, the
    one reader of their names (see CLI).
  - `ciScope({ event, action, fullCiLabel, tier, scope })` -> `'affected'`
    or `'all'`: `affected` only for a `pull_request` run whose action is
    `opened` or `synchronize` and that does not carry the `full-ci` label,
    and for a `workflow_dispatch` of tier `pr`; `all` for everything else
    (the full-ci label run and every later push of a labelled pull request,
    `reopened`, a dispatch of tier `full` or no tier, a push, an unknown
    event). A dispatch's `scope` input `affected` or `all` wins; `''` and
    `auto` follow the rule; any other value throws.
  - `ciMatrix(result, scope, jobs)` -> `{ include }`: every entry of `jobs`
    unchanged on scope `all` or a whole-set selection; otherwise the entries
    the selection picked, in matrix order, each with `scripts` cut to the
    picked scripts and every other field kept. `deadcode` is never an
    entry; `include` may be empty, though no selection makes it empty today
    (`test:repo-config` always runs; a property test pins that). An unknown
    scope throws.
  - `githubOutput(scope, matrix)`: the `GITHUB_OUTPUT` lines
    `scope=...`, `matrix=<one line of JSON>` and `empty=true|false`; the
    `CI result` job reads all three (`result.mjs`).
  - `describeAffected(result, base)`: the one human line;
    `stepSummary(result, base, scope)`: a heading that names the scope and
    whether the run tests the selection or every job, then that line and the
    JSON, as Markdown.
  - `affectedSince({ base, readChanged, packages, stageOf, jobs })`: the
    selection for the diff `readChanged(base)` returns; when it throws (a
    base the runner has not fetched, or not a commit), the whole set with
    the reason `the diff against <base> (unreadable)`. One private helper
    builds the whole set for both functions, so it has one shape whatever
    forced it.
  - `changedPathsArgs(base, head = 'HEAD')`: the `git diff` arguments the
    CLI and the replay run (`-z`, `--no-renames`, the base after
    `--end-of-options`); `parseChangedPaths(stdout)`: those paths, split on
    NUL, verbatim.
  - CLI: `node scripts/ci/affected.mjs [--base <commit>] [--step-summary] [--github-output]`
    reads the scope's inputs (`scopeFromEnv`) from `CI_EVENT`, `CI_ACTION`,
    `CI_FULL_CI_LABEL` (`true` or anything else), `CI_TIER` and `CI_SCOPE`
    (each absent reads as empty, which on its own means scope `all`), prints
    the line, a line naming the scope and how many matrix entries the test
    job runs, then one JSON line `{ base, scope, ...result }`; with
    `--step-summary` it also appends `stepSummary` to the file
    `GITHUB_STEP_SUMMARY` names, and with `--github-output` it appends
    `githubOutput` to the file `GITHUB_OUTPUT` names (exit 2 when that is
    not set). The base defaults to `HEAD^`. An unknown argument or scope
    input prints why and exits 2, which fails the select job and so the run;
    a base git cannot read selects the whole set, so the selector never
    turns a run red over its base.
- How it decides, in order:
  - a path under `.github/workflows/`, `.github/actions/` or `scripts/`, or a path the local
    selection ([select.mjs](../test-changed/select.mjs.md)) sends to the
    whole cascade (the lockfile, `package.json`, an unknown root path), runs
    the whole set; the first such path is the reason;
  - otherwise the local selection's packages (with its served edges) are
    closed under manifest dependents (all four dependency fields of
    `workspacePackages`) and `CI_SERVED_BY`, to a fixed point; the
    `CI_READ_BY` readers of the closure that it does not hold add their root
    stage (a reader without one forces the whole set);
  - the closure's root stages, plus the stage of each docs-only package (its
    format check reads that markdown), pick the scripts of the multi-package
    jobs; a laned job (`dir` set: the Tour Viewer's and OsmDemo's browser
    lanes) runs when its package is in the closure, never for doc-only
    markdown;
  - `deadcode` and `test:repo-config` always run, so today's selection is
    never empty: a docs-only change runs `deadcode` and `libraries` with
    `test:repo-config`, whose guards read markdown too;
  - a selected package with no root stage and no lane runs the whole set, so
    a package the map does not know is never skipped;
  - the run's scope then decides whether the test job runs that selection
    (`ciScope`, above). A push to `main` stays on scope `all`: its diff
    reaches back to the previous tip only, and the `push-main` concurrency
    group cancels an older push's run, so a narrowed run of the newer push
    would leave the older push's packages untested on `main`.
- The CI rule differs from the local one in two ways, on purpose:
  - the overlay above: locally `.github/**` and root markdown are narrowed,
    which is right for a gate on a developer's machine, while on CI a
    workflow, action or script change changes the run itself;
  - the served edges: locally the framework, Osm and OsmDemo are left out of
    `SERVED_BY` to keep the design system's browser suite off every
    framework commit; on CI it is one more stage in a parallel job, and every
    package folder `GpsPlusSlamJs_DesignSystem/serve-routes.mjs` serves is an
    edge.
- Invariants & assumptions:
  - imports Node built-ins only (through select.mjs, workspace-tree.mjs,
    projects.mjs and jobs.mjs), so the job needs a checkout and Node, not
    `pnpm install`;
  - adding a path never removes a job or script, the closure holds every
    dependent and server of a selected package, and the path order does not
    matter (the property tests);
  - the diff lists renames as a delete and an add (`--no-renames`), so a file
    moved out of a package still selects it, and each path verbatim (`-z`),
    so a path with non-ASCII characters still names its package;
  - the reason for the whole set is the first path in the diff that forced
    it, by the local rule or the overlay;
  - the base the `select` job passes: the tier step's (a pull request's
    base, a dispatch's input, else a dispatch's merge base with main), then
    a push's previous tip, then `HEAD^`; a base too close to the head would
    select too little.
- Example: an EditorKit change prints
  `ci-affected: vs <base> - changed GpsPlusSlamJs_EditorKit; with dependents and served packages GpsPlusSlamJs_EditorKit, GpsPlusSlamJs_RecorderApp, GpsPlusSlamJs_TourViewer => would run 11 of 15 jobs: deadcode, libraries (test:repo-config, test:editor-kit), design-system-and-apps (test:recorder), static-unit (test:tour), tour-dom-1, ...`.
- Tests:
  - `affected.test.mjs`: one case per kind of change (recorder, framework,
    Osm, EditorKit, Globe, doc-only markdown, a narrowed root file, the
    lockfile, a workflow, a path under `scripts/`, an unknown root path, an
    empty diff), an unreadable diff and its whole set's shape against a
    forced one, the printed line and the step summary; the scope of every
    event (`ciScope`, `scopeFromEnv`), the matrix of either scope (`ciMatrix`) and the
    output lines (`githubOutput`);
  - `affected.property.test.mjs`: monotonic, closed (dependents, servers,
    readers, each reader's stage in the run), only matrix jobs and
    scripts, order-insensitive, and the matrix of scope `affected` holds
    exactly the selected jobs and scripts;
  - `tests/repo-config/ci-affected.test.js`: the edges the map must know
    (every package has one root stage and a matrix entry; every folder the
    design system serves is a served edge; every code file, tests included,
    reads only linked packages, where a read edge counts for no file the
    Playwright stages load: a Playwright file (a `*.fast.spec.*` or
    `*.smoke.spec.*` outside `src/` included, a `*.spec.*` under `src/`
    being a unit test), the Vite config of a package with a Playwright
    config, or a file one of them reaches by relative import, checked on the
    real tree too, where every spec outside `playwright-tests/` and `src/`
    must be a fast or smoke spec, no Playwright config collects from `src/`
    (every `testDir` read, only fast or smoke globs outside
    `playwright-tests/`) and no fast or smoke spec sits under `src/`; each
    reader's stage sits in entries that skip browser stages; the overlay; no
    job is unreachable);
  - `tests/repo-config/ci-jobs.test.js`: the `select` job's shape, the base
    its shell picks for each kind of run (run with stub `gh`, `git` and
    `node` under the `sh` on PATH or beside Git, with a time limit), the
    values it hands the scope rule and that `scopeFromEnv` reads them by
    the same names, its outputs, and the test job's matrix from them;
  - the run's verdict on a skipped test job: [result.mjs](result.mjs.md).
- The replay over past merges: [affected-replay.mjs](affected-replay.mjs.md).

# affected.mjs - what a change-based CI run would run

- Purpose: maps the paths a CI run's change touched to the CI jobs and
  scripts a change-based run would need: the changed packages, every package
  that depends on them, every package that serves them, and the matrix
  entries of [jobs.mjs](jobs.mjs.md) that hold their root stages. Today it
  runs in shadow mode: the `select` job of `.github/workflows/ci.yml` prints
  its result on every run, and every job still runs.
- Public API:
  - `affected({ changed, packages, stageOf, jobs })` -> `Affected`:
    - `mode`: `'all'` (the whole set) or `'packages'`;
    - `reason`: the first path that forced the whole set, else `null`;
    - `changed`: package dirs with a changed file that is not doc markdown;
    - `docsOnly`: package dirs whose only change is doc markdown and that
      nothing else selects;
    - `rootFiles`: the narrowed root paths;
    - `packages`: the closure (every package on the whole set);
    - `jobs`: `deadcode` first, then the matrix entries in matrix order, each
      with the scripts it would run.
  - `ciForcesWholeSet(path)`: true for `.github/workflows/**`,
    `.github/actions/**` and every path under `scripts/`.
  - `packageStages(projects, packages)`: package dir -> its root cascade
    stage (the one that runs `pnpm --filter <name> test`).
  - `CI_SERVED_BY`, `SERVED_EXEMPT`: the CI served edges, and the served
    folders deliberately left out (none), each with its reason.
  - `describeAffected(result, base)`: the one human line;
    `stepSummary(result, base)`: that line and the JSON, as Markdown.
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
  - CLI: `node scripts/ci/affected.mjs [--base <commit>] [--step-summary]`
    prints the line, then one JSON line `{ base, ...result }`; with
    `--step-summary` it also appends `stepSummary` to the file
    `GITHUB_STEP_SUMMARY` names. The base defaults to `HEAD^`. An unknown
    argument prints the usage and exits 2; a base git cannot read prints
    the whole set, so the selector never turns a run red over its base.
- How it decides, in order:
  - a path under `.github/workflows/`, `.github/actions/` or `scripts/`, or a path the local
    selection ([select.mjs](../test-changed/select.mjs.md)) sends to the
    whole cascade (the lockfile, `package.json`, an unknown root path), runs
    the whole set; the first such path is the reason;
  - otherwise the local selection's packages (with its served edges) are
    closed under manifest dependents (all four dependency fields of
    `workspacePackages`) and `CI_SERVED_BY`, to a fixed point;
  - the closure's root stages, plus the stage of each doc-only package (its
    format check reads that markdown), pick the scripts of the multi-package
    jobs; a laned job (`dir` set: the Tour Viewer's and OsmDemo's browser
    lanes) runs when its package is in the closure, never for doc-only
    markdown;
  - `deadcode` and `test:repo-config` always run;
  - a selected package with no root stage and no lane runs the whole set, so
    a package the map does not know is never skipped.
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
  `ci-affected: vs <base> - changed GpsPlusSlamJs_EditorKit; with dependents and served packages GpsPlusSlamJs_EditorKit, GpsPlusSlamJs_TourViewer => would run 10 of 15 jobs: deadcode, libraries (test:repo-config, test:editor-kit), tour-static-unit, tour-dom-1, ...`.
- Tests:
  - `affected.test.mjs`: one case per kind of change (recorder, framework,
    Osm, EditorKit, Globe, doc-only markdown, a narrowed root file, the
    lockfile, a workflow, a path under `scripts/`, an unknown root path, an
    empty diff), an unreadable diff and its whole set's shape against a
    forced one, the printed line and the step summary;
  - `affected.property.test.mjs`: monotonic, closed, only matrix jobs and
    scripts, order-insensitive;
  - `tests/repo-config/ci-affected.test.js`: the edges the map must know
    (every package has one root stage and a matrix entry; every folder the
    design system serves is a served edge; config files and Playwright specs
    read only linked packages; the overlay; no job is unreachable);
  - `tests/repo-config/ci-jobs.test.js`: the `select` job's shape.
- The replay over past merges: [affected-replay.mjs](affected-replay.mjs.md).

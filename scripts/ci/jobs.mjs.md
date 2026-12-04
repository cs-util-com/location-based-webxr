# jobs.mjs - the CI test matrix as a module

- Purpose: the entries of the `test` job's matrix in
  `.github/workflows/ci.yml`, as data the CI selector
  ([affected.mjs](affected.mjs.md)) can read without a YAML parser (the
  `select` job installs nothing).
- Public API: `CI_JOBS`, a frozen array of `{ job, scripts, dir?, lane?,
  skip_browser?, browsers?, report?, e2e_limit?, timeout }`, the same keys and
  values the workflow's `include` list has, in the same order. `scripts` is
  space-separated, as the workflow's run step reads it.
- Invariants & assumptions:
  - `ci.yml` keeps its own static matrix; `tests/repo-config/ci-jobs.test.js`
    asserts the parsed matrix equals `CI_JOBS`, so a change to one without
    the other is red;
  - the reasons for each limit, lane and grouping are commented in the
    workflow, not here.
- Example: `CI_JOBS.filter((e) => e.dir === 'GpsPlusSlamJs_TourViewer')` are
  the Tour Viewer's browser lanes.
- Tests: `tests/repo-config/ci-jobs.test.js` ("matches the job module the
  selector reads"), and every guard there that reads the matrix.

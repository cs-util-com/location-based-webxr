# jobs.mjs - the CI test matrix

- Purpose: the entries of the `test` job's matrix in
  `.github/workflows/ci.yml`, the one copy of it. The `select` job reads it
  through the CI selector ([affected.mjs](affected.mjs.md)), without a YAML
  parser or an install, and hands the test job every entry or the selected
  ones (`fromJSON(needs.select.outputs.matrix)`).
- Public API: `CI_JOBS`, a frozen array of `{ job, scripts, dir?, lane?,
  skip_browser?, browsers?, report?, e2e_limit?, timeout }`, the keys the
  workflow's steps read as `matrix.<key>`. `scripts` is space-separated, as
  the workflow's run step reads it.
- Invariants & assumptions:
  - the workflow has no static matrix; `tests/repo-config/ci-jobs.test.js`
    reads this module for every guard on the matrix and asserts the test
    job takes its matrix from the select job;
  - the keys used here and the `matrix.<key>` names the workflow reads are
    the same set (a renamed key would reach the workflow as an empty value);
  - every script in a job with `skip_browser` must have its browser tests in
    separate lanes. The `static-unit` job shares the two gates and the
    selector can choose either script independently.
  - the reasons for each limit, lane and grouping are commented here, next
    to the entries.
- Example: `CI_JOBS.filter((e) => e.dir === 'GpsPlusSlamJs_TourViewer')` are
  the Tour Viewer's browser lanes.
- Tests: `tests/repo-config/ci-jobs.test.js` (every guard on the matrix,
  "takes its matrix from the select job" and "uses exactly the keys of the
  job module in the workflow"), `affected.test.mjs` and
  `affected.property.test.mjs` (`ciMatrix` over these entries).

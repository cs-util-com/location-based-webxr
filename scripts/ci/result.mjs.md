# result.mjs - the verdict of the `CI result` job

- Purpose: decides whether a CI run passed, from the results of every job
  the `CI result` job of `.github/workflows/ci.yml` waits for. That job is
  the one check a reader or a branch rule looks at.
- Public API:
  - `ciResult(needs)` -> `{ ok, problems }`: `needs` is the workflow's
    `needs` context (job id -> `{ result, outputs }`); `problems` names each
    job that did not pass as `<job>: <result>` (`no result` when it has
    none). Input that is not an object, or has no job, is not ok
    (`no job results to read`).
  - `runScope(needs)` -> `scope <scope>, <n> matrix entries` from the
    select job's `scope` and `matrix` outputs, or `scope unknown`: on scope
    `affected` a green verdict covers the selected entries only, and this
    line says so.
  - CLI: `node scripts/ci/result.mjs` reads `toJSON(needs)` from the
    `RESULTS` variable, prints it, the scope line and each problem, and exits
    0 when ok, 1 otherwise; `RESULTS` that is not JSON exits 1.
- Invariants & assumptions:
  - every job must end `success`; a failed, cancelled, timed-out or skipped
    job is red;
  - the one exception: the `test` job may be skipped when the `select` job
    succeeded and its `empty` output is `true` (the selection holds no
    matrix entry, and GitHub fails a run whose matrix is empty, so the
    workflow skips that job instead); a skip on any other word, of any
    other job, stays red. No selection is empty today (`test:repo-config`
    always runs, pinned by `affected.property.test.mjs`), so the exception
    guards the day that changes rather than a path a run takes now;
  - plain JavaScript and Node built-ins only: the job checks out
    `scripts/ci` alone and runs the runner's own Node, with no install.
- Example: `RESULTS='{"deadcode":{"result":"success"},"select":{"result":"success","outputs":{"empty":"true"}},"test":{"result":"skipped"}}' node scripts/ci/result.mjs`
  exits 0; with `"empty":"false"` it prints `ci-result: test: skipped` and
  exits 1.
- Tests: `result.test.mjs` (all green, the empty selection, a selected job
  that failed, was cancelled or skipped, a failed select job, another job
  skipped, unreadable input, the scope line); `tests/repo-config/ci-jobs.test.js` (the job
  runs this script with `toJSON(needs)` from a sparse checkout).

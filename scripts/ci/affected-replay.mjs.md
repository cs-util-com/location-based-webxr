# affected-replay.mjs - the CI selector over past merges

- Purpose: runs [affected.mjs](affected.mjs.md) over the newest merges into
  a main line and counts how often a change-based CI run would have run the
  whole set, nothing beyond the always-run checks, doc-only markdown, or a
  package closure of each size. The evidence for switching the selection on.
- Public API:
  - `summarizeReplay(results)` -> `{ merges, whole, none, docsOnly,
    packageRuns, closureSizes, wholeReasons }`: `none` is a run with no
    package and no doc-only markdown; `closureSizes` maps a closure size to
    its count; `wholeReasons` maps the first path that forced the whole set
    to its count.
  - `formatReplay(summary, ref)`: one line per count.
  - `mergeListArgs(ref, count)`: the `git log` arguments (merges on the
    first-parent line, newest first).
  - CLI: `node scripts/ci/affected-replay.mjs [--ref <main line>] [--merges <count>]`,
    defaults `origin2/main` and 80; a bad argument prints the usage and
    exits 2.
- Invariants & assumptions:
  - each merge's change is its diff against its first parent, renames as a
    delete and an add;
  - every merge is read with today's packages, stages and matrix, so a
    package added since then counts in today's closures, and a path that has
    since moved into a package is judged where it is now;
  - git errors propagate (an unknown ref throws).
- Example: `node scripts/ci/affected-replay.mjs --merges 80` printed, at the
  time it was written: whole set 6, no package 3, doc-only markdown 1,
  package selections 70 (closure size 1: 26, 11: 31).
- Tests: `affected-replay.test.mjs` (the counts, the printed lines, the git
  arguments).

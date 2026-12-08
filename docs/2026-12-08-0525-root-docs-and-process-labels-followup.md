# Root docs, gate wording and leftover process labels - followup

- What remains today: several root documentation comments, test allowlist
  reasons, and script comments still carry inconsistent gate wording,
  historical incident narration, or process labels (branch names, milestone
  tags, and review references) that a reader of this repository cannot follow.
- Why it matters: `AGENTS.md` ("Writing") asks public text to state what the
  code does and why rather than how it came to be, and consistent gate
  terminology prevents confusion between the per-commit fast gate and a full
  `test:changed` run.

## Items to clean up

- Fast-gate command wording in `README.md`:
  - `README.md` (lines 202-206) shows `pnpm run test:changed` as the commit
    gate while pointing to `AGENTS.md#the-commit-gate`, where the per-commit
    fast gate includes `CI=1 VITEST_MAX_WORKERS=4 GATE_SKIP_BROWSER_STAGES=1`.
  - Align the `README.md` snippet and description with `AGENTS.md` so both
    places describe the same command and browser-stage behaviour.
- Remaining "milestone run" wording in `scripts/`:
  - Untouched files under `scripts/` (including console output and comments in
    `scripts/test-changed/related-unit.mjs` and
    `scripts/test-changed/changed-files-stage.mjs`) still refer to a
    "milestone run" or "at the milestone".
  - Replace those mentions with the concrete command or stage behaviour (for
    example a `test:changed` run without `GATE_SKIP_BROWSER_STAGES=1`, or
    `pnpm test`), updating any matching unit tests.
- Historical incident phrasing in `tests/repo-config/retracted-osm-figures.test.js`:
  - Line 13 (and the numbered history block above it) narrates past
    retraction incidents rather than stating only the invariant the guard
    enforces.
  - Tighten the header comment to state the rule and why retracted figures
    require an explicit retraction marker nearby.
- Historical status phrasing in `tests/repo-config/wall-clock-assertions.test.js`:
  - Lines 124, 128, and 132 use `ADMITTED` / `RESOLVED` process-history
    phrasing in allowlist reasons.
  - Rewrite each entry to state only the current technical justification for
    why the file stays in or out of the wall-clock guard.
- Process, milestone, branch, and review labels left in root scripts and tests:
  - `scripts/test-timing/projects.mjs` (lines 305-306: decision-date and
    summary label; lines 758 and 763-764: pull-request and round labels).
  - `scripts/test-timing/budget.mjs` (lines 5-6: pull-request and round
    labels).
  - `scripts/test-timing/chain-guard.mjs.md` (line 7: parenthetical
    review-finding label).
  - `tests/repo-config/wall-clock-assertions.test.js` (lines 116 and 120:
    `MIGRATED` milestone tags).
  - `scripts/test-changed/` and `scripts/test-timing/gate-lock*`: leftover
    branch identifiers and review labels in comments.
  - Rewrite or remove each label so the surrounding comment states the
    technical reason directly.

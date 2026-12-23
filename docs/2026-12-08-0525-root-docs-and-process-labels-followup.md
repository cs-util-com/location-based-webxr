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
- Process, milestone, branch, and review labels left in root tests:
  - The shapes are the ones `tests/repo-config/process-labels.test.js`
    defines: a pull request by number, a numbered review finding, a step tag
    before "review", and the word "milestone"; a work-branch number is one more
    to look for. `scripts/` is clean and held there by `CLEANED`; a sweep over
    `tests/` finds the rest.
  - The literal examples in `tests/repo-config/process-labels.test.js` and
    `tests/repo-config/internal-references.test.js` are those guards' own
    witnesses and stay.
  - Rewrite or remove each label so the surrounding comment states the
    technical reason directly, then extend `CLEANED` to `tests/` to keep the
    sweep at zero.
- Label shapes `tests/repo-config/process-labels.test.js` does not know yet:
  - A numbered round followed by a stream letter, a step or milestone code
    alone in brackets, a letter with a number before a colon at the start of a
    comment or list item, a numbered note in brackets (`Note <n>`), a
    workstream letter (`WS-<letter>`), and a decision code (`<letter>-D<n>`).
    Such a label passes the guard even in a cleaned folder.
  - Reword the ones that remain, then add each shape to the guard with a test
    for the ordinary text it must leave alone (key names, game rounds,
    library releases, an annotation titled "Note 1").

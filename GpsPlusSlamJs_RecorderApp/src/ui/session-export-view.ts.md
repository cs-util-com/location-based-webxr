# `ui/session-export-view.ts`

## Purpose

Pure mapping from the store's `sessionExport` slice to what the screen shows
at the end of a recording, plus the follower that redraws it on every change
(the reset for a new recording included). The DOM writes themselves are in
`session-summary.ts` (`renderSessionExport`) and `hud.ts`
(`setStopButtonBusy`).

## Public API

- `SHARE_LABEL`, `RETRY_LABEL`: the zip button's two actionable labels.
- `SAVING_LABEL`: "Saving, a moment", for everything that waits while more is
  written into the finished zip.
- `LEAVING_LABEL`: "One moment", on New Recording between its tap and the end of
  the summary.
- `describeSessionExport(state, waiting?): SessionExportView`:
  - `share`: `{ hidden, disabled, busy, label }`. Hidden when idle; busy and
    disabled while packaging, labelled "Packaging N / M files…" (or
    "Finishing zip…" once all files are in); Share when ready; Retry when
    failed.
  - `zipSize`, `zipFiles`: the tiles, a dash until ready.
  - `footnote`: asks to keep the page open while packaging; says the
    recording is also stored on this device otherwise; names the reason on
    a failure; adds, for a zip above the framework's
    `DEFAULT_ARCHIVE_LIMITS.maxArchiveBytes`, that it is complete but too
    large for the splat trainer.
  - `newRecordingDisabled`, `newRecordingLabel`: disabled while packaging. While
    `waiting` is `'saving'`, both buttons are disabled and say "Saving, a moment", since the
    line that says it scrolls out of view. While it is `'leaving'`, both are
    disabled and New Recording says "One moment".
  - `qrAnchors`: the QR verdicts once ready, else `null` (leave as drawn).
- `stopStepLabel(step)`: the Stop button label for each step, `null` for done.
- `summaryExitDecision(state, saving?)`: `'block'` while packaging or saving, `'confirm'` after a
  failure or while a ready zip is not delivered, else `'allow'`. Used by
  `main.ts` before leaving the summary.
- `summaryExitConfirmMessage(state)`: the question for `'confirm'`: the zip
  could not be built, or it was not shared yet (the recording stays stored,
  and the setup screen's unfinished-zips sheet offers to complete its zip).
- `wireSessionExportView(store, { renderSummary, renderStopStep })`:
  subscribes to the store (the export, whether the zip is being written and whether the summary is
  being left) and
  calls the renderers; returns a disposer.

## Invariants and defensive measures

- The busy label of a zip build ("Packaging N / M files…", "Finishing zip…", or "Packaging…" before the first report) comes from the module-private `packagingProgressLabel`.
- Share is actionable only when ready or failed; a busy button is always
  disabled; the user cannot leave the summary while the zip is being built
  (the data-loss guard), nor without a question while a built zip has not
  left the device. Pinned by the property test.
- The step label is pushed only when the step changes, so the follower does
  not fight the HUD's own resets.
- The reset for a new recording clears the slice, so the summary starts
  hidden again; a zip cannot still be building then (the summary cannot be
  left while one builds).

## Example

```ts
wireSessionExportView(store, {
  renderSummary: renderSessionExport,
  renderStopStep: (label) => setStopButtonBusy(true, label),
});
```

## Tests

- `session-export-view.test.ts`: labels per state, the waiting buttons, footnotes (the
  too-large one just past the limit, not at it), exit decision,
  and the follower across a new recording (it starts empty).
- `session-export-view.property.test.ts`: over random action sequences,
  Share is actionable exactly for ready or failed, busy implies disabled,
  packaging blocks leaving, and an undelivered ready zip asks before leaving.

# `ui/session-export-view.ts`

## Purpose

Pure mapping from the store's `sessionExport` slice to what the screen shows
at the end of a recording, plus the follower that redraws it on every change
and every store swap. The DOM writes themselves are in
`session-summary.ts` (`renderSessionExport`) and `hud.ts`
(`setStopButtonBusy`).

## Public API

- `SHARE_LABEL`, `RETRY_LABEL`: the zip button's two actionable labels.
- `packagingProgressLabel(filesDone, filesTotal)`: the busy label of a zip
  build ("Packaging N / M files…", "Finishing zip…", or "Packaging…" before
  the first report); also used by the setup screen's recovery rows.
- `describeSessionExport(state): SessionExportView`:
  - `share`: `{ hidden, disabled, busy, label }`. Hidden when idle; busy and
    disabled while packaging, labelled "Packaging N / M files…" (or
    "Finishing zip…" once all files are in); Share when ready; Retry when
    failed.
  - `zipSize`, `zipFiles`: the tiles, a dash until ready.
  - `footnote`: asks to keep the page open while packaging; says the
    recording is also stored on this device otherwise; names the reason on
    a failure.
  - `newRecordingDisabled`: true while packaging.
  - `qrAnchors`: the QR verdicts once ready, else `null` (leave as drawn).
- `stopStepLabel(step)`: the Stop button label for each step, `null` for done.
- `summaryExitDecision(state)`: `'block'` while packaging, `'confirm'` after a
  failure or while a ready zip is not delivered, else `'allow'`. Used by
  `main.ts` before leaving the summary.
- `summaryExitConfirmMessage(state)`: the question for `'confirm'`: the zip
  could not be built, or it was not shared yet (the recording stays under
  Not shared yet on the setup screen).
- `wireSessionExportView(storeRef, { renderSummary, renderStopStep })`:
  follows the store (and swaps) and calls the renderers; returns a disposer.

## Invariants and defensive measures

- Share is actionable only when ready or failed; a busy button is always
  disabled; the user cannot leave the summary while the zip is being built
  (the data-loss guard), nor without a question while a built zip has not
  left the device. Pinned by the property test.
- The step label is pushed only when the step changes, so the follower does
  not fight the HUD's own resets.
- After a store swap the old store's dispatches no longer render.

## Example

```ts
wireSessionExportView(storeRef, {
  renderSummary: renderSessionExport,
  renderStopStep: (label) => setStopButtonBusy(true, label),
});
```

## Tests

- `session-export-view.test.ts`: labels per state, footnotes, exit decision,
  and the follower across a store swap.
- `session-export-view.property.test.ts`: over random action sequences,
  Share is actionable exactly for ready or failed, busy implies disabled,
  packaging blocks leaving, and an undelivered ready zip asks before leaving.

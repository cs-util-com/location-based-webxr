# `ui/session-export-view.ts`

## Purpose

Pure mapping from the store's `sessionExport` slice to what the Stop button and
the summary's numbers of the zip show, plus the follower that redraws it on every change
(the reset for a new recording included). The DOM writes themselves are in
`session-summary.ts` (`renderSessionExport`) and `hud.ts`
(`setStopButtonBusy`). The summary's buttons are in `end-page-model.ts`.

## Public API

- `SAVING_LABEL`: "Saving, a moment", for everything that waits while more is
  written into the finished zip.
- `describeSessionExport(state): SessionExportView`:
  - `zipSize`, `zipFiles`: the numbers, a dash until ready.
  - `qrAnchors`: the QR verdicts once ready, else `null` (leave as drawn).
- `stopStepLabel(step)`: the Stop button label for each step, `null` for done.
- `summaryExitDecision(state, saving?)`: `'block'` while packaging or saving, `'confirm'` after a
  failure or while a ready zip is not delivered, else `'allow'`. Used by
  `main.ts` before leaving the summary.
- `summaryExitConfirmMessage(state)`: the question for `'confirm'`: the zip
  could not be built, or it was not shared yet (the recording stays stored,
  and the setup screen's unfinished-zips sheet offers to complete its zip).
- `wireSessionExportView(store, { renderSummary, renderStopStep })`:
  subscribes to the store and calls the renderers when the export changed;
  returns a disposer.

## Invariants and defensive measures

- The user cannot leave the summary while the zip is being built (the data-loss
  guard), nor without a question while a built zip has not left the device.
- The step label is pushed only when the step changes, so the follower does
  not fight the HUD's own resets.
- The reset for a new recording clears the slice; a zip cannot still be building
  then (the summary cannot be left while one builds).

## Example

```ts
wireSessionExportView(store, {
  renderSummary: renderSessionExport,
  renderStopStep: (label) => setStopButtonBusy(true, label),
});
```

## Tests

- `session-export-view.test.ts`: the numbers per state, the exit decision and its
  question, and the follower across a new recording (it starts empty).

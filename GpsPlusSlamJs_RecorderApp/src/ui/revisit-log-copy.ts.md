# revisit-log-copy.ts

## Purpose

Wires the settings modal's "Copy revisit correction log" button (`#btn-copy-revisit-log`). A click copies the log of the current or last AR session's revisit correction to the clipboard, so a field tester can hand it over. The async feedback comes from the framework's `copyWithFeedback`.

## Public API

- `wireRevisitLogCopy({ button, getLog, copyText, showError })` sets the idle label, adds the click listener and returns `{ copy(), dispose() }`.
  - `copy()` resolves whether the log was copied and never rejects.
  - `dispose()` removes the listener.
- `getLog` returns the log text, or `null` when no session has run. When it is null, empty or throws, the button copies `REVISIT_LOG_EMPTY`, a hint on how to get a log.
- `copyText` is normally `navigator.clipboard.writeText`. It is `undefined` where there is no clipboard, which ends in the failed state.
- `REVISIT_LOG_COPY_LABELS`, `REVISIT_LOG_EMPTY` and `REVISIT_LOG_COPY_FAILED` are the user-facing strings.

## Invariants & assumptions

- **Async-UI rule.** The button is disabled and shows `Copying...` while the write runs. It then shows `Log copied` or `Copy failed, try again`, and is enabled again in every case.
- **A failure is surfaced.** A failure also goes to the app's error line (`showError(REVISIT_LOG_COPY_FAILED)`).
- **The log provider lives in `main.ts`.** It is a handle to the feed's bounded text buffer that outlives the AR session (the tester copies after leaving AR). It is not app state.

## Examples

```ts
wireRevisitLogCopy({
  button,
  getLog: () => revisitLog?.() ?? null,
  copyText: (text) => navigator.clipboard.writeText(text),
  showError,
});
```

## Tests

- `revisit-log-copy.test.ts` covers:
  - success: busy and disabled while the write runs, then done, enabled, and no error;
  - failure: busy, then failed, enabled, and the error line called;
  - no clipboard: failed and not stuck;
  - the hint is copied without a log;
  - a click copies, and `dispose` removes the listener.
- `playwright-tests/revisit-log-copy.spec.js` covers the real button in the real modal with an injected log (`testHooks.setRevisitLog`) and a replaced clipboard write, on both the success and the failure path.

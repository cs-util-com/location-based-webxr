# `ui/copy-log-button.ts`

## Purpose

The session summary's Copy Log button. It copies the log text through the
framework's `copyWithFeedback` (busy label, then the outcome on the button),
says the outcome as a toast as well, and when the clipboard refuses, shows
the text pre-selected in a read-only box so it can still be copied by hand.
The same pattern as the OsmDemo perf log's copy button.

## Public API

- `COPY_LOG_LABELS`: the button labels `idle` (`📋 Copy Log`), `busy`,
  `done` and `failed`.
- `COPY_LOG_MESSAGES`: the toast texts `done`, `failed` (points at the box
  below) and `unreadable`.
- `wireCopyLogButton(deps)` with `CopyLogButtonDeps`:
  - `button`: the Copy Log button.
  - `fallbackHost`: where the manual-copy box appears; un-hidden while it
    holds one.
  - `getText()`: the log text, read at the tap.
  - `write?`: the clipboard write; `navigator.clipboard.writeText` when the
    key is absent, and an explicit `undefined` means no clipboard (an http
    page), which fails like a refusal.
  - `notify(message, severity)`: one outcome message (the app's toast).
- Returns `CopyLogButton`:
  - `reset()`: removes the box and restores the idle label (each new
    summary).
  - `dispose()`: also removes the click listener.

## Invariants and defensive measures

- **Both async outcomes end visibly**: a resolved write shows Copied, a
  toast, and after 2.5 s the idle label; a refused one shows Copy failed, an
  error toast and the box. The button is enabled again either way
  (`copyWithFeedback` owns the busy state and ignores taps while busy).
- **The text is read at the tap**, so the copy matches what the log held
  then; a throwing `getText` says so as a toast and writes nothing.
- **One box at most**: a later success, `reset()` or `dispose()` removes it.
- **The box is read-only, focused and fully selected**, so one long-press
  copies it on a phone.

## Example

```ts
const copyLog = wireCopyLogButton({
  button: document.getElementById('btn-copy-log') as HTMLButtonElement,
  fallbackHost: document.getElementById('summary-log-fallback')!,
  getText: () => sessionLogText(),
  notify: (message, severity) => showToast(message, { severity }),
});
// on each new summary:
copyLog.reset();
```

## Tests

- `copy-log-button.test.ts` (jsdom): the resolved path (busy, Copied, toast,
  idle label later), the refused path (toast, pre-selected read-only box),
  no clipboard, the box going away after a success and on reset, an
  unreadable log, and dispose.
- `session-summary.test.ts` ("Copy Log"): the same two outcomes through the
  summary's own DOM and the real toast.

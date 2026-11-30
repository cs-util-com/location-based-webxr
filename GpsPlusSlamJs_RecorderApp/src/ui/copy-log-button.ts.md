# `ui/copy-log-button.ts`

## Purpose

The Copy Log flow, and the session summary's Copy Log button built on it.
`copyLogWithFeedback` copies the log text through the framework's
`copyWithFeedback` (busy label, then the outcome on the target), says the
outcome as a toast as well, and when the clipboard refuses hands the text to
a fallback so it can still be copied by hand. The summary button shows that
text pre-selected in a read-only box; the HUD menu's Copy log row
(`hud-menu-items.ts`) shows it in the menu's manual-copy sheet. The same
pattern as the OsmDemo perf log's copy button.

## Public API

- `COPY_LOG_LABELS`: the button labels `idle` (`📋 Copy Log`), `busy`,
  `done` and `failed`.
- `COPY_LOG_MESSAGES`: the toast texts `done`, `failed` (says to copy the
  selected text by hand) and `unreadable`.
- `CopyLogDeps`:
  - `getText()`: the log text, read at the tap.
  - `write?`: the clipboard write; `navigator.clipboard.writeText` when the
    key is absent, and an explicit `undefined` means no clipboard (an http
    page), which fails like a refusal.
  - `notify(message, severity)`: one outcome message (the app's toast).
- `CopyLogHooks`: `onCopied?()` after a resolved write, `onRefused(text)`
  after a refused one, with the text to copy by hand.
- `copyLogWithFeedback(target, deps, hooks)` resolves to `'copied'`,
  `'refused'` or `'unreadable'`. `target` is any `CopyButton`
  (`{disabled, textContent}`), so a menu row works as well as a button.
- `wireCopyLogButton(deps)` with `CopyLogButtonDeps` (`CopyLogDeps` plus
  `button` and `fallbackHost`, where the manual-copy box appears and which
  is un-hidden while it holds one). Returns `CopyLogButton`:
  - `reset()`: removes the box and restores the idle label (when the
    summary is left).
  - `dispose()`: also removes the click listener.

## Invariants and defensive measures

- **Both async outcomes end visibly**: a resolved write shows Copied and a
  toast, then the idle label after 2.5 s; a refused one shows Copy failed,
  an error toast and the fallback. The target is enabled again either way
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
// when the summary is left:
copyLog.reset();
```

## Tests

- `copy-log-button.test.ts` (jsdom): the resolved path (busy, Copied, toast,
  idle label later), the refused path (toast, pre-selected read-only box),
  no clipboard, the box going away after a success and on reset, an
  unreadable log, and dispose.
- `session-summary.test.ts` ("Copy Log"): the same two outcomes through the
  summary's own DOM and the real toast.
- `hud-menu-items.test.ts`: the same flow on a menu row, ending in a closed
  menu or the manual-copy sheet.

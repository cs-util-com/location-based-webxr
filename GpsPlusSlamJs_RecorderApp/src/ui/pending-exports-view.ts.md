# `ui/pending-exports-view.ts`

## Purpose

Draws the setup screen's "Not shared yet" section (`#pending-exports` in
`index.html`): one row per recording whose zip never left the device, each
with "📦 Package zip" (then "📤 Share zip" once packaged, for a fresh tap)
and "Remove from list", and a note of what a recovered zip holds. The mapping from the store
is pure; the DOM part only draws it.

## Public API

- `PACKAGE_LABEL`, `PACKAGE_BUSY_LABEL`, `SHARE_LABEL`,
  `SHARE_BUSY_LABEL`, `DISMISS_LABEL`: the button texts. `PACKAGE_BUSY_LABEL`
  is the busy label before the first progress report; after it the row
  shows `packagingProgressLabel` from `ui/session-export-view.ts`
  ("Packaging N / M files…", then "Finishing zip…"), the summary's label.
- `RECOVERED_ZIP_NOTE`: the line on every row saying the zip holds the
  recording and its reference points, not the COLMAP points, QR levels or session log.
- `describePendingExports(state)`: `{ hidden, rows }`; each row has the
  session name, a detail line (scenario and time), the main button's
  label (Package or Share by `readySession`, busy variants while busy),
  `busy` and `disabled`.
- `initPendingExportsView(root, { onPackage, onDismiss })`: binds one
  delegated click handler and returns the renderer. Without the section it
  returns a no-op.
- `wirePendingExportsView(storeRef, render, onAttached)`: draws from the
  current store and every swap; `onAttached` runs on each attachment so a
  fresh store loads the list.

## Invariants and defensive measures

- The section is hidden exactly when the list is empty.
- While one row is busy every button is disabled and the busy one carries
  `aria-busy="true"`; a tap on a disabled button reaches no handler.
- Names are drawn with `textContent`, never as markup: they come from a file.
- Uses the app's existing Tailwind classes; no new styles.

## Tests

- `pending-exports-view.test.ts` (jsdom): hidden when empty, busy and
  disabled rows, the file count on the busy row, taps routed with the session, names drawn as text, store
  swaps.
- `pending-exports-view.property.test.ts`: at most one busy row, all
  disabled while busy, hidden iff empty.

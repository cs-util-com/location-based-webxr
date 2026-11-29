# `recording/pending-export-recovery.ts`

## Purpose

The setup screen's actions on the not-yet-packaged list: load it into the
current store, package one recording and hand its zip to the share sheet,
or remove one from the list after a confirmation. The list is
`storage/pending-exports.ts`; the rows are `ui/pending-exports-view.ts`.

## Public API

`createPendingExportRecovery(deps)` returns `{ refresh, packageAndShare,
dismiss }`, all `Promise<void>` that never reject.

- `deps.list`: the durable list.
- `deps.getStore()`: the current store (it is swapped per recording).
- `deps.exportZip(scenarioName, sessionName)`: build the zip from OPFS.
- `deps.share(blob, filename)`: resolves `true` when the file left the page.
- `deps.confirm(options)`, `deps.showError(message)`.

## Invariants and defensive measures

- Follows the async-ui rule: the row is busy (and every row disabled) while
  the zip builds; the final state is the durable list reloaded; a failure is
  shown and the row returns to idle.
- A recording leaves the list only after its zip was delivered. A failed
  export, a cancelled share or a failed removal keeps it listed, and the
  error says it is still stored on this device.
- One job at a time: a tap while any row is busy is ignored.
- "Remove from list" asks first; it removes only the list entry, never the
  recording's files.
- A failing list read at startup is logged and leaves the store as it was;
  a toast on every start of a device without OPFS would be noise.

## Gaps

- The zip is built from the recording's folder alone; extras the live
  packaging adds at Stop time are not rebuilt here.

## Tests

- `pending-export-recovery.test.ts`: the success path, the export and share
  failure, an undelivered share, the double tap, dismiss after confirmation,
  a failed dismissal, a failing read.

# `recording/pending-export-recovery.ts`

## Purpose

The setup screen's actions on the recovery list (recordings whose zip never
left the device): load it into the current store, package one recording,
share its zip on a second tap, or remove one from the list after a
confirmation. The list is `storage/pending-exports.ts`; the rows are
`ui/pending-exports-view.ts`.

## Public API

`createPendingExportRecovery(deps)` returns `{ refresh, packageOrShare,
dismiss }`, all `Promise<void>` that never reject.

- `packageOrShare(sessionName)`: the row's main button. When the row has no
  packaged zip yet it builds one, keeps the Blob and marks the row ready
  (`recoveryReady`); when the row is ready it shares the kept zip.
- `deps.list`: the durable list.
- `deps.loadUnfinished?()`: the list with the load-time repair and the
  folders without an entry (`loadUnfinishedRecordings`); `refresh` uses it
  when given, and puts the folders without an entry in the store as
  `unlisted`. A failed load sets `loadFailed` in the store (`unfinishedLoadFailed`), so it never reads as an empty list.
- `deps.getStore()`: the current store (it is swapped per recording).
- `deps.exportZip(scenarioName, sessionName, { onProgress })`: build the zip
  from OPFS, with the session's reference points
  (`exportStoredRecordingAsZip`); its progress reports pass through the
  shared `throttleProgress` (`progress-throttle.ts`, at most one per 200 ms,
  the last file always) and become a `recoveryProgressed` naming the
  session, so the row counts the files without being rebuilt per file.
- `deps.share(blob, filename)`: resolves `true` when the file left the page;
  never rejects and shows its own failure.
- `deps.confirm(options)`, `deps.showError(message)`.
- `deps.now?`, `deps.progressIntervalMs?`: the throttle's clock and
  interval, for tests.

## Invariants and defensive measures

- Packaging and sharing are two taps. A share sheet (`navigator.share`)
  needs a recent tap, and packaging a long recording takes longer than the
  browser waits, so a share right after packaging would fall back to a
  download. The packaged row turns its button into "Share zip".
- One kept Blob, in a closure (not the store): starting another row drops
  it (the slice clears `readySession`, and the closure follows). A zip
  built for a store that was swapped away meanwhile, or whose row is no
  longer its store's busy row (a share of an earlier store delivered and
  took the row off the list, which frees the store for another row), is
  dropped, never kept over the current row's, and the drop is logged at
  info level so a row that went idle can be explained from the logs. A
  delivered share keeps the row ready and the kept Blob, so it can be
  shared again.
- Follows the async-ui rule: the row is busy (and every row disabled) while
  the zip builds, counting the files like the summary does, or while the
  sheet is open; the final state is the ready row or
  the durable list reloaded; a failure is shown and the row returns to idle.
- A share never takes a recording off the list: only a release does
  (`unfinished-recordings.ts`, a verified write to a picked file or a
  confirmed loss). A failed export keeps it listed; a share, delivered or
  cancelled, keeps it ready.
- A failed packaging says the recording is still stored on this device,
  except when its folder is gone (`RecordingNotFoundError`): then it says
  the files are no longer on this device and points to Remove from list.
  The error toast is app-global, so it shows only under the same two
  conditions as a kept zip (the claiming store is still current and its
  busy row is still this recording); a failure of a row no longer on
  screen is only logged, with the reason `rowGone` gives (the store was
  swapped, or the row left the list), so a row the user was not told about
  can be explained from the logs. Logging only is deliberate for now: every
  store swap today is the user leaving the setup screen (Start or a
  replay), and on return the row is listed again and looks untouched, so a
  plain retry is what the user would do anyway. The one case where that
  retry cannot help is `RecordingNotFoundError` (the folder is gone): the
  next tap fails again on screen and that toast points to "Remove from
  list".
- One job at a time per store: a tap while any row of the current store is
  busy is ignored. A job outlives a store swap (Enter AR and Start are not
  disabled while a row packages), so after a swap a new store may run its
  own job while the earlier one finishes.
- Each job reports its progress, its ready row and its end to the store
  that claimed its row, never to whichever store is current, and the slice
  ignores reports for a session that is not its busy row: a late job from
  an earlier store never shows its count on, marks ready, or idles a row of
  the current store, even one for the same recording. A dismiss ends its
  claim in the store that took it too, so a confirm closing after a swap
  never idles the current store's job for the same recording. Only the
  list reloads (after a confirmed dismiss) go to the current store, since
  that is the list on screen; that store is resolved after the removal
  returns, so a swap during the removal gets the reload.
- "Remove from list" asks first; it removes only the list entry, never the
  recording's files. The folder then shows as an unlisted recording on the
  next load.
- A failing list read at startup is logged and leaves the store as it was;
  a toast on every start of a device without OPFS would be noise.

## Gaps

- The COLMAP points and the QR levels are built from live AR state at Stop
  and are not in a recovered zip; each row says so.

## Tests

- `pending-export-recovery.test.ts`: package then share, the row kept
  ready and listed after a delivered share, refresh through
  `loadUnfinished`, the
  progress reported into the store and cleared at the end (also after a
  failure), the progress throttle with the last file passed, a late job
  from an earlier store kept off the current busy row (also for the same
  recording), a late job or share of an earlier store leaving the current
  row's kept zip shareable, a zip whose row left the list while it built
  dropped (and logged) so the next row's kept zip survives, a dismiss of
  an earlier store kept off the current store's job, a
  cancelled share keeps the row ready, another row drops the kept zip, the
  gone-files text, the export failure (shown for the row on screen, only
  logged, with the reason, after a store swap or once the row left the
  list), the list
  reload reaching a store swapped in during the removal (dismiss), the
  double tap, dismiss after
  confirmation, a failed dismissal, a failing read.

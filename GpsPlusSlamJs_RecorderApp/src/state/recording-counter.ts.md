# recording-counter.ts

## Purpose

The recorder records every session in one store and dispatches the
framework's `resetSlamAppState` between them. This module holds the
`recordingCounter` slice, which the reset keeps and moves, and
`followRecordings`, which attaches a view to the store and attaches it again
each time the counter moves. Views that hold state of their own start each
recording empty by comparing this counter.

## Public API

- `recordingCounterReducer` — mounted as `recordingCounter` in
  [recorder-store.ts](recorder-store.ts.md); state `{ value }`, starting at 0.
- `selectRecordingCounter(state)` — the current value.
- `CountedStore` — the store shape `followRecordings` needs.
- `followRecordings(store, attach)` — calls `attach(scopedStore)` now and
  again after each counter change, detaching the previous attachment first;
  returns the disposer.

## Invariants

- The slice has no actions of its own: only the reset moves it, so other
  actions never re-attach a view.
- The scoped store's `subscribe` stops calling a listener once its
  attachment is detached. Redux still calls a listener removed during a
  dispatch within that dispatch, so without the scope an old attachment
  would see the reset state once more.
- The counter watcher is subscribed before the first attachment, so it
  runs first on a reset.
- The slice is not persisted: its action space is the reset's, which no
  persisted prefix covers.

## Tests

- [recording-counter.test.ts](recording-counter.test.ts) — the counter moves
  on a reset; views attach now and per recording, not on other actions; a
  detached view's listener is not called in the reset dispatch.

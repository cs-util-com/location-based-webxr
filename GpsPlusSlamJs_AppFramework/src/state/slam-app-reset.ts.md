# `slam-app-reset.ts`

## Purpose

One action, `resetSlamAppState` (`slamApp/resetState`), that brings a store
built by `createSlamAppStore` back to the state of a fresh store, except for
the slices named in the factory's `keepOnReset` option. An app that records
several sessions in one store dispatches it between them instead of building
a new store per recording.

## Public API

- `resetSlamAppState()`: the action creator, a plain `createAction` with no
  payload.

## Invariants & assumptions

- The reducer work is in `createSlamAppStore`'s root reducer: on this action
  it rebuilds the state from the kept slices only, so every other slice goes
  back to its initial state, as in a store built a moment ago.
- Kept slices see the action like any other. A slice that should clear part
  of itself on a reset matches the type (`qrDetected` clears its markers and
  keeps `maxHistory`).
- The `slamApp` prefix is on no persistence list, so the action is never
  written into a recording. Dispatch it between recordings, never during one:
  it ends the `recording` slice's session state like a new store would.
- Middleware and listener closures are not reset by it. Those that hold
  per-session state restart on `startSession` or re-arm when `gpsData` goes
  back to `null` (the compass opt-ins), which is why `gpsData` can never be
  kept.

## Tests

- `create-slam-app-store.test.ts` ("resetSlamAppState") and
  `qr-detected-slice.test.ts` ("reset").

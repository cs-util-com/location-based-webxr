# Replay session: state shims, map refresh and teardown gaps - followup

Status: open. Filed 2026-12-04.

The replay session and the store bridge moved from `state/` to
`composition/`, and the RecorderApp's replay mode now runs on
`startReplaySession`. Four loose ends stay open.

## The state shims keep a folder loop

- `state/replay-session.ts` and `state/store-subscribers.ts` only re-export
  their `composition/` modules, so the published
  `gps-plus-slam-app-framework/state/...` deep paths keep working.
- `composition/` imports `state/` (the store), and the shims make `state/`
  import `composition/` back, so the two folders still form a loop at
  folder level. `state/index.ts` re-exports the bridge through the shim too.
- Suggested fix: in a release that may break deep imports, drop the two
  shims and the bridge's re-export from `state/index.ts`, and point
  consumers at `…/composition/<name>`. Then `state/` no longer imports
  `composition/`, and the folders separate.

## The session hides the bridge's `refreshMap`

- `wireStoreSubscribers` returns `StoreSubscriptions`: the unsubscribe
  function carrying `refreshMap()`, which a caller runs once when a map
  overlay that passes `isVisible()` is shown again.
- The session keeps that handle as a plain `() => void`, and
  `ReplaySessionController` has no `refreshMap`. An app whose `wireLayers`
  overlay passes `isVisible` gets a map that stays blank after it is shown.
- The same gap exists without `isVisible`: the RecorderApp's minimap binds
  late through `setMapOverlay`, and when it attaches after the recording's
  last GPS action, the trajectory is never drawn (`setMapOverlay` only
  refreshes the ref point markers).
- Suggested fix: keep the session's store handle as `StoreSubscriptions`,
  add `refreshMap(): void` to `ReplaySessionController`, and call it from
  the RecorderApp's `setMapOverlay` next to the ref point marker refresh.
  Test: a minimap attached after the last GPS action renders the path.

## The occupancy defaults live in two places

- In `composition/replay-session.ts`, `setupOccupancyReconstruction` and
  `subscribeOccupancyRefresh` each resolve `cellSizeM ?? 0.15` and
  `minObservations ?? 1`. Only the first copy builds the grid and the
  cubes; the second feeds `OcclusionMesh.update`.
- The copies are identical today. If one changes alone, the occlusion mesh
  is sized against a cell size the grid was not built with.
- Suggested fix: resolve both once in `setupOccupancyReconstruction` and
  pass `{ cellSizeM, minObservations }` to `subscribeOccupancyRefresh`.

## `disposeReplayScene` stops at its first throwing step

- `ar/replay-scene.ts` tears the replay scene down as a chain of steps, and
  a throwing step skips the later ones (controls, key listeners, canvas,
  renderer) and leaves the module state set.
- The session's own teardown runs every step through `runAllThenThrow`;
  the scene's does not.
- Suggested fix: run the scene's steps through `runAllThenThrow` too, with
  a test where an early step throws and the renderer is still disposed.

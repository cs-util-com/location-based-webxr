# `state/ref-point-display.ts`

## Purpose

Where a reference point is shown: its sphere in the AR scene
(`ref-point-subscribers.ts`), its dot on the live map
(`ui/ref-point-map-markers.ts`) and on the summary map
(`recording/stop-recording.ts`). The place is derived from the store on
read; nothing is written back.

A live mark is shown at the current alignment times its AR pose,
corrected by the library's revisit map for the pose's time. That is the
library's own placement rule for the fused path, so the point stays on the
spot the user marked while the alignment and the drift correction change,
as the AR content does.

## Public API

- `RootWithRefPointDisplay`: the root slices read (`refPoints`, `gpsData`).
- `createRefPointDisplaySelector()`: a fresh memoised selector
  `(state) => readonly RefPointEntry[]`, the entries with `gpsPoint` set to
  where each is shown now.
- `selectRefPointDisplayEntries(state)`: the app's one instance of it,
  shared by the three views.

## Invariants & assumptions

- **Placement of a live mark:**
  `fusedGpsFromOdom(alignment, webxrToNUE(p'), zero)` with
  `p' = f.correctPosition(t, position)` and
  `f = selectRevisitCorrectionInRawFrameAt(state, t)`, where `t` is the
  entry's `capturedAt`, else its `timestamp` (marks recorded before
  `capturedAt` existed). With the alignment switch off `f` is null and the
  raw pose is used, since the alignment is then solved on the raw pairs.
- **Shown as recorded** (the entry itself, `gpsPoint` else `rawGpsPoint`):
  - an entry without `position` (an imported point, a legacy mark);
  - an entry whose `frame` differs from `refPoints.frameMoves`: its pose
    belongs to an odometry frame that no longer exists, and the current
    alignment would put it somewhere else entirely;
  - every entry while there is no alignment or no zero.
- **The store keeps the snapshot.** `gpsPoint` in the slice stays the
  fused place at the mark (what the recording holds); only the returned
  copies carry the derived place. Reference points never enter the
  alignment fit: no library reducer reads `refPoints`.
- **Memo:** the result is reused while the entries, `frameMoves`, the
  alignment matrix, the zero, `gpsData.revisitCorrections`,
  `gpsData.revisitFinishedCorrections` and `gpsData.revisitAlignmentEnabled`
  are the same references. The store fires on every recorded pose, and the
  views re-render on a new array, so a pose alone must not give one. When
  no entry is placed by its pose the slice's own array is returned.
- The selector reads a licensed library export; tests that call it on a
  fake store activate the licence first (`validateLicenseKey` with the
  framework's `COMMUNITY_LICENSE_KEY`).

## Examples

```ts
import { selectRefPointDisplayEntries } from './ref-point-display';

const shown = selectRefPointDisplayEntries(store.getState());
visualizer.syncRefPoints(shown);
```

## Tests

- [ref-point-display.test.ts](ref-point-display.test.ts): a marked point
  sits at the alignment times its corrected pose after a correction (and
  the slice keeps the snapshot); the raw pose with the switch off; an
  imported point stays at its GPS place; a mark from before an origin
  reset shows its snapshot; the same array while nothing read changed; a
  mark leaves the library state untouched.
- `ref-point-subscribers.test.ts`, `ui/ref-point-map-markers.test.ts`: the
  sphere and the map dot move when only the alignment changes.

## Related docs

- `ref-points-slice.ts.md` (`capturedAt`, `frame`, `frameMoves`)
- `GpsPlusSlamJs_AppFramework/src/ar/revisit-correction-registry.ts.md`

# `state/ref-point-display.ts`

## Purpose

Where a reference point is shown: its sphere in the AR scene
(`ref-point-subscribers.ts`), its dot on the live map
(`ui/ref-point-map-markers.ts`) and on the summary map
(`recording/stop-recording.ts`). The place is derived from the store on
read; nothing is written back.

A live mark whose time a revisit correction covers is shown at the
current alignment times its AR pose, corrected by the library's revisit
map for the pose's time. That is the library's own placement rule for the
fused path, so the point stays on the spot the user marked while the
alignment and the drift correction change, as the AR content does. Until a
correction covers its time it is shown at its stored snapshot.

## Public API

- `RootWithRefPointDisplay`: the root slices read (`refPoints`, `gpsData`).
- `createRefPointDisplaySelector()`: a fresh memoised selector
  `(state) => readonly RefPointEntry[]`, the entries with `gpsPoint` set to
  where each is shown now.
- `selectRefPointDisplayEntries(state)`: the app's one instance of it,
  shared by the three views.

## Invariants & assumptions

- **Placement of a live mark a correction covers:**
  `fusedGpsFromOdom(alignment, webxrToNUE(p'), zero)` with
  `p' = f.correctPosition(t, position)` and
  `f = selectRevisitCorrectionInRawFrameAt(state, t)`, where `t` is the
  entry's `capturedAt`. A mark recorded before `capturedAt` existed is mapped by its save time
  (`timestamp`), seconds after the pose: the closest time it has. Its raw
  pose would be the worst choice, since `f` is the identity at or after the
  last correction node, so the raw pose equals mapping by the latest time
  of all; an early mark would sit metres off the corrected path.
- **Covered:** `f` is not null (the alignment switch is on and a
  correction is stored) and the latest correction
  (`selectRevisitCorrection`) has a node after `t` (`t` strictly before
  its last node time). Before that, the alignment the mark would be placed
  by was solved on raw pairs (no correction, or the switch off) or maps `t`
  by the identity (at or after the last node): it has followed GPS along the
  recent drifted path, so the old raw pose would land off by the drift since
  the mark (7 to 17 m on real walks, against 3 m for the snapshot). The
  mark switches to the corrected place in one step when a correction first
  covers it, as live corrections switch, with no blend.
- **Shown as recorded** (the entry itself, `gpsPoint` else `rawGpsPoint`):
  - a live mark no correction covers yet (above);
  - an entry without `position` (an imported point, a legacy mark);
  - an entry whose `frame` differs from `refPoints.frameMoves`: its pose
    belongs to an odometry frame that no longer exists, and the current
    alignment would put it somewhere else entirely (a live mark is stamped
    with the frame of its pose read, so a frame move while the name picker
    is open counts);
  - every entry while there is no alignment or no zero;
  - an entry whose pose is not three finite numbers, whose time is not
    finite, or whose place comes out not finite: a replayed mark is read
    verbatim from the recording, and Leaflet throws on NaN out of the store
    notification;
  - an entry that throws while placed (each entry is placed in its own
    `try`, with one `warn` per entry id for the selector's lifetime, not one per input change), so it cannot take the others or
    the notification down.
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

- [ref-point-display.test.ts](ref-point-display.test.ts): before any
  correction, a mark under a drifted, turned alignment is not shown farther
  from the marked spot than its snapshot; a mark after the last node keeps
  its snapshot until a later correction covers it; a marked point
  shows its snapshot before a correction and sits at the alignment times
  its corrected pose after one (and the slice keeps the snapshot); the
  snapshot with the switch off; a mark
  without `capturedAt` mapped by its save time; an imported point stays at its GPS place; a
  mark from before an origin reset, or carrying an earlier frame, shows
  its snapshot; a mark at a recorded GPS pair sits where the alignment
  puts the library's corrected odometry for that pair
  (`selectOdometryPositions`, an oracle that shares no code with it); the same array while nothing read changed; a
  mark leaves the library state untouched; an entry whose pose, time or
  place is not finite, or that throws while placed, shows as recorded, with
  one warning per entry; a mark recorded through the live store after an
  origin reset shows at the same place when its persisted actions (through
  JSON) are replayed into a fresh store.
- [ref-point-display.property.test.ts](ref-point-display.property.test.ts):
  over random alignments, poses, capture times and corrections (switch on
  and off), a covered mark's shown place equals an oracle built from the
  library alone (`libraryRawFramePosition`, the NUE axes written out,
  `calcGpsCoords`) and an uncovered one is shown as recorded; over random
  drift, alignment turns and snapshot errors without a correction, a mark
  is never shown more than 0.5 m farther from the marked spot than its
  snapshot.
- `ref-point-subscribers.test.ts`, `ui/ref-point-map-markers.test.ts`: the
  sphere and the map dot move when only the alignment changes.

## Related docs

- `ref-points-slice.ts.md` (`capturedAt`, `frame`, `frameMoves`)
- `GpsPlusSlamJs_AppFramework/src/ar/revisit-correction-registry.ts.md`

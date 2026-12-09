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
correction covers its time it is shown at its stored snapshot; a mark
without one is placed by its uncorrected pose under the current alignment.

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
  correction is stored) and the live segment that holds `t` has at least
  two nodes and one after `t` (`t` strictly before its last node time). A
  one-node segment clamps every time to its node, so its map is the
  identity everywhere and covers nothing.
- **The segment that holds `t`** is the library's, read through the
  framework's `selectRevisitSegmentAt`: among the open correction and the
  finished ones (`gpsData.revisitFinishedCorrections.live`), a segment
  runs from its start (`segmentStartT`, else its first node time) to the
  next one's start inclusive, and the first one also holds every time
  before it. The
  worker starts a new segment without a frame move on a node desync and on
  a capture clock restart, so a mark's time can lie in a finished segment
  whose map is not the identity there; read from the open segment alone,
  such a mark would keep its snapshot off the corrected AR content. A time
  after a finished segment's last node is not covered, even where a later
  segment of two nodes or more chains a move onto it: no node corrects the
  drift from that time to the next segment's start, as after the last node
  of a single segment. Content the revisit registry places for such a time
  does follow the chain, so the mark and that content can disagree in that
  window. A mark exactly at a new segment's start is held by the finished
  segment (the library's lookup gives it the boundary, where both maps
  agree) and so keeps its snapshot too: a one-millisecond edge with the
  snapshot as the fallback. Before that, the alignment the mark would be placed
  by was solved on raw pairs (no correction, or the switch off) or maps `t`
  by the identity (at or after the last node): it has followed GPS along the
  recent drifted path, so the old raw pose would land off by the drift since
  the mark (7 to 17 m on real walks, against 3 m for the snapshot). The
  mark switches to the corrected place in one step when a correction first
  covers it, as live corrections switch, with no blend.
- **Uncovered without a snapshot:** a live mark made while there was no
  alignment or zero has no `gpsPoint`, so "as recorded" would be its single
  raw GPS fix (5 to 15 m of noise). It is placed by its uncorrected pose
  under the current alignment instead (`p' = position`): that matches the
  AR scene, which places content by the same alignment, and it is the same
  rule that takes over once a correction covers the mark.
- **Shown as recorded** (the entry itself, `gpsPoint` else `rawGpsPoint`):
  - a live mark with a snapshot that no correction covers yet (above);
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
  correction covers it (one that ends before the mark is stored), a mark
  under a drifted, turned alignment is not shown farther from the marked
  spot than its snapshot; a mark after the last node keeps its snapshot
  until a later correction covers it; a mark at the last node time keeps
  its snapshot; after a new segment starts without a frame move, a mark in
  the finished segment follows that segment's map and one between its last
  node and the new segment keeps its snapshot (the library moves nothing
  there under a one-node new segment); under a three-node new segment a
  mark between the segments keeps its snapshot although the chain moves
  it, one exactly at the new segment's start keeps it too, and one inside
  the new segment follows the map; a mark without a
  snapshot is placed by its pose until covered; a one-node correction
  covers nothing; a marked point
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
  over random alignments, poses, capture times, corrections of one node or
  more and marks with or without a snapshot (switch on and off), a covered
  mark's shown place equals an oracle built from the library alone
  (`libraryRawFramePosition`, the NUE axes written out, `calcGpsCoords`),
  an uncovered one with a snapshot is shown as recorded, and one without
  sits at the oracle of its uncorrected pose; over random
  drift, alignment turns and snapshot errors, with a stored correction
  that ends at or before the mark, a mark is never shown more than 0.5 m
  farther from the marked spot than its snapshot.
- `ref-point-subscribers.test.ts`, `ui/ref-point-map-markers.test.ts`: the
  sphere and the map dot move when only the alignment changes.
- Shared test geometry: `../test-utils/ref-point-geometry.ts`.

## Related docs

- `ref-points-slice.ts.md` (`capturedAt`, `frame`, `frameMoves`)
- `GpsPlusSlamJs_AppFramework/src/ar/revisit-correction-registry.ts.md`
